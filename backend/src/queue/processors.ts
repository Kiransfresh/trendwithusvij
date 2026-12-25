import { createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { UnrecoverableError, type Job } from 'bullmq';
import { JWT } from 'google-auth-library';
import type { Prisma } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getSettings } from '../lib/settings.js';
import { storage } from '../lib/storage.js';
import { DAY_MS, istDate } from '../lib/time.js';
import { getOwnMedia, ownedAccount } from '../media/meta.js';
import { assertDirectAllowed, assertWithinPlatform, directAddress, evaluateUrl } from '../media/policy.js';
import { AppError } from '../lib/errors.js';
import { MediaError, safeGet } from '../media/safe-fetch.js';
import { cleanFilename, sniff, SNIFF_BYTES } from '../media/types.js';
import { settleBatch } from '../modules/batches.js';
import { notify } from '../modules/notify.js';
import { downloads, enqueueDownload, notifications, validation, type NotifyJob } from './queues.js';

class Cancelled extends Error {}

export async function processDownload(bull: Job<{ jobId: string }>, workerId: string) {
  const id = bull.data.jobId;
  // Redis hands over a job whose worker died, so PROCESSING may be claimed there. Without it the sweep resets such rows first.
  const claim = await db.downloadJob.updateMany({ where: { id, status: { in: config.REDIS_URL ? ['QUEUED', 'PROCESSING'] : ['QUEUED'] } }, data: { status: 'PROCESSING', workerId, attempts: { increment: 1 }, startedAt: new Date(), progress: 0, bytesDownloaded: 0 } });
  if (!claim.count) return;
  const job = await db.downloadJob.findUniqueOrThrow({ where: { id }, include: { media: { include: { platform: true } } } });
  const abort = new AbortController();
  // Watches for cancellation even while the source sends nothing.
  let received = 0, total = Number(job.media.sizeBytes ?? 0);
  // One update at a time: when the database is slow, updates must not pile up and use every connection.
  let saving = false;
  const watch = setInterval(async () => {
    if (saving) return;
    saving = true;
    const r = await db.downloadJob.updateMany({ where: { id, status: 'PROCESSING' }, data: { bytesDownloaded: received, progress: total ? Math.min(99, Math.floor((received / total) * 100)) : 0 } }).catch(() => ({ count: 1 }));
    saving = false;
    if (!r.count) abort.abort(new Cancelled());
  }, config.NODE_ENV === 'test' ? 100 : 1000);
  const settings = await getSettings();
  const limit = settings['downloads.timeoutMinutes'];
  const timer = setTimeout(() => abort.abort(new MediaError('TIMEOUT', `The download took longer than ${limit} minutes.`)), limit * 60_000);
  let stored: string | undefined;
  try {
    const m = job.media;
    if (m.status !== 'AUTHORIZED' || !m.rightsConfirmedAt) throw new MediaError('NOT_AUTHORIZED', 'This media is not authorized for download.');
    let url = m.sourceUrl;
    if (m.externalId && m.connectedAccountId) {
      const own = await getOwnMedia(await ownedAccount(job.userId, m.connectedAccountId), m.externalId);
      url = own.url!;
    } else url = await directAddress(url);
    // Policy is checked again here: an administrator may have changed it since the link was validated.
    const res = await safeGet(url, { signal: abort.signal, onHop: m.externalId ? undefined : assertDirectAllowed });
    const maxMb = Math.min(settings['limits.maxFileSizeMb'], m.platform?.maxFileSizeMb ?? Infinity), max = maxMb * 1048576;
    const tooBig = () => new MediaError('FILE_TOO_LARGE', `This file is larger than the ${maxMb} MB limit.`);
    const declared = Number(res.headers['content-length']);
    if (declared > max) { res.body.on('error', () => {}).destroy(); throw tooBig(); }
    if (declared > 0) total = declared;

    const it = res.body[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
    const headParts: Buffer[] = [];
    let headLen = 0;
    while (headLen < SNIFF_BYTES) { const n = await it.next(); if (n.done) break; headParts.push(n.value); headLen += n.value.length; }
    const head = Buffer.concat(headParts);
    const type = await sniff(head);
    if (!type) { res.body.on('error', () => {}).destroy(); throw new MediaError('UNSUPPORTED_TYPE', 'The source did not send a supported video, music or image file.'); }
    assertWithinPlatform(m.platform, type.kind, null, maxMb);
    // Quota was reserved for one kind, so a source cannot swap an image for a video.
    if (type.kind !== job.kind) { res.body.on('error', () => {}).destroy(); throw new MediaError('TYPE_CHANGED', 'The file changed since it was checked. Please add the link again.'); }

    const hash = createHash('sha256');
    const meter = new Transform({
      transform(chunk: Buffer, _e, cb) { received += chunk.length; hash.update(chunk); cb(received > max ? tooBig() : null, chunk); },
      flush(cb) { cb(declared > 0 && received !== declared ? new MediaError('INCOMPLETE', 'The download was interrupted.', true) : null); },
    });
    const feed = (async () => {
      try {
        const push = async (b: Buffer) => { if (!meter.write(b)) await new Promise<void>((ok) => { const done = () => { meter.off('drain', done); meter.off('close', done); ok(); }; meter.on('drain', done); meter.on('close', done); }); };
        await push(head);
        for (;;) { if (meter.destroyed) return; const n = await it.next(); if (n.done) break; await push(n.value); }
        meter.end();
      } catch (e) { meter.destroy(e as Error); }
    })();
    const storageKey = `users/${job.userId}/${job.id}.${type.ext}`;
    stored = storageKey;
    try { await storage.put(storageKey, meter, type.contentType); } finally { meter.destroy(); await feed.catch(() => {}); res.body.on('error', () => {}).destroy(); }

    const sizeBytes = BigInt(received);
    const now = new Date();
    await db.$transaction(async (tx) => {
      const won = await tx.downloadJob.updateMany({ where: { id, status: 'PROCESSING' }, data: { status: 'COMPLETED', progress: 100, bytesDownloaded: sizeBytes, finishedAt: now, errorCode: null, errorMessage: null } });
      if (!won.count) throw new Cancelled();
      await tx.downloadFile.create({ data: { userId: job.userId, mediaItemId: m.id, jobId: id, kind: job.kind, filename: cleanFilename(m.title, type.ext), contentType: type.contentType, sizeBytes, sha256: hash.digest('hex'), storageKey, expiresAt: new Date(now.getTime() + settings['media.retentionDays'] * DAY_MS) } });
      // The only place usage is recorded: failed, cancelled and refused jobs never reach it.
      await tx.usageLog.create({ data: { userId: job.userId, jobId: id, kind: job.kind, planCode: job.planCode, usageDate: istDate(now), sizeBytes } });
    });
    stored = undefined;
  } catch (e) {
    if (stored) await storage.remove(stored).catch(() => {});
    const why: unknown = abort.signal.reason;
    if (why instanceof MediaError) e = why; // out of time
    else if (e instanceof Cancelled || abort.signal.aborted) return;
    const known = e instanceof AppError ? e : undefined;
    if (!known) logger.error({ err: e, jobId: id }, 'download failed unexpectedly');
    const final = (known && !(known instanceof MediaError && known.transient)) || bull.attemptsMade + 1 >= (bull.opts.attempts ?? 1);
    const data = { errorCode: known?.code ?? 'INTERNAL', errorMessage: known?.message ?? 'Something went wrong while downloading.' };
    await db.downloadJob.updateMany({ where: { id, status: 'PROCESSING' }, data: final ? { ...data, status: 'FAILED', finishedAt: new Date() } : { ...data, status: 'QUEUED' } });
    throw final ? new UnrecoverableError(data.errorCode) : e;
  } finally {
    clearInterval(watch); clearTimeout(timer);
    await settleBatch(job.batchId).catch((err) => logger.warn({ err, batchId: job.batchId }, 'bulk download could not be closed'));
  }
}

export async function processValidation(job: Job<{ batchId: string }>) {
  const { batchId } = job.data;
  const pending = await db.mediaItem.findMany({ where: { batchId, status: 'PENDING' } });
  const next = pending[Symbol.iterator]();
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (const i of next) {
      const v = await evaluateUrl(i.sourceUrl, i.rightsConfirmedAt ? i.rightsBasis : null, i.userId);
      await db.mediaItem.updateMany({ where: { id: i.id }, data: v as Prisma.MediaItemUncheckedUpdateManyInput });
    }
  }));
  await db.downloadBatch.updateMany({ where: { id: batchId, status: 'VALIDATING' }, data: { status: 'READY' } });
}

const fcm = config.FCM_SERVICE_ACCOUNT_JSON ? (JSON.parse(config.FCM_SERVICE_ACCOUNT_JSON) as { project_id: string; client_email: string; private_key: string }) : undefined;
const fcmAuth = fcm && new JWT({ email: fcm.client_email, key: fcm.private_key, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
async function push(userId: string, title: string, body: string) {
  if (!fcm || !fcmAuth) return;
  const sessions = await db.session.findMany({ where: { userId, pushToken: { not: null }, revokedAt: null } });
  const { token } = await fcmAuth.getAccessToken();
  for (const s of sessions) {
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${fcm.project_id}/messages:send`, {
      method: 'POST', signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { token: s.pushToken, notification: { title, body } } }),
    });
    if (r.status === 404) await db.session.update({ where: { id: s.id }, data: { pushToken: null } });
    else if (!r.ok) logger.warn({ status: r.status }, 'push notification failed');
  }
}
export async function processNotification(job: Job<NotifyJob>) {
  const j = job.data;
  if (j.type === 'push') return push(j.userId, j.title, j.body);
  const now = new Date();
  const paid: Prisma.UserWhereInput = { subscriptions: { some: { status: 'ACTIVE', startsAt: { lte: now }, expiresAt: { gt: now } } } };
  const where: Prisma.UserWhereInput = { status: 'ACTIVE', ...(j.audience === 'PAID' ? paid : j.audience === 'FREE' ? { NOT: paid } : {}) };
  // The cursor is saved after each page so that a retry does not message anyone twice.
  let cursor = (job.progress as { cursor?: string })?.cursor;
  for (;;) {
    const users = await db.user.findMany({ where: { ...where, ...(cursor ? { id: { gt: cursor } } : {}) }, select: { id: true }, orderBy: { id: 'asc' }, take: 500 });
    if (!users.length) return;
    await db.notification.createMany({ data: users.map((u) => ({ userId: u.id, type: 'ANNOUNCEMENT', title: j.title, body: j.body })) });
    if (fcm) await notifications.addBulk(users.map((u) => ({ name: 'push', data: { type: 'push', userId: u.id, title: j.title, body: j.body } })));
    cursor = users.at(-1)!.id;
    await job.updateProgress({ cursor });
  }
}

export async function runMaintenance() {
  const now = new Date();
  await db.subscription.updateMany({ where: { status: 'ACTIVE', expiresAt: { lte: now } }, data: { status: 'EXPIRED' } });

  if ((await getSettings())['subscriptions.renewalReminders']) {
    const soon = await db.subscription.findMany({ where: { status: 'ACTIVE', cancelledAt: null, reminderSentAt: null, startsAt: { lte: now }, expiresAt: { gt: now, lt: new Date(now.getTime() + 4 * 3600_000) } }, include: { plan: true }, take: 500 });
    for (const s of soon) {
      const won = await db.subscription.updateMany({ where: { id: s.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (won.count) await notify(s.userId, 'RENEWAL', `${s.plan.name} ends soon`, 'Renew now to keep your benefits without a break.');
    }
  }
  for (const f of await db.downloadFile.findMany({ where: { expiresAt: { lte: now } }, take: 500 })) {
    await storage.remove(f.storageKey);
    await db.downloadFile.deleteMany({ where: { id: f.id } });
  }
  // Rows whose queue entry was lost, for example when Redis restarted, are put back.
  const quiet = new Date(now.getTime() - 60_000);
  for (const j of await db.downloadJob.findMany({ where: { status: { in: ['QUEUED', 'PROCESSING'] }, updatedAt: { lt: quiet } }, take: 500 })) {
    if (await downloads.getJob(j.id)) continue;
    // A file that keeps ending the process must not be tried forever.
    if (j.status === 'PROCESSING' && j.attempts >= 5) { await db.downloadJob.updateMany({ where: { id: j.id, status: 'PROCESSING' }, data: { status: 'FAILED', errorCode: 'WORKER_LOST', errorMessage: 'The download was interrupted. Please try again.', finishedAt: now } }); continue; }
    await db.downloadJob.updateMany({ where: { id: j.id, status: 'PROCESSING' }, data: { status: 'QUEUED' } });
    await enqueueDownload(j.id, j.priority);
  }
  for (const b of await db.downloadBatch.findMany({ where: { status: 'QUEUED', updatedAt: { lt: quiet }, jobs: { none: { status: { in: ['QUEUED', 'PROCESSING'] } } } }, take: 100 })) await settleBatch(b.id);
  for (const b of await db.downloadBatch.findMany({ where: { status: 'VALIDATING', updatedAt: { lt: quiet } }, take: 100 }))
    if (!(await validation.getJob(b.id))) await validation.add('batch', { batchId: b.id }, { jobId: b.id });
  await db.kvEntry.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } } });
}
