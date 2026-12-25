// Container health check: is the worker on this host still sending heartbeats?
import os from 'node:os';
import { kv } from '../lib/redis.js';
import { HEARTBEATS } from '../queue/start.js';
const all = Object.values(await kv.hgetall(HEARTBEATS)).map((v) => JSON.parse(v) as { id: string; at: number });
process.exit(all.some((b) => b.id.startsWith(`${os.hostname()}:`) && Date.now() - b.at < 45_000) ? 0 : 1);
