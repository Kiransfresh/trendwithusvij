import { logger } from './logger.js';
export function onShutdown(stop: () => Promise<unknown>) {
  let going = false;
  for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, async () => {
    if (going) return; going = true;
    logger.info({ signal: s }, 'shutting down');
    setTimeout(() => process.exit(1), 25_000).unref();
    await stop().catch((err) => logger.error({ err }, 'shutdown error'));
    process.exit(0);
  });
}
