// Usage: ADMIN_EMAIL=.. ADMIN_NAME=.. ADMIN_PASSWORD=.. node dist/cli/create-admin.js
import { hashPassword } from '../lib/crypto.js';
import { db } from '../lib/db.js';
const { ADMIN_EMAIL: email, ADMIN_NAME: name = 'Owner', ADMIN_PASSWORD: pw } = process.env;
if (!email || !pw || pw.length < 12) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters).');
  process.exit(1);
}
// Used at every start on Hostinger, so it must never add a second administrator.
if (process.env.FIRST_ADMIN_ONLY && (await db.admin.count())) process.exit(0);
const exists = await db.admin.findUnique({ where: { email: email.toLowerCase() } });
if (exists) { console.error('This administrator already exists; nothing was changed.'); process.exit(1); }
await db.admin.create({ data: { email: email.toLowerCase(), name, role: 'SUPER_ADMIN', passwordHash: await hashPassword(pw) } });
await db.$disconnect();
console.log('Super administrator created.');
process.exit(0);
