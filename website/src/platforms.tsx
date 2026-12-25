import { Cloud, FileText, Film, Globe, Image as ImageIcon, Music } from 'lucide-react';
import type { Kind } from './api';
import { cx } from './cx';

const logos = import.meta.glob<string>('./assets/brands/*.svg', { eager: true, query: '?url', import: 'default' });
const HOSTS: [string, RegExp][] = [
  ['YOUTUBE', /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/], ['FACEBOOK', /(^|\.)(facebook\.com|fb\.com|fb\.watch)$/], ['INSTAGRAM', /(^|\.)(instagram\.com|instagr\.am)$/],
  ['LINKEDIN', /(^|\.)(linkedin\.com|lnkd\.in)$/], ['X', /(^|\.)(x\.com|twitter\.com|t\.co)$/], ['TIKTOK', /(^|\.)tiktok\.com$/], ['GOOGLE_DRIVE', /^(drive|docs)\.google\.com$/], ['DROPBOX', /(^|\.)(dropbox\.com|dropboxusercontent\.com)$/],
  ['CLOUD_STORAGE', /(^|\.)(amazonaws\.com|r2\.dev|r2\.cloudflarestorage\.com|storage\.googleapis\.com|blob\.core\.windows\.net|digitaloceanspaces\.com|backblazeb2\.com)$/], ['WIKIMEDIA', /(^|\.)wikimedia\.org$/], ['INTERNET_ARCHIVE', /(^|\.)archive\.org$/], ['MEDIA_CCC', /(^|\.)media\.ccc\.de$/], ['PEERTUBE', /^(framatube\.org|video\.blender\.org|tilvids\.com|diode\.zone|makertube\.net)$/],
];
export const platformNames: Record<string, string> = { YOUTUBE: 'YouTube', FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram', LINKEDIN: 'LinkedIn', X: 'X', TIKTOK: 'TikTok', GOOGLE_DRIVE: 'Google Drive', DROPBOX: 'Dropbox', CLOUD_STORAGE: 'Cloud storage', WIKIMEDIA: 'Wikimedia', INTERNET_ARCHIVE: 'Internet Archive', MEDIA_CCC: 'media.ccc.de', PEERTUBE: 'PeerTube', DIRECT: 'Direct file' };
/** A first guess for the icons while typing. The server decides what each link really is. */
export function guess(url: string) {
  const host = URL.parse(url)?.hostname;
  return host ? HOSTS.find(([, r]) => r.test(host))?.[0] ?? 'DIRECT' : null;
}
export function PlatformIcon({ code, kind, className }: { code: string | null | undefined; kind?: Kind | null; className?: string }) {
  const logo = code && logos[`./assets/brands/${code.toLowerCase()}.svg`];
  if (logo) return <img src={logo} alt="" className={cx('object-contain', className)} />;
  const Icon = kind ? kindIcon[kind] : code === 'CLOUD_STORAGE' ? Cloud : code ? Globe : FileText;
  return <Icon className={cx('text-muted', className)} aria-hidden />;
}
export const kindIcon = { VIDEO: Film, IMAGE: ImageIcon, AUDIO: Music } as const;
export const kindName = { VIDEO: 'Video', IMAGE: 'Image', AUDIO: 'Music' } as const;

/** Splits pasted text the way the server does, to count links while typing. */
export function readLinks(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).flatMap((l) => l.match(/https?:\/\/\S+/gi)?.flatMap((s) => s.split(/[,;](?=https?:\/\/)/i)).map((s) => s.replace(/[.,;"'<>)\]]+$/, '')) ?? [l]);
  const unique = [...new Set(lines)], by = new Map<string, number>();
  let invalid = 0;
  for (const l of unique) { const c = /^https?:\/\//i.test(l) ? guess(l) : null; if (c) by.set(c, (by.get(c) ?? 0) + 1); else invalid++; }
  return { lines, unique, invalid, by: [...by].sort((a, b) => b[1] - a[1]) };
}
