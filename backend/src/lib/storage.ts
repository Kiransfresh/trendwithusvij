import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';
import { hmacHex, safeEqual } from './crypto.js';

export interface LinkInfo { filename: string; contentType: string; inline: boolean }
interface Storage {
  put(key: string, body: Readable, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  link(key: string, info: LinkInfo): Promise<string>;
  check(): Promise<void>;
}
const TTL = 15 * 60;
export const disposition = (i: Pick<LinkInfo, 'filename' | 'inline'>) =>
  `${i.inline ? 'inline' : 'attachment'}; filename="${i.filename.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(i.filename)}`;

class S3Storage implements Storage {
  private s3 = new S3Client({
    region: config.S3_REGION,
    endpoint: config.S3_ENDPOINT,
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    credentials: config.S3_ACCESS_KEY_ID
      ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY ?? '' }
      : undefined,
  });
  private Bucket = config.S3_BUCKET!;
  async put(Key: string, Body: Readable, ContentType: string) {
    await new Upload({ client: this.s3, params: { Bucket: this.Bucket, Key, Body, ContentType } }).done();
  }
  async remove(Key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.Bucket, Key }));
  }
  link(Key: string, i: LinkInfo) {
    return getSignedUrl(this.s3, new GetObjectCommand({
      Bucket: this.Bucket, Key, ResponseContentType: i.contentType, ResponseContentDisposition: disposition(i),
    }), { expiresIn: TTL });
  }
  async check() { await this.s3.send(new HeadBucketCommand({ Bucket: this.Bucket })); }
}

const root = path.resolve(config.LOCAL_STORAGE_DIR);
const local = (key: string) => {
  const p = path.resolve(root, key);
  if (!p.startsWith(root + path.sep)) throw new Error('Invalid storage key');
  return p;
};
class LocalStorage implements Storage {
  async put(key: string, body: Readable) {
    const p = local(key);
    await mkdir(path.dirname(p), { recursive: true });
    try { await pipeline(body, createWriteStream(p)); }
    catch (e) { await rm(p, { force: true }); throw e; }
  }
  async remove(key: string) { await rm(local(key), { force: true }); }
  async link(key: string, i: LinkInfo) {
    const payload = Buffer.from(JSON.stringify({ key, ...i, exp: Math.floor(Date.now() / 1000) + TTL })).toString('base64url');
    return `/api/v1/files/raw/${payload}.${sign(payload)}`;
  }
  async check() { await mkdir(root, { recursive: true }); await stat(root); }
}
const sign = (payload: string) => hmacHex(config.TOKEN_ENCRYPTION_KEY, `file:${payload}`);

export async function openLocalLink(token: string) {
  const [payload = '', sig = ''] = token.split('.');
  if (config.STORAGE_DRIVER !== 'local' || !safeEqual(sig, sign(payload))) return null;
  const info = JSON.parse(Buffer.from(payload, 'base64url').toString()) as LinkInfo & { key: string; exp: number };
  if (info.exp < Date.now() / 1000) return null;
  return { ...info, path: local(info.key) };
}
export { createReadStream };
export const storage: Storage = config.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage();
