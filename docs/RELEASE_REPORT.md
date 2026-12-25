# Release report, 25 December 2026

**Live:** <https://trendwithus.kvkmsolutions.com> on Hostinger Node.js hosting (one process, MySQL, no Redis).

## What changed

- Bulk downloader on the website and in the app: mixed links, TXT and CSV, automatic recognition, duplicates, choosing items, progress with measured speed, cancel, retry and history.
- One adapter for each source. YouTube shows details only. Facebook and Instagram work through the customer's own connected accounts. Google Drive, Dropbox, cloud storage, Wikimedia and direct files are downloaded when their owner allows it. Everything else is refused with a reason and the official way to get the file.
- Music as a third kind of media, coupons, per-source limits, failure figures and plan creation in the administration.
- A glass look for website, administration and app.
- Files for Railway ([guide](RAILWAY.md)).

## What was checked

| Part | Result |
| --- | --- |
| Backend with MySQL 8.4 and a Redis-compatible server | 119 of 119 tests |
| Backend without Redis, as on Hostinger | 119 of 119 tests |
| Website, administration | Type check, tests and production builds pass; main screens viewed in a browser |
| App | No analyser findings, 23 of 23 tests, screens viewed as pictures |
| Secrets | None found in the files or in the history |

The tests cover single and mixed links, 20-link lists, TXT, CSV, duplicates, invalid, unsupported and restricted links, cancel, retry, limits and expiry, payment checks, stopped workers and administrator rights. Payments, Facebook and Instagram were tested against local stand-ins.

## What was not checked

- A real payment and refund, and a real import from Facebook or Instagram.
- The app on a phone. APK files are signed with a debug key: fine for testing, refused by Google Play.
- Google sign-in, push notifications, email and an S3 store: no values were supplied.
- Load, an outside security review, and an iPhone build.

## Still needed

1. Meta business verification and App Review, before customers without a role in the Meta app can connect.
2. Razorpay approval of the website address `trendwithus.kvkmsolutions.com`.
3. An Android upload key, the original KVKM logo, an email service, and a support address.
4. A lawyer's review of the policies, which are plain drafts.

## Behaviour worth knowing

- "Daily Unlimited" has a published fair-use limit of 500 videos a day, changeable in the administration.
- A plan lasts 24 hours from payment while limits reset at midnight India time, so one purchase that spans midnight can use two days' allowance.
- Only successful downloads count. Failed, cancelled, duplicate and refused links do not.
