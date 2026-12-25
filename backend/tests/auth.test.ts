import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app, db, newAdmin, newUser, PASSWORD, setup, teardown, validate } from './helpers.js';
beforeAll(() => setup()); afterAll(teardown);
const v = '/api/v1';
const refresh = (refreshToken: string) => request(app).post(`${v}/auth/refresh`).set('x-client', 'mobile').send({ refreshToken });

describe('customer authentication', () => {
  it('registers, rejects duplicates and weak passwords, and signs in', async () => {
    const u = await newUser();
    await request(app).post(`${v}/auth/register`).send({ email: u.email.toUpperCase(), password: PASSWORD, name: 'x' }).expect(409);
    await request(app).post(`${v}/auth/register`).send({ email: 'a@example.com', password: 'short', name: 'x' }).expect(400);
    await request(app).post(`${v}/auth/login`).send({ email: u.email, password: 'wrong password' }).expect(401);
    const r = await request(app).post(`${v}/auth/login`).send({ email: u.email, password: PASSWORD }).expect(200);
    expect(r.body.refreshToken).toBeUndefined();
    expect(r.get('set-cookie')![0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect(JSON.stringify(r.body)).not.toContain('scrypt');
  });
  it('rotates refresh tokens and ends the session when an old one is reused', async () => {
    const u = await newUser();
    const a = await refresh(u.refreshToken).expect(200);
    expect(a.body.refreshToken).not.toBe(u.refreshToken);
    await db.session.updateMany({ where: { userId: u.id }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
    await refresh(u.refreshToken).expect(401);
    await refresh(a.body.refreshToken).expect(401);
    await u.get('/me').expect(401);
  });
  it('survives a lost reply, but only one of the two new tokens works', async () => {
    const u = await newUser();
    const lost = await refresh(u.refreshToken).expect(200);
    const kept = await refresh(u.refreshToken).expect(200);
    const next = await refresh(kept.body.refreshToken).expect(200);
    await refresh(lost.body.refreshToken).expect(401);
    await refresh(next.body.refreshToken).expect(401);
  });
  it('does not end the session when one token is used twice at once', async () => {
    const u = await newUser();
    const s = (await Promise.all([refresh(u.refreshToken), refresh(u.refreshToken)])).map((r) => r.status);
    expect(s).toEqual([200, 200]);
  });
  it('refuses missing, forged and unsigned tokens', async () => {
    await request(app).get(`${v}/me`).expect(401);
    await request(app).get(`${v}/me`).set('authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.').expect(401);
  });
  it('never lets private answers be cached', async () => {
    const r = await (await newUser()).get('/me').expect(200);
    expect(r.get('cache-control')).toBe('no-store');
    expect(r.get('etag')).toBeUndefined();
  });
  it('ends access at once on logout and suspension', async () => {
    const [a, b, admin] = [await newUser(), await newUser(), await newAdmin('SUPPORT')];
    await a.post('/auth/logout').expect(204); await a.get('/me').expect(401);
    await admin.patch(`/users/${b.id}`, { status: 'SUSPENDED' }).expect(200); await b.get('/me').expect(401);
    await request(app).post(`${v}/auth/login`).send({ email: b.email, password: PASSWORD }).expect(403);
  });
  it('slows down password guessing', async () => {
    const u = await newUser(); const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await request(app).post(`${v}/auth/login`).set('x-forwarded-for', '203.0.113.9').send({ email: u.email, password: 'nope' })).status);
    expect(codes.slice(0, 8)).toEqual(Array(8).fill(401)); expect(codes.at(-1)).toBe(429);
  });
  it('exports and deletes an account', async () => {
    const u = await newUser(); await validate(u, '/a.mp4');
    expect((await u.get('/me/export').expect(200)).body.media).toHaveLength(1);
    await u.delete('/me', { confirm: 'DELETE', password: 'wrong' }).expect(400);
    await u.delete('/me', { confirm: 'DELETE', password: PASSWORD }).expect(204);
    await u.get('/me').expect(401);
    const row = await db.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row).toMatchObject({ status: 'DELETED', passwordHash: null }); expect(row.email).not.toBe(u.email);
    expect(await db.mediaItem.count({ where: { userId: u.id } })).toBe(0);
  });
});
describe('permissions', () => {
  it('keeps customers and administrators apart', async () => {
    const [u, a] = [await newUser(), await newAdmin('SUPER_ADMIN')];
    await request(app).get(`${v}/admin/users`).set('authorization', `Bearer ${u.token}`).expect(401);
    await request(app).get(`${v}/me`).set('authorization', `Bearer ${a.token}`).expect(401);
    expect(a.cookie).toMatch(/Path=\/api\/v1\/admin\/auth;.*HttpOnly/);
  });
  it('enforces each role', async () => {
    const id = (await newUser()).id;
    const roles = { VIEWER: await newAdmin('VIEWER'), SUPPORT: await newAdmin('SUPPORT'), FINANCE: await newAdmin('FINANCE'), ADMIN: await newAdmin('ADMIN') };
    await roles.VIEWER.get('/users').expect(200); await roles.VIEWER.patch(`/users/${id}`, { status: 'SUSPENDED' }).expect(403);
    await roles.VIEWER.patch('/settings', { values: {} }).expect(403);
    await roles.SUPPORT.post(`/payments/${id}/refund`, { reason: 'test' }).expect(403); await roles.SUPPORT.get('/payments').expect(403);
    await roles.FINANCE.get('/payments').expect(200); await roles.FINANCE.patch('/settings', { values: {} }).expect(403);
    await roles.ADMIN.patch('/settings', { values: {} }).expect(200); await roles.ADMIN.get('/admins').expect(403);
  });
  it('hides one customer\'s items from another', async () => {
    const [a, b] = [await newUser(), await newUser()]; const m = await validate(a, '/a.mp4');
    await b.post('/downloads', { mediaItemIds: [m.id] }).expect(404);
    const j = (await a.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0];
    await b.post(`/downloads/${j}/cancel`).expect(404); await a.post(`/downloads/${j}/cancel`).expect(204);
  });
});
