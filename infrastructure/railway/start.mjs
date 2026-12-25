// Start file on Railway. SERVICE_ROLE=worker runs the download worker; anything else runs the API and the pages.
import { spawnSync } from 'node:child_process';
const env = process.env, worker = env.SERVICE_ROLE === 'worker';
const stop = (why) => { console.error(`${why} The service was not started.`); process.exit(1); };
const missing = ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'TOKEN_ENCRYPTION_KEY', ...(worker ? ['REDIS_URL'] : [])].filter((n) => !env[n]);
if (missing.length) stop(`Set these variables first: ${missing.join(', ')}.`);
if (!env.PUBLIC_URL && !env.FRONTEND_URL && env.RAILWAY_PUBLIC_DOMAIN) env.PUBLIC_URL = `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
if (!env.S3_BUCKET && !env.STORAGE_BUCKET) {
  // A container's own disk is erased at every update, and two services cannot share one.
  if (worker || !env.RAILWAY_VOLUME_MOUNT_PATH) stop('Files need a place to stay: set STORAGE_BUCKET and the other STORAGE_ values.');
  env.LOCAL_STORAGE_DIR ||= env.RAILWAY_VOLUME_MOUNT_PATH;
}
if (!worker) {
  const run = (label, args, extra = {}) => { if (spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...env, ...extra } }).status !== 0) stop(`${label} failed.`); };
  // These only add what is missing: tables, plans, platform rules and the first administrator.
  run('Database update', ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', '../database/prisma/schema.prisma']);
  run('Setup', ['dist/cli/seed.js']);
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) run('Creating the administrator', ['dist/cli/create-admin.js'], { FIRST_ADMIN_ONLY: '1' });
}
delete env.ADMIN_PASSWORD;
await import(worker ? './dist/worker.js' : './dist/server.js');
