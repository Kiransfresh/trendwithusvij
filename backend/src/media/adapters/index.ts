import { PlatformAdapter } from './adapter.js';
import { CloudStorageAdapter, DirectMediaAdapter, WikimediaAdapter } from './files.js';
import { FacebookAdapter, InstagramAdapter } from './meta.js';
import { InternetArchiveAdapter, MediaCccAdapter, PeerTubeAdapter } from './pages.js';
import { ClosedAdapter, LinkedInAdapter, XTwitterAdapter } from './restricted.js';
import { YouTubeAdapter } from './youtube.js';

export type { OwnItem, PlatformAdapter } from './adapter.js';

/** To support another source, write its class, list it here and add its platform row in cli/seed-data.ts. */
const adapters: PlatformAdapter[] = [
  new YouTubeAdapter(), new FacebookAdapter(), new InstagramAdapter(), new LinkedInAdapter(), new XTwitterAdapter(),
  new ClosedAdapter(), new CloudStorageAdapter(), new WikimediaAdapter(),
  new InternetArchiveAdapter(), new MediaCccAdapter(), new PeerTubeAdapter(),
];
const direct = new DirectMediaAdapter();
const byCode = new Map(adapters.flatMap((a) => a.codes.map((c) => [c, a] as const)));

/** Links of unknown sites, and of sources an administrator has added, are treated as direct files. */
export const adapterFor = (code: string | undefined): PlatformAdapter => (code && byCode.get(code)) || direct;
