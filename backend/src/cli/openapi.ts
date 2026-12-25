// Writes docs/openapi.json. Needs no real configuration, so placeholders fill any gaps.
import { writeFile } from 'node:fs/promises';
const placeholders = { DATABASE_URL: 'mysql://docs@127.0.0.1/docs', JWT_ACCESS_SECRET: 'x'.repeat(32), TOKEN_ENCRYPTION_KEY: '0'.repeat(64), LOG_LEVEL: 'silent' };
for (const [k, v] of Object.entries(placeholders)) process.env[k] ??= v;
process.env.PUBLIC_URL = 'https://trendwithus.kvkmsolutions.com';
await import('../app.js');
const { spec } = await import('../http/openapi.js');
await writeFile(new URL('../../../docs/openapi.json', import.meta.url), JSON.stringify(spec(), null, 2) + '\n');
process.exit(0);
