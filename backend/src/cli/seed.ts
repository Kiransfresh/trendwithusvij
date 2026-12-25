import { db } from '../lib/db.js';
import { seed } from './seed-data.js';
await seed();
await db.$disconnect();
console.log('Plans and platform rules are in place.');
process.exit(0);
