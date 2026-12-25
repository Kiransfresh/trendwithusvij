import { Router } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import type { User } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { authIpLimit, loginLimit } from '../http/limits.js';
import { route } from '../http/route.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { AppError, badRequest, conflict, forbidden, unauthorized, unavailable } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { mailConfigured, sendMail } from '../lib/mail.js';
import { key, kv } from '../lib/redis.js';
import { getSettings } from '../lib/settings.js';
import { closeSession, openSession, refreshSession, revoke } from './sessions.js';

export const authRouter = Router();
const tag = 'Authentication';
export const email = z.string().trim().toLowerCase().max(191).pipe(z.email());
export const password = z.string().min(10, 'Use at least 10 characters.').max(200);
const name = z.string().trim().min(1).max(120);
const google = new OAuth2Client();
export const presentUser = (u: User) => ({ id: u.id, email: u.email, name: u.name, hasPassword: !!u.passwordHash, googleLinked: !!u.googleSub, createdAt: u.createdAt });

async function assertOpen() {
  if (!(await getSettings())['registration.enabled']) throw forbidden('REGISTRATION_CLOSED', 'New registrations are closed at the moment.');
}
const assertActive = (u: User) => { if (u.status !== 'ACTIVE') throw forbidden('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact support.'); };

route(authRouter, { method: 'post', path: '/register', summary: 'Create an account', tag, auth: 'public', status: 201, before: [authIpLimit], body: z.object({ email, password, name }) },
  async ({ body, req, res }) => {
    await assertOpen();
    const passwordHash = await hashPassword(body.password);
    const u = await db.user.create({ data: { email: body.email, name: body.name, passwordHash } }).catch((e) => {
      if (e?.code === 'P2002') throw conflict('EMAIL_IN_USE', 'An account with this email already exists.');
      throw e;
    });
    return { user: presentUser(u), ...(await openSession(req, res, 'user', u.id)) };
  });

route(authRouter, { method: 'post', path: '/login', summary: 'Sign in with email and password', tag, auth: 'public', before: [authIpLimit, loginLimit], body: z.object({ email, password: z.string().max(200) }) },
  async ({ body, req, res }) => {
    const u = await db.user.findUnique({ where: { email: body.email } });
    if (!(await verifyPassword(body.password, u?.passwordHash)) || !u) throw new AppError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.');
    assertActive(u);
    return { user: presentUser(u), ...(await openSession(req, res, 'user', u.id)) };
  });

route(authRouter, { method: 'post', path: '/google', summary: 'Sign in with a Google ID token', tag, auth: 'public', before: [authIpLimit], body: z.object({ idToken: z.string().max(5000) }) },
  async ({ body, req, res }) => {
    if (!config.GOOGLE_CLIENT_IDS.length) throw unavailable('GOOGLE_DISABLED', 'Google sign-in is not available yet.');
    const p = await google.verifyIdToken({ idToken: body.idToken, audience: config.GOOGLE_CLIENT_IDS }).then((t) => t.getPayload()).catch(() => undefined);
    if (!p?.email || !p.email_verified) throw unauthorized('Google sign-in failed. Please try again.');
    const mail = p.email.toLowerCase();
    let u = await db.user.findUnique({ where: { googleSub: p.sub } });
    if (!u) {
      const same = await db.user.findUnique({ where: { email: mail } });
      if (same) {
        assertActive(same);
        // Email was never proven at registration. Whoever set that password may not own it, so it is dropped.
        await revoke({ userId: same.id }, 'GOOGLE_LINKED');
        u = await db.user.update({ where: { id: same.id }, data: { googleSub: p.sub, passwordHash: null } });
      } else {
        await assertOpen();
        u = await db.user.create({ data: { email: mail, name: (p.name ?? mail.split('@')[0]!).slice(0, 120), googleSub: p.sub } });
      }
    }
    assertActive(u);
    return { user: presentUser(u), ...(await openSession(req, res, 'user', u.id)) };
  });

route(authRouter, { method: 'post', path: '/refresh', summary: 'Rotate the refresh token (cookie on web, body on mobile)', tag, auth: 'public', body: z.object({ refreshToken: z.string().max(200).optional() }) },
  ({ req, res }) => refreshSession(req, res, 'user'));
route(authRouter, { method: 'post', path: '/logout', summary: 'Sign out this device', tag, auth: 'user' }, ({ user, res }) => closeSession(res, 'user', user.sessionId));

const resetKey = (t: string) => key('reset', sha256(t));
route(authRouter, { method: 'post', path: '/forgot-password', summary: 'Email a password reset link', tag, auth: 'public', before: [authIpLimit], body: z.object({ email }) },
  async ({ body }) => {
    if (!mailConfigured) throw unavailable('EMAIL_DISABLED', 'Password reset by email is not available yet. Please contact support.');
    const u = await db.user.findUnique({ where: { email: body.email } });
    if (u?.status === 'ACTIVE') {
      const t = randomToken();
      await kv.setex(resetKey(t), 1800, u.id);
      // Not awaited: response time must not reveal whether the account exists.
      sendMail(u.email, 'Reset your TREND WITH US password', `Open this link within 30 minutes to choose a new password:\n\n${config.PUBLIC_URL}/reset-password#${t}\n\nIf you did not ask for this, you can ignore this email.`)
        .catch((err) => logger.error({ err }, 'reset email failed'));
    }
    return { message: 'If that account exists, a reset link is on its way.' };
  });
route(authRouter, { method: 'post', path: '/reset-password', summary: 'Set a new password with a reset token', tag, auth: 'public', before: [authIpLimit], body: z.object({ token: z.string().max(200), password }) },
  async ({ body }) => {
    const id = await kv.getdel(resetKey(body.token));
    if (!id) throw badRequest('INVALID_TOKEN', 'This reset link has expired. Please request a new one.');
    await db.user.update({ where: { id }, data: { passwordHash: await hashPassword(body.password) } });
    await revoke({ userId: id }, 'PASSWORD_RESET');
    return { message: 'Your password has been changed. Please sign in.' };
  });
