import { PlatformAdapter } from './adapter.js';

/** Plain https links to a file on any other site. */
export class DirectMediaAdapter extends PlatformAdapter {
  readonly codes: string[] = [];
  readonly capabilities = { details: true, ownAccount: false, files: true };
}

/** Files that their owner has shared by link. The service itself refuses files that are not shared or not downloadable. */
export class CloudStorageAdapter extends PlatformAdapter {
  readonly codes = ['GOOGLE_DRIVE', 'DROPBOX', 'CLOUD_STORAGE'];
  readonly capabilities = { details: true, ownAccount: false, files: true };
  override readonly notAFile = 'This link did not give a file. Share the file itself, not a folder, with "Anyone with the link". Google Drive also shows a page first for files over about 100 MB.';
  private driveId(u: URL) {
    if (!/(^|\.)(drive|docs|drive\.usercontent)\.google\.com$/.test(u.hostname)) return undefined;
    const id = u.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([\w-]{10,})/)?.[1] ?? u.searchParams.get('id');
    return id && /^[\w-]{10,}$/.test(id) ? id : undefined;
  }
  override key(u: URL) {
    const id = this.driveId(u);
    if (id) return `drive:${id}`;
    if (!/(^|\.)dropbox\.com$/.test(u.hostname)) return super.key(u);
    const c = new URL(u); c.searchParams.delete('dl'); c.searchParams.delete('raw'); c.searchParams.delete('st');
    return super.key(c);
  }
  override resolve(u: URL) {
    const id = this.driveId(u);
    if (id) {
      const d = new URL('https://drive.google.com/uc');
      d.searchParams.set('export', 'download'); d.searchParams.set('id', id);
      const key = u.searchParams.get('resourcekey');
      if (key) d.searchParams.set('resourcekey', key);
      return d;
    }
    if (/^(www\.)?dropbox\.com$/.test(u.hostname) && /^\/(s|scl)\//.test(u.pathname)) {
      const d = new URL(u); d.searchParams.delete('raw'); d.searchParams.set('dl', '1');
      return d;
    }
    return u;
  }
}

/** Every file on Commons is free to reuse. Special:FilePath is its documented address for the original file. */
export class WikimediaAdapter extends PlatformAdapter {
  readonly codes = ['WIKIMEDIA'];
  readonly capabilities = { details: true, ownAccount: false, files: true };
  override resolve(u: URL) {
    const name = u.pathname.match(/^\/wiki\/File:(.+)$/)?.[1];
    return name ? new URL(`https://commons.wikimedia.org/wiki/Special:FilePath/${name}`) : u;
  }
}
