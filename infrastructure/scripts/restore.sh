#!/usr/bin/env bash
# Replaces the live database with a backup. Takes a fresh backup first.
# Usage: restore.sh backups/trendwithus-YYYYMMDD-HHMMSS.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
file=$(realpath "${1:?Give the .sql.gz file to restore}")
gzip -t "$file"
read -r -p "This replaces ALL current TREND WITH US data with $(basename "$file"). Type RESTORE to continue: " answer
[ "$answer" = RESTORE ] || { echo "Nothing was changed."; exit 1; }
./scripts/backup.sh
docker compose stop api worker
gzip -dc "$file" | docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"'
docker compose up -d
echo "Restored. Check: docker compose ps"
