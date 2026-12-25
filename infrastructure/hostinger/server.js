// Start file on Hostinger's Node.js hosting: one process, MySQL only, no Redis or Docker.
// Needs DB_NAME, DB_USER and DB_PASSWORD. ADMIN_EMAIL and ADMIN_PASSWORD create the first administrator.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const fill = (name, value) => { if (!env[name]) env[name] = value; };
const stop = (why) => { console.error(`${why} The app was not started.`); process.exit(1); };

// Kept outside the app folder, which every new upload replaces.
const data = env.DATA_DIR || path.join(os.homedir(), 'trendwithus-data');
mkdirSync(path.join(data, 'files'), { recursive: true, mode: 0o700 });

if (!env.DATABASE_URL) {
  const missing = ['DB_NAME', 'DB_USER', 'DB_PASSWORD'].filter((n) => !env[n]);
  if (missing.length) stop(`Set these environment variables first: ${missing.join(', ')}.`);
  const e = encodeURIComponent;
  env.DATABASE_URL = `mysql://${e(env.DB_USER)}:${e(env.DB_PASSWORD)}@${env.DB_HOST || '127.0.0.1'}:${env.DB_PORT || 3306}/${e(env.DB_NAME)}?connection_limit=10`;
}
// Made once on this server and never shown. Losing the file signs everyone out and disconnects linked accounts.
const keys = path.join(data, 'keys.json');
if (!env.JWT_ACCESS_SECRET || !env.TOKEN_ENCRYPTION_KEY) {
  if (!existsSync(keys)) {
    try { writeFileSync(keys, JSON.stringify({ JWT_ACCESS_SECRET: randomBytes(48).toString('hex'), TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex') }), { mode: 0o600, flag: 'wx' }); }
    catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  for (const [k, v] of Object.entries(JSON.parse(readFileSync(keys, 'utf8')))) fill(k, v);
}
fill('NODE_ENV', 'production');
fill('PUBLIC_URL', 'https://trendwithus.kvkmsolutions.com');
fill('WEB_ROOT', path.join(root, 'web'));
fill('LOCAL_STORAGE_DIR', path.join(data, 'files'));

const run = (label, extra, ...args) => {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...env, ...extra } });
  if (r.status !== 0) stop(`${label} failed.`);
};
const prisma = path.join(root, 'node_modules/prisma/build/index.js');
// Hostinger's publish step can drop the execute permission from Prisma's own programs.
const engines = path.join(root, 'node_modules/@prisma/engines');
for (const f of existsSync(engines) ? readdirSync(engines) : []) {
  if (!f.startsWith('schema-engine-')) continue;
  try { chmodSync(path.join(engines, f), 0o755); } catch (err) { console.error(`Could not make ${f} runnable: ${err.message}`); }
}
const schema = ['--schema', path.join(root, 'prisma/schema.prisma')];
if (!existsSync(path.join(root, 'generated/prisma/index.js'))) run('Preparing the database client', {}, prisma, 'generate', ...schema);
// These only add what is missing: tables, plans, platform rules and the first administrator.
run('Database update', {}, prisma, 'migrate', 'deploy', ...schema);
run('Setup', {}, path.join(root, 'dist/cli/seed.js'));
if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) run('Creating the administrator', { FIRST_ADMIN_ONLY: '1' }, path.join(root, 'dist/cli/create-admin.js'));
for (const n of ['ADMIN_PASSWORD', 'DB_PASSWORD']) delete env[n];
// Hostinger loads this file with require(), which refuses a top-level await.
import('./dist/server.js').catch((err) => { console.error(err); process.exit(1); });
