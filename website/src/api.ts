let accessToken: string | null = null;
export const setToken = (t: string | null) => { accessToken = t; };
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
async function send(path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  try { return await fetch(`/api/v1${path}`, { ...init, headers, credentials: 'same-origin' }); }
  catch { throw new ApiError(0, 'OFFLINE', 'You appear to be offline. Check your connection and try again.'); }
}
let pending: Promise<boolean> | null = null;
/** Tabs share one refresh cookie, and a cookie used twice ends the session, so tabs take turns. */
export function refresh(): Promise<boolean> {
  const run = async () => {
    const r = await send('/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (r.status === 401) { accessToken = null; return false; }
    if (!r.ok) throw new ApiError(r.status, 'UNAVAILABLE', 'The service is not responding. Please try again shortly.');
    accessToken = ((await r.json()) as { accessToken: string }).accessToken;
    return true;
  };
  pending ??= (async () => { try { return navigator.locks ? await navigator.locks.request('twu-refresh', run) : await run(); } finally { pending = null; } })();
  return pending;
}
export async function api<T = void>(path: string, o: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const init: RequestInit = { method: o.method ?? (o.body || o.form ? 'POST' : 'GET') };
  if (o.form) init.body = o.form;
  else if (o.body) { init.body = JSON.stringify(o.body); init.headers = { 'content-type': 'application/json' }; }
  let r = await send(path, init);
  if (r.status === 401 && accessToken && (await refresh())) r = await send(path, init);
  if (r.status === 204) return undefined as T;
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    const code = json?.error?.code ?? 'ERROR';
    if (r.status === 401 && accessToken === null && !path.startsWith('/auth')) window.dispatchEvent(new Event('twu:signed-out'));
    if (code === 'MAINTENANCE') window.dispatchEvent(new CustomEvent('twu:maintenance', { detail: json.error.message }));
    throw new ApiError(r.status, code, json?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return json as T;
}

export type Kind = 'VIDEO' | 'IMAGE' | 'AUDIO';
export interface Plan { id: string; code: string; name: string; description: string; pricePaise: number; tier: number; videoLifetimeLimit: number | null; videoDailyLimit: number | null; imageDailyLimit: number | null; audioDailyLimit: number | null; fairUseDailyVideos: number | null; showAds: boolean; bulkImport: boolean; advancedGallery: boolean; priorityProcessing: boolean }
export interface Config { settings: Record<string, string | number | boolean>; plans: Plan[]; platforms: { code: string; name: string; mode: string; notes: string | null }[]; features: { google: boolean; googleClientId: string | null; payments: boolean; meta: boolean; passwordReset: boolean } }
export interface Allowance { dailyLimit: number | null; usedToday: number; lifetimeLimit: number | null; usedLifetime: number | null; pending: number; isFairUse: boolean; remaining: number | null }
export interface Usage { plan: Plan; expiresAt: string | null; video: Allowance; image: Allowance; audio: Allowance; resetsAt: string }
export interface Me { user: { id: string; email: string; name: string; hasPassword: boolean; googleLinked: boolean; createdAt: string }; usage: Usage; unreadNotifications: number; ad: { title: string; body: string; linkUrl: string; imageUrl: string } | null }
export interface Stats extends Usage { totals: { all: number; completed: number; failed: number; cancelled: number; active: number }; activeBatches: number; recent: JobRow[]; days: { date: string; completed: number }[] }
export type MediaStatus = 'PENDING' | 'AUTHORIZED' | 'METADATA_ONLY' | 'UNAUTHORIZED' | 'UNSUPPORTED' | 'FAILED';
type PlatformRef = { code: string; name: string } | null;
export interface Media { id: string; sourceUrl: string; platform: PlatformRef; title: string; kind: Kind | null; contentType: string | null; sizeBytes: number | null; thumbnailUrl: string | null; previewUrl: string | null; status: MediaStatus; statusCode: string | null; statusReason: string | null; nextStep: string | null; outcome: Outcome; author: string | null; embedUrl: string | null }
export type Outcome = 'CHECKING' | 'READY_TO_DOWNLOAD' | 'PREVIEW_AVAILABLE' | 'CREATOR_PERMISSION_REQUIRED' | 'PLATFORM_DOWNLOAD_RESTRICTED' | 'UNSUPPORTED_URL' | 'CHECK_FAILED' | 'DOWNLOAD_COMPLETED';
export interface BatchHead { id: string; status: 'VALIDATING' | 'READY' | 'QUEUED' | 'FINISHED'; source: string; totalCount: number; checkedCount: number; createdAt: string; counts: { submitted: number; duplicates: number; invalid: number; valid: number; checking: number; ready: number; unsupported: number; restricted: number; failed: number }; downloads: { total: number; completed: number; failed: number; cancelled: number; active: number; progress: number } }
export interface Batch extends BatchHead { items: (Media & { job: JobRow | null })[] }
export interface JobRow { id: string; title: string; platform: PlatformRef; sourceUrl: string; thumbnailUrl: string | null; kind: Kind; status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED'; progress: number; bytesDownloaded: number; bytesPerSecond: number | null; sizeBytes: number | null; errorMessage: string | null; fileId: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null }
export interface FileRow { id: string; kind: Kind; filename: string; sizeBytes: number; favourite: boolean; createdAt: string; expiresAt: string | null; previewUrl: string }
export interface Queued { accepted: string[]; rejected: { mediaItemId: string; code: string; message: string }[] }
export interface PlatformInfo { code: string; name: string; recognised: boolean; files: boolean; ownAccount: boolean; details: boolean; player: boolean; nextStep: string | null }
