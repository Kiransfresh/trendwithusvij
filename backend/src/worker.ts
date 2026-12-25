process.env.SERVICE_NAME ??= 'worker';
const { db } = await import('./lib/db.js');
const { redis } = await import('./lib/redis.js');
const { onShutdown } = await import('./lib/shutdown.js');
const { closeQueues } = await import('./queue/queues.js');
const { startWorkers } = await import('./queue/start.js');

if (!redis) throw new Error('The separate worker needs REDIS_URL. Without it the API process does this work.');
const stop = await startWorkers();
onShutdown(async () => { await stop(); await closeQueues(); await db.$disconnect(); redis.disconnect(); });
export {};
