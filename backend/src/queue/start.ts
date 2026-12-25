import os from 'node:os';
import { Worker } from 'bullmq';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { logger } from '../lib/logger.js';
import { getSettings } from '../lib/settings.js';
import { key, kv, redis } from '../lib/redis.js';
import { processDownload, processNotification, processValidation, runMaintenance } from './processors.js';
import { localQueues, maintenance } from './queues.js';

export const HEARTBEATS = key('workers');
export async function startWorkers() {
  const id = `${os.hostname()}:${process.pid}`;
  const startedAt = Date.now();
  let done = 0, failed = 0, concurrency = config.WORKER_CONCURRENCY;
  let setConcurrency = (_n: number) => {};
  const stopQueues = redis ? await withRedis(redis) : withoutRedis();
  const beat = async () => {
    const want = (await getSettings())['downloads.concurrency'] || config.WORKER_CONCURRENCY;
    if (want !== concurrency) setConcurrency(concurrency = want);
    await kv.hset(HEARTBEATS, id, JSON.stringify({ id, startedAt, at: Date.now(), concurrency, done, failed, memoryMb: Math.round(process.memoryUsage().rss / 1048576) }));
  };
  await beat();
  const timer = setInterval(() => beat().catch(() => {}), 10_000);
  logger.info({ id, redis: !!redis }, 'worker started');
  return async () => {
    clearInterval(timer);
    await stopQueues();
    await kv.hdel(HEARTBEATS, id);
  };

  async function withRedis(r: NonNullable<typeof redis>) {
    const connection = r.duplicate();
    const o = { connection, prefix: config.QUEUE_PREFIX };
    const downloads = new Worker('downloads', (j) => processDownload(j, id), { ...o, concurrency: config.WORKER_CONCURRENCY, lockDuration: 60_000 });
    const workers = [
      downloads,
      new Worker('validation', processValidation, { ...o, concurrency: 2 }),
      new Worker('notifications', processNotification, { ...o, concurrency: 5 }),
      new Worker('maintenance', runMaintenance, { ...o, concurrency: 1 }),
    ];
    setConcurrency = (n) => { downloads.concurrency = n; };
    downloads.on('completed', () => { done++; });
    downloads.on('failed', async (job, err) => {
      failed++;
      // Covers workers that died: BullMQ gives up on the job without our own error handler running.
      if (job && /stalled/i.test(err.message))
        await db.downloadJob.updateMany({ where: { id: job.data.jobId, status: 'PROCESSING' }, data: { status: 'FAILED', errorCode: 'WORKER_LOST', errorMessage: 'The download was interrupted. Please try again.', finishedAt: new Date() } }).catch(() => {});
    });
    for (const w of workers) w.on('error', (err) => logger.error({ err, queue: w.name }, 'worker error'));
    await maintenance.upsertJobScheduler('sweep', { every: 60_000 }, { name: 'sweep' });
    return async () => { await Promise.all(workers.map((w) => w.close())); connection.disconnect(); };
  }

  function withoutRedis() {
    const q = (n: Parameters<typeof localQueues.get>[0]) => localQueues.get(n)!;
    q('downloads').on('completed', () => { done++; }).on('failed', () => { failed++; });
    for (const l of localQueues.values()) l.on('failed', (_j, err) => { if (l.name !== 'downloads') logger.error({ err, queue: l.name }, 'job failed'); });
    q('downloads').process((j) => processDownload(j, id), config.WORKER_CONCURRENCY);
    setConcurrency = (n) => q('downloads').setConcurrency(n);
    q('validation').process(processValidation, 2);
    q('notifications').process(processNotification, 5);
    q('maintenance').process(runMaintenance, 1);
    const sweep = () => void maintenance.add('sweep', {}, { jobId: 'sweep' });
    sweep();
    const every = setInterval(sweep, 60_000);
    return async () => { clearInterval(every); await Promise.all([...localQueues.values()].map((l) => l.drain())); };
  }
}
