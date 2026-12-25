import type { DownloadJob, MediaItem } from '../../generated/prisma/index.js';
import { db } from '../lib/db.js';
import { getSettings } from '../lib/settings.js';
import { notify } from './notify.js';

/** The newest download of each item, since a retry adds a new one. */
export function latestJobs<J extends Pick<DownloadJob, 'mediaItemId' | 'createdAt'>>(jobs: J[]) {
  const by = new Map<string, J>();
  for (const j of jobs) { const seen = by.get(j.mediaItemId); if (!seen || seen.createdAt <= j.createdAt) by.set(j.mediaItemId, j); }
  return by;
}

export function countItems(items: Pick<MediaItem, 'status' | 'statusCode'>[], duplicates: number) {
  const n = (f: (i: Pick<MediaItem, 'status' | 'statusCode'>) => boolean) => items.filter(f).length;
  const invalid = n((i) => i.statusCode === 'INVALID_URL');
  return {
    submitted: items.length + duplicates, duplicates, invalid, valid: items.length - invalid,
    checking: n((i) => i.status === 'PENDING'), ready: n((i) => i.status === 'AUTHORIZED'),
    unsupported: n((i) => i.status === 'UNSUPPORTED') - invalid, restricted: n((i) => i.status === 'UNAUTHORIZED' || i.status === 'METADATA_ONLY'),
    failed: n((i) => i.status === 'FAILED'),
  };
}

/** Closes a bulk download when its last file has ended, and tells the customer once. */
export async function settleBatch(batchId: string | null) {
  if (!batchId || (await db.downloadJob.count({ where: { batchId, status: { in: ['QUEUED', 'PROCESSING'] } } }))) return;
  const won = await db.downloadBatch.updateMany({ where: { id: batchId, status: 'QUEUED' }, data: { status: 'FINISHED' } });
  if (!won.count || !(await getSettings())['notifications.batches']) return;
  const jobs = [...latestJobs(await db.downloadJob.findMany({ where: { batchId } })).values()];
  const done = jobs.filter((j) => j.status === 'COMPLETED').length, failed = jobs.filter((j) => j.status === 'FAILED').length;
  if (done + failed) await notify(jobs[0]!.userId, 'BATCH', 'Bulk download finished', `${done} completed${failed ? `, ${failed} failed` : ''}.`);
}
