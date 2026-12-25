import { createHmac } from 'node:crypto';
import http from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { decrypt } from '../src/lib/crypto.js';
import { app, db, MEDIA, newUser, settled, setup, teardown } from './helpers.js';

/** Stands in for graph.facebook.com. */
const PAGE = '1001', OTHER = '2002', IG = '3003';
type Obj = Record<string, unknown>;
let owner = '9000', pages: Obj[] = [], chosen: string[] = [], calls: { path: string; q: URLSearchParams }[] = [], expired = false;
const vid = (id: string, from = PAGE, more: Obj = {}) => ({ id, title: `Video ${id}`, source: `${MEDIA}/fb-${id}.mp4`, picture: 'https://example.com/t.jpg', permalink_url: `/page/videos/${id}/`, from: { id: from }, ...more });
const objects: Record<string, Obj> = {
  11: vid('11'), 12: vid('12', PAGE, { source: undefined }), 13: vid('13', OTHER),
  21: { id: '21', caption: 'Reel', media_type: 'VIDEO', media_url: `${MEDIA}/ig-21.mp4`, thumbnail_url: 'https://example.com/i.jpg', permalink: 'https://www.instagram.com/reel/x/', owner: { id: IG } },
  4004: { id: '4004', name: 'Business Page', access_token: 'K4', instagram_business_account: { id: '5005', username: 'biz.ig' } },
  22: { id: '22', media_type: 'CAROUSEL_ALBUM', owner: { id: IG } }, 23: { id: '23', media_type: 'VIDEO', media_url: `${MEDIA}/ig-23.mp4` },
};
const graph = http.createServer((q, r) => {
  const u = new URL(q.url!, 'http://x'), path = u.pathname.replace('/v27.0', ''), t = u.searchParams.get('access_token');
  calls.push({ path, q: u.searchParams });
  const out = (o: unknown, s = 200) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (path === '/oauth/access_token') {
    if (u.searchParams.get('client_secret') !== 'fake-meta-secret') return out({ error: { code: 1 } }, 400);
    if (u.searchParams.get('grant_type') === 'fb_exchange_token') return out({ access_token: 'LONG', expires_in: 5_184_000 });
    return u.searchParams.get('code') === 'good' ? out({ access_token: 'SHORT' }) : out({ error: { code: 100 } }, 400);
  }
  if (path === '/debug_token') return t === '1234567890|fake-meta-secret' && u.searchParams.get('input_token') === 'LONG' ? out({ data: { granular_scopes: [{ scope: 'pages_show_list', target_ids: chosen }, { scope: 'pages_read_engagement', target_ids: chosen }, { scope: 'instagram_basic', target_ids: [IG] }] } }) : out({ error: { code: 190 } }, 400);
  if (expired || u.searchParams.get('appsecret_proof') !== createHmac('sha256', 'fake-meta-secret').update(t ?? '').digest('hex')) return out({ error: { code: 190, message: `secret ${t}` } }, 400);
  if (path === '/me') return out({ id: owner });
  if (path === '/me/accounts') return out({ data: pages });
  if (path === `/${PAGE}/videos`) return t === 'PAGE-KEY' ? out({ data: [objects[11], objects[12], objects[13]], paging: { cursors: { after: 'c2' }, next: 'x' } }) : out({ error: { code: 10 } }, 403);
  if (path === `/${IG}/media`) return t === 'LONG' ? out({ data: [objects[21], objects[22]] }) : out({ error: { code: 10 } }, 403);
  const o = objects[path.slice(1)];
  return o ? out(o) : out({ error: { code: 100 } }, 400);
});
beforeAll(async () => { await setup(true); await new Promise<void>((ok) => graph.listen(45873, '127.0.0.1', ok)); });
afterAll(async () => { graph.closeAllConnections(); await new Promise((ok) => graph.close(ok)); await teardown(); });
beforeEach(() => { owner = String(Math.floor(Math.random() * 1e15)); expired = false; calls = []; chosen = []; pages = [{ id: PAGE, name: 'My Page', access_token: 'PAGE-KEY', instagram_business_account: { id: IG, username: 'my.ig' } }]; });

type U = Awaited<ReturnType<typeof newUser>>;
async function begin(u: U) { return new URL((await u.post('/accounts/meta/connect').expect(200)).body.url as string); }
async function connect(u: U) {
  const state = (await begin(u)).searchParams.get('state')!;
  await u.post('/accounts/meta/complete', { code: 'good', state }).expect(200);
  const items = (await u.get('/accounts').expect(200)).body.items as { id: string; displayName: string; platform: { code: string } }[];
  return { items, page: items.find((a) => a.platform.code === 'FACEBOOK')!, ig: items.find((a) => a.platform.code === 'INSTAGRAM')! };
}
const sign = (o: object, secret = 'fake-meta-secret') => { const p = Buffer.from(JSON.stringify(o)).toString('base64url'); return `${createHmac('sha256', secret).update(p).digest('base64url')}.${p}`; };
const callback = (what: string, signed_request: string) => request(app).post(`/api/v1/webhooks/meta/${what}`).type('form').send({ signed_request });

describe('connecting Facebook', () => {
  it('sends the person to Facebook with the configured permissions only', async () => {
    const url = await begin(await newUser());
    expect(url.origin + url.pathname).toBe('https://www.facebook.com/v27.0/dialog/oauth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: '1234567890', config_id: '555', response_type: 'code', redirect_uri: 'http://localhost:5175/connect/callback' });
    expect(url.href).not.toContain('secret');
  });
  it('adds each Page and its Instagram account, with encrypted keys that are never returned', async () => {
    const u = await newUser(), c = await connect(u);
    expect(c.items.map((i) => i.displayName).sort()).toEqual(['My Page', 'my.ig']);
    expect(JSON.stringify(c.items)).not.toMatch(/PAGE-KEY|LONG|TokenEnc/);
    const rows = await db.connectedAccount.findMany({ where: { userId: u.id } });
    const page = rows.find((r) => r.id === c.page.id)!, ig = rows.find((r) => r.id === c.ig.id)!;
    expect(page.accessTokenEnc).not.toContain('PAGE-KEY'); expect(decrypt(page.accessTokenEnc)).toBe('PAGE-KEY'); expect(page.tokenExpiresAt).toBeNull();
    expect(decrypt(ig.accessTokenEnc)).toBe('LONG'); expect(ig.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 50 * 86_400_000);
  });
  it('accepts a request once, and only from the person who began it', async () => {
    const a = await newUser(), b = await newUser();
    const s1 = (await begin(a)).searchParams.get('state')!;
    expect((await b.post('/accounts/meta/complete', { code: 'good', state: s1 }).expect(400)).body.error.code).toBe('INVALID_STATE');
    const s2 = (await begin(a)).searchParams.get('state')!;
    await a.post('/accounts/meta/complete', { code: 'good', state: s2 }).expect(200);
    await a.post('/accounts/meta/complete', { code: 'good', state: s2 }).expect(400);
    expect(await db.connectedAccount.count({ where: { userId: b.id } })).toBe(0);
  });
  it('says so when no Page was shared, and drops Pages that are no longer shared', async () => {
    const u = await newUser(); await connect(u);
    pages = [{ id: OTHER, name: 'New Page', access_token: 'K2' }];
    expect((await connect(u)).items.map((i) => i.displayName)).toEqual(['New Page']);
    pages = [];
    const state = (await begin(u)).searchParams.get('state')!;
    expect((await u.post('/accounts/meta/complete', { code: 'good', state }).expect(400)).body.error.code).toBe('NO_PAGES');
  });
  it('also reads chosen Pages that Facebook leaves out of its list', async () => {
    const u = await newUser(); chosen = [PAGE, '4004', '6006'];
    expect((await connect(u)).items.map((i) => i.displayName).sort()).toEqual(['Business Page', 'My Page', 'biz.ig', 'my.ig']);
    expect(calls.filter((c) => c.path === `/${PAGE}` || c.path === `/${IG}`)).toHaveLength(0); expect(calls.filter((c) => c.path === '/4004')).toHaveLength(1);
    pages = []; expect((await connect(u)).items.map((i) => i.displayName).sort()).toEqual(['Business Page', 'biz.ig']);
    chosen = ['6006']; const state = (await begin(u)).searchParams.get('state')!;
    expect((await u.post('/accounts/meta/complete', { code: 'good', state }).expect(400)).body.error.code).toBe('PAGE_NOT_READABLE');
    expect(await db.connectedAccount.count({ where: { userId: u.id } })).toBe(2);
  });
  it('refuses a bad code without repeating what Facebook said', async () => {
    const u = await newUser(), state = (await begin(u)).searchParams.get('state')!;
    const r = await u.post('/accounts/meta/complete', { code: 'bad', state }).expect(422);
    expect(r.body.error.code).toBe('META_ERROR');
  });
});
describe('importing', () => {
  it('lists only own videos that have a file', async () => {
    const u = await newUser(), c = await connect(u);
    const r = (await u.get(`/accounts/${c.page.id}/media`).expect(200)).body;
    expect(r).toEqual({ nextCursor: 'c2', items: [{ id: '11', title: 'Video 11', kind: 'VIDEO', thumbnailUrl: 'https://example.com/t.jpg' }] });
    await u.get(`/accounts/${c.page.id}/media?after=c2`).expect(200); expect(calls.at(-1)!.q.get('after')).toBe('c2');
    expect((await u.get(`/accounts/${c.ig.id}/media`).expect(200)).body.items.map((i: Obj) => i.id)).toEqual(['21']);
  });
  it('downloads a Page video and an Instagram reel, and counts each once', async () => {
    const u = await newUser(), c = await connect(u);
    for (const [a, id] of [[c.page.id, '11'], [c.ig.id, '21']]) {
      const m = (await u.post(`/accounts/${a}/media/${id}/import`).expect(201)).body;
      expect(m).toMatchObject({ status: 'AUTHORIZED', kind: 'VIDEO' }); expect(m.sourceUrl).toMatch(/^https:\/\/www\.(facebook|instagram)\.com\//);
      const j = (await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0];
      expect(await settled(j)).toMatchObject({ status: 'COMPLETED' });
    }
    expect(await db.usageLog.count({ where: { userId: u.id } })).toBe(2);
  });
  it("refuses other people's items, albums and items without a file", async () => {
    const u = await newUser(), c = await connect(u);
    for (const [a, id, code] of [[c.page.id, '13', 'NOT_OWNER'], [c.page.id, '12', 'SOURCE_NOT_FOUND'], [c.ig.id, '23', 'NOT_OWNER'], [c.ig.id, '22', 'SOURCE_NOT_FOUND']] as const)
      expect((await u.post(`/accounts/${a}/media/${id}/import`).expect(422)).body.error.code).toBe(code);
    const stranger = await newUser(); await stranger.get(`/accounts/${c.page.id}/media`).expect(404);
    expect(await db.mediaItem.count({ where: { userId: u.id } })).toBe(0);
  });
  it('refuses pasted links that are not in a connected account', async () => {
    const u = await newUser(); await connect(u);
    for (const url of ['https://www.facebook.com/watch/?v=99', 'https://fb.watch/abc/', 'https://www.instagram.com/reel/none/'])
      expect((await u.post('/media/validate', { url, rightsBasis: 'OWN_CONTENT', rightsConfirmed: true }).expect(201)).body.status).toBe('UNAUTHORIZED');
  });
  it('recognises pasted links to your own media, and nobody else\'s', async () => {
    const u = await newUser('DAILY_MINI'); await connect(u);
    const check = async (url: string) => (await u.post('/media/validate', { url, rightsBasis: 'OWN_CONTENT', rightsConfirmed: true }).expect(201)).body;
    expect(await check('https://www.instagram.com/p/x/?igsh=1')).toMatchObject({ status: 'AUTHORIZED', kind: 'VIDEO', title: 'Reel', previewUrl: null });
    const own = await check('https://www.facebook.com/reel/11'); expect(own).toMatchObject({ status: 'AUTHORIZED', title: 'Video 11' });
    for (const l of ['https://www.facebook.com/page/videos/13/', 'https://www.facebook.com/watch/?v=12', 'https://www.facebook.com/share/v/1ECxtF5C6d/', 'https://www.instagram.com/reel/other/']) expect((await check(l)).status).toBe('UNAUTHORIZED');
    expect(await settled((await u.post('/downloads', { mediaItemIds: [own.id] }).expect(201)).body.accepted[0])).toMatchObject({ status: 'COMPLETED' });
    const stranger = await newUser(); expect((await stranger.post('/media/validate', { url: 'https://www.facebook.com/reel/11', rightsBasis: 'OWN_CONTENT', rightsConfirmed: true })).body.status).toBe('UNAUTHORIZED');
  });
  it('imports several of your own items as one bulk download', async () => {
    const u = await newUser('DAILY_MINI'), c = await connect(u);
    await u.post(`/accounts/${c.page.id}/media/import`, { externalIds: ['11', '13'] }).expect(422);
    const r = (await u.post(`/accounts/${c.ig.id}/media/import`, { externalIds: ['21', '21'] }).expect(201)).body;
    expect(r.accepted).toHaveLength(1); expect(await settled(r.accepted[0])).toMatchObject({ status: 'COMPLETED', batchId: r.batchId });
    const free = await newUser(), f = await connect(free); await free.post(`/accounts/${f.ig.id}/media/import`, { externalIds: ['21'] }).expect(403);
  });
  it('asks to connect again when access has ended, and fails the job at once after disconnecting', async () => {
    const u = await newUser(), c = await connect(u);
    const m = (await u.post(`/accounts/${c.page.id}/media/11/import`).expect(201)).body;
    expired = true;
    const r = await u.get(`/accounts/${c.page.id}/media`).expect(422);
    expect(r.body.error.code).toBe('RECONNECT_REQUIRED'); expect(JSON.stringify(r.body)).not.toContain('PAGE-KEY');
    expired = false; await db.connectedAccount.update({ where: { id: c.ig.id }, data: { tokenExpiresAt: new Date(Date.now() - 1000) } });
    expect((await u.get(`/accounts/${c.ig.id}/media`).expect(422)).body.error.code).toBe('RECONNECT_REQUIRED');
    await u.delete(`/accounts/${c.page.id}`).expect(204);
    const j = (await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0];
    expect(await settled(j)).toMatchObject({ status: 'FAILED', errorCode: 'NOT_FOUND', attempts: 1 });
    expect(await db.usageLog.count({ where: { userId: u.id } })).toBe(0);
  });
});
describe('requests from Meta', () => {
  it('refuses forged, damaged and unsigned requests', async () => {
    const u = await newUser(); await connect(u);
    for (const s of [sign({ user_id: owner }, 'wrong'), `${sign({ user_id: owner })}x`, `${sign({ user_id: owner })}.x`, 'abc', '.']) { await callback('data-deletion', s).expect(400); await callback('deauthorize', s).expect(400); }
    await request(app).post('/api/v1/webhooks/meta/data-deletion').expect(400); await callback('data-deletion', sign({})).expect(400);
    expect(await db.connectedAccount.count({ where: { userId: u.id } })).toBe(2);
  });
  it('removing the app erases the keys and keeps saved files', async () => {
    const u = await newUser(), c = await connect(u);
    const m = (await u.post(`/accounts/${c.page.id}/media/11/import`).expect(201)).body;
    await settled((await u.post('/downloads', { mediaItemIds: [m.id] }).expect(201)).body.accepted[0]);
    await callback('deauthorize', sign({ user_id: owner })).expect(200);
    expect(await db.connectedAccount.count({ where: { userId: u.id } })).toBe(0); expect(await db.downloadFile.count({ where: { userId: u.id } })).toBe(1);
  });
  it("a deletion request erases that person's connections and imports, and nothing else", async () => {
    const u = await newUser(), c = await connect(u), mine = owner;
    owner = `${mine}7`; const other = await newUser(); await connect(other);
    const own = (await u.post('/media/validate', { url: `${MEDIA}/keep.mp4`, rightsBasis: 'OWN_CONTENT', rightsConfirmed: true }).expect(201)).body;
    const m = (await u.post(`/accounts/${c.page.id}/media/11/import`).expect(201)).body;
    for (const id of [m.id, own.id]) await settled((await u.post('/downloads', { mediaItemIds: [id] }).expect(201)).body.accepted[0]);
    const r = (await callback('data-deletion', sign({ user_id: mine })).expect(200)).body;
    expect(r.confirmation_code).toMatch(/^[a-z0-9]{32}$/); expect(r.url).toBe(`http://localhost:5175/delete-account?request=${r.confirmation_code}`);
    expect(await db.connectedAccount.count({ where: { userId: u.id } })).toBe(0);
    expect((await db.mediaItem.findMany({ where: { userId: u.id } })).map((i) => i.id)).toEqual([own.id]); expect(await db.downloadFile.count({ where: { userId: u.id } })).toBe(1);
    expect(await db.usageLog.count({ where: { userId: u.id } })).toBe(2);
    expect(await db.connectedAccount.count({ where: { userId: other.id } })).toBe(2);
    await callback('data-deletion', sign({ user_id: 'nobody' })).expect(200);
  });
});
