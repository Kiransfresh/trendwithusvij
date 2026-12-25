import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import { MulterError } from 'multer';
import { pinoHttp } from 'pino-http';
import { config } from './config.js';
import { globalLimit } from './http/limits.js';
import { mountOpenApi } from './http/openapi.js';
import { mountWeb } from './http/web.js';
import { db } from './lib/db.js';
import { AppError } from './lib/errors.js';
import { logger } from './lib/logger.js';
import { kv } from './lib/redis.js';
import { storage } from './lib/storage.js';
import { adminRouter } from './modules/admin.routes.js';
import { authRouter } from './modules/auth.routes.js';
import { mediaRouter } from './modules/media.routes.js';
import { userRouter } from './modules/user.routes.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');
  app.set('etag', false);
  // Signed file links are secrets until they expire, so they stay out of the logs.
  app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => !!r.url?.includes('/health/') }, serializers: { req: (r) => ({ id: r.id, method: r.method, url: String(r.url).replace(/(\/files\/raw\/).*/, '$1[redacted]').split('?')[0] }) } }));
  // This policy is for the API. Pages get their own from Nginx or http/web.ts.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: config.CORS_ORIGINS.length ? config.CORS_ORIGINS : false, credentials: true }));

  const v1 = express.Router();
  // Answers hold private account data, so browsers and proxies must not keep them. File downloads set their own rule.
  v1.use((_q, r, next) => { r.set('cache-control', 'no-store'); next(); });
  v1.get('/health/live', (_q, r) => { r.json({ status: 'ok' }); });
  v1.get('/health/ready', async (_q, r) => {
    const t = async (f: () => Promise<unknown>) => { try { await Promise.race([f(), new Promise((_o, no) => setTimeout(() => no(new Error('timeout')), 3000))]); return 'ok'; } catch { return 'down'; } };
    const [database, cache, files] = await Promise.all([t(() => db.$queryRaw`SELECT 1`), t(() => kv.ping()), t(() => storage.check())]);
    const ok = [database, cache, files].every((x) => x === 'ok');
    r.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', database, redis: cache, storage: files });
  });
  v1.use(['/webhooks/razorpay', '/payments/webhook'], express.raw({ type: () => true, limit: '1mb' }));
  v1.use('/webhooks/meta', express.urlencoded({ extended: false, limit: '100kb' }));
  v1.use(globalLimit, express.json({ limit: '5mb' }), cookieParser());
  v1.use('/auth', authRouter);
  v1.use('/admin', adminRouter);
  v1.use(userRouter);
  v1.use(mediaRouter);
  mountOpenApi(v1);
  app.use('/api/v1', v1);
  app.use('/api', (_q, r) => { r.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }); });
  if (config.WEB_ROOT) mountWeb(app, config.WEB_ROOT);
  app.use((_q, r) => { r.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }); });

  const onError: ErrorRequestHandler = (e, req, res, _next) => {
    if (e instanceof MulterError) e = new AppError(400, 'UPLOAD_REJECTED', e.code === 'LIMIT_FILE_SIZE' ? 'This file is too large.' : 'The upload was not accepted.');
    else if (e?.type === 'entity.parse.failed' || e instanceof SyntaxError) e = new AppError(400, 'INVALID_JSON', 'The request is not valid JSON.');
    else if (e?.type === 'entity.too.large') e = new AppError(413, 'TOO_LARGE', 'The request is too large.');
    if (!(e instanceof AppError)) { req.log?.error({ err: e }, 'request failed'); e = new AppError(500, 'INTERNAL', 'Something went wrong. Please try again.'); }
    if (res.headersSent) return void res.destroy();
    res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } });
  };
  app.use(onError);
  return app;
}
