import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { key, redis } from '../lib/redis.js';

const make = (name: string, limit: number, windowMs: number, keyGenerator?: Options['keyGenerator'], extra: Partial<Options> = {}) =>
  rateLimit({
    windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, keyGenerator, ...extra,
    // Without Redis there is one process, so counting in memory is exact.
    store: redis && new RedisStore({ prefix: key('rl', name, ''), sendCommand: (c: string, ...a: string[]) => redis!.call(c, ...a) as never }),
    handler: (_q, res) => { res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait and try again.' } }); },
  });

const byAccount: Options['keyGenerator'] = (req) => `${ipKeyGenerator(req.ip ?? '')}|${String(req.body?.email ?? '').toLowerCase().slice(0, 191)}`;
export const globalLimit = make('all', 600, 60_000);
/** Per address and email, counting failures only. */
export const loginLimit = make('login', 8, 15 * 60_000, byAccount, { skipSuccessfulRequests: true });
/** Per address, so guesses spread over many emails are also slowed. */
export const authIpLimit = make('auth-ip', 60, 15 * 60_000);
export const mediaLimit = make('media', 60, 60_000, (req) => ipKeyGenerator(req.ip ?? ''));
