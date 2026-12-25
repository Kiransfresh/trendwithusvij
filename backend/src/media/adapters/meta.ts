import { config } from '../../config.js';
import { findOwnMedia } from '../meta.js';
import { PlatformAdapter } from './adapter.js';

/** Files come only from the official Graph API, for accounts that the customer has connected. */
abstract class MetaAdapter extends PlatformAdapter {
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: true, files: false };
  override configured() { return !!config.META_APP_ID; }
  protected abstract itemId(u: URL): string | undefined;
  override key(u: URL) { const id = this.itemId(u); return id ? `${this.codes[0]!.toLowerCase()}:${id}` : super.key(u); }
  override async findOwn(userId: string, u: URL) {
    const id = this.itemId(u);
    if (!id || !this.configured()) return undefined;
    return findOwnMedia(userId, this.codes[0]!, (link) => { const l = URL.parse(link); return !!l && this.itemId(l) === id; }, /^\d+$/.test(id) ? id : undefined);
  }
}
export class FacebookAdapter extends MetaAdapter {
  readonly codes = ['FACEBOOK'];
  override embed(u: URL) { const id = this.itemId(u); return id ? `https://www.facebook.com/plugins/video.php?${new URLSearchParams({ href: `https://www.facebook.com/watch/?v=${id}`, show_text: 'false' })}` : null; }
  override readonly nextStep = 'If it is on your own Page, connect that Page and import it. Otherwise ask the owner for the file.';
  protected itemId(u: URL) {
    const v = u.searchParams.get('v');
    return u.pathname.match(/\/(?:videos(?:\/[^/]+)?|reel)\/(\d+)/)?.[1] ?? (v && /^\d+$/.test(v) ? v : undefined);
  }
}
export class InstagramAdapter extends MetaAdapter {
  readonly codes = ['INSTAGRAM'];
  override readonly nextStep = 'If it is on your own professional account, connect that account and import it. Otherwise ask the owner for the file.';
  protected itemId(u: URL) { return u.pathname.match(/\/(?:p|reels?|tv)\/([\w-]+)/)?.[1]; }
  override embed(u: URL) { const id = this.itemId(u); return id ? `https://www.instagram.com/p/${id}/embed/` : null; }
}
