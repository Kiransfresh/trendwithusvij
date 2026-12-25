import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { seed } from '../src/cli/seed-data.js';
import { oembed } from '../src/media/adapters/oembed.js';
import { hashPassword, hmacHex } from '../src/lib/crypto.js';
import { db } from '../src/lib/db.js';
import { redis } from '../src/lib/redis.js';
import { startWorkers } from '../src/queue/start.js';
import { closeQueues } from '../src/queue/queues.js';
import type { AdminRole } from '../generated/prisma/index.js';

export { db, redis };
/** Stands in for the public oEmbed services, so that tests never leave this computer. */
export const posts = new Map<string, { status: number; body?: Record<string, unknown> }>();
oembed.get = async (_service, post) => posts.get(post);
export const app = createApp();
export const MEDIA = 'http://127.0.0.1:45871';
export const RIGHTS = { rightsBasis: 'OWN_CONTENT', rightsConfirmed: true };
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000154a24f5f0000000049454e44ae426082', 'hex')]);
export const mp4 = Buffer.concat([Buffer.from('0000001c667479706d703432000000006d70343269736f6d61766331', 'hex'), Buffer.alloc(200_000, 7)]);
/** A tag with a large picture, so the first part holds no sound. */
export const mp3 = Buffer.concat([Buffer.from('49443304000000007f76', 'hex'), Buffer.alloc(30_000, 1)]);
export const hits: Record<string, number> = {};

const media = http.createServer((q, r) => {
  const p = new URL(q.url!, MEDIA).pathname;
  hits[p] = (hits[p] ?? 0) + 1;
  const probe = !!q.headers.range;
  const send = (type: string, b: Buffer) => { r.writeHead(200, { 'content-type': type, 'content-length': b.length }); r.end(b); };
  if (p.endsWith('.mp3')) return send('audio/mpeg', mp3);
  if (p.endsWith('.png')) return send('image/png', png);
  if (p === '/page.html' || p === '/fake.mp4') return send('video/mp4', Buffer.from('<!doctype html><html><script>1</script></html>'));
  if (p === '/to-youtube.mp4') { r.writeHead(302, { location: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }); return r.end(); }
  if (p === '/to-metadata.mp4') { r.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }); return r.end(); }
  if (p === '/gone.mp4' && !probe) { r.writeHead(404); return r.end(); }
  if (p === '/broken.mp4' && !probe) { r.writeHead(500); return r.end(); }
  if (p === '/flaky.mp4' && !probe && hits[p] === 2) { r.writeHead(503); return r.end(); }
  if (p === '/cut.mp4' && !probe) { r.writeHead(200, { 'content-length': mp4.length }); r.write(mp4.subarray(0, 50_000)); return setTimeout(() => r.destroy(), 50); }
  if (p === '/swap.mp4' && !probe) return send('image/png', png);
  if (p === '/slow.mp4' && !probe) { r.writeHead(200, { 'content-type': 'video/mp4', 'content-length': mp4.length }); r.write(mp4.subarray(0, 100_000)); return; }
  if (p.endsWith('.mp4')) return send('video/mp4', mp4);
  r.writeHead(404); r.end();
});

/** Stands in for media-worker/worker.py: checks the signature and answers with what a test has prepared. */
export const pages = new Map<string, Record<string, unknown>>();
const mediaWorker = http.createServer(async (q, r) => {
  let raw = ''; for await (const c of q) raw += c;
  const out = (s: number, o: unknown) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.url === '/health') return out(200, { status: 'ok', version: '2026.12.12', sites: { INTERNET_ARCHIVE: true }, uptimeSeconds: 1, done: 0, refused: 0 });
  if (q.headers['x-signature'] !== hmacHex(process.env.MEDIA_WORKER_SECRET!, `${q.headers['x-time']}.${raw}`)) return out(401, {});
  const { url } = JSON.parse(raw) as { url: string };
  hits[url] = (hits[url] ?? 0) + 1;
  out(200, pages.get(url) ?? { error: { code: 'SOURCE_NOT_FOUND', message: 'There is no public media at this link.', transient: false } });
});

/** Stands in for api.razorpay.com. */
export const rzpState = { orders: new Map<string, { amount: number }>(), payments: new Map<string, Record<string, unknown>>(), refunds: 0 };
const razorpay = http.createServer(async (q, r) => {
  let raw = ''; for await (const c of q) raw += c;
  const b = raw ? JSON.parse(raw) : {};
  const out = (s: number, o: unknown) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  const [, , kind, id, act] = q.url!.split('/');
  if (kind === 'orders') { const oid = `order_${randomUUID().slice(0, 14)}`; rzpState.orders.set(oid, b); return out(200, { id: oid }); }
  const p = rzpState.payments.get(id!);
  if (!p) return out(400, { error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' } });
  if (act === 'refund') { rzpState.refunds++; return out(200, { id: `rfnd_${randomUUID().slice(0, 12)}`, payment_id: id, amount: b.amount, status: 'processed' }); }
  if (act === 'capture') p.status = 'captured';
  out(200, p);
});

let stop: (() => Promise<void>) | undefined;
export async function setup(workers = false) {
  await seed();
  await Promise.all([[media, 45871], [razorpay, 45872], [mediaWorker, 45876]].map(([s, port]) => new Promise<void>((ok, no) => (s as http.Server).once('error', no).listen(port as number, '127.0.0.1', ok))));
  if (workers) stop = await startWorkers();
}
export async function teardown() {
  await stop?.();
  for (const s of [media, razorpay, mediaWorker]) { s.closeAllConnections(); await new Promise((ok) => s.close(ok)); }
  await closeQueues(); await db.$disconnect(); redis?.disconnect();
}
export const port = () => (media.address() as AddressInfo).port;

const ip = () => `198.51.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
export const PASSWORD = 'correct horse battery';
function client(token: string, base: string) {
  const from = ip();
  const go = (m: 'get' | 'post' | 'patch' | 'delete' | 'put') => (p: string, body?: object) => {
    const r = request(app)[m](`/api/v1${base}${p}`).set('authorization', `Bearer ${token}`).set('x-forwarded-for', from);
    return body ? r.send(body) : r;
  };
  return { get: go('get'), post: go('post'), patch: go('patch'), delete: go('delete'), put: go('put'), token };
}
export async function newUser(plan?: 'DAILY_MINI' | 'DAILY_UNLIMITED') {
  const email = `${randomUUID()}@example.com`;
  const r = await request(app).post('/api/v1/auth/register').set('x-client', 'mobile').set('x-forwarded-for', ip()).send({ email, password: PASSWORD, name: 'Test User' }).expect(201);
  const id = r.body.user.id as string;
  if (plan) {
    const p = await db.plan.findUniqueOrThrow({ where: { code: plan } });
    await db.subscription.create({ data: { userId: id, planId: p.id, startsAt: new Date(Date.now() - 1000), expiresAt: new Date(Date.now() + 86_400_000) } });
  }
  return { ...client(r.body.accessToken, ''), id, email, refreshToken: r.body.refreshToken as string };
}
export async function newAdmin(role: AdminRole) {
  const email = `${randomUUID()}@example.com`;
  const a = await db.admin.create({ data: { email, name: role, role, passwordHash: await hashPassword(PASSWORD) } });
  const r = await request(app).post('/api/v1/admin/auth/login').set('x-forwarded-for', ip()).send({ email, password: PASSWORD }).expect(200);
  return { ...client(r.body.accessToken, '/admin'), id: a.id, email, cookie: r.get('set-cookie')![0]! };
}
type U = Awaited<ReturnType<typeof newUser>>;
export async function validate(u: U, path: string) { return (await u.post('/media/validate', { url: path.startsWith('http') ? path : MEDIA + path, ...RIGHTS }).expect(201)).body; }
export async function queue(u: U, path: string) { const m = await validate(u, path); const r = await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201); return r.body.accepted[0] as string; }
export async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 15_000): Promise<T> {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) { const v = await f(); if (v) return v; }
  throw new Error('Timed out waiting');
}
export const settled = (id: string) => until(async () => { const j = await db.downloadJob.findUniqueOrThrow({ where: { id } }); return ['COMPLETED', 'FAILED', 'CANCELLED'].includes(j.status) && j; });
export function webhook(event: string, payload: object, secret = 'fake-hook') {
  const raw = JSON.stringify({ event, payload });
  return request(app).post('/api/v1/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-signature', hmacHex(secret, raw)).send(raw);
}
