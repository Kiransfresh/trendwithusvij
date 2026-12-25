import type { MediaKind, Plan } from '../../generated/prisma/index.js';
import { db, lockUser, type Tx } from '../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { getSettings } from '../lib/settings.js';
import { istDate, istDayStart, nextIstMidnight } from '../lib/time.js';
import { downloads, enqueueDownload } from '../queue/queues.js';
import { settleBatch } from './batches.js';

export const FREE = 'FREE';
export async function currentPlan(tx: Tx, userId: string): Promise<{ plan: Plan; expiresAt: Date | null }> {
  const now = new Date();
  const sub = await tx.subscription.findFirst({
    where: { userId, status: 'ACTIVE', startsAt: { lte: now }, expiresAt: { gt: now } },
    include: { plan: true }, orderBy: { plan: { tier: 'desc' } },
  });
  if (sub) return { plan: sub.plan, expiresAt: sub.expiresAt };
  return { plan: await tx.plan.findUniqueOrThrow({ where: { code: FREE } }), expiresAt: null };
}

/** Usage counts successful downloads; unfinished jobs only hold a place so that limits cannot be raced. */
export async function allowance(tx: Tx, userId: string, plan: Plan, kind: MediaKind) {
  const where = { userId, kind, planCode: plan.code };
  const daily = kind === 'VIDEO' ? plan.videoDailyLimit ?? plan.fairUseDailyVideos : kind === 'IMAGE' ? plan.imageDailyLimit : plan.audioDailyLimit;
  const lifetime = kind === 'VIDEO' ? plan.videoLifetimeLimit : null;
  const [today, ever, pending] = await Promise.all([
    tx.usageLog.count({ where: { ...where, usageDate: istDate() } }),
    lifetime === null ? 0 : tx.usageLog.count({ where }),
    tx.downloadJob.count({ where: { ...where, status: { in: ['QUEUED', 'PROCESSING'] } } }),
  ]);
  const left = Math.min(daily === null ? Infinity : daily - today, lifetime === null ? Infinity : lifetime - ever);
  return {
    dailyLimit: daily, usedToday: today, lifetimeLimit: lifetime, usedLifetime: lifetime === null ? null : ever, pending,
    isFairUse: kind === 'VIDEO' && plan.videoDailyLimit === null && plan.fairUseDailyVideos !== null,
    remaining: left === Infinity ? null : Math.max(0, left - pending),
  };
}

export async function usageSummary(userId: string) {
  const { plan, expiresAt } = await currentPlan(db, userId);
  const [video, image, audio] = await Promise.all((['VIDEO', 'IMAGE', 'AUDIO'] as const).map((k) => allowance(db, userId, plan, k)));
  return { plan, expiresAt, video: video!, image: image!, audio: audio!, resetsAt: nextIstMidnight() };
}

const plural: Record<MediaKind, string> = { VIDEO: 'videos', IMAGE: 'images', AUDIO: 'music files' };
export interface Rejection { mediaItemId: string; code: string; message: string }
export async function createJobs(userId: string, mediaIds: string[], batchId?: string) {
  const ids = [...new Set(mediaIds)];
  const settings = await getSettings();
  const result = await db.$transaction(async (tx) => {
    await lockUser(tx, userId);
    const { plan } = await currentPlan(tx, userId);
    if (ids.length > 1 && !plan.bulkImport) throw forbidden('PLAN_REQUIRED', 'Bulk import is included in the Daily plans.');
    const items = await tx.mediaItem.findMany({ where: { id: { in: ids }, userId }, include: { platform: true, files: { where: { jobId: { not: null } }, select: { id: true }, take: 1 } } });
    if (!items.length) throw notFound('Media');
    const active = await tx.downloadJob.findMany({ where: { userId, status: { in: ['QUEUED', 'PROCESSING'] } }, select: { mediaItemId: true } });
    const busy = new Set(active.map((j) => j.mediaItemId));
    let slots = settings['limits.maxActiveJobs'] - active.length;
    const left: Record<MediaKind, number> = {
      VIDEO: (await allowance(tx, userId, plan, 'VIDEO')).remaining ?? Infinity,
      IMAGE: (await allowance(tx, userId, plan, 'IMAGE')).remaining ?? Infinity,
      AUDIO: (await allowance(tx, userId, plan, 'AUDIO')).remaining ?? Infinity,
    };
    // Some platforms have their own daily limit for each customer.
    const perPlatform = new Map<string, number>();
    for (const p of new Map(items.flatMap((i) => (i.platform?.dailyLimit != null ? [[i.platform.id, i.platform] as const] : []))).values()) {
      const used = await tx.downloadJob.count({ where: { userId, media: { platformId: p.id }, OR: [{ status: { in: ['QUEUED', 'PROCESSING'] } }, { status: 'COMPLETED', finishedAt: { gte: istDayStart(istDate()) } }] } });
      perPlatform.set(p.id, p.dailyLimit! - used);
    }
    const accepted: string[] = [];
    const rejected: Rejection[] = [];
    for (const m of items) {
      const no = (code: string, message: string) => rejected.push({ mediaItemId: m.id, code, message });
      if (m.status !== 'AUTHORIZED' || !m.kind || !m.rightsConfirmedAt) no('NOT_AUTHORIZED', m.statusReason ?? 'This media is not authorized for download.');
      else if (busy.has(m.id)) no('ALREADY_QUEUED', 'This item is already in your queue.');
      // Starting an import twice, or a repeated request, must not use the allowance again.
      else if (m.files.length) no('ALREADY_DOWNLOADED', 'This item is already in your gallery.');
      else if (slots <= 0) no('QUEUE_FULL', 'Wait for some of your current downloads to finish.');
      else if (left[m.kind] <= 0) no('LIMIT_REACHED', `You have reached the ${plan.name} plan limit for ${plural[m.kind]}.`);
      else if ((perPlatform.get(m.platformId ?? '') ?? 1) <= 0) no('PLATFORM_LIMIT_REACHED', `You have reached today's limit for ${m.platform!.name}.`);
      else {
        slots--; left[m.kind]--;
        if (m.platformId && perPlatform.has(m.platformId)) perPlatform.set(m.platformId, perPlatform.get(m.platformId)! - 1);
        const j = await tx.downloadJob.create({ data: { userId, mediaItemId: m.id, batchId, kind: m.kind, planCode: plan.code, priority: plan.queuePriority } });
        accepted.push(j.id);
      }
    }
    if (batchId && accepted.length) await tx.downloadBatch.update({ where: { id: batchId }, data: { status: 'QUEUED' } });
    return { accepted, rejected, priority: plan.queuePriority };
  }, { timeout: 30_000 });
  // If Redis is down here, the maintenance sweep re-adds the committed rows later.
  await Promise.all(result.accepted.map((id) => enqueueDownload(id, result.priority)));
  return { accepted: result.accepted, rejected: result.rejected };
}

export async function cancelJob(where: { id: string; userId?: string }) {
  const job = await db.downloadJob.findFirst({ where });
  if (!job) throw notFound('Download');
  const r = await db.downloadJob.updateMany({ where: { id: job.id, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  if (!r.count) throw conflict('NOT_CANCELLABLE', 'This download has already finished.');
  // A running job holds a lock and cannot be removed; its worker notices the status and stops.
  await downloads.remove(job.id).catch(() => 0);
  await settleBatch(job.batchId);
}
export async function cancelBatch(userId: string, batchId: string) {
  const jobs = await db.downloadJob.findMany({ where: { userId, batchId, status: { in: ['QUEUED', 'PROCESSING'] } }, select: { id: true } });
  const r = await db.downloadJob.updateMany({ where: { id: { in: jobs.map((j) => j.id) }, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED', finishedAt: new Date() } });
  await Promise.all(jobs.map((j) => downloads.remove(j.id).catch(() => 0)));
  await settleBatch(batchId);
  return { cancelled: r.count };
}
export async function retryJob(where: { id: string; userId?: string }) {
  const job = await db.downloadJob.findFirst({ where });
  if (!job) throw notFound('Download');
  if (!['FAILED', 'CANCELLED'].includes(job.status)) throw conflict('NOT_RETRYABLE', 'Only failed or cancelled downloads can be retried.');
  const r = await createJobs(job.userId, [job.mediaItemId], job.batchId ?? undefined);
  if (r.rejected[0]) throw badRequest(r.rejected[0].code, r.rejected[0].message);
  return { id: r.accepted[0] };
}
