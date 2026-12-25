// Prisma looks for @prisma/client beside the schema. The schema lives in database/, which has no
// node_modules, so it is generated from a copy at the same depth (the output path still resolves).
import { execFileSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const copy = join(root, '.prisma-schema');
cpSync(join(root, '../database/prisma/schema.prisma'), join(copy, 'schema.prisma'));
try {
  execFileSync(process.execPath, [createRequire(import.meta.url).resolve('prisma/build/index.js'), 'generate', '--schema', join(copy, 'schema.prisma')], { cwd: root, stdio: 'inherit' });
} finally { rmSync(copy, { recursive: true, force: true }); }
