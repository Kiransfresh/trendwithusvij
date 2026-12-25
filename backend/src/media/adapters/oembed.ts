/** What a platform's own public service says about a post. LIMITED: private, or its owner has switched sharing off. */
export interface PublicDetails { title?: string; author?: string; thumbnailUrl?: string; access?: 'PUBLIC' | 'LIMITED' | 'MISSING' }
type Answer = { status: number; body?: Record<string, unknown> };

/** oEmbed is the documented way to show someone's public post elsewhere. It needs no sign-in and never offers files. */
export const oembed = {
  async get(service: 'https://www.youtube.com/oembed' | 'https://publish.x.com/oembed', post: string): Promise<Answer | undefined> {
    const q = new URLSearchParams({ url: post, format: 'json', omit_script: '1' });
    const r = await fetch(`${service}?${q}`, { signal: AbortSignal.timeout(8000) }).catch(() => undefined);
    if (!r) return undefined;
    return { status: r.status, body: r.ok ? ((await r.json().catch(() => undefined)) as Record<string, unknown> | undefined) : undefined };
  },
};
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
export function readDetails(a: Answer | undefined): PublicDetails {
  if (a?.status === 401 || a?.status === 403) return { access: 'LIMITED' };
  if (a?.status === 404 || a?.status === 400) return { access: 'MISSING' };
  if (!a?.body) return {};
  const thumb = text(a.body.thumbnail_url, 2000);
  return { access: 'PUBLIC', title: text(a.body.title, 255), author: text(a.body.author_name, 191), thumbnailUrl: thumb?.startsWith('https://') ? thumb : undefined };
}
