import { Queue, type JobsOptions } from 'bullmq';
import { config } from '../config.js';
import { redis } from '../lib/redis.js';
import { asQueue, LocalQueue } from './local.js';

export const QUEUES = ['downloads', 'validation', 'notifications', 'maintenance'] as const;
export type QueueName = (typeof QUEUES)[number];
export type NotifyJob =
  | { type: 'push'; userId: string; title: string; body: string }
  | { type: 'broadcast'; audience: string; title: string; body: string };

/** Filled only when there is no Redis. */
export const localQueues = new Map<QueueName, LocalQueue>();
function make<T>(name: QueueName, options: JobsOptions = {}): Queue<T> {
  if (redis) return new Queue(name, { connection: redis, prefix: config.QUEUE_PREFIX, defaultJobOptions: { removeOnComplete: true, removeOnFail: true, ...options } }) as unknown as Queue<T>;
  const q = new LocalQueue(name, options as ConstructorParameters<typeof LocalQueue>[1]);
  localQueues.set(name, q);
  return asQueue<T>(q);
}
export const downloads = make<{ jobId: string }>('downloads', { attempts: 3, backoff: { type: 'exponential', delay: config.NODE_ENV === 'test' ? 50 : 5000 } });
export const validation = make<{ batchId: string }>('validation', { attempts: 3, backoff: 2000 });
export const notifications = make<NotifyJob>('notifications', { attempts: 3, backoff: 5000 });
export const maintenance = make<object>('maintenance');

export const queueByName = { downloads, validation, notifications, maintenance } as unknown as Record<QueueName, Queue>;
export const enqueueDownload = (jobId: string, priority: number) => downloads.add('download', { jobId }, { jobId, priority });
export const closeQueues = () => Promise.all(Object.values(queueByName).map((q) => q.close()));
