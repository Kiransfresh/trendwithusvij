# Website and admin as static files, with Nginx passing /api/v1 to the API.
FROM node:24-bookworm-slim AS website
WORKDIR /src
COPY website/package.json website/package-lock.json ./
RUN npm ci
COPY website ./
RUN npm run build

FROM node:24-bookworm-slim AS admin
WORKDIR /src
COPY admin/package.json admin/package-lock.json ./
RUN npm ci
COPY admin ./
RUN npm run build

FROM nginx:1.28-alpine
COPY infrastructure/nginx/app.conf /etc/nginx/conf.d/default.conf
COPY infrastructure/nginx/headers-*.inc /etc/nginx/
COPY --from=website /src/dist /srv/website
COPY --from=admin /src/dist /srv/admin/admin
EXPOSE 8080
