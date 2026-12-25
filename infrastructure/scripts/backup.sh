#!/usr/bin/env bash
# Saves the database (and files kept on this server) to infrastructure/backups.
# Daily at 02:30:  30 2 * * * /opt/trend-with-us/infrastructure/scripts/backup.sh >> /var/log/trendwithus-backup.log 2>&1
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
keep=${BACKUP_KEEP_DAYS:-14}; dir=${BACKUP_DIR:-$PWD/backups}; stamp=$(date +%Y%m%d-%H%M%S)
mkdir -p "$dir"
out="$dir/trendwithus-$stamp.sql.gz"
trap 'rm -f "$out.part" "$dir/trendwithus-$stamp.files.tar.gz.part"' EXIT
docker compose exec -T mysql sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump --single-transaction --quick --no-tablespaces -u"$MYSQL_USER" "$MYSQL_DATABASE"' | gzip > "$out.part"
# mysqldump writes this line last, so a cut-off copy is never kept.
gzip -dc "$out.part" | tail -n 1 | grep -q 'Dump completed' || { echo "Backup is incomplete; nothing was saved." >&2; exit 1; }
mv "$out.part" "$out"
if [ "${BACKUP_FILES:-yes}" = yes ]; then
  files="$dir/trendwithus-$stamp.files.tar.gz"
  docker compose exec -T api tar -C /data -czf - . > "$files.part"; mv "$files.part" "$files"
fi
find "$dir" -maxdepth 1 -type f -name 'trendwithus-*.gz' -mtime +"$keep" -delete
echo "$(date -Is) saved $out ($(du -h "$out" | cut -f1)). Copy backups to another server as well."
