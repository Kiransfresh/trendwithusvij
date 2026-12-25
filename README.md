# TREND WITH US

"Your media. Your way." A media manager and downloader for media people own or may use. By KVKM SOLUTIONS.

| Folder | What it is |
| --- | --- |
| `mobile/` | Flutter app (Android and iOS) |
| `website/` | Customer website, React |
| `admin/` | Administration, React, served at `/admin` |
| `backend/` | API and download worker, Node.js and Express |
| `database/` | Prisma schema and MySQL migrations |
| `infrastructure/` | Docker, Railway, Hostinger, Nginx, Redis, backups |
| `docs/` | [Configuration](docs/CONFIGURATION.md), [deployment](docs/DEPLOYMENT.md), [Railway](docs/RAILWAY.md), [release report](docs/RELEASE_REPORT.md), API description (`openapi.json`, also at `/api/v1/openapi.json`) |

## Run it locally

You need Node 22 or newer, MySQL 8, Redis (6.2 or newer) and Flutter 3.44.

```bash
cd backend
npm ci
cp .env.example .env      # fill in DATABASE_URL, REDIS_URL and the two secrets
npm run generate && npm run build
export $(grep DATABASE_URL .env) && npm run migrate
node --env-file=.env dist/cli/seed.js
npm run dev               # and in a second terminal: npm run dev:worker
```

First administrator (the password needs 12 characters or more):

```bash
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' node --env-file=.env dist/cli/create-admin.js
```

Website: `cd website && npm ci && npm run dev`, then <http://localhost:5175>.
Admin: `cd admin && npm ci && npm run dev`, then <http://localhost:5174/admin/>.
App on an Android emulator: `cd mobile && flutter run --dart-define=API_URL=http://10.0.2.2:4310/api/v1`.

## Tests

| Where | Command | Needs |
| --- | --- | --- |
| Backend | `npm test` | `TEST_DATABASE_URL` (its name must contain "test") and `TEST_REDIS_URL` |
| Website, admin | `npm test`, `npm run build` | nothing |
| App | `flutter analyze`, `flutter test` | nothing |
| App with the real API | `TWU_API=http://127.0.0.1:4310/api/v1 flutter test test/server_test.dart` | a running backend |

## Rules built into the product

- Every link needs a stated right to use it. Sources whose rules forbid downloads are refused on every plan; YouTube links show details only.
- Only successful downloads are counted. Days follow India time.
- Paid plans are bought by the day, last 24 hours each and never renew by themselves.
