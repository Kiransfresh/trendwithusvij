process.env.SERVICE_NAME ??= 'api';
const { createApp } = await import('./app.js');
const { config } = await import('./config.js');
const { db } = await import('./lib/db.js');
const { logger } = await import('./lib/logger.js');
const { redis } = await import('./lib/redis.js');
const { onShutdown } = await import('./lib/shutdown.js');
const { closeQueues } = await import('./queue/queues.js');

// Without Redis there is no separate worker: this process does its work too.
const stopWorkers = redis ? undefined : await (await import('./queue/start.js')).startWorkers();

const server = createApp().listen(config.PORT, (err) => {
  // Express 5 reports startup failures, such as a port already in use, through this callback.
  if (err) { logger.fatal({ err }, 'api could not start'); process.exit(1); }
  logger.info({ port: config.PORT }, 'api listening');
});
onShutdown(async () => {
  await new Promise((ok) => { server.close(ok); server.closeIdleConnections(); });
  await stopWorkers?.(); await closeQueues(); await db.$disconnect(); redis?.disconnect();
});
export {};
