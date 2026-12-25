import type { CookieOptions, Request, Response } from 'express';
import { signAccess } from '../http/auth.js';
import { config, isProd } from '../config.js';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { unauthorized } from '../lib/errors.js';
import { DAY_MS } from '../lib/time.js';

type Kind = 'user' | 'admin';
const cookieName = (k: Kind) => `twu_${k}_rt`;
const cookie = (k: Kind): CookieOptions => ({
  httpOnly: true, secure: isProd, sameSite: 'strict', path: k === 'user' ? '/api/v1/auth' : '/api/v1/admin/auth',
});
const isMobile = (req: Request) => req.get('x-client') === 'mobile';
const expiry = (k: Kind) => new Date(Date.now() + (k === 'user' ? config.REFRESH_TOKEN_DAYS : 1) * DAY_MS);

/** Browsers get the refresh token only as an httpOnly cookie. The mobile app keeps it in secure storage. */
function reply(req: Request, res: Response, k: Kind, sub: string, sid: string, secret: string, expiresAt: Date) {
  const token = `${sid}.${secret}`;
  const accessToken = signAccess(sub, sid, k);
  const base = { accessToken, expiresIn: config.ACCESS_TOKEN_MINUTES * 60 };
  if (k === 'user' && isMobile(req)) return { ...base, refreshToken: token };
  res.cookie(cookieName(k), token, { ...cookie(k), expires: expiresAt });
  return base;
}

export async function openSession(req: Request, res: Response, k: Kind, id: string) {
  const secret = randomToken();
  const expiresAt = expiry(k);
  const s = await db.session.create({
    data: {
      ...(k === 'user' ? { userId: id } : { adminId: id }), refreshTokenHash: sha256(secret), expiresAt,
      client: isMobile(req) ? 'mobile' : 'web', userAgent: req.get('user-agent')?.slice(0, 255), ip: req.ip,
    },
  });
  return reply(req, res, k, id, s.id, secret, expiresAt);
}

/** A reply can be lost when a page reloads or a phone drops its connection, so the last token works for a moment longer. */
const GRACE_MS = 20_000;
export async function refreshSession(req: Request, res: Response, k: Kind) {
  const token = String((k === 'user' ? req.body?.refreshToken : undefined) ?? req.cookies?.[cookieName(k)] ?? '');
  const [sid = '', secret = ''] = token.split('.');
  const s = sid && secret ? await db.session.findUnique({ where: { id: sid }, include: { user: true, admin: true } }) : null;
  const owner = k === 'user' ? s?.user : s?.admin;
  const usable = k === 'user' ? s?.user?.status === 'ACTIVE' : s?.admin?.active;
  if (!s || !owner || !usable || s.revokedAt || s.expiresAt < new Date()) { res.clearCookie(cookieName(k), cookie(k)); throw unauthorized(); }
  const next = randomToken();
  const expiresAt = expiry(k);
  const old = sha256(secret);
  const data = { refreshTokenHash: sha256(next), previousTokenHash: old, rotatedAt: new Date(), lastUsedAt: new Date(), expiresAt, ip: req.ip };
  let won = safeEqual(old, s.refreshTokenHash) && (await db.session.updateMany({ where: { id: sid, refreshTokenHash: old, revokedAt: null }, data })).count === 1;
  // The unused token this replaces stops working, so only one holder can carry on.
  won ||= (await db.session.updateMany({ where: { id: sid, previousTokenHash: old, rotatedAt: { gt: new Date(Date.now() - GRACE_MS) }, revokedAt: null }, data: { ...data, rotatedAt: undefined } })).count === 1;
  if (!won) {
    // A used token came back: someone else may hold it, so the whole session ends.
    await revoke({ id: sid }, 'TOKEN_REUSE');
    res.clearCookie(cookieName(k), cookie(k));
    throw unauthorized();
  }
  return reply(req, res, k, owner.id, sid, next, expiresAt);
}

export const revoke = (where: { id?: string | { not: string }; userId?: string; adminId?: string }, reason: string) =>
  db.session.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: reason, pushToken: null } });

export async function closeSession(res: Response, k: Kind, sid: string) {
  await revoke({ id: sid }, 'LOGOUT');
  res.clearCookie(cookieName(k), cookie(k));
}
