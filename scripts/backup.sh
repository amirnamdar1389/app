#!/usr/bin/env bash
# ZIRAHAME backup: database (WAL-safe via sqlite3 .backup if available, else file copy) + uploads
set -euo pipefail
DIR="${1:-./backups}"
mkdir -p "$DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
DB="${DB_PATH:-backend/data/zirahame.db}"
if command -v sqlite3 >/dev/null 2>&1 && [ -f "$DB" ]; then
  sqlite3 "$DB" ".backup '$DIR/zirahame-$STAMP.db'"
else
  [ -f "$DB" ] && cp "$DB" "$DIR/zirahame-$STAMP.db"
fi
[ -d backend/uploads ] && tar -czf "$DIR/uploads-$STAMP.tar.gz" backend/uploads || true
echo "Backup written to $DIR (stamp $STAMP)"
