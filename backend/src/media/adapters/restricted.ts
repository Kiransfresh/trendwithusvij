import { PlatformAdapter } from './adapter.js';

/** LinkedIn's API gives video files only to approved partners, so its links are recognised but not downloaded. */
export class LinkedInAdapter extends PlatformAdapter {
  readonly codes = ['LINKEDIN'];
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your post, use the original file, or "Get a copy of your data" in LinkedIn settings. Add the file under My files.';
  override key(u: URL) { const id = decodeURIComponent(u.pathname).match(/(?:activity|ugcPost|share)[:-](\d{10,})/)?.[1]; return id ? `linkedin:${id}` : super.key(u); }
}
/** The X API is a paid service that this app is not connected to, so posts are recognised but not downloaded. */
export class XTwitterAdapter extends PlatformAdapter {
  readonly codes = ['X'];
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: false, files: false };
  override readonly nextStep = 'If it is your post, request your archive under "Download an archive of your data" in X settings. Add the file under My files.';
  override key(u: URL) { const id = u.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1]; return id ? `x:${id}` : super.key(u); }
}
/** Services that are never downloaded from and have no integration of their own. */
export class ClosedAdapter extends PlatformAdapter {
  readonly codes = ['TIKTOK', 'NETFLIX', 'SPOTIFY'];
  override readonly locked = true;
  readonly capabilities = { details: false, ownAccount: false, files: false };
}
