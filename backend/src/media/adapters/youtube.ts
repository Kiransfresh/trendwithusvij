import { config } from '../../config.js';
import { PlatformAdapter } from './adapter.js';

export function youtubeId(u: URL) {
  const id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}
/** Details only: the YouTube Data API offers no files, and YouTube's terms forbid taking them another way. */
export class YouTubeAdapter extends PlatformAdapter {
  readonly codes = ['YOUTUBE'];
  override readonly locked = true;
  readonly capabilities = { details: true, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your video, open YouTube Studio, choose Content, then Download in the menu of the video. Add that file under My files.';
  override configured() { return !!config.YOUTUBE_API_KEY; }
  override key(u: URL) { const id = youtubeId(u); return id ? `youtube:${id}` : super.key(u); }
  override async details(u: URL) {
    const id = youtubeId(u);
    if (!id || !config.YOUTUBE_API_KEY) return {};
    const q = new URLSearchParams({ part: 'snippet', id, key: config.YOUTUBE_API_KEY });
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?${q}`, { signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
    if (!r?.ok) return {};
    const s = ((await r.json()) as { items?: { snippet: { title: string; thumbnails?: { medium?: { url: string } } } }[] }).items?.[0]?.snippet;
    return s ? { title: s.title.slice(0, 255), thumbnailUrl: s.thumbnails?.medium?.url } : {};
  }
}
