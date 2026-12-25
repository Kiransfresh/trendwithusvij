let accessToken: string | null = null;
export const setToken = (t: string | null) => { accessToken = t; };
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
async function send(path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  try { return await fetch(`/api/v1/admin${path}`, { ...init, headers, credentials: 'same-origin' }); }
  catch { throw new ApiError(0, 'OFFLINE', 'The service cannot be reached. Check your connection.'); }
}
let pending: Promise<boolean> | null = null;
/** Tabs share one refresh cookie, and a cookie used twice ends the session, so tabs take turns. */
export function refresh(): Promise<boolean> {
  const run = async () => {
    const r = await send('/auth/refresh', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (r.status === 401) { accessToken = null; return false; }
    if (!r.ok) throw new ApiError(r.status, 'UNAVAILABLE', 'The service is not responding.');
    accessToken = ((await r.json()) as { accessToken: string }).accessToken;
    return true;
  };
  pending ??= (async () => { try { return navigator.locks ? await navigator.locks.request('twu-admin-refresh', run) : await run(); } finally { pending = null; } })();
  return pending;
}
export async function api<T = void>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const init: RequestInit = { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) };
  let r = await send(path, init);
  if (r.status === 401 && accessToken && (await refresh())) r = await send(path, init);
  if (r.status === 204) return undefined as T;
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && !accessToken && !path.startsWith('/auth/login')) window.dispatchEvent(new Event('twu:signed-out'));
    throw new ApiError(r.status, json?.error?.code ?? 'ERROR', json?.error?.message ?? 'Something went wrong. Please try again.');
  }
  return json as T;
}
export interface Admin { id: string; email: string; name: string; role: string; active: boolean; lastLoginAt: string | null; createdAt: string; permissions: string[] }
export interface List<T> { total: number; items: T[] }
