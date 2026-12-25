# Configuration

On a server, values live in `infrastructure/.env`; for local work, in `backend/.env`. Neither is ever committed. A feature whose values are missing stays switched off and says so in the apps; nothing else is affected.

Restart the API and worker after a change: `docker compose up -d` in `infrastructure/`.

## Required

| Name | Meaning |
| --- | --- |
| `PUBLIC_URL` | Address of the website. Must be https in production. |
| `JWT_ACCESS_SECRET` | `openssl rand -hex 32`. Changing it makes everyone's app renew its session. |
| `TOKEN_ENCRYPTION_KEY` | `openssl rand -hex 32`. Protects connected accounts. If it is lost, customers must connect again. |
| `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `REDIS_PASSWORD` | Server only. Letters and digits, because they become part of an address. |

## Razorpay

1. In the Razorpay Dashboard create an API key: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`. Start with a test key (`rzp_test_`).
2. Add a webhook to `https://<your domain>/api/v1/webhooks/razorpay`, choose a secret and set it as `RAZORPAY_WEBHOOK_SECRET`. Tick `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.
3. Turn on automatic capture.

All three values are needed together. Pay once with a test key and refund it before changing to the live key.

## Google sign-in

Create OAuth client IDs in Google Cloud: one of type **Web** (authorised JavaScript origin: your website), and one of type **Android** with the package name `com.kvkmsolutions.trend_with_us` and the SHA-1 of your signing key (with Play App Signing, add Google's SHA-1 too). Put the Web ID first in `GOOGLE_CLIENT_IDS`; separate further IDs with commas.

## Push notifications (Firebase)

- Server: `FCM_SERVICE_ACCOUNT_JSON`, the whole service-account JSON on one line, in single quotes.
- App: build with `--dart-define` for `FIREBASE_API_KEY`, `FIREBASE_APP_ID`, `FIREBASE_SENDER_ID` and `FIREBASE_PROJECT_ID`.

Without them, notifications still appear inside the apps.

## File storage

`STORAGE_DRIVER=local` keeps files in a Docker volume on the server. For S3 or a compatible service set `s3` and the `S3_` values, use a **private** bucket, and allow only `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` on it plus `s3:ListBucket`. Customers get links that work for 15 minutes. Files are not moved when you change this setting.

## Others

| Name | For |
| --- | --- |
| `SMTP_URL`, `MAIL_FROM` | Password reset and emails, such as `smtps://user:password@mail.example.com:465` |
| `YOUTUBE_API_KEY` | Titles and pictures of YouTube links. Never downloads. |
| `MEDIA_WORKER_URL`, `MEDIA_WORKER_SECRET` | The yt-dlp worker; Railway sets both by itself. See [MEDIA_WORKER.md](MEDIA_WORKER.md). |
| `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID` | Customers importing from their own Facebook Pages and linked Instagram professional accounts. See below. |
| `WORKER_CONCURRENCY` | Downloads at the same time (4) |

### Facebook and Instagram import

Use the Facebook **App ID** and **App secret** from *App settings, Basic*. Under *Facebook Login for Business*:

- Valid OAuth redirect address: `<PUBLIC_URL>/connect/callback`
- Deauthorize callback: `<PUBLIC_URL>/api/v1/webhooks/meta/deauthorize`
- Data deletion request: `<PUBLIC_URL>/api/v1/webhooks/meta/data-deletion`
- Configuration: a **User access token** with `pages_show_list`, `pages_read_engagement` and `instagram_basic`. Its ID is `META_LOGIN_CONFIG_ID`.

Until Meta grants advanced access after its review, only people with a role in the Meta app can connect. Instagram keys last about 60 days, then the customer connects again.

Prices, limits, advertisements, retention, maintenance mode and platform rules are changed in the administration, not here.

## Company logo

Add the original KVKM file, unedited, as `kvkm-logo.svg` (or `.png`, `.webp`) to `website/src/assets/` and `admin/src/assets/`, and as `kvkm-logo.png` to `mobile/assets/brand/`. Until then only the product name is shown.

## Android signing

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Keep `upload.jks` and its passwords somewhere safe outside the project. Copy `mobile/android/key.properties.example` to `key.properties` and fill it in, or add these GitHub secrets for the *Android release* workflow: `ANDROID_KEYSTORE_BASE64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without a key, builds are signed for testing only and Google Play refuses them.
