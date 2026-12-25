import { createHmac } from 'node:crypto';
import { config } from '../config.js';
import { MediaError } from './safe-fetch.js';

/** The file that a public page offers for download. */
export interface Located { url: string; title?: string | null; author?: string | null; thumbnailUrl?: string | null; sizeBytes?: number | null }
type Answer = Located & { error?: { code: string; message: string; transient: boolean } };
export interface WorkerHealth { status: string; version: string; sites: Record<string, boolean>; uptimeSeconds: number; done: number; refused: number }

const busy = () => new MediaError('SOURCE_UNREACHABLE', 'This page could not be read just now. Please try again.', true);

/** Asks the yt-dlp process (media-worker/worker.py) which file a page offers. It never receives or returns the file itself. */
export async function locate(site: string, url: string, signal?: AbortSignal): Promise<Located> {
  if (!config.MEDIA_WORKER_URL || !config.MEDIA_WORKER_SECRET) throw new MediaError('NOT_ON_THIS_SERVER', 'Pages of this service cannot be read here. Paste the direct link of the file.');
  const body = JSON.stringify({ site, url }), time = String(Math.floor(Date.now() / 1000));
  const limit = AbortSignal.timeout(65_000);
  const r = await fetch(`${config.MEDIA_WORKER_URL}/find`, {
    method: 'POST', body, redirect: 'error', signal: signal ? AbortSignal.any([signal, limit]) : limit,
    headers: { 'content-type': 'application/json', 'x-time': time, 'x-signature': createHmac('sha256', config.MEDIA_WORKER_SECRET).update(`${time}.${body}`).digest('hex') },
  }).catch((e) => { if (signal?.aborted) throw e; throw busy(); });
  const a = r.ok ? ((await r.json().catch(() => undefined)) as Answer | undefined) : undefined;
  if (a?.error) throw new MediaError(a.error.code, a.error.message, a.error.transient);
  if (!a?.url) throw busy();
  return a;
}
export async function workerHealth(): Promise<WorkerHealth | null> {
  if (!config.MEDIA_WORKER_URL) return null;
  const r = await fetch(`${config.MEDIA_WORKER_URL}/health`, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
  return r?.ok ? ((await r.json().catch(() => null)) as WorkerHealth | null) : { status: 'down', version: '', sites: {}, uptimeSeconds: 0, done: 0, refused: 0 };
}
