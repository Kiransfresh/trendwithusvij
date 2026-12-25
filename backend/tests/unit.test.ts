import { describe, expect, it } from 'vitest';
import { decrypt, encrypt, hashPassword, verifyPassword } from '../src/lib/crypto.js';
import { istDate, nextIstMidnight } from '../src/lib/time.js';
import { assertSafeUrl, isPublicIp } from '../src/media/safe-fetch.js';
import { cleanFilename } from '../src/media/types.js';
import { linksInCsv, linksInText } from '../src/modules/media.routes.js';

describe('time', () => {
  it('resets at midnight in Asia/Kolkata, not UTC', () => {
    expect(istDate(new Date('2026-12-23T18:29:59Z'))).toBe('2026-12-23');
    expect(istDate(new Date('2026-12-23T18:30:00Z'))).toBe('2026-12-24');
    expect(nextIstMidnight(new Date('2026-12-23T18:29:59Z')).toISOString()).toBe('2026-12-23T18:30:00.000Z');
    expect(nextIstMidnight(new Date('2026-12-23T18:30:00Z')).toISOString()).toBe('2026-12-24T18:30:00.000Z');
  });
});
describe('SSRF guard', () => {
  it.each(['127.0.0.1', '10.0.0.5', '172.16.3.1', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'nonsense'])('refuses %s', (ip) => expect(isPublicIp(ip)).toBe(false));
  it.each(['8.8.8.8', '2606:4700:4700::1111'])('accepts %s', (ip) => expect(isPublicIp(ip)).toBe(true));
  it.each(['http://example.com/a.mp4', 'file:///etc/passwd', 'ftp://example.com/a', 'https://127.0.0.1/a', 'https://2130706433/a', 'https://0x7f.1/a', 'https://[::1]/a', 'https://[::ffff:7f00:1]/a', 'https://localhost/a', 'https://db/a', 'https://api.internal/a', 'https://user:pw@example.com/a', 'https://example.com:8443/a', 'javascript:alert(1)', ''])('refuses %s', (u) => expect(() => assertSafeUrl(u)).toThrow());
  it('accepts a normal https link', () => expect(assertSafeUrl('https://example.com/a.mp4').hostname).toBe('example.com'));
});
describe('helpers', () => {
  it('encrypts OAuth tokens with authentication', () => {
    const c = encrypt('secret-token');
    expect(c).not.toContain('secret'); expect(decrypt(c)).toBe('secret-token'); expect(encrypt('secret-token')).not.toBe(c);
    const raw = Buffer.from(c.slice(3), 'base64'); raw[raw.length - 1]! ^= 1;
    expect(() => decrypt(`v1.${raw.toString('base64')}`)).toThrow();
  });
  it('hashes passwords', async () => { const h = await hashPassword('abc'); expect(await verifyPassword('abc', h)).toBe(true); expect(await verifyPassword('abd', h)).toBe(false); expect(await verifyPassword('abc', null)).toBe(false); });
  it('reads links from TXT and CSV', () => {
    expect(linksInText('\uFEFFhttps://a.com/1.mp4\r\n\r\nnot a link\nhttps://a.com/1.mp4, https://b.com/2.mp4\nSee https://c.com/x,y.mp4. ')).toEqual(['https://a.com/1.mp4', 'not a link', 'https://a.com/1.mp4', 'https://b.com/2.mp4', 'https://c.com/x,y.mp4']);
    expect(linksInCsv('title,url\n"A, B","https://a.com/x,y.mp4"\nC,https://a.com/z.png')).toEqual(['https://a.com/x,y.mp4', 'https://a.com/z.png']);
  });
  it('makes safe filenames', () => { expect(cleanFilename('../../etc/passwd', 'mp4')).toBe('etc passwd.mp4'); expect(cleanFilename('a\r\nb".mov', 'mp4')).toBe('a b.mp4'); expect(cleanFilename('...', 'png')).toBe('media.png'); });
});
