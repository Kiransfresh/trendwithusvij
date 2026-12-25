import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hmacHex } from '../src/lib/crypto.js';
import { clearSettingsCache } from '../src/lib/settings.js';
import { runMaintenance } from '../src/queue/processors.js';
import { app, db, newAdmin, newUser, rzpState, setup, teardown, webhook } from './helpers.js';
beforeAll(() => setup()); afterAll(teardown);
type U = Awaited<ReturnType<typeof newUser>>;
const DAY = 86_400_000;
async function order(u: U, planCode: string, days = 1) {
  const o = (await u.post('/payments/orders', { planCode, days }).expect(201)).body;
  const payment = { id: `pay_${randomUUID().slice(0, 14)}`, order_id: o.orderId as string, amount: o.amountPaise as number, currency: 'INR', status: 'captured', method: 'upi' };
  rzpState.payments.set(payment.id, payment);
  return { o, payment, entity: { payment: { entity: payment } }, signature: hmacHex('fake-secret', `${o.orderId}|${payment.id}`) };
}
const buy = async (u: U, plan: string, days = 1) => { const x = await order(u, plan, days); await webhook('payment.captured', x.entity).expect(200); return x; };
const subs = (userId: string) => db.subscription.findMany({ where: { userId, status: 'ACTIVE' }, include: { plan: true }, orderBy: { startsAt: 'asc' } });
const near = (d: Date, ms: number) => expect(Math.abs(d.getTime() - Date.now() - ms)).toBeLessThan(15_000);

describe('Razorpay', () => {
  it('charges the configured price and ignores any amount from the client', async () => {
    const u = await newUser();
    const o = (await u.post('/payments/orders', { planCode: 'DAILY_MINI', days: 3, amountPaise: 1 }).expect(201)).body;
    expect(o.amountPaise).toBe(1500); expect(rzpState.orders.get(o.orderId)!.amount).toBe(1500);
    await u.post('/payments/orders', { planCode: 'FREE', days: 1 }).expect(404); await u.post('/payments/orders', { planCode: 'DAILY_MINI', days: 31 }).expect(400);
  });
  it('activates once from repeated and simultaneous reports', async () => {
    const u = await newUser(); const x = await order(u, 'DAILY_MINI');
    const verify = () => u.post('/payments/verify', { orderId: x.o.orderId, paymentId: x.payment.id, signature: x.signature });
    await Promise.all([verify(), webhook('payment.captured', x.entity), webhook('order.paid', x.entity), webhook('payment.captured', x.entity)]);
    const s = await subs(u.id); expect(s).toHaveLength(1); near(s[0]!.expiresAt, DAY);
    expect((await u.get('/me')).body.usage.plan.code).toBe('DAILY_MINI');
    await webhook('payment.failed', x.entity).expect(200); expect((await db.payment.findFirstOrThrow({ where: { userId: u.id } })).status).toBe('PAID');
  });
  it('captures an authorized payment', async () => { const u = await newUser(); const x = await order(u, 'DAILY_MINI'); x.payment.status = 'authorized'; expect((await u.post('/payments/verify', { orderId: x.o.orderId, paymentId: x.payment.id, signature: x.signature }).expect(200)).body.status).toBe('PAID'); });
  it('rejects bad signatures, altered amounts and other people\'s orders', async () => {
    const [u, other] = [await newUser(), await newUser()]; const x = await order(u, 'DAILY_UNLIMITED');
    await webhook('payment.captured', x.entity, 'wrong').expect(400);
    await request(app).post('/api/v1/webhooks/razorpay').send({ event: 'payment.captured' }).expect(400);
    await u.post('/payments/verify', { orderId: x.o.orderId, paymentId: x.payment.id, signature: 'x' }).expect(400);
    await other.post('/payments/verify', { orderId: x.o.orderId, paymentId: x.payment.id, signature: x.signature }).expect(404);
    await webhook('payment.captured', { payment: { entity: { ...x.payment, amount: 100 } } }).expect(400);
    expect(await subs(u.id)).toHaveLength(0);
  });
});
describe('subscriptions', () => {
  it('renews by extending', async () => { const u = await newUser(); await buy(u, 'DAILY_MINI', 2); await buy(u, 'DAILY_MINI', 3); const s = await subs(u.id); expect(s).toHaveLength(1); near(s[0]!.expiresAt, 5 * DAY); });
  it('pauses a lower plan during an upgrade', async () => {
    const u = await newUser(); await buy(u, 'DAILY_MINI', 2); await buy(u, 'DAILY_UNLIMITED', 1); const s = await subs(u.id);
    expect(s.map((x) => x.plan.code)).toEqual(['DAILY_UNLIMITED', 'DAILY_MINI']); near(s[0]!.expiresAt, DAY); near(s[1]!.startsAt, DAY); near(s[1]!.expiresAt, 3 * DAY);
    expect((await u.get('/me')).body.usage.plan.code).toBe('DAILY_UNLIMITED');
  });
  it('expires back to Free', async () => {
    const u = await newUser(); await buy(u, 'DAILY_MINI'); await db.subscription.updateMany({ where: { userId: u.id }, data: { startsAt: new Date(Date.now() - 2 * DAY), expiresAt: new Date(Date.now() - 1) } });
    expect((await u.get('/me')).body.usage.plan.code).toBe('FREE'); await runMaintenance(); expect((await db.subscription.findFirstOrThrow({ where: { userId: u.id } })).status).toBe('EXPIRED');
  });
  it('cancels without removing paid time, and reminds only those who did not cancel', async () => {
    const [a, b] = [await newUser(), await newUser()]; await buy(a, 'DAILY_MINI'); await buy(b, 'DAILY_MINI');
    await a.post(`/subscriptions/${(await subs(a.id))[0]!.id}/cancel`).expect(204); expect((await a.get('/me')).body.usage.plan.code).toBe('DAILY_MINI');
    await db.subscription.updateMany({ where: { userId: { in: [a.id, b.id] } }, data: { expiresAt: new Date(Date.now() + 3600_000) } });
    await runMaintenance(); await runMaintenance();
    const n = (userId: string) => db.notification.count({ where: { userId, type: 'RENEWAL' } }); expect([await n(a.id), await n(b.id)]).toEqual([0, 1]);
  });
  it('refunds once and takes back the time', async () => {
    const [u, f] = [await newUser(), await newAdmin('FINANCE')]; await buy(u, 'DAILY_MINI', 2);
    const p = await db.payment.findFirstOrThrow({ where: { userId: u.id } }); const before = rzpState.refunds;
    const rs = await Promise.all([1, 2].map(() => f.post(`/payments/${p.id}/refund`, { reason: 'Customer request' })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]); expect(rzpState.refunds - before).toBe(1);
    expect((await u.get('/me')).body.usage.plan.code).toBe('FREE'); expect((await db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe('REFUNDED');
  });
});
describe('admin controls', () => {
  it('changes prices and limits immediately, with an audit entry', async () => {
    const [u, a] = [await newUser(), await newAdmin('ADMIN')]; const mini = (await a.get('/plans')).body.items.find((p: { code: string }) => p.code === 'DAILY_MINI');
    try {
      await a.patch(`/plans/${mini.id}`, { pricePaise: 700, videoDailyLimit: 60 }).expect(200);
      expect((await u.post('/payments/orders', { planCode: 'DAILY_MINI', days: 1 })).body.amountPaise).toBe(700);
      await a.patch(`/plans/${mini.id}`, { pricePaise: 50 }).expect(400); await a.patch(`/plans/${mini.id}`, { code: 'X' }).expect(400);
    } finally { await db.plan.update({ where: { id: mini.id }, data: { pricePaise: 500, videoDailyLimit: 49 } }); }
    expect(await db.auditLog.findFirst({ where: { adminId: a.id, action: 'plan.update' } })).toMatchObject({ targetId: 'DAILY_MINI', details: { from: { pricePaise: 500 }, to: { pricePaise: 700 } } });
  });
  it('switches maintenance mode for customers but not administrators', async () => {
    const [u, a] = [await newUser(), await newAdmin('ADMIN')];
    try { await a.patch('/settings', { values: { 'maintenance.enabled': true } }).expect(200); expect((await u.get('/me').expect(503)).body.error.code).toBe('MAINTENANCE'); await a.get('/dashboard').expect(200); expect((await request(app).get('/api/v1/config')).body.settings['maintenance.enabled']).toBe(true); }
    finally { await db.systemSetting.deleteMany({ where: { key: 'maintenance.enabled' } }); clearSettingsCache(); }
    await u.get('/me').expect(200); await a.patch('/settings', { values: { nope: 1 } }).expect(400); await a.patch('/settings', { values: { 'limits.maxBulkUrls': -1 } }).expect(400); await a.patch('/settings', { values: { constructor: 1 } }).expect(400);
  });
  it('cannot unlock downloads from protected platforms', async () => {
    const a = await newAdmin('SUPER_ADMIN'); const yt = (await a.get('/platforms')).body.items.find((p: { code: string }) => p.code === 'YOUTUBE');
    await a.patch(`/platforms/${yt.id}`, { mode: 'DIRECT_DOWNLOAD' }).expect(403); await a.patch(`/platforms/${yt.id}`, { hosts: ['example.com'] }).expect(403);
    await a.post('/platforms', { code: 'YT2', name: 'x', mode: 'DIRECT_DOWNLOAD', hosts: ['m.youtube.com'], enabled: true, notes: null }).expect(409);
  });
  it('serves every list and report', async () => {
    const a = await newAdmin('SUPER_ADMIN'); const u = await newUser(); await buy(u, 'DAILY_MINI');
    for (const p of ['/dashboard', '/users?search=example', `/users/${u.id}`, '/subscriptions', '/downloads', '/payments', '/settings', '/platforms', '/tickets', '/audit-logs', '/admins']) await a.get(p).expect(200);
    const r = (await a.get('/analytics/revenue').expect(200)).body; expect(r.daily).toHaveLength(30); expect(r.daily.at(-1).amountPaise).toBeGreaterThanOrEqual(500); expect(r.totalPaise).toBeGreaterThanOrEqual(500);
    await a.patch(`/admins/${a.id}`, { role: 'VIEWER' }).expect(400);
  });
  it('handles support and granted days', async () => {
    const [u, a] = [await newUser(), await newAdmin('SUPER_ADMIN')]; const t = (await u.post('/support/tickets', { subject: 'Help me', message: 'Something is not working.' }).expect(201)).body;
    await a.patch(`/tickets/${t.id}`, { reply: 'Fixed now.', status: 'ANSWERED' }).expect(200); expect((await u.get('/notifications')).body.unread).toBe(1);
    await a.post(`/users/${u.id}/subscription-days`, { planCode: 'DAILY_UNLIMITED', days: 2, reason: 'Goodwill' }).expect(200); expect((await u.get('/me')).body.usage.plan.code).toBe('DAILY_UNLIMITED');
  });
  it('lists announcements and counts phones', async () => {
    const [u, a, viewer] = [await newUser(), await newAdmin('SUPER_ADMIN'), await newAdmin('VIEWER')];
    const before = (await a.get('/notifications').expect(200)).body;
    await u.put('/me/push-token', { token: 'test-phone-token' }).expect(204);
    await a.post('/notifications', { audience: 'ALL', title: 'Hello', body: 'A message.' }).expect(202);
    const now = (await a.get('/notifications').expect(200)).body;
    expect(now).toMatchObject({ phones: before.phones + 1, total: before.total + 1, pushReady: false }); expect(now.items[0]).toMatchObject({ audience: 'ALL', title: 'Hello', body: 'A message.' });
    await viewer.get('/notifications').expect(403);
  });
  it('publishes documentation and health', async () => {
    const d = (await request(app).get('/api/v1/openapi.json').expect(200)).body; expect(Object.keys(d.paths).length).toBeGreaterThan(60);
    expect((await request(app).get('/api/v1/health/ready').expect(200)).body).toMatchObject({ database: 'ok', redis: 'ok', storage: 'ok' });
  });
});
