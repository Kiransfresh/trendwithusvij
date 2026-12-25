import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express, type Response } from 'express';

// The same page policies as infrastructure/nginx/headers-*.inc, for hosts where Node serves the pages itself.
const common = { 'Strict-Transport-Security': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
const website = {
  ...common, 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://checkout.razorpay.com https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; font-src 'self' data:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https://*.razorpay.com https://accounts.google.com/gsi/; frame-src https://*.razorpay.com https://accounts.google.com/gsi/ https://www.youtube-nocookie.com https://www.facebook.com https://www.instagram.com https://platform.twitter.com https://www.linkedin.com; form-action 'self' https://*.razorpay.com; base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
};
const admin = {
  ...common, 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: https:; base-uri 'self'; form-action 'self'; object-src 'none'; frame-ancestors 'none'",
};

/** Serves the built website at / and the administration at /admin/ from `root`. */
export function mountWeb(app: Express, root: string) {
  const site = (base: string, dir: string, headers: Record<string, string>) => {
    const index = path.join(dir, 'index.html');
    if (!existsSync(index)) throw new Error(`Missing ${index}`);
    const page = (r: Response) => { r.set({ ...headers, 'Cache-Control': 'no-cache' }); };
    const router = express.Router();
    router.use('/assets', express.static(path.join(dir, 'assets'), { index: false, redirect: false, setHeaders: (r) => { r.set({ ...headers, 'Cache-Control': 'public, max-age=31536000, immutable' }); } }), (_q, r) => { r.status(404).end(); });
    router.use(express.static(dir, { index: false, redirect: false, setHeaders: page }));
    router.get('/{*path}', (_q, r) => { page(r); /* a full path would be refused if any parent folder starts with a dot */ r.sendFile('index.html', { root: dir, cacheControl: false }); });
    app.use(base, router);
  };
  app.get('/admin', (q, r, next) => { if (q.path === '/admin') r.redirect(301, '/admin/'); else next(); });
  site('/admin', path.join(root, 'admin'), admin);
  site('/', path.join(root, 'website'), website);
}
