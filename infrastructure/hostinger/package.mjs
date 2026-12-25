// Builds release/hostinger.zip: node infrastructure/hostinger/package.mjs   (after building backend, website and admin)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(repo, 'release/hostinger');
const at = (...p) => path.join(repo, ...p);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(at('backend/dist'), path.join(out, 'dist'), { recursive: true, filter: (f) => !f.endsWith('.map') });
cpSync(at('database/prisma'), path.join(out, 'prisma'), { recursive: true });
cpSync(at('website/dist'), path.join(out, 'web/website'), { recursive: true });
cpSync(at('admin/dist'), path.join(out, 'web/admin'), { recursive: true });
cpSync(at('infrastructure/hostinger/server.js'), path.join(out, 'server.js'));
// Test and build tools stay out of the package.
const lock = JSON.parse(readFileSync(at('backend/package-lock.json'), 'utf8'));
delete lock.packages[''].devDependencies;
for (const [name, entry] of Object.entries(lock.packages)) if (entry.dev) delete lock.packages[name];
writeFileSync(path.join(out, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
const schema = path.join(out, 'prisma/schema.prisma');
writeFileSync(schema, readFileSync(schema, 'utf8').replace('../../backend/generated/prisma', '../generated/prisma').replace('"debian-openssl-3.0.x"', '"debian-openssl-3.0.x", "rhel-openssl-1.1.x", "rhel-openssl-3.0.x"'));
const p = JSON.parse(readFileSync(at('backend/package.json'), 'utf8'));
p.scripts = { postinstall: 'prisma generate --schema prisma/schema.prisma', build: 'prisma generate --schema prisma/schema.prisma', start: 'node server.js' };
p.main = 'server.js';
delete p.devDependencies;
writeFileSync(path.join(out, 'package.json'), JSON.stringify(p, null, 2) + '\n');
rmSync(at('release/hostinger.zip'), { force: true });
// bsdtar, part of Windows and macOS, writes zip files with forward slashes.
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32/tar.exe') : 'bsdtar';
execFileSync(tar, ['-a', '-cf', at('release/hostinger.zip'), '-C', out, '.']);
console.log('release/hostinger.zip is ready.');
