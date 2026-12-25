import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Admin, AdminRole, User } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';
import { getSettings } from '../lib/settings.js';

export type UserCtx = User & { sessionId: string };
export type AdminCtx = Admin & { sessionId: string };

export const PERMISSIONS = [
  'dashboard.read', 'users.read', 'users.write', 'subscriptions.read', 'subscriptions.write', 'plans.write',
  'jobs.read', 'jobs.write', 'payments.read', 'payments.refund', 'settings.read', 'settings.write', 'platforms.write',
  'notifications.send', 'support.read', 'support.write', 'audit.read', 'admins.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];
const read: Permission[] = ['dashboard.read', 'users.read', 'subscriptions.read', 'jobs.read', 'payments.read', 'settings.read', 'support.read'];
export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  ADMIN: PERMISSIONS.filter((p) => p !== 'admins.manage'),
  FINANCE: ['dashboard.read', 'users.read', 'subscriptions.read', 'subscriptions.write', 'payments.read', 'payments.refund'],
  SUPPORT: ['dashboard.read', 'users.read', 'users.write', 'subscriptions.read', 'jobs.read', 'jobs.write', 'support.read', 'support.write'],
  VIEWER: read,
};

type Audience = 'user' | 'admin';
export const signAccess = (sub: string, sid: string, aud: Audience) =>
  jwt.sign({ sid }, config.JWT_ACCESS_SECRET, { algorithm: 'HS256', subject: sub, audience: aud, issuer: 'trend-with-us', expiresIn: config.ACCESS_TOKEN_MINUTES * 60 });

function readToken(req: Request, aud: Audience) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw unauthorized();
  try {
    return jwt.verify(h.slice(7), config.JWT_ACCESS_SECRET, { algorithms: ['HS256'], audience: aud, issuer: 'trend-with-us' }) as { sid: string; sub: string };
  } catch { throw unauthorized(); }
}
// The session is read on every request so suspension and sign-out apply immediately.
const live = (s: { revokedAt: Date | null; expiresAt: Date } | null) => !!s && !s.revokedAt && s.expiresAt > new Date();

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const t = readToken(req, 'user');
  const s = await db.session.findUnique({ where: { id: t.sid }, include: { user: true } });
  if (!live(s) || !s!.user || s!.user.id !== t.sub) throw unauthorized();
  if (s!.user.status !== 'ACTIVE') throw forbidden('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact support.');
  const set = await getSettings();
  if (set['maintenance.enabled']) throw new AppError(503, 'MAINTENANCE', set['maintenance.message']);
  res.locals.user = { ...s!.user, sessionId: s!.id };
  next();
}

export const requireAdmin = (perm: Permission) => async (req: Request, res: Response, next: NextFunction) => {
  const t = readToken(req, 'admin');
  const s = await db.session.findUnique({ where: { id: t.sid }, include: { admin: true } });
  if (!live(s) || !s!.admin?.active || s!.admin.id !== t.sub) throw unauthorized();
  if (!ROLE_PERMISSIONS[s!.admin.role].includes(perm)) throw forbidden();
  res.locals.admin = { ...s!.admin, sessionId: s!.id };
  next();
};
