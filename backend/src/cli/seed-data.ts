import { db } from '../lib/db.js';

const plans = [
  { code: 'FREE', name: 'Free', tier: 0, pricePaise: 0, description: 'Your first 20 authorized video downloads, on us.', videoLifetimeLimit: 20, videoDailyLimit: null, imageDailyLimit: 20, audioDailyLimit: 20, fairUseDailyVideos: null, showAds: true, bulkImport: false, advancedGallery: false, queuePriority: 10 },
  { code: 'DAILY_MINI', name: 'Daily Mini', tier: 1, pricePaise: 500, description: '49 authorized video downloads every day, with bulk import and no ads.', videoLifetimeLimit: null, videoDailyLimit: 49, imageDailyLimit: 200, audioDailyLimit: 200, fairUseDailyVideos: null, showAds: false, bulkImport: true, advancedGallery: false, queuePriority: 5 },
  { code: 'DAILY_UNLIMITED', name: 'Daily Unlimited', tier: 2, pricePaise: 1000, description: 'Unlimited eligible video downloads within fair use, plus the advanced gallery.', videoLifetimeLimit: null, videoDailyLimit: null, imageDailyLimit: null, audioDailyLimit: null, fairUseDailyVideos: 500, showAds: false, bulkImport: true, advancedGallery: true, queuePriority: 1 },
];
const platforms = [
  { code: 'YOUTUBE', name: 'YouTube', mode: 'METADATA_ONLY', hosts: ['youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com', 'ytimg.com'], notes: 'Details only. Use your own YouTube Studio or Google Takeout export to add your videos.' },
  { code: 'INSTAGRAM', name: 'Instagram', mode: 'OWNER_API', hosts: ['instagram.com', 'cdninstagram.com', 'instagr.am'], notes: 'Connect your own professional account, linked to your Facebook Page, to import your media.' },
  { code: 'FACEBOOK', name: 'Facebook', mode: 'OWNER_API', hosts: ['facebook.com', 'fb.watch', 'fb.com', 'fbcdn.net', 'fbsbx.com'], notes: 'Connect your own Facebook Page to import its videos.' },
  { code: 'TIKTOK', name: 'TikTok', mode: 'BLOCKED', hosts: ['tiktok.com', 'tiktokcdn.com', 'tiktokcdn-us.com', 'tiktokv.com', 'muscdn.com'], notes: 'Use TikTok\'s own data export.' },
  { code: 'X', name: 'X', mode: 'METADATA_ONLY', hosts: ['x.com', 'twitter.com', 't.co', 'twimg.com'], notes: 'Use the X data archive.' },
  { code: 'LINKEDIN', name: 'LinkedIn', mode: 'METADATA_ONLY', hosts: ['linkedin.com', 'lnkd.in', 'licdn.com'], notes: 'Use your original file, or LinkedIn\'s "Get a copy of your data".' },
  { code: 'GOOGLE_DRIVE', name: 'Google Drive', mode: 'DIRECT_DOWNLOAD', hosts: ['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'], notes: 'Share the file with "Anyone with the link".' },
  { code: 'DROPBOX', name: 'Dropbox', mode: 'DIRECT_DOWNLOAD', hosts: ['dropbox.com', 'dropboxusercontent.com'], notes: 'Paste the share link of a file.' },
  { code: 'CLOUD_STORAGE', name: 'Cloud storage', mode: 'DIRECT_DOWNLOAD', hosts: ['amazonaws.com', 'storage.googleapis.com', 'r2.dev', 'r2.cloudflarestorage.com', 'blob.core.windows.net', 'digitaloceanspaces.com', 'backblazeb2.com'], notes: 'Public or signed links from Amazon S3, Google Cloud, Cloudflare R2, Azure and similar services.' },
  { code: 'WIKIMEDIA', name: 'Wikimedia Commons', mode: 'DIRECT_DOWNLOAD', hosts: ['commons.wikimedia.org', 'upload.wikimedia.org'], notes: 'Free media. Follow the licence shown on the file page.' },
  { code: 'INTERNET_ARCHIVE', name: 'Internet Archive', mode: 'DIRECT_DOWNLOAD', hosts: ['archive.org'], notes: 'Public items that the archive offers for download. Follow the licence shown on the page.' },
  { code: 'MEDIA_CCC', name: 'media.ccc.de', mode: 'DIRECT_DOWNLOAD', hosts: ['media.ccc.de'], notes: 'Recordings of talks, offered for download under free licences.' },
  { code: 'PEERTUBE', name: 'PeerTube', mode: 'DIRECT_DOWNLOAD', hosts: ['framatube.org', 'video.blender.org', 'tilvids.com', 'diode.zone', 'makertube.net'], notes: 'Videos whose creator allows downloads. Add the address of another PeerTube server to accept it.' },
  { code: 'NETFLIX', name: 'Netflix', mode: 'BLOCKED', hosts: ['netflix.com', 'nflxvideo.net'], notes: null },
  { code: 'SPOTIFY', name: 'Spotify', mode: 'BLOCKED', hosts: ['spotify.com', 'scdn.co'], notes: null },
] as const;

/** Adds missing rows only, so running it again never undoes an administrator's changes. */
export async function seed() {
  for (const p of plans) await db.plan.upsert({ where: { code: p.code }, create: p, update: {} });
  for (const p of platforms) await db.platform.upsert({ where: { code: p.code }, create: { ...p, hosts: [...p.hosts] }, update: {} });
}
