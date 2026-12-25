import { Redis } from 'ioredis';
import { config } from '../config.js';
import { db } from './db.js';

/** Undefined on hosts without Redis; see `kv` below and queue/local.ts for what takes over there. */
// family 0 accepts IPv4 and IPv6; private networks of some hosts, such as Railway, use IPv6.
export const redis = config.REDIS_URL ? new Redis(config.REDIS_URL, { maxRetriesPerRequest: null, family: 0 }) : undefined;
export const key = (...parts: string[]) => [config.QUEUE_PREFIX, ...parts].join(':');

interface Kv {
  ping(): Promise<unknown>;
  setex(key: string, seconds: number, value: string): Promise<unknown>;
  getdel(key: string): Promise<string | null>;
  hset(hash: string, field: string, value: string): Promise<unknown>;
  hgetall(hash: string): Promise<Record<string, string>>;
  hdel(hash: string, ...fields: string[]): Promise<unknown>;
}
const put = (id: string, value: string, expiresAt: Date | null) => db.kvEntry.upsert({ where: { id }, create: { id, value, expiresAt }, update: { value, expiresAt } });
/** The few short-lived values the app keeps, stored in MySQL. */
const mysqlKv: Kv = {
  ping: () => db.$queryRaw`SELECT 1`,
  setex: (k, seconds, v) => put(k, v, new Date(Date.now() + seconds * 1000)),
  async getdel(k) {
    const row = await db.kvEntry.findUnique({ where: { id: k } });
    // Only the caller whose delete succeeds may use the value, so a code works once.
    if (!row || !(await db.kvEntry.deleteMany({ where: { id: k } })).count) return null;
    return row.expiresAt && row.expiresAt < new Date() ? null : row.value;
  },
  hset: (h, f, v) => put(`${h}|${f}`, v, null),
  async hgetall(h) {
    const rows = await db.kvEntry.findMany({ where: { id: { startsWith: `${h}|` } } });
    return Object.fromEntries(rows.map((r) => [r.id.slice(h.length + 1), r.value]));
  },
  hdel: (h, ...f) => db.kvEntry.deleteMany({ where: { id: { in: f.map((x) => `${h}|${x}`) } } }),
};
export const kv: Kv = redis ?? mysqlKv;
