import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mountWeb } from '../src/http/web.js';

const base = mkdtempSync(path.join(os.tmpdir(), 'twu-web-'));
const root = path.join(base, '.hidden'); // hosts may keep apps below a folder whose name starts with a dot
const app = express();
beforeAll(() => {
  for (const s of ['website', 'admin']) {
    mkdirSync(path.join(root, s, 'assets'), { recursive: true });
    writeFileSync(path.join(root, s, 'index.html'), `<title>${s}</title>`);
    writeFileSync(path.join(root, s, 'assets/a.js'), '1');
  }
  writeFileSync(path.join(root, 'secret.txt'), 'secret');
  mountWeb(app, root);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('pages served by Node', () => {
  it('serves each site at any of its addresses, with its own policy', async () => {
    for (const p of ['/', '/plans', '/reset-password']) expect((await request(app).get(p).expect(200)).text).toContain('website');
    for (const p of ['/admin/', '/admin/users']) { const r = await request(app).get(p).expect(200); expect(r.text).toContain('admin'); expect(r.headers['x-robots-tag']).toContain('noindex'); expect(r.headers['cache-control']).toBe('no-cache'); }
    expect((await request(app).get('/admin').expect(301)).headers.location).toBe('/admin/');
  });
  it('caches assets for long, and never answers a missing one with a page', async () => {
    expect((await request(app).get('/assets/a.js').expect(200)).headers['cache-control']).toContain('immutable');
    await request(app).get('/assets/missing.js').expect(404); await request(app).get('/admin/assets/missing.js').expect(404);
  });
  it('does not leave its folder', async () => {
    for (const p of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/admin/..%2f..%2fsecret.txt']) expect((await request(app).get(p)).text).not.toContain('secret');
  });
});
