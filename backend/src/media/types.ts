import { fileTypeFromBuffer } from 'file-type';
import type { MediaKind } from '../../generated/prisma/index.js';

/** Containers we store. SVG and HTML are left out because browsers can execute them. */
const TYPES: Record<string, { kind: MediaKind; ext: string }> = {
  'video/mp4': { kind: 'VIDEO', ext: 'mp4' }, 'video/webm': { kind: 'VIDEO', ext: 'webm' },
  'video/quicktime': { kind: 'VIDEO', ext: 'mov' }, 'video/matroska': { kind: 'VIDEO', ext: 'mkv' }, 'video/x-matroska': { kind: 'VIDEO', ext: 'mkv' },
  'video/x-m4v': { kind: 'VIDEO', ext: 'm4v' },
  'image/jpeg': { kind: 'IMAGE', ext: 'jpg' }, 'image/png': { kind: 'IMAGE', ext: 'png' }, 'image/webp': { kind: 'IMAGE', ext: 'webp' },
  'image/gif': { kind: 'IMAGE', ext: 'gif' }, 'image/avif': { kind: 'IMAGE', ext: 'avif' },
  'audio/mpeg': { kind: 'AUDIO', ext: 'mp3' }, 'audio/x-m4a': { kind: 'AUDIO', ext: 'm4a' }, 'audio/mp4': { kind: 'AUDIO', ext: 'm4a' }, 'audio/wav': { kind: 'AUDIO', ext: 'wav' },
  'audio/ogg': { kind: 'AUDIO', ext: 'ogg' }, 'audio/flac': { kind: 'AUDIO', ext: 'flac' }, 'audio/x-flac': { kind: 'AUDIO', ext: 'flac' },
};
export const SNIFF_BYTES = 4100;
/** Decides by file signature. The server's Content-Type header is never trusted. */
export async function sniff(head: Buffer) {
  const mime = (await fileTypeFromBuffer(head).catch(() => undefined))?.mime as string | undefined
    // The cover picture in a music file's tag can be larger than the part read here, which hides the sound after it.
    ?? (head.subarray(0, 3).toString('latin1') === 'ID3' ? 'audio/mpeg' : undefined);
  const known = mime === undefined ? undefined : TYPES[mime];
  return mime && known ? { contentType: mime, ...known } : null;
}
export function cleanFilename(name: string, ext: string) {
  const base = name.normalize('NFC').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|\p{C}]/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
  return `${[...(base || 'media')].slice(0, 120).join('')}.${ext}`;
}
