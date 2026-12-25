import { config } from '../../config.js';
import { PlatformAdapter } from './adapter.js';
import { oembed, readDetails, type PublicDetails } from './oembed.js';

export function youtubeId(u: URL) {
  const id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v') ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}
/** Details and the official player: YouTube's services offer no files, and YouTube's terms forbid taking them another way. */
export class YouTubeAdapter extends PlatformAdapter {
  readonly codes = ['YOUTUBE'];
  override readonly locked = true;
  readonly capabilities = { details: true, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your video, open YouTube Studio, choose Content, then Download in the menu of the video. Add that file under My files.';
  override key(u: URL) { const id = youtubeId(u); return id ? `youtube:${id}` : super.key(u); }
  override embed(u: URL) { const id = youtubeId(u); return id ? `https://www.youtube-nocookie.com/embed/${id}` : null; }
  override async details(u: URL): Promise<PublicDetails> {
    const id = youtubeId(u);
    if (!id) return {};
    const found = readDetails(await oembed.get('https://www.youtube.com/oembed', `https://www.youtube.com/watch?v=${id}`));
    // A public video whose owner does not allow players elsewhere still has a title in the Data API.
    return found.title || found.access === 'MISSING' ? found : { ...found, ...(await this.fromDataApi(id)) };
  }
  private async fromDataApi(id: string): Promise<PublicDetails> {
    if (!config.YOUTUBE_API_KEY) return {};
    const q = new URLSearchParams({ part: 'snippet', id, key: config.YOUTUBE_API_KEY });
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?${q}`, { signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
    if (!r?.ok) return {};
    const s = ((await r.json()) as { items?: { snippet: { title: string; thumbnails?: { medium?: { url: string } } } }[] }).items?.[0]?.snippet;
    return s ? { title: s.title.slice(0, 255), thumbnailUrl: s.thumbnails?.medium?.url } : {};
  }
}
