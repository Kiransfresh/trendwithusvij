import type { MediaItem, Platform, Prisma, RightsBasis } from '../../generated/prisma/index.js';
import { db } from '../lib/db.js';
import { getSettings } from '../lib/settings.js';
import { adapterFor } from './adapters/index.js';
import { assertSafeUrl, MediaError, safeGet } from './safe-fetch.js';
import { sniff, SNIFF_BYTES } from './types.js';

/** Shown for every link whose platform does not allow this service to download it. */
export const NOT_AVAILABLE = 'Download not available for this link. Use the platform\'s official export or download option.';

let cache: { at: number; rows: Platform[] } | undefined;
export const clearPlatformCache = () => { cache = undefined; };
export async function platformFor(u: URL): Promise<Platform | undefined> {
  if (!cache || Date.now() - cache.at > 5000) cache = { at: Date.now(), rows: await db.platform.findMany() };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  return cache.rows.find((p) => (p.hosts as string[]).some((h) => host === h || host.endsWith(`.${h}`)));
}
const direct = (p: Platform | undefined) => !p || (p.enabled && p.mode === 'DIRECT_DOWNLOAD' && !adapterFor(p.code).locked);

/** Refuses platforms that do not permit file downloads. Runs for the link itself and for each redirect. */
export async function assertDirectAllowed(u: URL) {
  if (!direct(await platformFor(u))) throw new MediaError('PLATFORM_NOT_PERMITTED', NOT_AVAILABLE);
}
/** The address to fetch for a permitted link: share links become the download address of the same service. */
export async function directAddress(raw: string, signal?: AbortSignal) {
  const u = assertSafeUrl(raw);
  await assertDirectAllowed(u);
  const adapter = adapterFor((await platformFor(u))?.code);
  return (await adapter.locate(u, signal))?.url ?? adapter.resolve(u).href;
}
/** Extra limits that an administrator has set for one platform. They can only narrow what the plan allows. */
export function assertWithinPlatform(p: Platform | null | undefined, kind: string, size: number | null, maxMb: number) {
  const kinds = p?.kinds as string[] | null | undefined;
  if (kinds?.length && !kinds.includes(kind)) throw new MediaError('FORMAT_NOT_ALLOWED', `This type of file is not accepted from ${p!.name}.`);
  const max = Math.min(maxMb, p?.maxFileSizeMb ?? Infinity);
  if (size && size > max * 1048576) throw new MediaError('FILE_TOO_LARGE', `This file is larger than the ${max} MB limit.`);
}
/** One value for each distinct file, so that a repeated link is noticed however it was copied. */
export async function linkKey(raw: string) {
  const u = URL.parse(raw.trim());
  return u && /^https?:$/.test(u.protocol) ? adapterFor((await platformFor(u))?.code).key(u) : raw.trim();
}

export async function readHead(body: AsyncIterable<Buffer>) {
  const parts: Buffer[] = [];
  let n = 0;
  for await (const c of body) { parts.push(c); n += c.length; if (n >= SNIFF_BYTES) break; }
  return Buffer.concat(parts);
}

const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const titleFrom = (u: URL) => decoded(u.pathname.split('/').filter(Boolean).pop() ?? u.hostname).slice(0, 255);
/** The name the source gives the file, when it sends one. */
export function sentName(header: string | undefined) {
  const star = header?.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  const name = star ? decoded(star) : header?.match(/filename\s*=\s*(?:"([^"]+)"|([^;]+))/i)?.slice(1).find(Boolean);
  return name?.trim().slice(0, 255) || undefined;
}

type Verdict = Pick<Prisma.MediaItemUncheckedCreateInput, 'status' | 'statusCode' | 'statusReason' | 'title' | 'kind' | 'contentType' | 'sizeBytes' | 'platformId' | 'thumbnailUrl' | 'author' | 'access' | 'externalId' | 'connectedAccountId'>;
/** Errors that mean "not allowed", as opposed to "not a file we know" or "try again". */
const DENIED = ['PLATFORM_NOT_PERMITTED', 'RIGHTS_REQUIRED', 'BLOCKED_ADDRESS', 'SOURCE_DENIED', 'RECONNECT_REQUIRED', 'NOT_OWNER', 'DOWNLOADS_OFF'];

/** Decides whether one link may be downloaded. Metadata access never becomes download permission. */
export async function evaluateUrl(raw: string, rights: RightsBasis | null, userId: string): Promise<Verdict> {
  let title = raw.slice(0, 255);
  let platformId: string | null = null;
  try {
    const u = assertSafeUrl(raw);
    title = titleFrom(u);
    const p = await platformFor(u), adapter = adapterFor(p?.code);
    platformId = p?.id ?? null;
    if (!direct(p)) {
      const own = p!.enabled && p!.mode === 'OWNER_API' && rights ? await adapter.findOwn(userId, u) : undefined;
      if (own) { assertWithinPlatform(p, own.kind, null, Infinity); return { ...own, platformId, status: 'AUTHORIZED', statusCode: null, statusReason: null }; }
      const readable = p!.enabled && p!.mode === 'METADATA_ONLY';
      const found = readable ? await adapter.details(u) : {}, facts = { platformId, ...found, title: (found.title ?? `${p!.name} post ${title}`).slice(0, 255) };
      if (found.access === 'MISSING') return { ...facts, status: 'UNSUPPORTED', statusCode: 'POST_NOT_FOUND', statusReason: `${p!.name} has no public post at this link. It may be private or deleted.` };
      return { ...facts, status: readable ? 'METADATA_ONLY' : 'UNAUTHORIZED', statusCode: 'PLATFORM_NOT_PERMITTED', statusReason: NOT_AVAILABLE };
    }
    if (!rights) throw new MediaError('RIGHTS_REQUIRED', 'Confirm that you have the right to download this media.');
    const page = await adapter.locate(u);
    const r = await safeGet(page?.url ?? adapter.resolve(u).href, { headers: { range: `bytes=0-${SNIFF_BYTES - 1}` }, onHop: assertDirectAllowed });
    const head = await readHead(r.body);
    title = page?.title ?? sentName(r.headers['content-disposition']) ?? title;
    const type = await sniff(head);
    if (!type) throw new MediaError('NOT_A_FILE', adapter.notAFile);
    const total = Number(r.headers['content-range']?.split('/')[1] ?? (r.status === 200 ? r.headers['content-length'] : NaN));
    const size = Number.isSafeInteger(total) && total > 0 ? total : null;
    assertWithinPlatform(p, type.kind, size, (await getSettings())['limits.maxFileSizeMb']);
    return { title, platformId, author: page?.author, thumbnailUrl: page?.thumbnailUrl, access: 'PUBLIC', status: 'AUTHORIZED', statusCode: null, statusReason: null, kind: type.kind, contentType: type.contentType, sizeBytes: size };
  } catch (e) {
    if (!(e instanceof MediaError)) throw e;
    const status = DENIED.includes(e.code) ? 'UNAUTHORIZED' : e.transient || e.code.startsWith('SOURCE_') ? 'FAILED' : 'UNSUPPORTED';
    return { title, platformId, status, statusCode: e.code, statusReason: e.message };
  }
}

export const withPlatform = { platform: true } as const;
type WithPlatform = MediaItem & { platform?: Platform | null };
export const presentPlatform = (p: Platform | null | undefined) => (p ? { code: p.code, name: p.name } : null);
/** What the customer can do with a link. Shown as the status in the website and the app. */
export type Outcome = 'CHECKING' | 'READY_TO_DOWNLOAD' | 'PREVIEW_AVAILABLE' | 'CREATOR_PERMISSION_REQUIRED' | 'PLATFORM_DOWNLOAD_RESTRICTED' | 'UNSUPPORTED_URL' | 'CHECK_FAILED' | 'DOWNLOAD_COMPLETED';
const ASK_CREATOR = ['RIGHTS_REQUIRED', 'SOURCE_DENIED', 'NOT_OWNER', 'RECONNECT_REQUIRED', 'DOWNLOADS_OFF'];
function outcomeOf(m: WithPlatform, embedUrl: string | null, saved: boolean): Outcome {
  if (saved) return 'DOWNLOAD_COMPLETED';
  if (m.status === 'PENDING') return 'CHECKING';
  if (m.status === 'AUTHORIZED') return 'READY_TO_DOWNLOAD';
  if (m.access === 'LIMITED' || ASK_CREATOR.includes(m.statusCode ?? '')) return 'CREATOR_PERMISSION_REQUIRED';
  if (m.status === 'FAILED') return 'CHECK_FAILED';
  if (m.status === 'UNSUPPORTED' || m.statusCode === 'BLOCKED_ADDRESS') return 'UNSUPPORTED_URL';
  return embedUrl ? 'PREVIEW_AVAILABLE' : 'PLATFORM_DOWNLOAD_RESTRICTED';
}
/** The platform's own player. A platform that an administrator has blocked or switched off shows none. */
function embedFor(m: WithPlatform) {
  const p = m.platform, u = URL.parse(m.sourceUrl);
  return p && u && p.enabled && p.mode !== 'BLOCKED' && m.access !== 'LIMITED' && (m.status === 'METADATA_ONLY' || m.status === 'UNAUTHORIZED') ? adapterFor(p.code).embed(u) : null;
}
export function presentMedia(m: WithPlatform, saved = false) {
  const embedUrl = embedFor(m), outcome = outcomeOf(m, embedUrl, saved), ok = m.status === 'AUTHORIZED';
  const refused = m.status === 'UNAUTHORIZED' || m.status === 'METADATA_ONLY';
  const resolved = m.platform ? adapterFor(m.platform.code) : undefined;
  return {
    id: m.id, batchId: m.batchId, sourceUrl: m.sourceUrl, platform: presentPlatform(m.platform), title: m.title, kind: m.kind, contentType: m.contentType,
    sizeBytes: m.sizeBytes === null ? null : Number(m.sizeBytes), thumbnailUrl: m.thumbnailUrl, status: m.status, statusCode: m.statusCode,
    statusReason: m.statusReason, outcome, author: m.author, embedUrl,
    resolution: {
      access: m.externalId ? 'OWN_ACCOUNT' : m.access ?? 'UNKNOWN', metadata: !!(m.author || m.thumbnailUrl || ok), format: m.contentType, downloadable: ok, reason: m.statusReason,
      permission: ok ? 'ALLOWED' : outcome === 'CREATOR_PERMISSION_REQUIRED' ? 'CREATOR' : outcome === 'PREVIEW_AVAILABLE' || outcome === 'PLATFORM_DOWNLOAD_RESTRICTED' ? 'PLATFORM_RESTRICTED' : 'UNKNOWN',
    },
    nextStep: refused && m.platform ? resolved?.nextStep ?? m.platform.notes : null,
    /** Set only when the pasted link itself is the file. */
    previewUrl: m.status === 'AUTHORIZED' && !m.externalId && (!m.platform || m.platform.code === 'CLOUD_STORAGE') ? m.sourceUrl : null,
    rightsBasis: m.rightsBasis, createdAt: m.createdAt,
  };
}
