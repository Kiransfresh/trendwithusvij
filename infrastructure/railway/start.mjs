// Start file on Railway. SERVICE_ROLE=worker runs the download worker; anything else runs the API and the pages.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
const env = process.env, worker = env.SERVICE_ROLE === 'worker';
const stop = (why) => { console.error(`${why} The service was not started.`); process.exit(1); };
const missing = ['DATABASE_URL', ...(worker ? ['REDIS_URL'] : [])].filter((n) => !env[n]);
if (missing.length) stop(`Set these variables first: ${missing.join(', ')}.`);
if (!env.PUBLIC_URL && !env.FRONTEND_URL && env.RAILWAY_PUBLIC_DOMAIN) env.PUBLIC_URL = `https://${env.RAILWAY_PUBLIC_DOMAIN}`;
if (!env.S3_BUCKET && !env.STORAGE_BUCKET) {
  // A container's own disk is erased at every update, and two services cannot share one.
  if (worker || !env.RAILWAY_VOLUME_MOUNT_PATH) stop('Files need a place to stay: set STORAGE_BUCKET and the other STORAGE_ values.');
  env.LOCAL_STORAGE_DIR ||= env.RAILWAY_VOLUME_MOUNT_PATH;
}
// Unless they are set as variables, the API makes both keys once and keeps them in the private storage, apart from the
// database. The worker waits for them. Losing them signs everyone out and disconnects linked accounts.
const names = ['JWT_ACCESS_SECRET', 'TOKEN_ENCRYPTION_KEY'], unset = names.filter((n) => !env[n]);
if (unset.length === 1) stop(`Set both ${names.join(' and ')}, or neither.`);
if (unset.length) {
  const store = await keyStore();
  let text = await store.read();
  for (let i = 0; !text && worker && i < 60; i++) { await sleep(5000); text = await store.read(); }
  if (!text && worker) stop('The API has not made the keys yet.');
  if (!text) { await store.write(JSON.stringify(Object.fromEntries(names.map((n) => [n, randomBytes(32).toString('hex')])))); text = await store.read(); }
  const keys = JSON.parse(text);
  for (const n of names) env[n] = keys[n];
}
if (!worker) {
  const run = (label, args, extra = {}) => { if (spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...env, ...extra } }).status !== 0) stop(`${label} failed.`); };
  // These only add what is missing: tables, plans, platform rules and the first administrator.
  run('Database update', ['node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', '../database/prisma/schema.prisma']);
  run('Setup', ['dist/cli/seed.js']);
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) run('Creating the administrator', ['dist/cli/create-admin.js'], { FIRST_ADMIN_ONLY: '1' });
}
delete env.ADMIN_PASSWORD;
startMediaWorker();
await import(worker ? './dist/worker.js' : './dist/server.js');

/** Runs the yt-dlp process next to this one, reachable only from inside the container, and starts it again if it ends. */
function startMediaWorker() {
  const python = '/opt/media/bin/python3';
  if (env.MEDIA_WORKER_URL || env.MEDIA_WORKER === 'off' || !existsSync(python)) return;
  const port = env.MEDIA_WORKER_PORT || '4320';
  env.MEDIA_WORKER_URL = `http://127.0.0.1:${port}`; env.MEDIA_WORKER_SECRET = randomBytes(32).toString('hex');
  // It gets no database, storage or payment values.
  const own = { PATH: env.PATH, LANG: 'C.UTF-8', MEDIA_WORKER_PORT: port, MEDIA_WORKER_SECRET: env.MEDIA_WORKER_SECRET, MEDIA_WORKER_CONCURRENCY: env.MEDIA_WORKER_CONCURRENCY || '2' };
  let child, ending = false;
  const start = () => {
    child = spawn(python, ['-B', '/app/media-worker/worker.py'], { stdio: 'inherit', env: own });
    child.on('error', (e) => console.error(JSON.stringify({ level: 'error', service: 'media-worker', msg: 'could not start', reason: e.message })));
    child.on('close', (code) => { if (!ending) { console.error(JSON.stringify({ level: 'error', service: 'media-worker', msg: 'ended, starting again', code })); setTimeout(start, 5000).unref(); } });
  };
  start();
  process.on('exit', () => { ending = true; child?.kill(); });
}

async function keyStore() {
  const bucket = env.S3_BUCKET || env.STORAGE_BUCKET;
  if (!bucket) {
    const file = `${env.LOCAL_STORAGE_DIR}/keys.json`;
    return { read: async () => existsSync(file) ? readFileSync(file, 'utf8') : '', write: async (v) => writeFileSync(file, v, { mode: 0o600, flag: 'wx' }) };
  }
  const { S3Client, GetObjectCommand, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({ region: env.S3_REGION || 'auto', endpoint: env.S3_ENDPOINT || env.STORAGE_ENDPOINT || undefined, forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true', credentials: { accessKeyId: env.S3_ACCESS_KEY_ID || env.STORAGE_ACCESS_KEY, secretAccessKey: env.S3_SECRET_ACCESS_KEY || env.STORAGE_SECRET_KEY } });
  const at = { Bucket: bucket, Key: 'system/keys.json' };
  return {
    // Only "not there" means new keys are needed; any other problem must stop the start.
    read: async () => { try { return await (await s3.send(new GetObjectCommand(at))).Body.transformToString(); } catch (e) { if (e.name === 'NoSuchKey') return ''; throw e; } },
    write: async (v) => { await s3.send(new PutObjectCommand({ ...at, Body: v, ContentType: 'application/json', IfNoneMatch: '*' })).catch((e) => { if (e.$metadata?.httpStatusCode !== 412) throw e; }); },
  };
}
