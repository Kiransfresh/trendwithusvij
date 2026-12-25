import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import os from 'node:os';
import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { DownloadFile, DownloadJob, MediaItem, Platform, Prisma } from '../../generated/prisma/index.js';
import { mediaLimit } from '../http/limits.js';
import { idParams, pageQuery, paging, route } from '../http/route.js';
import { db } from '../lib/db.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { getSettings } from '../lib/settings.js';
import { disposition, openLocalLink, storage } from '../lib/storage.js';
import { DAY_MS } from '../lib/time.js';
import { eraseOwner, finishConnect, forgetOwner, getOwnMedia, listOwnMedia, ownedAccount, signedOwner, startConnect, type OwnMedia } from '../media/meta.js';
import { adapterFor } from '../media/adapters/index.js';
import { evaluateUrl, linkKey, presentMedia, presentPlatform, withPlatform } from '../media/policy.js';
import { cleanFilename, sniff, SNIFF_BYTES } from '../media/types.js';
import { validation } from '../queue/queues.js';
import { countItems, latestJobs } from './batches.js';
import { cancelBatch, cancelJob, createJobs, currentPlan, retryJob } from './quota.js';

export const mediaRouter = Router();
const m = 'Media', d = 'Downloads', g = 'Gallery', c = 'Connected accounts';
const rights = { rightsBasis: z.enum(['OWN_CONTENT', 'LICENSED', 'PUBLIC_DOMAIN', 'CREATOR_EXPORT']), rightsConfirmed: z.literal(true) };
const formRights = { ...rights, rightsConfirmed: z.literal('true') };

route(mediaRouter, { method: 'post', path: '/media/validate', summary: 'Check one link and return an authorized preview', tag: m, auth: 'user', status: 201, before: [mediaLimit], body: z.object({ url: z.string().trim().min(8).max(4000), ...rights }) },
  async ({ user, body }) => {
    const v = await evaluateUrl(body.url, body.rightsBasis, user.id);
    return presentMedia(await db.mediaItem.create({ data: { ...v, userId: user.id, sourceUrl: body.url, rightsBasis: body.rightsBasis, rightsConfirmedAt: new Date() }, include: withPlatform }));
  });
route(mediaRouter, { method: 'get', path: '/media/platforms', summary: 'Recognised sources and what each one permits', tag: m, auth: 'public' }, async () => ({
  items: (await db.platform.findMany({ orderBy: { name: 'asc' } })).map((p) => {
    const a = adapterFor(p.code);
    return {
      code: p.code, name: p.name, recognised: p.enabled, files: p.enabled && p.mode === 'DIRECT_DOWNLOAD' && !a.locked && a.configured(),
      ownAccount: p.enabled && p.mode === 'OWNER_API' && a.capabilities.ownAccount && a.configured(), details: p.enabled && p.mode !== 'BLOCKED' && a.capabilities.details, player: p.enabled && p.mode !== 'BLOCKED' && a.locked && ['YOUTUBE', 'FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'X'].includes(p.code),
      kinds: p.kinds ?? null, maxFileSizeMb: p.maxFileSizeMb, nextStep: a.nextStep ?? p.notes,
    };
  }),
}));

/** The links in pasted text or a TXT file. A line without any link is kept, so that it is reported as invalid. */
export function linksInText(text: string) {
  return text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .flatMap((l) => l.match(/https?:\/\/\S+/gi)?.flatMap((s) => s.split(/[,;](?=https?:\/\/)/i)).map((s) => s.replace(/[.,;"'<>)\]]+$/, '')) ?? [l]);
}
/** The links in a CSV file. Cells with other text, such as names, are ignored. */
export function linksInCsv(text: string) {
  const cells = text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((l) => l.match(/"(?:[^"]|"")*"|[^,;\t]+/g) ?? []);
  return cells.map((s) => s.trim().replace(/^"|"$/g, '').replace(/""/g, '"').trim()).filter((s) => /^https?:\/\//i.test(s));
}
async function startBatch(userId: string, urls: string[], rightsBasis: z.output<typeof rights.rightsBasis>, source: string) {
  if (!(await currentPlan(db, userId)).plan.bulkImport) throw forbidden('PLAN_REQUIRED', 'Bulk import is included in the Daily plans.');
  const max = (await getSettings())['limits.maxBulkUrls'];
  const seen = new Set<string>(), list: string[] = [];
  for (const u of urls) { const k = await linkKey(u); if (!seen.has(k)) { seen.add(k); list.push(u); } }
  if (!list.length) throw badRequest('NO_URLS', 'No links were found.');
  if (list.length > max) throw badRequest('TOO_MANY_URLS', `You can import up to ${max} links at once.`);
  const now = new Date(); // One millisecond apart, so that the list keeps its order.
  const batch = await db.downloadBatch.create({
    data: { userId, source, totalCount: list.length, duplicateCount: urls.length - list.length, items: { createMany: { data: list.map((u, i) => ({ userId, sourceUrl: u, title: u.slice(0, 255), rightsBasis, rightsConfirmedAt: now, createdAt: new Date(now.getTime() + i) })) } } },
  });
  await validation.add('batch', { batchId: batch.id }, { jobId: batch.id });
  return { id: batch.id, status: batch.status, totalCount: batch.totalCount, duplicateCount: batch.duplicateCount };
}
route(mediaRouter, { method: 'post', path: '/media/bulk', alias: ['/media/import'], summary: 'Import many links; they are checked in the background', tag: m, auth: 'user', status: 202, before: [mediaLimit], body: z.object({ urls: z.array(z.string().max(4000)).min(1).max(2000), ...rights }) },
  ({ user, body }) => startBatch(user.id, linksInText(body.urls.join('\n')), body.rightsBasis, 'PASTE'));
const listUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1048576, files: 1, fields: 5 } }).single('file');
route(mediaRouter, { method: 'post', path: '/media/bulk/file', summary: 'Import links from a TXT or CSV file', tag: m, auth: 'user', status: 202, before: [mediaLimit, listUpload], multipart: { file: { type: 'string', format: 'binary' }, rightsBasis: { type: 'string' }, rightsConfirmed: { type: 'string', enum: ['true'] } }, body: z.object(formRights) },
  async ({ user, body, req }) => {
    if (!req.file || !/\.(txt|csv)$/i.test(req.file.originalname)) throw badRequest('INVALID_FILE', 'Choose a .txt or .csv file.');
    const text = req.file.buffer.toString('utf8'), csv = /\.csv$/i.test(req.file.originalname);
    return startBatch(user.id, csv ? linksInCsv(text) : linksInText(text), body.rightsBasis, csv ? 'CSV' : 'TXT');
  });
const batchOf = async (userId: string, id: string) => {
  const b = await db.downloadBatch.findFirst({ where: { id, userId }, include: { items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: withPlatform }, jobs: { include: jobParts } } });
  if (!b) throw notFound('Import');
  return b;
};
route(mediaRouter, { method: 'get', path: '/media/batches/:id', summary: 'Import progress and results for each link', tag: m, auth: 'user', params: idParams }, async ({ user, params }) => {
  const b = await batchOf(user.id, params.id);
  const jobs = latestJobs(b.jobs);
  const items = b.items.map((i) => { const j = jobs.get(i.id); return { ...presentMedia(i, j?.status === 'COMPLETED'), job: j ? presentJob(j) : null }; });
  return { ...batchHead(b, [...jobs.values()]), items };
});
const batchHead = (b: { id: string; status: string; source: string; totalCount: number; duplicateCount: number; createdAt: Date; items: Pick<MediaItem, 'status' | 'statusCode'>[] }, jobs: Pick<DownloadJob, 'status' | 'progress'>[]) => {
  const n = (...s: string[]) => jobs.filter((j) => s.includes(j.status)).length;
  const ended = (j: Pick<DownloadJob, 'status'>) => j.status !== 'QUEUED' && j.status !== 'PROCESSING';
  return {
    id: b.id, status: b.status, source: b.source, totalCount: b.totalCount, checkedCount: b.items.filter((i) => i.status !== 'PENDING').length, createdAt: b.createdAt,
    counts: countItems(b.items, b.duplicateCount),
    downloads: { total: jobs.length, completed: n('COMPLETED'), failed: n('FAILED'), cancelled: n('CANCELLED'), active: n('QUEUED', 'PROCESSING'), progress: jobs.length ? Math.floor(jobs.reduce((s, j) => s + (ended(j) ? 100 : j.progress), 0) / jobs.length) : 0 },
  };
};
route(mediaRouter, { method: 'get', path: '/media/batches', summary: 'Bulk imports, newest first', tag: m, auth: 'user', query: pageQuery.extend({ view: z.enum(['all', 'active']).default('all') }) }, async ({ user, query }) => {
  const where: Prisma.DownloadBatchWhereInput = { userId: user.id, ...(query.view === 'active' ? { status: { in: ['VALIDATING', 'QUEUED'] } } : {}) };
  const [total, rows] = await Promise.all([db.downloadBatch.count({ where }), db.downloadBatch.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(query), include: { items: { select: { status: true, statusCode: true } }, jobs: { select: { mediaItemId: true, createdAt: true, status: true, progress: true } } } })]);
  return { total, items: rows.map((b) => batchHead(b, [...latestJobs(b.jobs).values()])) };
});
route(mediaRouter, { method: 'post', path: '/media/batches/:id/start', summary: 'Queue the chosen authorized items of an import, or all of them', tag: m, auth: 'user', status: 201, params: idParams, body: z.object({ mediaItemIds: z.array(z.uuid()).min(1).max(2000).optional() }) }, async ({ user, params, body }) => {
  const chosen = body.mediaItemIds && new Set(body.mediaItemIds);
  const b = await batchOf(user.id, params.id);
  if (b.status === 'VALIDATING') throw badRequest('STILL_CHECKING', 'Your links are still being checked.');
  const ok = b.items.filter((i) => i.status === 'AUTHORIZED' && (!chosen || chosen.has(i.id)));
  if (!ok.length) throw badRequest('NOTHING_AUTHORIZED', 'None of these links can be downloaded.');
  return createJobs(user.id, ok.map((i) => i.id), b.id);
});
route(mediaRouter, { method: 'post', path: '/media/batches/:id/cancel', summary: 'Cancel every waiting and running download of an import', tag: m, auth: 'user', params: idParams }, async ({ user, params }) => { await batchOf(user.id, params.id); return cancelBatch(user.id, params.id); });
route(mediaRouter, { method: 'post', path: '/media/batches/:id/retry', summary: 'Try the failed downloads of an import again', tag: m, auth: 'user', status: 201, params: idParams }, async ({ user, params }) => {
  const b = await batchOf(user.id, params.id);
  const failed = [...latestJobs(b.jobs).values()].filter((j) => j.status === 'FAILED');
  if (!failed.length) throw badRequest('NOTHING_FAILED', 'There are no failed downloads to retry.');
  return createJobs(user.id, failed.map((j) => j.mediaItemId), b.id);
});

const exportUpload: RequestHandler = async (req, res, next) => {
  const max = (await getSettings())['limits.maxFileSizeMb'];
  multer({ dest: os.tmpdir(), limits: { fileSize: max * 1048576, files: 1, fields: 5 } }).single('file')(req, res, next);
};
route(mediaRouter, { method: 'post', path: '/media/exports', summary: 'Add a file from your own creator export', tag: m, auth: 'user', status: 201, before: [mediaLimit, exportUpload], multipart: { file: { type: 'string', format: 'binary' }, rightsConfirmed: { type: 'string', enum: ['true'] } }, body: z.object({ rightsConfirmed: z.literal('true') }) },
  async ({ user, req }) => {
    const f = req.file;
    if (!f) throw badRequest('INVALID_FILE', 'Choose a video, music or image file.');
    try {
      const recent = await db.mediaItem.count({ where: { userId: user.id, sourceUrl: { startsWith: 'upload:' }, createdAt: { gt: new Date(Date.now() - DAY_MS) } } });
      if (recent >= 100) throw badRequest('UPLOAD_LIMIT', 'You can add up to 100 files a day.');
      const h = await open(f.path);
      const { buffer, bytesRead } = await h.read(Buffer.alloc(SNIFF_BYTES), 0, SNIFF_BYTES, 0).finally(() => h.close());
      const type = await sniff(buffer.subarray(0, bytesRead));
      if (!type) throw badRequest('UNSUPPORTED_TYPE', 'This file type is not supported.');
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(f.path)) hash.update(chunk as Buffer);
      const name = cleanFilename(Buffer.from(f.originalname, 'latin1').toString('utf8'), type.ext);
      const item = await db.mediaItem.create({ data: { userId: user.id, sourceUrl: `upload:${name}`, title: name, kind: type.kind, contentType: type.contentType, sizeBytes: f.size, status: 'AUTHORIZED', rightsBasis: 'CREATOR_EXPORT', rightsConfirmedAt: new Date() } });
      const storageKey = `users/${user.id}/${item.id}.${type.ext}`;
      await storage.put(storageKey, createReadStream(f.path), type.contentType);
      const days = (await getSettings())['media.retentionDays'];
      return presentFile(await db.downloadFile.create({ data: { userId: user.id, mediaItemId: item.id, kind: type.kind, filename: name, contentType: type.contentType, sizeBytes: f.size, sha256: hash.digest('hex'), storageKey, expiresAt: new Date(Date.now() + days * DAY_MS) } }));
    } finally { await rm(f.path, { force: true }); }
  });

export const jobParts = { media: { include: withPlatform }, file: true } as const;
/** Average speed so far, from bytes that have really arrived. Unknown until there is something to measure. */
function speed(j: DownloadJob) {
  const ms = j.startedAt ? (j.status === 'PROCESSING' ? j.updatedAt : j.finishedAt ?? j.updatedAt).getTime() - j.startedAt.getTime() : 0;
  return (j.status === 'PROCESSING' || j.status === 'COMPLETED') && ms >= 500 && j.bytesDownloaded > 0 ? Math.round(Number(j.bytesDownloaded) / (ms / 1000)) : null;
}
export const presentJob = (j: DownloadJob & { media: MediaItem & { platform?: Platform | null }; file?: DownloadFile | null }) => ({
  id: j.id, platform: presentPlatform(j.media.platform), thumbnailUrl: j.media.thumbnailUrl, bytesPerSecond: speed(j), startedAt: j.startedAt, batchId: j.batchId, mediaItemId: j.mediaItemId, title: j.media.title, sourceUrl: j.media.sourceUrl, kind: j.kind, status: j.status,
  progress: j.progress, bytesDownloaded: Number(j.bytesDownloaded), sizeBytes: j.media.sizeBytes === null ? null : Number(j.media.sizeBytes),
  errorCode: j.errorCode, errorMessage: j.errorMessage, fileId: j.file?.id ?? null, createdAt: j.createdAt, finishedAt: j.finishedAt,
});
route(mediaRouter, { method: 'post', path: '/downloads', summary: 'Queue authorized media for download', tag: d, auth: 'user', status: 201, body: z.object({ mediaItemIds: z.array(z.uuid()).min(1).max(1000) }) },
  ({ user, body }) => createJobs(user.id, body.mediaItemIds));
const statusFilter = { active: ['QUEUED', 'PROCESSING'], finished: ['COMPLETED', 'FAILED', 'CANCELLED'] } as const;
route(mediaRouter, { method: 'get', path: '/downloads', summary: 'Download queue and history', tag: d, auth: 'user', query: pageQuery.extend({ view: z.enum(['all', 'active', 'finished']).default('all') }) }, async ({ user, query }) => {
  const where: Prisma.DownloadJobWhereInput = { userId: user.id, hiddenAt: null, ...(query.view === 'all' ? {} : { status: { in: [...statusFilter[query.view]] } }) };
  const [total, items] = await Promise.all([db.downloadJob.count({ where }), db.downloadJob.findMany({ where, include: jobParts, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items: items.map(presentJob) };
});
route(mediaRouter, { method: 'get', path: '/downloads/:id', summary: 'One download', tag: d, auth: 'user', params: idParams }, async ({ user, params }) => {
  const j = await db.downloadJob.findFirst({ where: { id: params.id, userId: user.id }, include: jobParts });
  if (!j) throw notFound('Download');
  return presentJob(j);
});
const ended = { status: { in: [...statusFilter.finished] }, hiddenAt: null };
route(mediaRouter, { method: 'delete', path: '/downloads/history', summary: 'Clear the whole history; saved files stay in the gallery', tag: d, auth: 'user' }, async ({ user }) => { await db.downloadJob.updateMany({ where: { userId: user.id, ...ended }, data: { hiddenAt: new Date() } }); });
route(mediaRouter, { method: 'delete', path: '/downloads/:id', summary: 'Remove one entry from the history; its file stays in the gallery', tag: d, auth: 'user', params: idParams }, async ({ user, params }) => {
  if (!(await db.downloadJob.updateMany({ where: { id: params.id, userId: user.id, ...ended }, data: { hiddenAt: new Date() } })).count) throw notFound('Finished download');
});
route(mediaRouter, { method: 'post', path: '/downloads/:id/cancel', summary: 'Cancel a queued or running download', tag: d, auth: 'user', params: idParams }, ({ user, params }) => cancelJob({ id: params.id, userId: user.id }));
route(mediaRouter, { method: 'post', path: '/downloads/:id/retry', summary: 'Try a failed or cancelled download again', tag: d, auth: 'user', status: 201, params: idParams }, ({ user, params }) => retryJob({ id: params.id, userId: user.id }));

const presentFile = async (f: DownloadFile) => ({
  id: f.id, kind: f.kind, filename: f.filename, contentType: f.contentType, sizeBytes: Number(f.sizeBytes), favourite: f.favourite,
  createdAt: f.createdAt, expiresAt: f.expiresAt, previewUrl: await storage.link(f.storageKey, { filename: f.filename, contentType: f.contentType, inline: true }),
});
const fileOf = async (userId: string, id: string) => {
  const f = await db.downloadFile.findFirst({ where: { id, userId } });
  if (!f) throw notFound('File');
  return f;
};
route(mediaRouter, { method: 'get', path: '/files', summary: 'Video, music or image gallery; search, sorting and favourites need the advanced gallery', tag: g, auth: 'user', query: pageQuery.extend({ kind: z.enum(['VIDEO', 'IMAGE', 'AUDIO']), search: z.string().trim().max(100).optional(), sort: z.enum(['newest', 'oldest', 'largest', 'name']).default('newest'), favourites: z.enum(['true', 'false']).default('false') }) },
  async ({ user, query }) => {
    if ((query.search || query.sort !== 'newest' || query.favourites === 'true') && !(await currentPlan(db, user.id)).plan.advancedGallery)
      throw forbidden('PLAN_REQUIRED', 'Search, sorting and favourites are part of the Daily Unlimited plan.');
    const where: Prisma.DownloadFileWhereInput = { userId: user.id, kind: query.kind, ...(query.search ? { filename: { contains: query.search } } : {}), ...(query.favourites === 'true' ? { favourite: true } : {}) };
    const orderBy = ({ newest: { createdAt: 'desc' }, oldest: { createdAt: 'asc' }, largest: { sizeBytes: 'desc' }, name: { filename: 'asc' } } as const)[query.sort];
    const [total, items] = await Promise.all([db.downloadFile.count({ where }), db.downloadFile.findMany({ where, orderBy, ...paging(query) })]);
    return { total, items: await Promise.all(items.map(presentFile)) };
  });
route(mediaRouter, { method: 'get', path: '/files/:id/link', summary: 'Short-lived link that saves the file', tag: g, auth: 'user', params: idParams }, async ({ user, params }) => {
  const f = await fileOf(user.id, params.id);
  return { url: await storage.link(f.storageKey, { filename: f.filename, contentType: f.contentType, inline: false }), filename: f.filename };
});
route(mediaRouter, { method: 'patch', path: '/files/:id', summary: 'Mark or unmark a favourite', tag: g, auth: 'user', params: idParams, body: z.object({ favourite: z.boolean() }) }, async ({ user, params, body }) => {
  await fileOf(user.id, params.id);
  if (body.favourite && !(await currentPlan(db, user.id)).plan.advancedGallery) throw forbidden('PLAN_REQUIRED', 'Favourites are part of the Daily Unlimited plan.');
  return presentFile(await db.downloadFile.update({ where: { id: params.id }, data: body }));
});
route(mediaRouter, { method: 'delete', path: '/files/:id', summary: 'Delete a file from the gallery', tag: g, auth: 'user', params: idParams }, async ({ user, params }) => {
  const f = await fileOf(user.id, params.id);
  await storage.remove(f.storageKey);
  await db.downloadFile.delete({ where: { id: f.id } });
});
// Signed links for local storage. S3 deployments use presigned S3 links instead.
mediaRouter.get('/files/raw/:token', async (req, res) => {
  const f = await openLocalLink(String(req.params.token));
  if (!f) throw forbidden('LINK_EXPIRED', 'This link has expired.');
  res.set({ 'content-type': f.contentType, 'content-disposition': disposition(f), 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=600' });
  await new Promise<void>((ok, no) => res.sendFile(f.path, { dotfiles: 'allow' }, (e) => (e && !res.headersSent ? no(notFound('File')) : ok())));
});

route(mediaRouter, { method: 'get', path: '/accounts', summary: 'Connected creator accounts', tag: c, auth: 'user' }, async ({ user }) => ({
  items: await db.connectedAccount.findMany({ where: { userId: user.id }, select: { id: true, displayName: true, tokenExpiresAt: true, createdAt: true, platform: { select: { code: true, name: true } } } }),
}));
route(mediaRouter, { method: 'delete', path: '/accounts/:id', summary: 'Disconnect an account and erase its tokens', tag: c, auth: 'user', params: idParams }, async ({ user, params }) => { await ownedAccount(user.id, params.id); await db.connectedAccount.delete({ where: { id: params.id } }); });
route(mediaRouter, { method: 'post', path: '/accounts/meta/connect', summary: 'Begin connecting your own Facebook Pages and Instagram professional accounts', tag: c, auth: 'user' }, ({ user }) => startConnect(user.id));
route(mediaRouter, { method: 'post', path: '/accounts/meta/complete', summary: 'Finish the Facebook connection', tag: c, auth: 'user', body: z.object({ code: z.string().min(1).max(2000), state: z.string().max(200) }) }, ({ user, body }) => finishConnect(user.id, body.code, body.state));
route(mediaRouter, { method: 'get', path: '/accounts/:id/media', summary: 'List your own media from the official API', tag: c, auth: 'user', params: idParams, query: z.object({ after: z.string().max(500).optional() }) }, async ({ user, params, query }) => {
  const r = await listOwnMedia(await ownedAccount(user.id, params.id), query.after);
  return { nextCursor: r.nextCursor, items: r.items.map((i) => ({ id: i.id, title: i.title, kind: i.kind, thumbnailUrl: i.thumbnailUrl ?? null })) };
});
route(mediaRouter, { method: 'post', path: '/accounts/:id/media/:externalId/import', summary: 'Import one of your own media items', tag: c, auth: 'user', status: 201, params: z.object({ id: z.uuid(), externalId: z.string().regex(/^\d+$/).max(191) }) }, async ({ user, params }) => {
  const a = await ownedAccount(user.id, params.id);
  const i = await getOwnMedia(a, params.externalId);
  return presentMedia(await db.mediaItem.create({ data: { userId: user.id, platformId: a.platformId, connectedAccountId: a.id, externalId: i.id, sourceUrl: i.permalink ?? `${a.platform.code.toLowerCase()}:${i.id}`, title: i.title, kind: i.kind, thumbnailUrl: i.thumbnailUrl, status: 'AUTHORIZED', rightsBasis: 'OWN_CONTENT', rightsConfirmedAt: new Date() }, include: withPlatform }));
});
route(mediaRouter, { method: 'post', path: '/accounts/:id/media/import', summary: 'Import several of your own media items as one bulk download', tag: c, auth: 'user', status: 201, before: [mediaLimit], params: idParams, body: z.object({ externalIds: z.array(z.string().regex(/^\d+$/).max(191)).min(1).max(100) }) }, async ({ user, params, body }) => {
  if (!(await currentPlan(db, user.id)).plan.bulkImport) throw forbidden('PLAN_REQUIRED', 'Bulk import is included in the Daily plans.');
  const a = await ownedAccount(user.id, params.id), ids = [...new Set(body.externalIds)], next = ids[Symbol.iterator](), found: OwnMedia[] = [];
  await Promise.all(Array.from({ length: 5 }, async () => { for (const id of next) found.push(await getOwnMedia(a, id)); }));
  const now = new Date();
  const batch = await db.downloadBatch.create({ data: { userId: user.id, source: 'ACCOUNT', status: 'READY', totalCount: found.length, items: { createMany: { data: ids.map((id) => found.find((f) => f.id === id)!).map((i, n) => ({ createdAt: new Date(now.getTime() + n), userId: user.id, platformId: a.platformId, connectedAccountId: a.id, externalId: i.id, sourceUrl: i.permalink ?? `${a.platform.code.toLowerCase()}:${i.id}`, title: i.title, kind: i.kind, thumbnailUrl: i.thumbnailUrl, status: 'AUTHORIZED' as const, rightsBasis: 'OWN_CONTENT' as const, rightsConfirmedAt: now })) } } }, include: { items: { select: { id: true } } } });
  return { batchId: batch.id, ...(await createJobs(user.id, batch.items.map((i) => i.id), batch.id)) };
});
const signed = z.object({ signed_request: z.string().max(5000) });
route(mediaRouter, { method: 'post', path: '/webhooks/meta/deauthorize', summary: 'Called by Meta when a person removes the app', tag: c, auth: 'public', body: signed }, async ({ body }) => { await forgetOwner(signedOwner(body.signed_request)); return { ok: true }; });
route(mediaRouter, { method: 'post', path: '/webhooks/meta/data-deletion', summary: 'Called by Meta when a person asks for their data to be deleted', tag: c, auth: 'public', body: signed }, ({ body }) => eraseOwner(signedOwner(body.signed_request)));
