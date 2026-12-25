# The image that Railway builds. One image runs both services: trend-api (also serves the website and the
# administration) and trend-worker (SERVICE_ROLE=worker). See docs/RAILWAY.md.
FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS website
WORKDIR /src
COPY website/package.json website/package-lock.json ./
RUN npm ci
COPY website ./
RUN npm run build

FROM base AS admin
WORKDIR /src
COPY admin/package.json admin/package-lock.json ./
RUN npm ci
COPY admin ./
RUN npm run build

FROM base AS backend
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY database /app/database
COPY backend ./
RUN npm run generate && npm run build && npm prune --omit=dev

# yt-dlp, pinned by checksum. media-worker/worker.py uses it to find files on services that permit downloads.
FROM base AS media
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY media-worker/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/media && /opt/media/bin/pip install --no-cache-dir --no-deps --require-hashes -r /tmp/requirements.txt && /opt/media/bin/pip uninstall -y pip

FROM media
WORKDIR /app/backend
ENV NODE_ENV=production PORT=3000 WEB_ROOT=/app/web
COPY --from=backend /app/backend/package.json ./
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/generated ./generated
COPY --from=backend /app/backend/dist ./dist
COPY database /app/database
COPY --from=website /src/dist /app/web/website
COPY --from=admin /src/dist /app/web/admin
COPY media-worker/worker.py /app/media-worker/worker.py
COPY infrastructure/railway/start.mjs ./start.mjs
USER node
EXPOSE 3000
CMD ["node", "start.mjs"]
