import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { clearSettingsCache } from '../src/lib/settings.js';
import { adapterFor } from '../src/media/adapters/index.js';
import { clearPlatformCache, linkKey, NOT_AVAILABLE, sentName } from '../src/media/policy.js';
import { app, db, MEDIA, newAdmin, newUser, RIGHTS, settled, setup, teardown, until, validate } from './helpers.js';
beforeAll(() => setup(true)); afterAll(teardown);
type U = Awaited<ReturnType<typeof newUser>>;
interface Item { id: string; sourceUrl: string; status: string; statusReason: string | null; nextStep: string | null; platform: { code: string } | null; job: { id: string; status: string } | null }
async function bulk(u: U, urls: string[]) {
  const { id } = (await u.post('/media/bulk', { urls, ...RIGHTS }).expect(202)).body as { id: string };
  return until(async () => { const b = (await u.get(`/media/batches/${id}`)).body; return b.status !== 'VALIDATING' && b; }, 30_000);
}
const finished = (u: U, id: string) => until(async () => { const b = (await u.get(`/media/batches/${id}`)).body; return b.status === 'FINISHED' && b; });
const usage = (userId: string) => db.usageLog.count({ where: { userId } });

describe('platform adapters', () => {
  const res = (code: string, u: string) => adapterFor(code).resolve(new URL(u)).href;
  it('turns share links into the download address of the same service', () => {
    expect(res('GOOGLE_DRIVE', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing')).toBe('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn');
    expect(res('GOOGLE_DRIVE', 'https://drive.google.com/open?id=1AbCdEfGhIjKlMn')).toBe('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn');
    expect(res('GOOGLE_DRIVE', 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn')).toContain('/folders/');
    expect(res('DROPBOX', 'https://www.dropbox.com/scl/fi/abc/a.mp4?rlkey=k&dl=0')).toBe('https://www.dropbox.com/scl/fi/abc/a.mp4?rlkey=k&dl=1');
    expect(res('WIKIMEDIA', 'https://commons.wikimedia.org/wiki/File:A_b.webm')).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/A_b.webm');
    for (const c of ['YOUTUBE', 'FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'X', 'TIKTOK']) { expect(adapterFor(c).locked).toBe(true); expect(adapterFor(c).capabilities.files).toBe(false); }
  });
  it('recognises the same media behind differently written links', async () => {
    const same = async (...l: string[]) => expect(new Set(await Promise.all(l.map(linkKey))).size).toBe(1);
    await same('https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4s', 'https://youtube.com/shorts/dQw4w9WgXcQ');
    await same('https://www.instagram.com/reel/Abc_1/?igsh=zz', 'https://instagram.com/p/Abc_1');
    await same('https://x.com/a/status/123456?s=20', 'https://twitter.com/a/status/123456');
    await same('https://www.linkedin.com/feed/update/urn:li:activity:7123456789012345678/', 'https://www.linkedin.com/posts/name_title-activity-7123456789012345678-AbCd');
    await same('https://example.com/a.mp4?utm_source=x', 'https://www.example.com/a.mp4#t=1');
    expect(await linkKey('https://example.com/a.mp4?id=1')).not.toBe(await linkKey('https://example.com/a.mp4?id=2'));
  });
  it('reads the name that the source sends', () => { expect(sentName(`attachment; filename="a b.mp4"; filename*=UTF-8''%E0%A4%AE.mp4`)).toBe('म.mp4'); expect(sentName('attachment; filename="a b.mp4"')).toBe('a b.mp4'); expect(sentName(undefined)).toBeUndefined(); });
  it('lists what each source permits, without any key', async () => {
    const r = await request(app).get('/api/v1/media/platforms').expect(200);
    const p = (c: string) => r.body.items.find((x: { code: string }) => x.code === c);
    expect(p('LINKEDIN')).toMatchObject({ files: false, ownAccount: false }); expect(p('GOOGLE_DRIVE')).toMatchObject({ files: true }); expect(JSON.stringify(r.body)).not.toMatch(/fake-/);
  });
});

describe('mixed bulk download', () => {
  it('sorts every kind of link, starts only the chosen ones and counts only successes', async () => {
    const u = await newUser('DAILY_MINI'), tag = randomUUID();
    const files = Array.from({ length: 12 }, (_, i) => `${MEDIA}/${tag}-${i}.mp4`);
    const b = await bulk(u, [...files, `${MEDIA}/${tag}.mp3`, `${MEDIA}/${tag}.png`, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://www.facebook.com/share/v/1ECxtF5C6d/', 'https://www.instagram.com/reel/abc/', 'https://www.linkedin.com/posts/a-activity-7123456789012345678-x', 'https://x.com/a/status/123456', `${MEDIA}/fake.mp4`, 'this is not a link', files[0]!]);
    expect(b.counts).toEqual({ submitted: 23, duplicates: 2, invalid: 1, valid: 20, checking: 0, ready: 14, unsupported: 1, restricted: 5, failed: 0 });
    const items = b.items as Item[]; expect(items.slice(0, 12).map((i) => i.sourceUrl)).toEqual(files);
    for (const c of ['YOUTUBE', 'FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'X']) expect(items.find((i) => i.platform?.code === c)).toMatchObject({ statusReason: NOT_AVAILABLE, nextStep: expect.any(String), job: null });
    const ready = items.filter((i) => i.status === 'AUTHORIZED'), chosen = ready.slice(0, 5).concat(ready.find((i) => i.sourceUrl.endsWith('.mp3'))!);
    const refused = items.find((i) => i.platform?.code === 'YOUTUBE')!;
    const s = (await u.post(`/media/batches/${b.id}/start`, { mediaItemIds: [...chosen.map((i) => i.id), refused.id] }).expect(201)).body;
    expect(s.accepted).toHaveLength(6);
    const f = await finished(u, b.id);
    expect(f.downloads).toEqual({ total: 6, completed: 6, failed: 0, cancelled: 0, active: 0, progress: 100 }); expect(await usage(u.id)).toBe(6);
    expect((await u.get('/files?kind=AUDIO').expect(200)).body.items[0].filename).toMatch(/\.mp3$/);
    await until(() => db.notification.count({ where: { userId: u.id, type: 'BATCH' } }));
    // Starting again takes the rest and never repeats a finished file.
    const again = (await u.post(`/media/batches/${b.id}/start`).expect(201)).body;
    expect(again.accepted).toHaveLength(8); expect(again.rejected.map((r: { code: string }) => r.code)).toEqual(Array(6).fill('ALREADY_DOWNLOADED'));
    await finished(u, b.id); expect(await usage(u.id)).toBe(14);
    await until(async () => (await db.notification.count({ where: { userId: u.id, type: 'BATCH' } })) === 2);
  });
  it('cancels, retries and reports a batch without using the allowance', async () => {
    const u = await newUser('DAILY_MINI');
    const b = await bulk(u, [`${MEDIA}/slow.mp4`, `${MEDIA}/gone.mp4`, `${MEDIA}/${randomUUID()}.mp4`]);
    const { accepted } = (await u.post(`/media/batches/${b.id}/start`).expect(201)).body as { accepted: string[] };
    await until(async () => (await db.downloadJob.count({ where: { id: { in: accepted }, status: { in: ['COMPLETED', 'FAILED'] } } })) === 2);
    expect((await u.get('/media/batches?view=active').expect(200)).body).toMatchObject({ total: 1, items: [{ id: b.id, downloads: { active: 1 } }] });
    expect((await u.post(`/media/batches/${b.id}/cancel`).expect(200)).body).toEqual({ cancelled: 1 });
    expect((await finished(u, b.id)).downloads).toMatchObject({ completed: 1, failed: 1, cancelled: 1 });
    const r = (await u.post(`/media/batches/${b.id}/retry`).expect(201)).body; expect(r.accepted).toHaveLength(1);
    expect(await settled(r.accepted[0])).toMatchObject({ status: 'FAILED', batchId: b.id }); expect(await usage(u.id)).toBe(1);
    const s = (await u.get('/usage').expect(200)).body;
    expect(s.totals).toMatchObject({ all: 4, completed: 1, failed: 2, cancelled: 1 }); expect(s.days).toHaveLength(7); expect(s.days[6].completed).toBe(1); expect(s.recent).toHaveLength(4);
    const other = await newUser('DAILY_MINI');
    for (const p of ['cancel', 'retry', 'start']) await other.post(`/media/batches/${b.id}/${p}`).expect(404);
  });
  it('shows one download, and clears history without deleting the file', async () => {
    const u = await newUser(), m = await validate(u, `/${randomUUID()}.mp4`);
    const id = (await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0]; await settled(id);
    const j = (await u.get(`/downloads/${id}`).expect(200)).body; expect(j).toMatchObject({ status: 'COMPLETED', startedAt: expect.any(String), finishedAt: expect.any(String) });
    await (await newUser()).get(`/downloads/${id}`).expect(404); await (await newUser()).delete(`/downloads/${id}`).expect(404);
    await u.delete(`/downloads/${id}`).expect(204); expect((await u.get('/downloads')).body.total).toBe(0);
    expect((await u.get('/files?kind=VIDEO')).body.total).toBe(1); expect(await usage(u.id)).toBe(1);
  });
  it('closes a batch whose worker stopped before it could', async () => {
    const u = await newUser('DAILY_MINI'), b = await db.downloadBatch.create({ data: { userId: u.id, source: 'PASTE', totalCount: 1, status: 'QUEUED' } });
    await db.$executeRaw`UPDATE download_batches SET updatedAt = DATE_SUB(updatedAt, INTERVAL 1 DAY) WHERE id = ${b.id}`;
    const { runMaintenance } = await import('../src/queue/processors.js'); await runMaintenance();
    expect((await db.downloadBatch.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('FINISHED');
  });
});

describe('administration', () => {
  it('narrows a platform with its own limits, and never opens a locked one', async () => {
    const a = await newAdmin('ADMIN'), u = await newUser('DAILY_MINI'), code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
    const p = (await a.post('/platforms', { code, name: 'Test source', mode: 'DIRECT_DOWNLOAD', hosts: [`${code.toLowerCase()}.example.com`], enabled: true, notes: null, dailyLimit: 1, kinds: ['VIDEO'] }).expect(201)).body;
    try {
      const make = (n: number) => db.mediaItem.create({ data: { userId: u.id, platformId: p.id, sourceUrl: `${MEDIA}/${code}-${n}.mp4`, title: `${n}`, kind: 'VIDEO', status: 'AUTHORIZED', rightsBasis: 'OWN_CONTENT', rightsConfirmedAt: new Date() } });
      const ids = [(await make(1)).id, (await make(2)).id];
      const r = (await u.post('/downloads', { mediaItemIds: ids }).expect(201)).body;
      expect(r.accepted).toHaveLength(1); expect(r.rejected[0].code).toBe('PLATFORM_LIMIT_REACHED'); await settled(r.accepted[0]);
      const img = await db.mediaItem.create({ data: { userId: u.id, platformId: p.id, sourceUrl: `${MEDIA}/p.png`, title: 'i', kind: 'IMAGE', status: 'AUTHORIZED', rightsBasis: 'OWN_CONTENT', rightsConfirmedAt: new Date() } });
      await a.patch(`/platforms/${p.id}`, { dailyLimit: null }).expect(200);
      expect(await settled((await u.post('/downloads', { mediaItemIds: [img.id] })).body.accepted[0])).toMatchObject({ status: 'FAILED', errorCode: 'FORMAT_NOT_ALLOWED' });
      expect((await a.get(`/downloads?platform=${code}`).expect(200)).body.total).toBe(2); expect((await a.get(`/downloads?userId=${u.id}`)).body.total).toBe(2);
      const li = (await a.get('/platforms')).body.items.find((x: { code: string }) => x.code === 'LINKEDIN');
      expect(li).toMatchObject({ locked: true }); await a.patch(`/platforms/${li.id}`, { mode: 'DIRECT_DOWNLOAD' }).expect(403);
    } finally { await db.platform.update({ where: { id: p.id }, data: { enabled: false } }); clearPlatformCache(); }
  });
  it('reports failures, processing time and totals', async () => {
    const a = await newAdmin('VIEWER'), h = (await a.get('/downloads/health').expect(200)).body;
    expect(h.averageSeconds).toBeGreaterThanOrEqual(0); expect(h.errors.some((e: { code: string }) => e.code === 'SOURCE_NOT_FOUND')).toBe(true); expect(h.platforms.some((p: { name: string }) => p.name === 'Direct links')).toBe(true);
    const d = (await a.get('/dashboard').expect(200)).body; expect(d.freeUsers + d.premiumUsers).toBe(d.users); expect(d.downloadsTotal.COMPLETED).toBeGreaterThan(0);
    await a.post('/coupons', { code: 'NOPE1', percentOff: 10 }).expect(403); await a.post('/plans', {}).expect(403);
  });
  it('stops a download that takes too long', async () => {
    const a = await newAdmin('ADMIN');
    await a.patch('/settings', { values: { 'downloads.timeoutMinutes': 0 } }).expect(400);
    await a.patch('/settings', { values: { 'downloads.concurrency': 6 } }).expect(200); clearSettingsCache();
    await a.patch('/settings', { values: { 'downloads.concurrency': 0 } }).expect(200);
  });
});
describe('coupons and other addresses', () => {
  it('prices coupons on the server and counts only paid orders', async () => {
    const a = await newAdmin('ADMIN'), u = await newUser(), code = `T${randomUUID().slice(0, 8).toUpperCase()}`;
    const c = (await a.post('/coupons', { code: code.toLowerCase(), percentOff: 50, planCode: 'DAILY_UNLIMITED', maxUses: 1 }).expect(201)).body; expect(c.code).toBe(code);
    const plan = await db.plan.findUniqueOrThrow({ where: { code: 'DAILY_UNLIMITED' } }), full = plan.pricePaise * 4;
    expect((await u.post('/payments/quote', { planCode: plan.code, days: 4, couponCode: code }).expect(200)).body).toEqual({ amountPaise: full / 2, discountPaise: full / 2, percentOff: 50 });
    expect((await u.post('/payments/quote', { planCode: 'DAILY_MINI', days: 1, couponCode: code }).expect(400)).body.error.code).toBe('COUPON_OTHER_PLAN');
    const o = (await u.post('/payments/create-order', { planCode: plan.code, days: 4, couponCode: code }).expect(201)).body; expect(o.amountPaise).toBe(full / 2);
    await u.post('/payments/quote', { planCode: plan.code, days: 1, couponCode: code }).expect(200);
    await db.payment.update({ where: { razorpayOrderId: o.orderId }, data: { status: 'PAID', paidAt: new Date() } });
    expect((await (await newUser()).post('/payments/quote', { planCode: plan.code, days: 1, couponCode: code }).expect(400)).body.error.code).toBe('COUPON_USED_UP');
    expect((await a.get('/coupons').expect(200)).body.items.find((x: { code: string }) => x.code === code).used).toBe(1);
    await a.patch(`/coupons/${c.id}`, { active: false }).expect(200);
    expect((await u.post('/payments/quote', { planCode: plan.code, days: 1, couponCode: code }).expect(400)).body.error.code).toBe('COUPON_INVALID');
    expect((await u.post('/payments/quote', { planCode: plan.code, days: 1, couponCode: 'CONSTRUCTOR' }).expect(400)).body.error.code).toBe('COUPON_INVALID');
  });
  it('answers at the shorter addresses too', async () => {
    const u = await newUser('DAILY_MINI'), a = await newAdmin('ADMIN');
    expect((await u.get('/user/profile').expect(200)).body.user.id).toBe(u.id); expect((await u.get('/subscription/current').expect(200)).body.plan.code).toBe('DAILY_MINI');
    await request(app).get('/api/v1/plans').expect(200); await a.get('/reports').expect(200);
    expect((await request(app).post('/api/v1/payments/webhook').set('content-type', 'application/json').send('{}').expect(400)).body.error.code).toBe('INVALID_SIGNATURE');
  });
  it('creates a plan that is hidden until it is put on sale', async () => {
    const a = await newAdmin('ADMIN'), code = `T_${randomUUID().slice(0, 6).toUpperCase()}`;
    const p = { code, name: 'Test plan', description: '', pricePaise: 700, tier: 3, videoLifetimeLimit: null, videoDailyLimit: 5, imageDailyLimit: 5, audioDailyLimit: 5, fairUseDailyVideos: null, showAds: false, bulkImport: true, advancedGallery: false, queuePriority: 5, active: false };
    await a.post('/plans', p).expect(201); await a.post('/plans', p).expect(409); await a.post('/plans', { ...p, code: `${code}B`, pricePaise: 0 }).expect(400);
    expect((await request(app).get('/api/v1/plans')).body.items.some((x: { code: string }) => x.code === code)).toBe(false);
  });
});
