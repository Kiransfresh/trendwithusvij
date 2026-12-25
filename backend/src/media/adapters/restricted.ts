import { PlatformAdapter } from './adapter.js';
import { oembed, readDetails } from './oembed.js';

/** LinkedIn's API gives video files only to approved partners, so its links are shown in LinkedIn's own player but not downloaded. */
export class LinkedInAdapter extends PlatformAdapter {
  readonly codes = ['LINKEDIN'];
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your post, use the original file, or "Get a copy of your data" in LinkedIn settings. Add the file under My files.';
  private post(u: URL) { return decodeURIComponent(u.pathname).match(/(activity|ugcPost|share)[:-](\d{10,})/); }
  override key(u: URL) { const id = this.post(u)?.[2]; return id ? `linkedin:${id}` : super.key(u); }
  override embed(u: URL) { const p = this.post(u); return p ? `https://www.linkedin.com/embed/feed/update/urn:li:${p[1]}:${p[2]}` : null; }
}
/** X shows public posts in its own player. Its files need the paid X API, which this app is not connected to. */
export class XTwitterAdapter extends PlatformAdapter {
  readonly codes = ['X'];
  override readonly locked = true;
  readonly capabilities = { details: true, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your post, request your archive under "Download an archive of your data" in X settings. Add the file under My files.';
  private post(u: URL) { return u.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1]; }
  override key(u: URL) { const id = this.post(u); return id ? `x:${id}` : super.key(u); }
  override embed(u: URL) { const id = this.post(u); return id ? `https://platform.twitter.com/embed/Tweet.html?id=${id}&theme=dark` : null; }
  override async details(u: URL) {
    const id = this.post(u);
    if (!id) return {};
    const found = readDetails(await oembed.get('https://publish.x.com/oembed', `https://x.com/i/status/${id}`));
    return found.author ? { ...found, title: `Post by ${found.author}` } : found;
  }
}
/** Services that are never downloaded from and have no integration of their own. */
export class ClosedAdapter extends PlatformAdapter {
  readonly codes = ['TIKTOK', 'NETFLIX', 'SPOTIFY'];
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: false, files: false };
}
