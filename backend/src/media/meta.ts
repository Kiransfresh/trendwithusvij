import { randomUUID } from 'node:crypto';
import type { ConnectedAccount, MediaKind, Platform } from '../../generated/prisma/index.js';
import { config } from '../config.js';
import { decrypt, encrypt, hmacHex, randomToken, safeEqual } from '../lib/crypto.js';
import { db } from '../lib/db.js';
import { badRequest, notFound, unavailable } from '../lib/errors.js';
import { key, kv } from '../lib/redis.js';
import { storage } from '../lib/storage.js';
import { MediaError } from './safe-fetch.js';

// Official Graph API with Facebook Login for Business. It reaches only the Pages that the person manages,
// and the Instagram professional accounts linked to them. Every item is checked to belong to that account.
const VERSION = 'v27.0';
const GRAPH = `${config.META_GRAPH_URL}/${VERSION}`;
const SCOPES = 'pages_show_list,pages_read_engagement,instagram_basic';
const redirectUri = `${config.PUBLIC_URL}/connect/callback`;
const stateKey = (s: string) => key('oauth', s);

export interface OwnMedia { id: string; title: string; kind: MediaKind; url?: string; thumbnailUrl?: string; permalink?: string }

function app() {
  if (!config.META_APP_ID || !config.META_APP_SECRET) throw unavailable('INTEGRATION_DISABLED', 'Facebook and Instagram import is not available yet.');
  return { id: config.META_APP_ID, secret: config.META_APP_SECRET };
}
const usable = (p: Platform) => p.enabled && p.mode === 'OWNER_API';

async function graph<T>(path: string, params: Record<string, string>, token?: string): Promise<T> {
  const auth: Record<string, string> = token ? { access_token: token, appsecret_proof: hmacHex(app().secret, token) } : {};
  const r = await fetch(`${GRAPH}${path}?${new URLSearchParams({ ...params, ...auth })}`, { signal: AbortSignal.timeout(15_000) })
    .catch(() => { throw new MediaError('META_UNAVAILABLE', 'Facebook could not be reached. Please try again.', true); });
  const body = (await r.json().catch(() => ({}))) as T & { error?: { code?: number } };
  if (r.ok) return body;
  // The answer is not passed on or logged, because it can quote the request, which holds the token.
  if (body.error?.code === 190) throw new MediaError('RECONNECT_REQUIRED', 'Please connect your Facebook account again.');
  if (r.status === 429 || [4, 17, 32, 613].includes(body.error?.code ?? 0)) throw new MediaError('META_BUSY', 'Facebook is limiting requests. Please try again later.', true);
  throw new MediaError('META_ERROR', 'Facebook did not accept the request. Please connect your account again.', r.status >= 500);
}

export async function startConnect(userId: string) {
  const a = app();
  const state = randomToken();
  await kv.setex(stateKey(state), 600, userId);
  const grant: Record<string, string> = config.META_LOGIN_CONFIG_ID ? { config_id: config.META_LOGIN_CONFIG_ID } : { scope: SCOPES };
  return { url: `https://www.facebook.com/${VERSION}/dialog/oauth?${new URLSearchParams({ client_id: a.id, redirect_uri: redirectUri, response_type: 'code', state, ...grant })}` };
}

interface Page { id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string } }
const PAGE_FIELDS = 'id,name,access_token,instagram_business_account{id,username}';
async function pagesOf(token: string) {
  const all: Page[] = [];
  let after: string | undefined;
  do {
    const r = await graph<{ data: Page[]; paging?: { cursors?: { after?: string }; next?: string } }>('/me/accounts', { fields: PAGE_FIELDS, limit: '100', ...(after ? { after } : {}) }, token);
    all.push(...r.data);
    after = r.paging?.next ? r.paging.cursors?.after : undefined;
  } while (after && all.length < 500);
  // Facebook can leave a chosen Page out of that list, for example when a business portfolio owns it.
  // The sign-in itself names the chosen Pages, so those are read one by one.
  const a = app();
  const grant = await graph<{ data?: { granular_scopes?: { scope: string; target_ids?: string[] }[] } }>('/debug_token', { input_token: token, access_token: `${a.id}|${a.secret}` });
  const chosen = new Set((grant.data?.granular_scopes ?? []).filter((s) => s.scope.startsWith('pages_')).flatMap((s) => s.target_ids ?? []));
  const missing = [...chosen].filter((id) => /^\d+$/.test(id) && !all.some((p) => p.id === id)).slice(0, 50);
  let refused = 0;
  for (const id of missing) {
    try { all.push(await graph<Page>(`/${id}`, { fields: PAGE_FIELDS }, token)); } catch (e) {
      if (!(e instanceof MediaError) || e.code !== 'META_ERROR' || e.transient) throw e;
      refused++;
    }
  }
  return { pages: all, refused };
}

/** Called by the signed-in browser, so the consent can only be attached to the account that began it. */
export async function finishConnect(userId: string, code: string, state: string) {
  const a = app();
  if ((await kv.getdel(stateKey(state))) !== userId) throw badRequest('INVALID_STATE', 'This connection request has expired. Please try again.');
  const short = await graph<{ access_token: string }>('/oauth/access_token', { client_id: a.id, client_secret: a.secret, redirect_uri: redirectUri, code });
  const long = await graph<{ access_token: string; expires_in?: number }>('/oauth/access_token', { grant_type: 'fb_exchange_token', client_id: a.id, client_secret: a.secret, fb_exchange_token: short.access_token });
  const [me, { pages, refused }, platforms] = await Promise.all([
    graph<{ id: string }>('/me', { fields: 'id' }, long.access_token), pagesOf(long.access_token),
    db.platform.findMany({ where: { code: { in: ['FACEBOOK', 'INSTAGRAM'] } } }),
  ]);
  const of = (code: string) => platforms.find((p) => p.code === code && usable(p));
  const fb = of('FACEBOOK'), ig = of('INSTAGRAM');
  const userExpiry = long.expires_in ? new Date(Date.now() + long.expires_in * 1000) : null;
  const found: { platformId: string; externalId: string; displayName: string; token: string; tokenExpiresAt: Date | null }[] = [];
  for (const p of pages) {
    // A Page key made from a long-lived sign-in has no end date. Instagram accepts only the person's own key.
    if (fb && p.access_token) found.push({ platformId: fb.id, externalId: p.id, displayName: p.name.slice(0, 191), token: p.access_token, tokenExpiresAt: null });
    const i = p.instagram_business_account;
    if (ig && i) found.push({ platformId: ig.id, externalId: i.id, displayName: (i.username ?? p.name).slice(0, 191), token: long.access_token, tokenExpiresAt: userExpiry });
  }
  if (!found.length && refused) throw badRequest('PAGE_NOT_READABLE', 'Facebook did not let us read the Page you chose. You need full control of the Page. If a business portfolio owns it, ask its admin to give you full control, then connect again.');
  if (!found.length) throw badRequest('NO_PAGES', 'No Facebook Page was shared. Connect again, press "Edit settings" if Facebook shows it, and tick your Page. Personal profiles cannot be connected.');
  await db.$transaction(async (tx) => {
    for (const { token, ...f } of found) {
      const data = { displayName: f.displayName, accessTokenEnc: encrypt(token), scopes: SCOPES, tokenExpiresAt: f.tokenExpiresAt, ownerId: me.id };
      await tx.connectedAccount.upsert({ where: { userId_platformId_externalId: { userId, platformId: f.platformId, externalId: f.externalId } }, create: { userId, platformId: f.platformId, externalId: f.externalId, ...data }, update: data });
    }
    // Pages that this person no longer shares are disconnected.
    await tx.connectedAccount.deleteMany({ where: { userId, ownerId: me.id, NOT: { OR: found.map((f) => ({ platformId: f.platformId, externalId: f.externalId })) } } });
  });
  return { connected: found.map((f) => f.displayName) };
}

export async function ownedAccount(userId: string, id: string) {
  const a = await db.connectedAccount.findFirst({ where: { id, userId }, include: { platform: true } });
  if (!a) throw notFound('Connected account');
  return a;
}
type Account = ConnectedAccount & { platform: Platform };
function tokenOf(a: Account) {
  app();
  if (!usable(a.platform)) throw unavailable('INTEGRATION_DISABLED', `${a.platform.name} import is not available.`);
  if (a.tokenExpiresAt && a.tokenExpiresAt <= new Date()) throw new MediaError('RECONNECT_REQUIRED', 'Please connect your Facebook account again.');
  return decrypt(a.accessTokenEnc);
}

interface Video { id: string; title?: string; description?: string; source?: string; picture?: string; permalink_url?: string; from?: { id: string } }
interface IgMedia { id: string; caption?: string; media_type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'; media_url?: string; thumbnail_url?: string; permalink?: string; owner?: { id: string } }
const FB_FIELDS = 'id,title,description,source,picture,permalink_url,from';
const IG_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,owner';
const isPage = (a: Account) => a.platform.code === 'FACEBOOK';
const video = (v: Video): OwnMedia => ({ id: v.id, title: (v.title || v.description || `Facebook video ${v.id}`).slice(0, 255), kind: 'VIDEO', url: v.source, thumbnailUrl: v.picture, permalink: v.permalink_url && new URL(v.permalink_url, 'https://www.facebook.com').href });
const post = (m: IgMedia): OwnMedia | undefined => m.media_type === 'CAROUSEL_ALBUM' ? undefined : ({ id: m.id, title: (m.caption || `Instagram ${m.id}`).slice(0, 255), kind: m.media_type, url: m.media_url, thumbnailUrl: m.thumbnail_url ?? (m.media_type === 'IMAGE' ? m.media_url : undefined), permalink: m.permalink });

/** Items without a file address are left out: Meta withholds it, for example, when a video uses licensed music. */
export async function listOwnMedia(a: Account, after?: string, limit = 24) {
  const params = { limit: String(limit), ...(after ? { after } : {}) }, token = tokenOf(a);
  type Paged<T> = { data: T[]; paging?: { cursors?: { after?: string }; next?: string } };
  const r = isPage(a)
    ? await graph<Paged<Video>>(`/${a.externalId}/videos`, { ...params, type: 'uploaded', fields: FB_FIELDS }, token)
    : await graph<Paged<IgMedia>>(`/${a.externalId}/media`, { ...params, fields: IG_FIELDS }, token);
  const items = isPage(a) ? (r.data as Video[]).filter((v) => v.from?.id === a.externalId).map(video) : (r.data as IgMedia[]).map(post);
  return { items: items.filter((i): i is OwnMedia => !!i?.url), nextCursor: r.paging?.next ? r.paging.cursors?.after ?? null : null };
}
export async function getOwnMedia(a: Account, id: string): Promise<OwnMedia> {
  if (!/^\d+$/.test(id)) throw notFound('Media');
  const token = tokenOf(a);
  const raw = await graph<Video & IgMedia>(`/${id}`, { fields: isPage(a) ? FB_FIELDS : IG_FIELDS }, token);
  // Being able to read an item is not proof of owning it.
  if ((isPage(a) ? raw.from?.id : raw.owner?.id) !== a.externalId) throw new MediaError('NOT_OWNER', 'This item does not belong to the connected account.');
  const item = isPage(a) ? video(raw) : post(raw);
  if (!item?.url) throw new MediaError('SOURCE_NOT_FOUND', 'The source does not offer a file for this item.');
  return item;
}

const recent = new Map<string, { at: number; items: Promise<OwnMedia[]> }>();
/** The latest items of an account, kept for a minute so that a list of links does not ask Meta again for each one. */
function latest(a: Account) {
  const now = Date.now();
  for (const [k, v] of recent) if (now - v.at > 60_000) recent.delete(k);
  let hit = recent.get(a.id);
  if (!hit) {
    const items = (async () => {
      const all: OwnMedia[] = [];
      let after: string | undefined;
      for (let n = 0; n < 10; n++) { const r = await listOwnMedia(a, after, 100); all.push(...r.items); after = r.nextCursor ?? undefined; if (!after) break; }
      return all;
    })();
    items.catch(() => recent.delete(a.id));
    recent.set(a.id, hit = { at: now, items });
  }
  return hit.items;
}
/** Matches a pasted link with the customer's own media. Every match is confirmed to belong to the connected account. */
export async function findOwnMedia(userId: string, code: string, same: (permalink: string) => boolean, itemId?: string) {
  let problem: unknown;
  for (const a of await db.connectedAccount.findMany({ where: { userId, platform: { code } }, include: { platform: true } })) {
    try {
      let item = (await latest(a)).find((i) => i.id === itemId || (i.permalink && same(i.permalink)));
      if (!item && itemId) item = await getOwnMedia(a, itemId);
      if (item) return { connectedAccountId: a.id, externalId: item.id, title: item.title, kind: item.kind, thumbnailUrl: item.thumbnailUrl };
    } catch (e) {
      if (!(e instanceof MediaError)) throw e;
      // A refusal here only means that the item is not from this account.
      if (e.transient || e.code === 'RECONNECT_REQUIRED') problem = e;
    }
  }
  if (problem) throw problem;
  return undefined;
}

/** Reads the person's id from a request that Meta signed with the app secret. */
export function signedOwner(signed: unknown) {
  const [sig, payload, extra] = typeof signed === 'string' ? signed.split('.') : [];
  if (!sig || !payload || extra !== undefined || !safeEqual(hmacHex(app().secret, payload), Buffer.from(sig, 'base64url').toString('hex'))) throw badRequest('INVALID_SIGNATURE', 'Invalid signature.');
  let id: unknown;
  try { id = (JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { user_id?: unknown }).user_id; } catch { /* handled below */ }
  if (typeof id !== 'string' || !id) throw badRequest('INVALID_REQUEST', 'The request names no user.');
  return id;
}
export const forgetOwner = (ownerId: string) => db.connectedAccount.deleteMany({ where: { ownerId } });
/** Erases the connection and everything imported through it. Usage counts stay, without any link to the media. */
export async function eraseOwner(ownerId: string) {
  const accounts = await db.connectedAccount.findMany({ where: { ownerId }, select: { id: true, userId: true } });
  if (accounts.length) {
    const items = await db.mediaItem.findMany({ where: { OR: accounts.map((a) => ({ userId: a.userId, connectedAccountId: a.id })) }, select: { id: true } });
    const where = { mediaItemId: { in: items.map((i) => i.id) } };
    await db.downloadJob.updateMany({ where: { ...where, status: { in: ['QUEUED', 'PROCESSING'] } }, data: { status: 'CANCELLED' } });
    for (const f of await db.downloadFile.findMany({ where, select: { storageKey: true } })) await storage.remove(f.storageKey);
    await db.$transaction([
      db.downloadFile.deleteMany({ where }), db.downloadJob.deleteMany({ where }), db.mediaItem.deleteMany({ where: { id: { in: items.map((i) => i.id) } } }),
      db.connectedAccount.deleteMany({ where: { ownerId } }),
    ]);
  }
  const code = randomUUID().replaceAll('-', '');
  return { url: `${config.PUBLIC_URL}/delete-account?request=${code}`, confirmation_code: code };
}
