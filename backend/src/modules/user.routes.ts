import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { mediaLimit } from '../http/limits.js';
import { idParams, pageQuery, paging, route } from '../http/route.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getSettings, SETTINGS, type SettingKey } from '../lib/settings.js';
import { storage } from '../lib/storage.js';
import { mailConfigured } from '../lib/mail.js';
import { password, presentUser } from './auth.routes.js';
import { createOrder, handleWebhook, quote, verifyCheckout, webhookValid } from './payments.js';
import { currentPlan, usageSummary } from './quota.js';
import { jobParts, presentJob } from './media.routes.js';
import { DAY_MS, istDate } from '../lib/time.js';
import { revoke } from './sessions.js';
import type { Plan } from '../../generated/prisma/index.js';

export const userRouter = Router();
export const presentPlan = ({ createdAt: _c, updatedAt: _u, queuePriority, ...p }: Plan) => ({ ...p, priorityProcessing: queuePriority < 10 });

route(userRouter, { method: 'get', path: '/config', summary: 'Public settings, plans and enabled features', tag: 'Public', auth: 'public' }, async () => {
  const s = await getSettings();
  const pub = Object.fromEntries(Object.entries(s).filter(([k]) => SETTINGS[k as SettingKey].isPublic));
  return {
    settings: pub,
    plans: (await db.plan.findMany({ where: { active: true }, orderBy: { tier: 'asc' } })).map(presentPlan),
    platforms: await db.platform.findMany({ where: { enabled: true }, select: { code: true, name: true, mode: true, notes: true }, orderBy: { name: 'asc' } }),
    features: { google: config.GOOGLE_CLIENT_IDS.length > 0, googleClientId: config.GOOGLE_CLIENT_IDS[0] ?? null, payments: !!config.RAZORPAY_KEY_ID, meta: !!config.META_APP_ID, passwordReset: mailConfigured },
  };
});

route(userRouter, { method: 'get', path: '/plans', summary: 'Plans on sale and the Free plan', tag: 'Public', auth: 'public' }, async () => ({ items: (await db.plan.findMany({ where: { active: true }, orderBy: { tier: 'asc' } })).map(presentPlan) }));

const tag = 'Account';
route(userRouter, { method: 'get', path: '/me', alias: ['/user/profile'], summary: 'Profile, plan, usage and any advertisement', tag, auth: 'user' }, async ({ user }) => {
  const [usage, s, unread] = await Promise.all([usageSummary(user.id), getSettings(), db.notification.count({ where: { userId: user.id, readAt: null } })]);
  const ad = usage.plan.showAds && s['ads.enabled'] && s['ads.title']
    ? { title: s['ads.title'], body: s['ads.body'], linkUrl: s['ads.linkUrl'], imageUrl: s['ads.imageUrl'] } : null;
  return { user: presentUser(user), usage: { ...usage, plan: presentPlan(usage.plan) }, unreadNotifications: unread, ad };
});
route(userRouter, { method: 'get', path: '/usage', summary: 'Allowances, totals, the last seven days and recent downloads', tag, auth: 'user' }, async ({ user }) => {
  const userId = user.id, from = istDate(new Date(Date.now() - 6 * DAY_MS));
  const [usage, jobs, batches, days, recent] = await Promise.all([
    usageSummary(userId), db.downloadJob.groupBy({ by: ['status'], where: { userId }, _count: true }),
    db.downloadBatch.count({ where: { userId, status: { in: ['VALIDATING', 'QUEUED'] } } }),
    db.usageLog.groupBy({ by: ['usageDate'], where: { userId, usageDate: { gte: from } }, _count: true }),
    db.downloadJob.findMany({ where: { userId, hiddenAt: null }, include: jobParts, orderBy: { createdAt: 'desc' }, take: 5 }),
  ]);
  const n = (...s: string[]) => jobs.reduce((t, j) => t + (s.includes(j.status) ? j._count : 0), 0);
  const byDay = new Map(days.map((d) => [d.usageDate, d._count]));
  return {
    ...usage, plan: presentPlan(usage.plan),
    totals: { all: n('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED'), completed: n('COMPLETED'), failed: n('FAILED'), cancelled: n('CANCELLED'), active: n('QUEUED', 'PROCESSING') },
    activeBatches: batches, recent: recent.map(presentJob),
    days: Array.from({ length: 7 }, (_, i) => { const date = istDate(new Date(Date.now() - (6 - i) * DAY_MS)); return { date, completed: byDay.get(date) ?? 0 }; }),
  };
});
route(userRouter, { method: 'patch', path: '/me', alias: ['/user/profile'], summary: 'Update the profile', tag, auth: 'user', body: z.object({ name: z.string().trim().min(1).max(120) }) },
  async ({ user, body }) => presentUser(await db.user.update({ where: { id: user.id }, data: body })));
const confirmPassword = async (user: { passwordHash: string | null }, given?: string) => {
  if (user.passwordHash && !(await verifyPassword(given ?? '', user.passwordHash))) throw badRequest('WRONG_PASSWORD', 'Your current password is incorrect.');
};
route(userRouter, { method: 'post', path: '/me/password', summary: 'Change the password and sign out other devices', tag, auth: 'user', body: z.object({ currentPassword: z.string().max(200).optional(), newPassword: password }) },
  async ({ user, body }) => {
    await confirmPassword(user, body.currentPassword);
    await db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(body.newPassword) } });
    await revoke({ userId: user.id, id: { not: user.sessionId } }, 'PASSWORD_CHANGED');
  });
route(userRouter, { method: 'get', path: '/me/sessions', summary: 'Signed-in devices', tag, auth: 'user' }, async ({ user }) => ({
  items: (await db.session.findMany({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastUsedAt: 'desc' }, select: { id: true, client: true, userAgent: true, lastUsedAt: true, createdAt: true } }))
    .map((s) => ({ ...s, current: s.id === user.sessionId })),
}));
route(userRouter, { method: 'delete', path: '/me/sessions/:id', summary: 'Sign out one device', tag, auth: 'user', params: idParams }, async ({ user, params }) => {
  if (!(await revoke({ id: params.id, userId: user.id }, 'USER_REVOKED')).count) throw notFound('Device');
});
route(userRouter, { method: 'put', path: '/me/push-token', summary: 'Register this device for push notifications', tag, auth: 'user', body: z.object({ token: z.string().min(10).max(512).nullable() }) },
  async ({ user, body }) => { await db.session.update({ where: { id: user.sessionId }, data: { pushToken: body.token } }); });
route(userRouter, { method: 'get', path: '/me/export', summary: 'Download a copy of personal data', tag: 'Privacy', auth: 'user' }, async ({ user, res }) => {
  const where = { userId: user.id };
  const [media, jobs, subscriptions, payments, usage, notifications, tickets] = await Promise.all([
    db.mediaItem.findMany({ where, select: { sourceUrl: true, title: true, status: true, rightsBasis: true, createdAt: true } }),
    db.downloadJob.findMany({ where, select: { status: true, kind: true, planCode: true, createdAt: true, finishedAt: true } }),
    db.subscription.findMany({ where, select: { status: true, startsAt: true, expiresAt: true, plan: { select: { code: true } } } }),
    db.payment.findMany({ where, select: { amountPaise: true, currency: true, status: true, days: true, razorpayPaymentId: true, paidAt: true } }),
    db.usageLog.findMany({ where, select: { kind: true, planCode: true, usageDate: true } }),
    db.notification.findMany({ where, select: { title: true, body: true, createdAt: true } }),
    db.supportTicket.findMany({ where, select: { subject: true, message: true, reply: true, createdAt: true } }),
  ]);
  res.attachment('trend-with-us-data.json');
  return { exportedAt: new Date(), profile: presentUser(user), media, jobs, subscriptions, payments, usage, notifications, tickets };
});
route(userRouter, { method: 'delete', path: '/me', summary: 'Delete the account, its files and its personal data', tag: 'Privacy', auth: 'user', body: z.object({ confirm: z.literal('DELETE'), password: z.string().max(200).optional() }) },
  async ({ user, body }) => {
    await confirmPassword(user, body.password);
    const userId = user.id;
    const files = await db.downloadFile.findMany({ where: { userId }, select: { storageKey: true } });
    await db.downloadJob.updateMany({ where: { userId, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED' } });
    for (const f of files) await storage.remove(f.storageKey);
    // Payment rows stay for accounting, linked only to an anonymous record.
    await db.$transaction([
      db.downloadFile.deleteMany({ where: { userId } }), db.downloadJob.deleteMany({ where: { userId } }),
      db.mediaItem.deleteMany({ where: { userId } }), db.downloadBatch.deleteMany({ where: { userId } }),
      db.connectedAccount.deleteMany({ where: { userId } }), db.notification.deleteMany({ where: { userId } }),
      db.supportTicket.deleteMany({ where: { userId } }), db.usageLog.deleteMany({ where: { userId } }), db.session.deleteMany({ where: { userId } }),
      db.user.update({ where: { id: userId }, data: { email: `deleted-${userId}@deleted.invalid`, name: 'Deleted user', passwordHash: null, googleSub: null, status: 'DELETED', deletedAt: new Date() } }),
    ]);
  });

const subs = 'Subscriptions';
route(userRouter, { method: 'get', path: '/subscriptions', summary: 'Current and scheduled subscriptions', tag: subs, auth: 'user' }, async ({ user }) => ({
  items: (await db.subscription.findMany({ where: { userId: user.id }, include: { plan: true }, orderBy: { startsAt: 'desc' }, take: 50 }))
    .map((s) => ({ id: s.id, planCode: s.plan.code, planName: s.plan.name, startsAt: s.startsAt, expiresAt: s.expiresAt, cancelledAt: s.cancelledAt,
      status: s.status !== 'ACTIVE' ? s.status : s.expiresAt <= new Date() ? 'EXPIRED' : s.startsAt > new Date() ? 'SCHEDULED' : 'ACTIVE' })),
}));
route(userRouter, { method: 'get', path: '/subscription/current', summary: 'The plan in force now', tag: subs, auth: 'user' }, async ({ user }) => { const { plan, expiresAt } = await currentPlan(db, user.id); return { plan: presentPlan(plan), expiresAt, renewsAutomatically: false }; });
route(userRouter, { method: 'post', path: '/subscriptions/:id/cancel', summary: 'Cancel: paid time runs to its end, with no renewal reminders', tag: subs, auth: 'user', params: idParams }, async ({ user, params }) => {
  const r = await db.subscription.updateMany({ where: { id: params.id, userId: user.id, status: 'ACTIVE', expiresAt: { gt: new Date() }, cancelledAt: null }, data: { cancelledAt: new Date() } });
  if (!r.count) throw notFound('Active subscription');
});
const purchase = z.object({ planCode: z.string().max(40), days: z.number().int().min(1).max(365), couponCode: z.string().trim().max(30).optional() });
route(userRouter, { method: 'post', path: '/payments/quote', summary: 'Price of an order, with a coupon if one is given', tag: subs, auth: 'user', before: [mediaLimit], body: purchase }, async ({ user, body }) => { const q = await quote(user.id, body.planCode, body.days, body.couponCode); return { amountPaise: q.amountPaise, discountPaise: q.discountPaise, percentOff: q.coupon?.percentOff ?? 0 }; });
route(userRouter, { method: 'post', path: '/payments/orders', alias: ['/payments/create-order'], summary: 'Create a Razorpay order; buying the same plan again renews it', tag: subs, auth: 'user', status: 201, body: purchase },
  ({ user, body }) => createOrder(user.id, body.planCode, body.days, body.couponCode));
route(userRouter, { method: 'post', path: '/payments/verify', summary: 'Verify a completed checkout', tag: subs, auth: 'user', body: z.object({ orderId: z.string().max(64), paymentId: z.string().max(64), signature: z.string().max(200) }) },
  ({ user, body }) => verifyCheckout(user.id, body));
route(userRouter, { method: 'get', path: '/payments', summary: 'Payment history', tag: subs, auth: 'user', query: pageQuery }, async ({ user, query }) => {
  const where = { userId: user.id, status: { not: 'CREATED' as const } };
  const [total, items] = await Promise.all([db.payment.count({ where }), db.payment.findMany({ where, include: { plan: true }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items: items.map((p) => ({ id: p.id, planName: p.plan.name, days: p.days, amountPaise: p.amountPaise, status: p.status, reference: p.razorpayPaymentId, createdAt: p.createdAt, paidAt: p.paidAt })) };
});
route(userRouter, { method: 'post', path: '/webhooks/razorpay', alias: ['/payments/webhook'], summary: 'Razorpay webhook (signed raw body)', tag: subs, auth: 'public', rawBody: true }, async ({ req }) => {
  if (!Buffer.isBuffer(req.body) || !webhookValid(req.body, req.get('x-razorpay-signature') ?? '')) throw badRequest('INVALID_SIGNATURE', 'Invalid signature.');
  await handleWebhook(JSON.parse(req.body.toString('utf8')));
  return { ok: true };
});

const n = 'Notifications';
route(userRouter, { method: 'get', path: '/notifications', summary: 'Notifications', tag: n, auth: 'user', query: pageQuery }, async ({ user, query }) => {
  const where = { userId: user.id };
  const [total, unread, items] = await Promise.all([db.notification.count({ where }), db.notification.count({ where: { ...where, readAt: null } }), db.notification.findMany({ where, orderBy: { createdAt: 'desc' }, omit: { userId: true }, ...paging(query) })]);
  return { total, unread, items };
});
route(userRouter, { method: 'post', path: '/notifications/read', summary: 'Mark notifications as read (all when no ids are given)', tag: n, auth: 'user', body: z.object({ ids: z.array(z.uuid()).max(100).optional() }) },
  async ({ user, body }) => { await db.notification.updateMany({ where: { userId: user.id, readAt: null, ...(body.ids ? { id: { in: body.ids } } : {}) }, data: { readAt: new Date() } }); });

route(userRouter, { method: 'get', path: '/support/tickets', summary: 'Support requests', tag: 'Support', auth: 'user' }, async ({ user }) => ({ items: await db.supportTicket.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 50, omit: { userId: true } }) }));
route(userRouter, { method: 'post', path: '/support/tickets', summary: 'Contact support', tag: 'Support', auth: 'user', status: 201, body: z.object({ subject: z.string().trim().min(3).max(150), message: z.string().trim().min(10).max(5000) }) },
  async ({ user, body }) => {
    if ((await db.supportTicket.count({ where: { userId: user.id, status: 'OPEN' } })) >= 10) throw badRequest('TOO_MANY_TICKETS', 'You already have several open requests. We will reply soon.');
    return db.supportTicket.create({ data: { userId: user.id, ...body }, omit: { userId: true } });
  });
