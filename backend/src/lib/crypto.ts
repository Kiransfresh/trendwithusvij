import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const encKey = Buffer.from(config.TOKEN_ENCRYPTION_KEY, 'hex');
const N = 2 ** 15;
const opts = { N, r: 8, p: 1, maxmem: 128 * N * 8 * 2 };
const derive = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((ok, no) => scrypt(pw, salt, 32, opts, (e, k) => (e ? no(e) : ok(k))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await derive(pw, salt)).toString('base64')}`;
}

const dummy = `scrypt$${randomBytes(16).toString('base64')}$${randomBytes(32).toString('base64')}`;
/** Does the same work when there is no hash, so timing does not reveal which accounts exist. */
export async function verifyPassword(pw: string, stored: string | null | undefined) {
  const [, salt, hash] = (stored ?? dummy).split('$');
  const got = await derive(pw, Buffer.from(salt!, 'base64'));
  return timingSafeEqual(got, Buffer.from(hash!, 'base64')) && !!stored;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
export const hmacHex = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest('hex');
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey, iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
}
export function decrypt(token: string) {
  const raw = Buffer.from(token.slice(3), 'base64');
  const d = createDecipheriv('aes-256-gcm', encKey, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}
