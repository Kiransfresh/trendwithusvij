# Build from the repository root: docker build -f infrastructure/docker/backend.Dockerfile .
FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend

FROM base AS build
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
COPY database /app/database
COPY backend ./
RUN npm run generate && npm run build && npm prune --omit=dev

FROM base
ENV NODE_ENV=production PORT=4310 LOCAL_STORAGE_DIR=/data
COPY --from=build /app/backend/package.json ./
COPY --from=build /app/backend/node_modules ./node_modules
COPY --from=build /app/backend/generated ./generated
COPY --from=build /app/backend/dist ./dist
COPY database /app/database
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 4310
CMD ["node", "dist/server.js"]
