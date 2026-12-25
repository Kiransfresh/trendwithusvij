import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const list = z.string().default('').transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean));
// Compose passes unset variables through as empty strings.
const optional = z.string().optional().transform((v) => (v ? v : undefined));

// Names used by some hosting guides for the same values.
const env = { ...process.env };
const same = { PUBLIC_URL: 'FRONTEND_URL', S3_ENDPOINT: 'STORAGE_ENDPOINT', S3_BUCKET: 'STORAGE_BUCKET', S3_ACCESS_KEY_ID: 'STORAGE_ACCESS_KEY', S3_SECRET_ACCESS_KEY: 'STORAGE_SECRET_KEY' };
for (const [ours, other] of Object.entries(same)) if (!env[ours] && env[other]) env[ours] = env[other];
if (!env.STORAGE_DRIVER && env.S3_BUCKET) env.STORAGE_DRIVER = 's3';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4310),
    PUBLIC_URL: z.url().default('http://localhost:5175'),
    CORS_ORIGINS: list,
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    LOG_LEVEL: z.string().default('info'),
    DATABASE_URL: z.string().min(1),
    /** Leave unset to run everything in one process with MySQL only. */
    REDIS_URL: optional,
    /** Folder holding website/ and admin/ builds, when Node serves the pages itself. */
    WEB_ROOT: optional,
    QUEUE_PREFIX: z.string().default('twu'),
    JWT_ACCESS_SECRET: z.string().min(32),
    TOKEN_ENCRYPTION_KEY: z.string().regex(/^[0-9a-f]{64}$/i, 'must be 32 bytes as hex'),
    ACCESS_TOKEN_MINUTES: z.coerce.number().default(15),
    REFRESH_TOKEN_DAYS: z.coerce.number().default(30),
    GOOGLE_CLIENT_IDS: list,
    RAZORPAY_KEY_ID: optional,
    RAZORPAY_KEY_SECRET: optional,
    RAZORPAY_WEBHOOK_SECRET: optional,
    RAZORPAY_API_URL: z.url().default('https://api.razorpay.com'),
    /** A damaged key only turns push off; it must not stop the site. The administration shows that push is not set up. */
    FCM_SERVICE_ACCOUNT_JSON: optional.transform((v) => {
      if (!v) return undefined;
      try { const k = JSON.parse(v); if (k.project_id && k.client_email && k.private_key) return v; } catch { /* reported below */ }
      console.error('FCM_SERVICE_ACCOUNT_JSON is not a complete service-account key. Push notifications are off.');
      return undefined;
    }),
    /** The yt-dlp process that finds files behind pages of services that permit downloads. Without it those pages are refused. */
    MEDIA_WORKER_URL: optional,
    MEDIA_WORKER_SECRET: optional,
    YOUTUBE_API_KEY: optional,
    META_APP_ID: optional,
    META_APP_SECRET: optional,
    META_LOGIN_CONFIG_ID: optional,
    META_GRAPH_URL: z.url().default('https://graph.facebook.com'),
    SMTP_URL: optional,
    MAIL_FROM: z.string().default('TREND WITH US <no-reply@localhost>'),
    STORAGE_DRIVER: z.enum(['s3', 'local']).default('local'),
    LOCAL_STORAGE_DIR: z.string().default('./storage-data'),
    S3_ENDPOINT: optional,
    S3_REGION: z.string().default('ap-south-1'),
    S3_BUCKET: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_FORCE_PATH_STYLE: bool.default(false),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(4),
    /** Test-only escape hatch for the SSRF guard: exact host:port values. */
    SSRF_TEST_ALLOW: list,
  })
  .superRefine((c, ctx) => {
    if (c.NODE_ENV === 'production') {
      if (c.SSRF_TEST_ALLOW.length) ctx.addIssue({ code: 'custom', message: 'SSRF_TEST_ALLOW is forbidden in production' });
      if (!c.PUBLIC_URL.startsWith('https://')) ctx.addIssue({ code: 'custom', message: 'PUBLIC_URL must be https in production' });
    }
    if (c.STORAGE_DRIVER === 's3' && !c.S3_BUCKET) ctx.addIssue({ code: 'custom', message: 'S3_BUCKET is required for s3 storage' });
    if (!!c.MEDIA_WORKER_URL !== !!c.MEDIA_WORKER_SECRET || (c.MEDIA_WORKER_SECRET ?? 'x'.repeat(32)).length < 32) ctx.addIssue({ code: 'custom', message: 'Set both MEDIA_WORKER_URL and MEDIA_WORKER_SECRET (32 characters or more), or neither' });
    const rzp = [c.RAZORPAY_KEY_ID, c.RAZORPAY_KEY_SECRET, c.RAZORPAY_WEBHOOK_SECRET].filter(Boolean).length;
    if (!!c.META_APP_ID !== !!c.META_APP_SECRET) ctx.addIssue({ code: 'custom', message: 'Set both META_APP_ID and META_APP_SECRET, or neither' });
    if (rzp !== 0 && rzp !== 3) ctx.addIssue({ code: 'custom', message: 'Set all three RAZORPAY_ values, or none' });
  });

const parsed = schema.safeParse(env);
if (!parsed.success) {
  // Names and reasons only; never the values.
  const why = parsed.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`).join('; ');
  throw new Error(`Invalid configuration - ${why}`);
}
export const config = parsed.data;
export const isProd = config.NODE_ENV === 'production';
