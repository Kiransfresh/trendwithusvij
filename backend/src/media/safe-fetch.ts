import dns from 'node:dns';
import net from 'node:net';
import ipaddr from 'ipaddr.js';
import { Agent, request, type Dispatcher } from 'undici';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';

export class MediaError extends AppError {
  /** transient errors are retried by the queue; the rest fail at once. */
  constructor(code: string, message: string, public transient = false) { super(422, code, message); }
}

/** True only for ordinary public unicast addresses. Everything reserved, private or tunnelled is refused. */
export function isPublicIp(ip: string): boolean {
  if (!ipaddr.isValid(ip)) return false;
  let a = ipaddr.parse(ip);
  if (a.kind() === 'ipv6' && (a as ipaddr.IPv6).isIPv4MappedAddress()) a = (a as ipaddr.IPv6).toIPv4Address();
  return a.range() === 'unicast';
}

const testAllowed = (u: URL) => config.NODE_ENV === 'test' && config.SSRF_TEST_ALLOW.includes(u.host);

export function assertSafeUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { throw new MediaError('INVALID_URL', 'This is not a valid link.'); }
  if (testAllowed(u)) return u;
  if (u.protocol !== 'https:') throw new MediaError('INSECURE_URL', 'Only https:// links are accepted.');
  if (u.username || u.password) throw new MediaError('INVALID_URL', 'Links must not contain a username or password.');
  if (u.port) throw new MediaError('INVALID_URL', 'Links must use the standard https port.');
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  // DNS lookup is skipped for literal addresses, so they are checked here.
  if (net.isIP(host) ? !isPublicIp(host) : !host.includes('.') || /\.(localhost|local|internal|home|lan|arpa)$/i.test(host))
    throw new MediaError('BLOCKED_ADDRESS', 'This address cannot be reached from our service.');
  return u;
}

// The socket connects to exactly the addresses checked here, which defeats DNS rebinding.
const guardedLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { all: true, family: options.family, hints: options.hints }, (err, list) => {
    if (err) return cb(err, '', 0);
    if (!list.length || list.some((a) => !isPublicIp(a.address)))
      return cb(new MediaError('BLOCKED_ADDRESS', 'This address cannot be reached from our service.'), '', 0);
    if (options.all) (cb as unknown as (e: null, l: dns.LookupAddress[]) => void)(null, list);
    else cb(null, list[0]!.address, list[0]!.family);
  });
};
const timeouts = { headersTimeout: 15_000, bodyTimeout: 30_000 };
const guarded = new Agent({ ...timeouts, connect: { lookup: guardedLookup, timeout: 10_000 } });
const open = new Agent({ ...timeouts, connect: { timeout: 10_000 } });

export interface SafeResponse { url: URL; status: number; headers: Record<string, string>; body: Dispatcher.ResponseData['body'] }

/** GET that re-checks the address and the platform policy on every redirect. */
export async function safeGet(raw: string, o: { headers?: Record<string, string>; signal?: AbortSignal; onHop?: (u: URL) => Promise<void> } = {}): Promise<SafeResponse> {
  let next = raw;
  for (let hop = 0; hop <= 5; hop++) {
    const url = assertSafeUrl(next);
    await o.onHop?.(url);
    let r: Dispatcher.ResponseData;
    try {
      r = await request(url, {
        method: 'GET', dispatcher: testAllowed(url) ? open : guarded, signal: o.signal,
        headers: { 'user-agent': 'TrendWithUs/1.0', accept: 'video/*,image/*,audio/*', 'accept-encoding': 'identity', ...o.headers },
      });
    } catch (e) {
      if (e instanceof MediaError) throw e;
      if (o.signal?.aborted) throw e;
      throw new MediaError('SOURCE_UNREACHABLE', 'The source server could not be reached.', true);
    }
    const headers = Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k, String(Array.isArray(v) ? v[0] : v ?? '')]));
    if ([301, 302, 303, 307, 308].includes(r.statusCode) && headers.location) {
      r.body.on('error', () => {}).destroy();
      try { next = new URL(headers.location, url).href; } catch { throw new MediaError('INVALID_URL', 'The source sent an invalid redirect.'); }
      continue;
    }
    if (r.statusCode >= 400) {
      r.body.on('error', () => {}).destroy();
      if (r.statusCode === 401 || r.statusCode === 403) throw new MediaError('SOURCE_DENIED', 'The source does not allow access to this file.');
      if (r.statusCode === 404 || r.statusCode === 410) throw new MediaError('SOURCE_NOT_FOUND', 'The file no longer exists at the source.');
      throw new MediaError('SOURCE_ERROR', `The source returned an error (${r.statusCode}).`, r.statusCode === 429 || r.statusCode >= 500);
    }
    return { url, status: r.statusCode, headers, body: r.body };
  }
  throw new MediaError('TOO_MANY_REDIRECTS', 'The link redirects too many times.');
}
