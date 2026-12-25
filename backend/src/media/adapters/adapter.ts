import type { MediaKind } from '../../../generated/prisma/index.js';
import type { Located } from '../media-worker.js';
import type { PublicDetails } from './oembed.js';

/** An item that the official API has confirmed to belong to one of the customer's connected accounts. */
export interface OwnItem { connectedAccountId: string; externalId: string; title: string; kind: MediaKind; thumbnailUrl?: string }

/**
 * One class for each kind of source. Adapters only describe permitted ways to reach a file. They never
 * read a file out of a platform's web page, and the platform rule in the database still decides.
 */
export abstract class PlatformAdapter {
  /** Codes of the platform rows this adapter serves. */
  abstract readonly codes: readonly string[];
  /** The service forbids downloading in its terms, so no setting may switch direct downloads on. */
  readonly locked: boolean = false;
  /** What works today, shown to customers and administrators. */
  abstract readonly capabilities: { details: boolean; ownAccount: boolean; files: boolean };
  /** The official way to get the file when a link cannot be downloaded. */
  readonly nextStep: string | null = null;
  /** Shown when a link of this source answers with a page and not with a file. */
  readonly notAFile: string = 'This link does not lead directly to a supported video, music or image file.';

  /** False while keys that the official API needs are missing on the server. */
  configured(): boolean { return true; }
  /** The same media gives the same key, however its link is written. */
  key(u: URL): string { return plainKey(u); }
  /** Turns a share link into the address that the service itself offers for downloading. */
  resolve(u: URL): URL { return u; }
  /** Asks which file a page offers, for services whose links are pages and that permit downloads. */
  async locate(_u: URL, _signal?: AbortSignal): Promise<Located | undefined> { return undefined; }
  /** Title, creator and picture of a public post, from the platform's official service. */
  async details(_u: URL): Promise<PublicDetails> { return {}; }
  /** The platform's own player for a public post, whoever has published it. */
  embed(_u: URL): string | null { return null; }
  /** Finds the link among the media of the customer's own connected accounts. */
  async findOwn(_userId: string, _u: URL): Promise<OwnItem | undefined> { return undefined; }
}

const TRACKING = /^(utm_\w+|fbclid|gclid|igsh|igshid|mibextid|si|feature|ref_src)$/;
export function plainKey(u: URL) {
  const c = new URL(u);
  c.hash = '';
  c.hostname = c.hostname.replace(/^(www|m)\./, '');
  for (const k of [...c.searchParams.keys()]) if (TRACKING.test(k)) c.searchParams.delete(k);
  c.searchParams.sort();
  return c.href.replace(/\/$/, '');
}
