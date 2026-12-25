#!/usr/bin/env bash
# First installation and every update. Backs up the database before changing anything.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Copy .env.example to .env and fill it in first." >&2; exit 1; }
[ "$(stat -c %a .env)" = 600 ] || { echo "Protect the secrets first: chmod 600 infrastructure/.env" >&2; exit 1; }
docker compose config -q
if [ -n "$(docker compose ps -q --status running mysql)" ]; then BACKUP_FILES=no ./scripts/backup.sh; fi
docker compose build --pull
docker compose up -d --wait --wait-timeout 300
port=$(docker compose port web 8080)
curl -fsS "http://$port/api/v1/health/ready"; echo
curl -fsS -o /dev/null "http://$port/"; curl -fsS -o /dev/null "http://$port/admin/"
echo "Website, admin and API answer on http://$port"
