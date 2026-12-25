import { config } from '../../config.js';
import { locate, type Located } from '../media-worker.js';
import { PlatformAdapter } from './adapter.js';

/** Services that offer their files for download. yt-dlp finds the file behind the page; see media-worker/worker.py. */
abstract class PageAdapter extends PlatformAdapter {
  readonly capabilities = { details: true, ownAccount: false, files: true };
  override readonly notAFile = 'Paste the link of one video or recording, or the direct link of a file.';
  override configured() { return !!config.MEDIA_WORKER_URL; }
  protected abstract pageId(u: URL): string | undefined;
  override key(u: URL) { const id = this.pageId(u); return id ? `${this.codes[0]!.toLowerCase()}:${id}` : super.key(u); }
  override async locate(u: URL, signal?: AbortSignal): Promise<Located | undefined> { return this.pageId(u) ? locate(this.codes[0]!, u.href, signal) : undefined; }
}
export class InternetArchiveAdapter extends PageAdapter {
  readonly codes = ['INTERNET_ARCHIVE'];
  protected pageId(u: URL) { return u.pathname.match(/^\/(?:details|embed)\/([^/]+(?:\/[^/]+)*)/)?.[1]; }
}
export class MediaCccAdapter extends PageAdapter {
  readonly codes = ['MEDIA_CCC'];
  protected pageId(u: URL) { return u.hostname.replace(/^www\./, '') === 'media.ccc.de' ? u.pathname.match(/^\/v\/([^/]+)/)?.[1] : undefined; }
}
/** Each creator on PeerTube decides whether a video may be downloaded; the worker asks before it answers. */
export class PeerTubeAdapter extends PageAdapter {
  readonly codes = ['PEERTUBE'];
  protected pageId(u: URL) { const id = u.pathname.match(/^\/(?:w|videos\/(?:watch|embed))\/([\w-]{8,64})/)?.[1]; return id && `${u.hostname}/${id}`; }
}
