import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { istDate } from '../src/lib/time.js';
import { NOT_AVAILABLE } from '../src/media/policy.js';
import { app, db, hits, MEDIA, mp4, newAdmin, newUser, queue, RIGHTS, settled, setup, teardown, until, validate, pages, posts } from './helpers.js';
beforeAll(() => setup(true)); afterAll(teardown);
const used = (userId: string) => db.usageLog.count({ where: { userId } });
async function pretendUsed(userId: string, planCode: string, n: number, usageDate = istDate()) {
  await db.usageLog.createMany({ data: Array.from({ length: n }, () => ({ id: randomUUID(), userId, planCode, usageDate, kind: 'VIDEO' as const, sizeBytes: 1 })) });
}

describe('link checks', () => {
  it('requires a rights confirmation', async () => { const u = await newUser(); await u.post('/media/validate', { url: `${MEDIA}/a.mp4` }).expect(400); await u.post('/media/validate', { url: `${MEDIA}/a.mp4`, rightsBasis: 'OWN_CONTENT', rightsConfirmed: false }).expect(400); });
  it('identifies media by content, not by name or header', async () => {
    const u = await newUser('DAILY_UNLIMITED');
    expect(await validate(u, '/a.mp4')).toMatchObject({ status: 'AUTHORIZED', kind: 'VIDEO', sizeBytes: mp4.length });
    expect(await validate(u, '/p.png')).toMatchObject({ status: 'AUTHORIZED', kind: 'IMAGE' });
    expect((await validate(u, '/fake.mp4')).status).toBe('UNSUPPORTED');
  });
  it('never treats platform links as downloadable', async () => {
    const u = await newUser('DAILY_UNLIMITED');
    for (const [url, status] of [['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'METADATA_ONLY'], ['https://youtu.be/dQw4w9WgXcQ', 'METADATA_ONLY'], ['https://rr1.sn-x.googlevideo.com/videoplayback', 'METADATA_ONLY'], ['https://www.instagram.com/reel/abc/', 'UNAUTHORIZED'], ['https://video.xx.fbcdn.net/v/a.mp4', 'UNAUTHORIZED'], ['https://www.tiktok.com/@a/video/1', 'UNAUTHORIZED']] as const) {
      const m = await validate(u, url); expect([url, m.status]).toEqual([url, status]);
      expect((await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.rejected[0].code).toBe('NOT_AUTHORIZED');
    }
    expect(await used(u.id)).toBe(0);
  });
  it('shows public posts of any creator in the official player, without a connected account', async () => {
    const u = await newUser();
    posts.set('https://www.youtube.com/watch?v=pubLic12345', { status: 200, body: { title: 'Me at the zoo', author_name: 'jawed', thumbnail_url: 'https://i.ytimg.com/vi/a/hq.jpg' } });
    posts.set('https://www.youtube.com/watch?v=limiTed1234', { status: 401 }); posts.set('https://www.youtube.com/watch?v=misSing1234', { status: 404 });
    posts.set('https://x.com/i/status/20', { status: 200, body: { author_name: 'jack', thumbnail_url: 'javascript:alert(1)' } });
    const yt = await validate(u, 'https://youtu.be/pubLic12345');
    expect(yt).toMatchObject({ outcome: 'PREVIEW_AVAILABLE', title: 'Me at the zoo', author: 'jawed', thumbnailUrl: 'https://i.ytimg.com/vi/a/hq.jpg', embedUrl: 'https://www.youtube-nocookie.com/embed/pubLic12345', previewUrl: null, statusReason: NOT_AVAILABLE, resolution: { access: 'PUBLIC', metadata: true, permission: 'PLATFORM_RESTRICTED', downloadable: false } });
    expect(await validate(u, 'https://youtu.be/limiTed1234')).toMatchObject({ outcome: 'CREATOR_PERMISSION_REQUIRED', embedUrl: null, resolution: { access: 'LIMITED', permission: 'CREATOR' } });
    expect(await validate(u, 'https://youtu.be/misSing1234')).toMatchObject({ outcome: 'UNSUPPORTED_URL', embedUrl: null, statusCode: 'POST_NOT_FOUND' });
    expect(await validate(u, 'https://twitter.com/jack/status/20?s=1')).toMatchObject({ outcome: 'PREVIEW_AVAILABLE', title: 'Post by jack', author: 'jack', thumbnailUrl: null, embedUrl: expect.stringContaining('id=20') });
    for (const [url, player] of [['https://www.instagram.com/reel/AbC_1-x/?igsh=1', 'https://www.instagram.com/p/AbC_1-x/embed/'], ['https://www.facebook.com/page/videos/123', 'https://www.facebook.com/plugins/video.php?href='], ['https://www.linkedin.com/posts/a_b-activity-7123456789012345678-Ab', 'https://www.linkedin.com/embed/feed/update/urn:li:activity:7123456789012345678']] as const) {
      const m = await validate(u, url); expect(m).toMatchObject({ outcome: 'PREVIEW_AVAILABLE', resolution: { access: 'UNKNOWN', downloadable: false } }); expect(m.embedUrl).toContain(player);
      expect((await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.rejected[0].code).toBe('NOT_AUTHORIZED');
    }
    expect(await validate(u, 'https://www.facebook.com/share/v/1ECxtF5C6d/')).toMatchObject({ outcome: 'PLATFORM_DOWNLOAD_RESTRICTED', embedUrl: null, nextStep: expect.any(String) });
    expect(await validate(u, 'https://www.tiktok.com/@a/video/1')).toMatchObject({ outcome: 'PLATFORM_DOWNLOAD_RESTRICTED', embedUrl: null });
    expect(await validate(u, '/public.mp4')).toMatchObject({ outcome: 'READY_TO_DOWNLOAD', embedUrl: null, resolution: { access: 'PUBLIC', permission: 'ALLOWED', format: 'video/mp4', downloadable: true } });
    expect(await validate(u, '/fake.mp4')).toMatchObject({ outcome: 'UNSUPPORTED_URL' });
  });
  it('saves the file behind a page of a service that permits downloads, and only of those', async () => {
    const u = await newUser(), a = await newAdmin('SUPER_ADMIN'), page = `https://archive.org/details/item-${randomUUID()}`;
    pages.set(page, { url: `${MEDIA}/archive.mp4`, title: 'Big Buck Bunny', author: 'Blender', thumbnailUrl: 'https://archive.org/t.jpg' });
    const m = await validate(u, page);
    expect(m).toMatchObject({ outcome: 'READY_TO_DOWNLOAD', title: 'Big Buck Bunny', author: 'Blender', kind: 'VIDEO', sizeBytes: mp4.length, platform: { code: 'INTERNET_ARCHIVE' }, previewUrl: null });
    const id = (await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0];
    expect(await settled(id)).toMatchObject({ status: 'COMPLETED' }); expect((await db.downloadFile.findFirstOrThrow({ where: { jobId: id } })).sizeBytes).toBe(BigInt(mp4.length));
    pages.set('https://framatube.org/w/kkGMgK9ZtnKfYAgn', { error: { code: 'DOWNLOADS_OFF', message: 'The creator has not allowed downloads of this video.', transient: false } });
    expect(await validate(u, 'https://framatube.org/w/kkGMgK9ZtnKfYAgn')).toMatchObject({ outcome: 'CREATOR_PERMISSION_REQUIRED', statusReason: 'The creator has not allowed downloads of this video.' });
    expect(await validate(u, 'https://media.ccc.de/v/none')).toMatchObject({ outcome: 'CHECK_FAILED', statusCode: 'SOURCE_NOT_FOUND' });
    // A page may not lead to a platform that forbids downloads, and those platforms never reach the worker.
    pages.set(`${page}-yt`, { url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }); expect((await validate(u, `${page}-yt`)).status).toBe('UNAUTHORIZED');
    for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.instagram.com/reel/abc/', 'https://www.facebook.com/reel/1', 'https://x.com/a/status/1']) { await validate(u, url); expect(hits[url]).toBeUndefined(); }
    // The administrator can switch a service off, also for items that were already checked.
    const list = (await a.get('/platforms')).body, p = list.items.find((x: { code: string }) => x.code === 'INTERNET_ARCHIVE'); expect(list.mediaWorker).toMatchObject({ status: 'ok' });
    const again = await validate(u, page); await a.patch(`/platforms/${p.id}`, { enabled: false }).expect(200);
    try {
      expect((await validate(u, page)).outcome).toBe('PLATFORM_DOWNLOAD_RESTRICTED');
      const r = (await u.post('/downloads', { mediaItemIds: [again.id] })).body; if (r.accepted[0]) expect(await settled(r.accepted[0])).toMatchObject({ status: 'FAILED', errorCode: 'PLATFORM_NOT_PERMITTED' });
    } finally { await a.patch(`/platforms/${p.id}`, { enabled: true }); }
  });
  it('re-checks every redirect', async () => {
    const u = await newUser();
    expect((await validate(u, '/to-youtube.mp4')).status).toBe('UNAUTHORIZED');
    expect(['UNAUTHORIZED', 'UNSUPPORTED']).toContain((await validate(u, '/to-metadata.mp4')).status);
  });
  it('blocks a public hostname that resolves to a private address', async () => {
    const m = await validate(await newUser(), 'https://localtest.me/a.mp4'); expect(m.status).not.toBe('AUTHORIZED');
  });
});
describe('downloads', () => {
  it('stores the exact file, counts it once and shows it in the gallery', async () => {
    const u = await newUser(); const j = await settled(await queue(u, '/ok.mp4'));
    expect(j).toMatchObject({ status: 'COMPLETED', progress: 100 }); expect(await used(u.id)).toBe(1);
    const f = (await u.get('/files?kind=VIDEO').expect(200)).body.items[0];
    const { url } = (await u.get(`/files/${f.id}/link`).expect(200)).body;
    const r = await request(app).get(url).buffer().parse((s, cb) => { const c: Buffer[] = []; s.on('data', (d) => c.push(d)); s.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(r.body.equals(mp4)).toBe(true); expect(r.headers['content-disposition']).toMatch(/^attachment/); expect(r.headers['content-security-policy']).toContain('sandbox');
    await request(app).get(url.slice(0, -2) + 'zz').expect(403);
    await u.delete(`/files/${f.id}`).expect(204); await request(app).get(url).expect(404);
  });
  it('fails permanent errors at once and does not count them', async () => {
    const u = await newUser();
    expect(await settled(await queue(u, '/gone.mp4'))).toMatchObject({ status: 'FAILED', errorCode: 'SOURCE_NOT_FOUND', attempts: 1 });
    expect(await settled(await queue(u, '/swap.mp4'))).toMatchObject({ status: 'FAILED', errorCode: 'TYPE_CHANGED' });
    expect(await used(u.id)).toBe(0);
  });
  it('retries temporary errors', async () => {
    const u = await newUser();
    expect(await settled(await queue(u, '/flaky.mp4'))).toMatchObject({ status: 'COMPLETED', attempts: 2 }); expect(hits['/flaky.mp4']).toBe(3); expect(await used(u.id)).toBe(1);
    expect(await settled(await queue(u, '/broken.mp4'))).toMatchObject({ status: 'FAILED', attempts: 3 });
    expect(await settled(await queue(u, '/cut.mp4'))).toMatchObject({ status: 'FAILED', attempts: 3 }); expect(await used(u.id)).toBe(1);
  });
  it('cancels a running download without counting it', async () => {
    const u = await newUser(); const id = await queue(u, '/slow.mp4');
    await until(async () => (await db.downloadJob.findUniqueOrThrow({ where: { id } })).progress > 0);
    await u.post(`/downloads/${id}/cancel`).expect(204);
    await new Promise((r) => setTimeout(r, 500));
    expect((await db.downloadJob.findUniqueOrThrow({ where: { id } })).status).toBe('CANCELLED'); expect(await used(u.id)).toBe(0); expect(await db.downloadFile.count({ where: { userId: u.id } })).toBe(0);
  });
});
describe('plan limits', () => {
  it('stops Free at 20 videos for the life of the account', async () => {
    const u = await newUser(); await pretendUsed(u.id, 'FREE', 19, '2020-01-01');
    expect((await settled(await queue(u, '/n20.mp4'))).status).toBe('COMPLETED');
    const m = await validate(u, '/n21.mp4'); expect((await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.rejected[0].code).toBe('LIMIT_REACHED');
    const img = await validate(u, '/p.png'); expect((await u.post('/downloads', { mediaItemIds: [img.id] })).body.accepted).toHaveLength(1);
  });
  it('gives Daily Mini 49 a day and resets by date', async () => {
    const u = await newUser('DAILY_MINI'); await pretendUsed(u.id, 'DAILY_MINI', 49, '2020-01-01');
    expect((await u.get('/me')).body.usage.video).toMatchObject({ dailyLimit: 49, remaining: 49 });
    await pretendUsed(u.id, 'DAILY_MINI', 48);
    const ids = [(await validate(u, '/m1.mp4')).id, (await validate(u, '/m2.mp4')).id];
    const r = (await u.post('/downloads', { mediaItemIds: ids }).expect(201)).body;
    expect(r.accepted).toHaveLength(1); expect(r.rejected).toMatchObject([{ code: 'LIMIT_REACHED' }]);
  });
  it('cannot be raced past the limit', async () => {
    const u = await newUser(); await pretendUsed(u.id, 'FREE', 18);
    const ids: string[] = []; for (let i = 0; i < 6; i++) ids.push((await validate(u, `/r${i}.mp4`)).id);
    const rs = await Promise.all(ids.map((id) => u.post('/downloads', { mediaItemIds: [id] })));
    expect(rs.reduce((n, r) => n + (r.body.accepted?.length ?? 0), 0)).toBe(2);
  });
  it('applies the published fair-use ceiling to Unlimited', async () => {
    const u = await newUser('DAILY_UNLIMITED'); await pretendUsed(u.id, 'DAILY_UNLIMITED', 500);
    const m = await validate(u, '/f.mp4'); expect((await u.post('/downloads', { mediaItemIds: [m.id] })).body.rejected[0].code).toBe('LIMIT_REACHED');
  });
  it('keeps paid features on paid plans', async () => {
    const u = await newUser(); await u.post('/media/bulk', { urls: [`${MEDIA}/a.mp4`], ...RIGHTS }).expect(403); await u.get('/files?kind=VIDEO&search=a').expect(403);
    const p = await newUser('DAILY_UNLIMITED'); await p.get('/files?kind=VIDEO&search=a&sort=name').expect(200);
  });
});
describe('bulk import', () => {
  it('checks each link of a CSV and queues only the authorized ones', async () => {
    const u = await newUser('DAILY_MINI');
    const csv = `name,url\nA,${MEDIA}/b1.mp4\nB,${MEDIA}/b2.png\nC,https://youtu.be/dQw4w9WgXcQ\nD,${MEDIA}/fake.mp4\nE,https://10.0.0.1/x.mp4\nA,${MEDIA}/b1.mp4`;
    const r = await u.post('/media/bulk/file').attach('file', Buffer.from(csv), 'links.csv').field('rightsBasis', 'OWN_CONTENT').field('rightsConfirmed', 'true').expect(202);
    expect(r.body.totalCount).toBe(5);
    const b = await until(async () => { const x = (await u.get(`/media/batches/${r.body.id}`)).body; return x.status === 'READY' && x; });
    expect(b.items.map((i: { status: string }) => i.status).sort()).toEqual(['AUTHORIZED', 'AUTHORIZED', 'METADATA_ONLY', 'UNAUTHORIZED', 'UNSUPPORTED']);
    const s = (await u.post(`/media/batches/${b.id}/start`).expect(201)).body; expect(s.accepted).toHaveLength(2);
    for (const id of s.accepted) expect((await settled(id)).status).toBe('COMPLETED'); expect(await used(u.id)).toBe(2);
  });
  it('rejects oversized lists and wrong file types', async () => {
    const u = await newUser('DAILY_MINI'); await u.post('/media/bulk', { urls: Array.from({ length: 101 }, (_, i) => `https://a.example.com/${i}`), ...RIGHTS }).expect(400);
    await u.post('/media/bulk/file').attach('file', Buffer.from('x'), 'a.exe').field('rightsBasis', 'OWN_CONTENT').field('rightsConfirmed', 'true').expect(400);
  });
  it('accepts creator exports and refuses disguised files', async () => {
    const u = await newUser();
    expect((await u.post('/media/exports').attach('file', mp4, 'मेरा video.mp4').field('rightsConfirmed', 'true').expect(201)).body).toMatchObject({ kind: 'VIDEO', filename: 'मेरा video.mp4' });
    await u.post('/media/exports').attach('file', Buffer.from('<html></html>'), 'x.mp4').field('rightsConfirmed', 'true').expect(400);
  });
});
describe('queue controls', () => {
  it('pauses, resumes, reports workers and records who did it', async () => {
    const [u, a] = [await newUser(), await newAdmin('ADMIN')];
    await a.post('/queues/downloads/pause').expect(204); await new Promise((r) => setTimeout(r, 300));
    const id = await queue(u, '/q.mp4'); await new Promise((r) => setTimeout(r, 500));
    expect((await db.downloadJob.findUniqueOrThrow({ where: { id } })).status).toBe('QUEUED');
    const q = (await a.get('/queues').expect(200)).body; expect(q.queues[0]).toMatchObject({ name: 'downloads', paused: true }); expect(q.workers.some((w: { online: boolean }) => w.online)).toBe(true);
    await a.post('/queues/downloads/resume').expect(204); expect((await settled(id)).status).toBe('COMPLETED');
    expect(await db.auditLog.count({ where: { adminId: a.id, action: { startsWith: 'queue.' } } })).toBe(2);
  });
});
