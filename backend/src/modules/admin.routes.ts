import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type Admin } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { ROLE_PERMISSIONS, type AdminCtx } from '../http/auth.js';
import { authIpLimit, loginLimit } from '../http/limits.js';
import { idParams, pageQuery, paging, route } from '../http/route.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { kv } from '../lib/redis.js';
import { clearSettingsCache, getSettings, SETTINGS, type SettingKey } from '../lib/settings.js';
import { DAY_MS, istDate, istDayStart } from '../lib/time.js';
import { adapterFor } from '../media/adapters/index.js';
import { workerHealth } from '../media/media-worker.js';
import { clearPlatformCache } from '../media/policy.js';
import { notifications, queueByName, QUEUES, type QueueName } from '../queue/queues.js';
import { HEARTBEATS } from '../queue/start.js';
import { email, password } from './auth.routes.js';
import { jobParts, presentJob } from './media.routes.js';
import { notify } from './notify.js';
import { refundPayment } from './payments.js';
import { cancelJob, retryJob, usageSummary } from './quota.js';
import { closeSession, openSession, refreshSession, revoke } from './sessions.js';
import { changeTime } from './subscriptions.js';

export const adminRouter = Router();
const roles = z.enum(['SUPER_ADMIN', 'ADMIN', 'FINANCE', 'SUPPORT', 'VIEWER']);
const presentAdmin = (a: Admin) => ({ id: a.id, email: a.email, name: a.name, role: a.role, active: a.active, lastLoginAt: a.lastLoginAt, createdAt: a.createdAt, permissions: ROLE_PERMISSIONS[a.role] });
const audit = (admin: AdminCtx, ip: string | undefined, action: string, targetType: string, targetId?: string, details?: unknown) =>
  db.auditLog.create({ data: { adminId: admin.id, ip, action, targetType, targetId, details: details as Prisma.InputJsonValue } });
const search = z.string().trim().max(191).optional();

const A = 'Admin: access';
route(adminRouter, { method: 'post', path: '/auth/login', summary: 'Administrator sign-in', tag: A, auth: 'public', before: [authIpLimit, loginLimit], body: z.object({ email, password: z.string().max(200) }) }, async ({ body, req, res }) => {
  const a = await db.admin.findUnique({ where: { email: body.email } });
  if (!(await verifyPassword(body.password, a?.passwordHash)) || !a?.active) {
    await db.auditLog.create({ data: { adminId: a?.id, action: 'admin.login_failed', targetType: 'admin', targetId: a?.id, ip: req.ip } });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.');
  }
  await db.admin.update({ where: { id: a.id }, data: { lastLoginAt: new Date() } });
  await db.auditLog.create({ data: { adminId: a.id, action: 'admin.login', targetType: 'admin', targetId: a.id, ip: req.ip } });
  return { admin: presentAdmin(a), ...(await openSession(req, res, 'admin', a.id)) };
});
route(adminRouter, { method: 'post', path: '/auth/refresh', summary: 'Rotate the administrator session', tag: A, auth: 'public' }, ({ req, res }) => refreshSession(req, res, 'admin'));
route(adminRouter, { method: 'post', path: '/auth/logout', summary: 'Sign out', tag: A, auth: { admin: 'dashboard.read' } }, ({ admin, res }) => closeSession(res, 'admin', admin.sessionId));
route(adminRouter, { method: 'get', path: '/auth/me', summary: 'Signed-in administrator', tag: A, auth: { admin: 'dashboard.read' } }, async ({ admin }) => presentAdmin(admin));
route(adminRouter, { method: 'post', path: '/auth/password', summary: 'Change your own password', tag: A, auth: { admin: 'dashboard.read' }, body: z.object({ currentPassword: z.string().max(200), newPassword: password }) }, async ({ admin, body, req }) => {
  if (!(await verifyPassword(body.currentPassword, admin.passwordHash))) throw badRequest('WRONG_PASSWORD', 'Your current password is incorrect.');
  await db.admin.update({ where: { id: admin.id }, data: { passwordHash: await hashPassword(body.newPassword) } });
  await revoke({ adminId: admin.id, id: { not: admin.sessionId } }, 'PASSWORD_CHANGED');
  await audit(admin, req.ip, 'admin.password_changed', 'admin', admin.id);
});

route(adminRouter, { method: 'get', path: '/dashboard', summary: 'Key figures', tag: 'Admin: dashboard', auth: { admin: 'dashboard.read' } }, async () => {
  const now = new Date(), today = istDayStart(istDate()), week = new Date(today.getTime() - 6 * DAY_MS);
  const live = { status: 'ACTIVE' as const, startsAt: { lte: now }, expiresAt: { gt: now } };
  const month = istDayStart(`${istDate().slice(0, 8)}01`), recently = new Date(now.getTime() - 30 * DAY_MS);
  const [active, premium, allJobs, activeBatches, revenueMonth] = await Promise.all([
    db.user.count({ where: { status: 'ACTIVE', sessions: { some: { lastUsedAt: { gte: recently } } } } }), db.user.count({ where: { status: 'ACTIVE', subscriptions: { some: live } } }),
    db.downloadJob.groupBy({ by: ['status'], _count: true }), db.downloadBatch.count({ where: { status: { in: ['VALIDATING', 'QUEUED'] } } }),
    db.payment.aggregate({ where: { status: 'PAID', paidAt: { gte: month } }, _sum: { amountPaise: true } }),
  ]);
  const [users, newToday, subscribers, revenueToday, revenueAll, jobs, openTickets, daily] = await Promise.all([
    db.user.count({ where: { status: { not: 'DELETED' } } }), db.user.count({ where: { createdAt: { gte: today } } }), db.subscription.count({ where: live }),
    db.payment.aggregate({ where: { status: 'PAID', paidAt: { gte: today } }, _sum: { amountPaise: true } }), db.payment.aggregate({ where: { status: 'PAID' }, _sum: { amountPaise: true } }),
    db.downloadJob.groupBy({ by: ['status'], where: { createdAt: { gte: today } }, _count: true }), db.supportTicket.count({ where: { status: 'OPEN' } }),
    db.usageLog.groupBy({ by: ['usageDate', 'kind'], where: { usageDate: { gte: istDate(week) } }, _count: true }),
  ]);
  const days = Array.from({ length: 7 }, (_, i) => istDate(new Date(week.getTime() + i * DAY_MS)));
  const n = (d: string, k: string) => daily.find((r) => r.usageDate === d && r.kind === k)?._count ?? 0;
  return {
    users, newUsersToday: newToday, activeSubscriptions: subscribers, revenueTodayPaise: revenueToday._sum.amountPaise ?? 0, revenueTotalPaise: revenueAll._sum.amountPaise ?? 0, openTickets,
    activeUsers: active, premiumUsers: premium, freeUsers: Math.max(0, users - premium), activeBatches, revenueMonthPaise: revenueMonth._sum.amountPaise ?? 0, downloadsTotal: Object.fromEntries(allJobs.map((j) => [j.status, j._count])),
    downloadsToday: Object.fromEntries(jobs.map((j) => [j.status, j._count])), downloadsByDay: days.map((date) => ({ date, videos: n(date, 'VIDEO'), images: n(date, 'IMAGE'), music: n(date, 'AUDIO') })),
  };
});
const range = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });
route(adminRouter, { method: 'get', path: '/analytics/revenue', alias: ['/reports'], summary: 'Revenue by day (Asia/Kolkata) and by plan', tag: 'Admin: payments', auth: { admin: 'payments.read' }, query: range }, async ({ query }) => {
  const to = query.to ?? istDate(), from = query.from ?? istDate(new Date(istDayStart(to).getTime() - 29 * DAY_MS));
  const start = istDayStart(from), end = new Date(istDayStart(to).getTime() + DAY_MS);
  if (end <= start || end.getTime() - start.getTime() > 366 * DAY_MS) throw badRequest('INVALID_RANGE', 'Choose a range of up to one year.');
  const [rows, plans, refunds] = await Promise.all([
    db.$queryRaw<{ day: string; amount: unknown; payments: unknown }[]>`SELECT DATE_FORMAT(DATE_ADD(paidAt, INTERVAL 330 MINUTE), '%Y-%m-%d') AS day, SUM(amountPaise) AS amount, COUNT(*) AS payments FROM payments WHERE status IN ('PAID','REFUND_PENDING') AND paidAt >= ${start} AND paidAt < ${end} GROUP BY day`,
    db.payment.groupBy({ by: ['planId'], where: { status: { in: ['PAID', 'REFUND_PENDING'] }, paidAt: { gte: start, lt: end } }, _sum: { amountPaise: true }, _count: true }),
    db.payment.aggregate({ where: { status: 'REFUNDED', refundedAt: { gte: start, lt: end } }, _sum: { amountPaise: true }, _count: true }),
  ]);
  const names = new Map((await db.plan.findMany()).map((p) => [p.id, p.name]));
  const by = new Map(rows.map((r) => [r.day, r]));
  const days = Array.from({ length: Math.round((end.getTime() - start.getTime()) / DAY_MS) }, (_, i) => istDate(new Date(start.getTime() + i * DAY_MS)));
  const daily = days.map((date) => ({ date, amountPaise: Number(by.get(date)?.amount ?? 0), payments: Number(by.get(date)?.payments ?? 0) }));
  return { from, to, totalPaise: daily.reduce((s, d) => s + d.amountPaise, 0), payments: daily.reduce((s, d) => s + d.payments, 0), refundedPaise: refunds._sum.amountPaise ?? 0, refunds: refunds._count, daily, byPlan: plans.map((p) => ({ plan: names.get(p.planId), amountPaise: p._sum.amountPaise ?? 0, payments: p._count })) };
});

const U = 'Admin: users';
const userSelect = { id: true, email: true, name: true, status: true, createdAt: true } as const;
route(adminRouter, { method: 'get', path: '/users', summary: 'Search users', tag: U, auth: { admin: 'users.read' }, query: pageQuery.extend({ search, status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']).optional() }) }, async ({ query }) => {
  const now = new Date();
  const where: Prisma.UserWhereInput = { status: query.status, ...(query.search ? { OR: [{ email: { contains: query.search } }, { name: { contains: query.search } }] } : {}) };
  const [total, items] = await Promise.all([db.user.count({ where }), db.user.findMany({ where, orderBy: { createdAt: 'desc' }, ...paging(query), select: { ...userSelect, _count: { select: { usageLogs: true } }, subscriptions: { where: { status: 'ACTIVE', startsAt: { lte: now }, expiresAt: { gt: now } }, select: { plan: { select: { name: true } }, expiresAt: true }, take: 1 } } })]);
  return { total, items: items.map(({ _count, subscriptions, ...u }) => ({ ...u, downloads: _count.usageLogs, plan: subscriptions[0]?.plan.name ?? 'Free', planExpiresAt: subscriptions[0]?.expiresAt ?? null })) };
});
const mustUser = async (id: string) => { const u = await db.user.findUnique({ where: { id }, select: userSelect }); if (!u) throw notFound('User'); return u; };
route(adminRouter, { method: 'get', path: '/users/:id', summary: 'User details, usage and payments', tag: U, auth: { admin: 'users.read' }, params: idParams }, async ({ params }) => {
  const user = await mustUser(params.id);
  const [usage, subscriptions, payments, sessions] = await Promise.all([
    usageSummary(user.id), db.subscription.findMany({ where: { userId: user.id }, include: { plan: { select: { name: true, code: true } } }, orderBy: { startsAt: 'desc' }, take: 20 }),
    db.payment.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20, include: { plan: { select: { name: true } } } }), db.session.count({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  return { user, usage, subscriptions, payments, activeSessions: sessions };
});
route(adminRouter, { method: 'patch', path: '/users/:id', summary: 'Suspend or restore a user', tag: U, auth: { admin: 'users.write' }, params: idParams, body: z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) }) }, async ({ params, body, admin, req }) => {
  const u = await mustUser(params.id);
  if (u.status === 'DELETED') throw conflict('ACCOUNT_DELETED', 'This account was deleted.');
  await db.user.update({ where: { id: u.id }, data: body });
  if (body.status === 'SUSPENDED') await revoke({ userId: u.id }, 'SUSPENDED');
  await audit(admin, req.ip, 'user.status', 'user', u.id, { from: u.status, to: body.status });
  return { ...u, ...body };
});

const S = 'Admin: subscriptions';
route(adminRouter, { method: 'get', path: '/subscriptions', summary: 'All subscriptions', tag: S, auth: { admin: 'subscriptions.read' }, query: pageQuery.extend({ status: z.enum(['ACTIVE', 'EXPIRED', 'REFUNDED']).optional(), search }) }, async ({ query }) => {
  const where: Prisma.SubscriptionWhereInput = { status: query.status, ...(query.search ? { user: { email: { contains: query.search } } } : {}) };
  const [total, items] = await Promise.all([db.subscription.count({ where }), db.subscription.findMany({ where, include: { plan: { select: { name: true, code: true } }, user: { select: { id: true, email: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items };
});
route(adminRouter, { method: 'post', path: '/users/:id/subscription-days', summary: 'Add or remove prepaid days', tag: S, auth: { admin: 'subscriptions.write' }, params: idParams, body: z.object({ planCode: z.string().max(40), days: z.number().int().min(-365).max(365).refine((n) => n !== 0), reason: z.string().trim().min(3).max(200) }) }, async ({ params, body, admin, req }) => {
  const u = await mustUser(params.id);
  const plan = await db.plan.findFirst({ where: { code: body.planCode, pricePaise: { gt: 0 } } });
  if (!plan) throw notFound('Plan');
  const id = await db.$transaction((tx) => changeTime(tx, u.id, plan, body.days));
  if (!id) throw badRequest('NO_SUBSCRIPTION', 'This user has no active time on that plan.');
  await audit(admin, req.ip, 'subscription.adjust', 'user', u.id, body);
  if (body.days > 0) await notify(u.id, 'SUBSCRIPTION', `${plan.name} extended`, `${body.days} day${body.days > 1 ? 's were' : ' was'} added to your plan.`);
  return { subscriptionId: id };
});
route(adminRouter, { method: 'get', path: '/plans', summary: 'Plans and pricing', tag: S, auth: { admin: 'subscriptions.read' } }, async () => ({ items: await db.plan.findMany({ orderBy: { tier: 'asc' } }) }));
const limit = z.number().int().min(0).max(1_000_000).nullable();
const planBody = z.object({ name: z.string().trim().min(1).max(80), description: z.string().trim().max(500), pricePaise: z.number().int().min(0).max(10_000_000), videoLifetimeLimit: limit, videoDailyLimit: limit, imageDailyLimit: limit, audioDailyLimit: limit, fairUseDailyVideos: limit, showAds: z.boolean(), bulkImport: z.boolean(), advancedGallery: z.boolean(), queuePriority: z.number().int().min(1).max(100), active: z.boolean() });
route(adminRouter, { method: 'post', path: '/plans', summary: 'Create a paid plan', tag: S, auth: { admin: 'plans.write' }, status: 201, body: planBody.extend({ code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/), tier: z.number().int().min(1).max(100), pricePaise: z.number().int().min(100).max(10_000_000) }).strict() }, async ({ body, admin, req }) => {
  const p = await db.plan.create({ data: body }).catch((e) => { throw e?.code === 'P2002' ? conflict('CODE_IN_USE', 'A plan with this name already exists.') : e; });
  await audit(admin, req.ip, 'plan.create', 'plan', p.code, body); return p;
});
route(adminRouter, { method: 'patch', path: '/plans/:id', summary: 'Change price, limits and benefits', tag: S, auth: { admin: 'plans.write' }, params: idParams, body: planBody.partial().strict() }, async ({ params, body, admin, req }) => {
  const before = await db.plan.findUnique({ where: { id: params.id } });
  if (!before) throw notFound('Plan');
  if (before.code === 'FREE' ? (body.pricePaise ?? 0) > 0 || body.active === false : body.pricePaise !== undefined && body.pricePaise < 100)
    throw badRequest('INVALID_PLAN', before.code === 'FREE' ? 'The Free plan must stay active and free.' : 'Paid plans must cost at least ₹1.');
  const after = await db.plan.update({ where: { id: params.id }, data: body });
  await audit(admin, req.ip, 'plan.update', 'plan', before.code, { from: Object.fromEntries(Object.keys(body).map((k) => [k, before[k as keyof typeof before]])), to: body });
  return after;
});

const couponBody = z.object({ percentOff: z.number().int().min(1).max(99), planCode: z.string().max(40).nullable(), maxUses: z.number().int().min(1).max(1_000_000).nullable(), perUser: z.number().int().min(1).max(1000), startsAt: z.coerce.date().nullable(), expiresAt: z.coerce.date().nullable(), active: z.boolean() });
route(adminRouter, { method: 'get', path: '/coupons', summary: 'Coupons and how often each was used', tag: S, auth: { admin: 'subscriptions.read' }, query: pageQuery }, async ({ query }) => {
  const [total, rows] = await Promise.all([db.coupon.count(), db.coupon.findMany({ orderBy: { createdAt: 'desc' }, ...paging(query), include: { _count: { select: { payments: { where: { status: { in: ['PAID', 'REFUND_PENDING'] } } } } } } })]);
  return { total, items: rows.map(({ _count, ...c }) => ({ ...c, used: _count.payments })) };
});
const planExists = async (code: string | null | undefined) => { if (code && !(await db.plan.findFirst({ where: { code, pricePaise: { gt: 0 } } }))) throw notFound('Plan'); };
route(adminRouter, { method: 'post', path: '/coupons', summary: 'Create a coupon', tag: S, auth: { admin: 'plans.write' }, status: 201, body: couponBody.partial().extend({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,30}$/, 'Use 3 to 30 letters and numbers'), percentOff: couponBody.shape.percentOff }).strict() }, async ({ body, admin, req }) => {
  await planExists(body.planCode);
  const c = await db.coupon.create({ data: body }).catch((e) => { throw e?.code === 'P2002' ? conflict('CODE_IN_USE', 'This coupon code already exists.') : e; });
  await audit(admin, req.ip, 'coupon.create', 'coupon', c.code, body); return c;
});
route(adminRouter, { method: 'patch', path: '/coupons/:id', summary: 'Change or stop a coupon', tag: S, auth: { admin: 'plans.write' }, params: idParams, body: couponBody.partial().strict() }, async ({ params, body, admin, req }) => {
  await planExists(body.planCode);
  const before = await db.coupon.findUnique({ where: { id: params.id } });
  if (!before) throw notFound('Coupon');
  const c = await db.coupon.update({ where: { id: before.id }, data: body });
  await audit(admin, req.ip, 'coupon.update', 'coupon', c.code, body); return c;
});

const D = 'Admin: downloads';
route(adminRouter, { method: 'get', path: '/downloads/health', summary: 'Failures, processing time and platforms over the last seven days', tag: D, auth: { admin: 'jobs.read' } }, async () => {
  const since = new Date(Date.now() - 7 * DAY_MS);
  const [errors, times, platforms] = await Promise.all([
    db.downloadJob.groupBy({ by: ['errorCode'], where: { status: 'FAILED', createdAt: { gte: since } }, _count: true, _max: { finishedAt: true, errorMessage: true } }),
    db.$queryRaw<{ avg: unknown; max: unknown; n: unknown }[]>`SELECT AVG(TIMESTAMPDIFF(MICROSECOND, startedAt, finishedAt)) / 1000000 AS avg, MAX(TIMESTAMPDIFF(MICROSECOND, startedAt, finishedAt)) / 1000000 AS max, COUNT(*) AS n FROM download_jobs WHERE status = 'COMPLETED' AND startedAt IS NOT NULL AND createdAt >= ${since}`,
    db.$queryRaw<{ name: string | null; status: string; n: unknown }[]>`SELECT p.name AS name, j.status AS status, COUNT(*) AS n FROM download_jobs j JOIN media_items m ON m.id = j.mediaItemId LEFT JOIN platforms p ON p.id = m.platformId WHERE j.createdAt >= ${since} GROUP BY p.name, j.status`,
  ]);
  const by = new Map<string, { name: string; completed: number; failed: number; other: number }>();
  for (const r of platforms) {
    const name = r.name ?? 'Direct links', row = by.get(name) ?? { name, completed: 0, failed: 0, other: 0 };
    row[r.status === 'COMPLETED' ? 'completed' : r.status === 'FAILED' ? 'failed' : 'other'] += Number(r.n);
    by.set(name, row);
  }
  const t = times[0];
  return {
    completed: Number(t?.n ?? 0), averageSeconds: t?.avg == null ? null : Number(t.avg), longestSeconds: t?.max == null ? null : Number(t.max),
    errors: errors.map((e) => ({ code: e.errorCode ?? 'UNKNOWN', message: e._max.errorMessage, count: e._count, lastAt: e._max.finishedAt })).sort((a, b) => b.count - a.count),
    platforms: [...by.values()].sort((a, b) => b.completed + b.failed - a.completed - a.failed),
  };
});
route(adminRouter, { method: 'get', path: '/downloads', summary: 'Monitor downloads', tag: D, auth: { admin: 'jobs.read' }, query: pageQuery.extend({ status: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED']).optional(), platform: z.string().max(40).optional(), userId: z.uuid().optional(), search }) }, async ({ query }) => {
  const where: Prisma.DownloadJobWhereInput = { status: query.status, userId: query.userId, ...(query.platform ? { media: query.platform === 'DIRECT' ? { platformId: null } : { platform: { code: query.platform } } } : {}), ...(query.search ? { user: { email: { contains: query.search } } } : {}) };
  const [total, items] = await Promise.all([db.downloadJob.count({ where }), db.downloadJob.findMany({ where, include: { ...jobParts, user: { select: { id: true, email: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items: items.map((j) => ({ ...presentJob(j), user: j.user, planCode: j.planCode, attempts: j.attempts, workerId: j.workerId, rightsBasis: j.media.rightsBasis })) };
});
route(adminRouter, { method: 'post', path: '/downloads/:id/cancel', summary: 'Cancel a download', tag: D, auth: { admin: 'jobs.write' }, params: idParams }, async ({ params, admin, req }) => { await cancelJob({ id: params.id }); await audit(admin, req.ip, 'download.cancel', 'download', params.id); });
route(adminRouter, { method: 'post', path: '/downloads/:id/retry', summary: 'Retry within the customer\'s own limits', tag: D, auth: { admin: 'jobs.write' }, status: 201, params: idParams }, async ({ params, admin, req }) => { const r = await retryJob({ id: params.id }); await audit(admin, req.ip, 'download.retry', 'download', params.id, r); return r; });
route(adminRouter, { method: 'get', path: '/queues', summary: 'Queue sizes and worker health', tag: D, auth: { admin: 'jobs.read' } }, async () => {
  const beats = Object.values(await kv.hgetall(HEARTBEATS)).map((v) => JSON.parse(v) as { id: string; at: number; startedAt: number; concurrency: number; done: number; failed: number; memoryMb: number });
  const old = beats.filter((b) => Date.now() - b.at > 3600_000);
  if (old.length) await kv.hdel(HEARTBEATS, ...old.map((b) => b.id));
  return {
    queues: await Promise.all(QUEUES.map(async (name) => ({ name, paused: await queueByName[name].isPaused(), counts: await queueByName[name].getJobCounts('waiting', 'prioritized', 'active', 'delayed') }))),
    mediaWorker: await workerHealth(),
    workers: beats.filter((b) => !old.includes(b)).map((b) => ({ ...b, online: Date.now() - b.at < 30_000 })),
  };
});
route(adminRouter, { method: 'post', path: '/queues/:name/:action', summary: 'Pause or resume a queue', tag: D, auth: { admin: 'jobs.write' }, params: z.object({ name: z.enum(QUEUES), action: z.enum(['pause', 'resume']) }) }, async ({ params, admin, req }) => {
  await queueByName[params.name as QueueName][params.action]();
  await audit(admin, req.ip, `queue.${params.action}`, 'queue', params.name);
});

const P = 'Admin: payments';
route(adminRouter, { method: 'get', path: '/payments', summary: 'Payments and refund records', tag: P, auth: { admin: 'payments.read' }, query: pageQuery.extend({ status: z.enum(['CREATED', 'PAID', 'FAILED', 'REFUND_PENDING', 'REFUNDED']).optional(), search }) }, async ({ query }) => {
  const where: Prisma.PaymentWhereInput = { status: query.status, ...(query.search ? { OR: [{ user: { email: { contains: query.search } } }, { razorpayPaymentId: query.search }, { razorpayOrderId: query.search }] } : {}) };
  const [total, items] = await Promise.all([db.payment.count({ where }), db.payment.findMany({ where, include: { user: { select: { id: true, email: true } }, plan: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items };
});
route(adminRouter, { method: 'post', path: '/payments/:id/refund', summary: 'Refund a payment in full through Razorpay', tag: P, auth: { admin: 'payments.refund' }, params: idParams, body: z.object({ reason: z.string().trim().min(3).max(200) }) }, async ({ params, body, admin, req }) => {
  await audit(admin, req.ip, 'payment.refund_requested', 'payment', params.id, body);
  await refundPayment(params.id, body.reason);
  return db.payment.findUnique({ where: { id: params.id }, select: { id: true, status: true, razorpayRefundId: true } });
});

const C = 'Admin: configuration';
route(adminRouter, { method: 'get', path: '/settings', summary: 'All business settings', tag: C, auth: { admin: 'settings.read' } }, async () => {
  const v = await getSettings();
  return {
    items: Object.entries(SETTINGS).map(([key, d]) => ({ key, label: d.label, group: d.group, type: typeof d.value, value: v[key as SettingKey], defaultValue: d.value })),
    integrations: { razorpay: !!config.RAZORPAY_KEY_ID, google: config.GOOGLE_CLIENT_IDS.length > 0, push: !!config.FCM_SERVICE_ACCOUNT_JSON, youtubeMetadata: !!config.YOUTUBE_API_KEY, meta: !!config.META_APP_ID, email: !!config.SMTP_URL, storage: config.STORAGE_DRIVER },
  };
});
route(adminRouter, { method: 'patch', path: '/settings', summary: 'Change settings; takes effect within seconds', tag: C, auth: { admin: 'settings.write' }, body: z.object({ values: z.record(z.string(), z.unknown()) }) }, async ({ body, admin, req }) => {
  const before = await getSettings();
  const valid = Object.entries(body.values).map(([k, v]) => {
    const d = Object.hasOwn(SETTINGS, k) ? SETTINGS[k as SettingKey] : undefined;
    const r = d?.schema.safeParse(v);
    if (!d || !r?.success) throw badRequest('INVALID_SETTING', d ? `${d.label}: ${r?.error?.issues[0]?.message}` : `Unknown setting: ${k}`);
    return [k as SettingKey, r.data as Prisma.InputJsonValue] as const;
  });
  await db.$transaction(valid.map(([key, value]) => db.systemSetting.upsert({ where: { key }, create: { key, value, updatedBy: admin.id }, update: { value, updatedBy: admin.id } })));
  clearSettingsCache();
  await audit(admin, req.ip, 'settings.update', 'settings', undefined, { from: Object.fromEntries(valid.map(([k]) => [k, before[k]])), to: Object.fromEntries(valid) });
  return getSettings();
});
const hosts = z.array(z.string().trim().toLowerCase().regex(/^([a-z0-9-]+\.)+[a-z]{2,}$/)).min(1).max(50);
const platformBody = z.object({ name: z.string().trim().min(1).max(80), mode: z.enum(['DIRECT_DOWNLOAD', 'OWNER_API', 'METADATA_ONLY', 'BLOCKED']), hosts, enabled: z.boolean(), notes: z.string().max(500).nullable(), maxFileSizeMb: z.number().int().min(1).max(10240).nullable().optional(), dailyLimit: z.number().int().min(0).max(1_000_000).nullable().optional(), kinds: z.array(z.enum(['VIDEO', 'IMAGE', 'AUDIO'])).min(1).max(3).nullable().optional() });
const platformData = <T extends { kinds?: string[] | null }>(b: T) => ({ ...b, kinds: b.kinds === null ? Prisma.DbNull : b.kinds });
/** These services forbid file downloads in their terms, so no setting can switch it on. */
const locked = (code: string) => adapterFor(code).locked;
route(adminRouter, { method: 'get', path: '/platforms', summary: 'Platform integration rules', tag: C, auth: { admin: 'settings.read' } }, async () => ({ mediaWorker: await workerHealth(), items: (await db.platform.findMany({ orderBy: { name: 'asc' } })).map((p) => ({ ...p, locked: locked(p.code), capabilities: adapterFor(p.code).capabilities, configured: adapterFor(p.code).configured() })) }));
route(adminRouter, { method: 'post', path: '/platforms', summary: 'Add a source with its own rule', tag: C, auth: { admin: 'platforms.write' }, status: 201, body: platformBody.extend({ code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/) }) }, async ({ body, admin, req }) => {
  const taken = (await db.platform.findMany()).flatMap((p) => p.hosts as string[]);
  if (body.hosts.some((h) => taken.some((t) => h === t || h.endsWith(`.${t}`) || t.endsWith(`.${h}`)))) throw conflict('HOST_IN_USE', 'One of these hosts already belongs to another platform.');
  const p = await db.platform.create({ data: platformData(body) }).catch((e) => { throw e?.code === 'P2002' ? conflict('CODE_IN_USE', 'This code is already used.') : e; });
  clearPlatformCache(); await audit(admin, req.ip, 'platform.create', 'platform', p.code, body); return p;
});
route(adminRouter, { method: 'patch', path: '/platforms/:id', summary: 'Change a platform rule', tag: C, auth: { admin: 'platforms.write' }, params: idParams, body: platformBody.partial().strict() }, async ({ params, body, admin, req }) => {
  const p = await db.platform.findUnique({ where: { id: params.id } });
  if (!p) throw notFound('Platform');
  if (locked(p.code) && (body.mode === 'DIRECT_DOWNLOAD' || (body.hosts && !(p.hosts as string[]).every((h) => body.hosts!.includes(h)))))
    throw forbidden('PLATFORM_LOCKED', `${p.name} does not permit downloads, so this rule cannot be relaxed.`);
  const after = await db.platform.update({ where: { id: p.id }, data: platformData(body) });
  clearPlatformCache(); await audit(admin, req.ip, 'platform.update', 'platform', p.code, { from: { mode: p.mode, enabled: p.enabled, hosts: p.hosts }, to: body }); return after;
});

const N = 'Admin: communication';
route(adminRouter, { method: 'get', path: '/notifications', summary: 'Announcements sent and phones that receive push', tag: N, auth: { admin: 'notifications.send' }, query: pageQuery }, async ({ query }) => {
  const where = { action: 'notification.broadcast' };
  const [total, rows, phones] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, include: { admin: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) }),
    db.session.count({ where: { userId: { not: null }, pushToken: { not: null }, revokedAt: null, expiresAt: { gt: new Date() } } }),
  ]);
  const items = rows.map((r) => ({ id: r.id, sentAt: r.createdAt, by: r.admin?.name ?? null, ...(r.details as { audience: string; title: string; body: string }) }));
  return { total, items, phones, pushReady: !!config.FCM_SERVICE_ACCOUNT_JSON };
});
route(adminRouter, { method: 'post', path: '/notifications', summary: 'Send an announcement', tag: N, auth: { admin: 'notifications.send' }, status: 202, body: z.object({ audience: z.enum(['ALL', 'FREE', 'PAID']), title: z.string().trim().min(2).max(150), body: z.string().trim().min(2).max(1000) }) }, async ({ body, admin, req }) => {
  await notifications.add('broadcast', { type: 'broadcast', ...body });
  await audit(admin, req.ip, 'notification.broadcast', 'notification', undefined, body);
  return { queued: true };
});
route(adminRouter, { method: 'get', path: '/tickets', summary: 'Support requests', tag: N, auth: { admin: 'support.read' }, query: pageQuery.extend({ status: z.enum(['OPEN', 'ANSWERED', 'CLOSED']).optional() }) }, async ({ query }) => {
  const where = { status: query.status };
  const [total, items] = await Promise.all([db.supportTicket.count({ where }), db.supportTicket.findMany({ where, include: { user: { select: { id: true, email: true, name: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items };
});
route(adminRouter, { method: 'patch', path: '/tickets/:id', summary: 'Reply to or close a request', tag: N, auth: { admin: 'support.write' }, params: idParams, body: z.object({ reply: z.string().trim().min(1).max(5000).optional(), status: z.enum(['ANSWERED', 'CLOSED']) }) }, async ({ params, body, admin, req }) => {
  if (!(await db.supportTicket.findUnique({ where: { id: params.id } }))) throw notFound('Request');
  const t = await db.supportTicket.update({ where: { id: params.id }, data: body });
  if (body.reply) await notify(t.userId, 'SUPPORT', 'Support replied to you', `Re: ${t.subject}`);
  await audit(admin, req.ip, 'ticket.update', 'ticket', t.id, { status: body.status }); return t;
});

route(adminRouter, { method: 'get', path: '/audit-logs', summary: 'Audit trail', tag: A, auth: { admin: 'audit.read' }, query: pageQuery.extend({ action: z.string().max(80).optional() }) }, async ({ query }) => {
  const where = query.action ? { action: { startsWith: query.action } } : {};
  const [total, items] = await Promise.all([db.auditLog.count({ where }), db.auditLog.findMany({ where, include: { admin: { select: { email: true, name: true } } }, orderBy: { createdAt: 'desc' }, ...paging(query) })]);
  return { total, items };
});
route(adminRouter, { method: 'get', path: '/admins', summary: 'Administrators', tag: A, auth: { admin: 'admins.manage' } }, async () => ({ items: (await db.admin.findMany({ orderBy: { createdAt: 'asc' } })).map(presentAdmin) }));
route(adminRouter, { method: 'post', path: '/admins', summary: 'Add an administrator', tag: A, auth: { admin: 'admins.manage' }, status: 201, body: z.object({ email, name: z.string().trim().min(1).max(120), password, role: roles }) }, async ({ body, admin, req }) => {
  const { password: pw, ...rest } = body;
  const a = await db.admin.create({ data: { ...rest, passwordHash: await hashPassword(pw) } }).catch((e) => { throw e?.code === 'P2002' ? conflict('EMAIL_IN_USE', 'This email already belongs to an administrator.') : e; });
  await audit(admin, req.ip, 'admin.create', 'admin', a.id, rest); return presentAdmin(a);
});
route(adminRouter, { method: 'patch', path: '/admins/:id', summary: 'Change a role or deactivate an administrator', tag: A, auth: { admin: 'admins.manage' }, params: idParams, body: z.object({ role: roles, active: z.boolean() }).partial().strict() }, async ({ params, body, admin, req }) => {
  if (params.id === admin.id) throw badRequest('SELF_CHANGE', 'You cannot change your own role or access.');
  const t = await db.admin.findUnique({ where: { id: params.id } });
  if (!t) throw notFound('Administrator');
  const a = await db.admin.update({ where: { id: t.id }, data: body });
  if (!a.active) await revoke({ adminId: a.id }, 'DEACTIVATED');
  await audit(admin, req.ip, 'admin.update', 'admin', a.id, { from: { role: t.role, active: t.active }, to: body }); return presentAdmin(a);
});
