# Railway

Five parts in one project: `trend-api` (API, website and administration), `trend-worker` (downloads), MySQL, Redis and a storage bucket. The root `Dockerfile` builds both services; nothing else needs a config file. Both also run the yt-dlp worker: see [MEDIA_WORKER.md](MEDIA_WORKER.md).

The live site runs on Hostinger. Railway is a **separate copy with its own empty database** until you move the domain and the data.

## Set up

1. **Project:** connect this repository. Leave *Root Directory* empty, so that the build sees every folder. Name the service `trend-api`.
2. **Add** → Database → MySQL, then Redis. **Add** → Bucket.
3. **trend-api → Variables → Raw Editor.** Match the names before the dot to your parts:

   ```
   PORT=3000
   DATABASE_URL=${{MySQL.MYSQL_URL}}?connection_limit=10
   REDIS_URL=${{Redis.REDIS_URL}}
   STORAGE_ENDPOINT=${{Bucket.ENDPOINT}}
   STORAGE_BUCKET=${{Bucket.BUCKET}}
   STORAGE_ACCESS_KEY=${{Bucket.ACCESS_KEY_ID}}
   STORAGE_SECRET_KEY=${{Bucket.SECRET_ACCESS_KEY}}
   S3_REGION=${{Bucket.REGION}}
   ADMIN_EMAIL=<your email>
   ADMIN_PASSWORD=<12 characters or more; delete it after the first start>
   ```
   `JWT_ACCESS_SECRET` and `TOKEN_ENCRYPTION_KEY` may be set too (both, on both services). Left out, the API makes them at its first start and keeps them in the bucket as `system/keys.json`. Never delete that file.
4. **Settings → Networking → Generate Domain**, port 3000. The address is used for links by itself; set `FRONTEND_URL` for a domain of your own.
5. **Settings → Deploy:** health check `/api/v1/health/ready`, restart *On failure*.
6. **Second service** from the same repository, named `trend-worker`, with the same variables except the `ADMIN_` ones, plus `SERVICE_ROLE=worker`. No domain and no health check; restart *Always*.
7. Open `https://<address>/api/v1/health/ready`: database, redis and storage show `ok`. The worker appears in the administration.

Optional values (Razorpay, Meta, Google, email) are in [CONFIGURATION.md](CONFIGURATION.md). Razorpay and Meta each need the new address registered on their side before they work there.

| Guide name | Also accepted as |
| --- | --- |
| `FRONTEND_URL` | `PUBLIC_URL` |
| `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY` | `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |

`ADMIN_URL` is not needed: the administration is at `/admin/` on the same address. `JWT_REFRESH_SECRET` is not needed either: refresh tokens are random values, stored only as hashes.

## One service only

For a cheap trial, run just `trend-api` and MySQL: leave out `REDIS_URL` and the storage values, and attach a **volume** (for example at `/data`). The API then does the downloads itself.

## Updates, restarts and backups

- A push to `main` builds and replaces both services. Database changes are applied before the API starts; a failed start leaves the old version running.
- A worker that stops mid-download is replaced, and Redis hands its work to the next one.
- Switch on backups for the MySQL volume, and try a restore before relying on it. Buckets keep no old versions.
- The trial is a one-time credit. When it runs out the services stop, so choose a paid plan before moving customers here.
