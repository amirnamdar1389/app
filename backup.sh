#!/usr/bin/env bash
# ZiraChat backup — database (SQLite WAL) + uploads + .env → backups/zirachats-YYYYMMDD-HHMMSS.tar.gz
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="backups/zirachats-${STAMP}.tar.gz"
# Safety: checkpoint WAL into the main db file first (via a tiny node one-liner if available)
command -v node >/dev/null 2>&1 && node -e "
try { const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('./data/onegram.db'); db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); db.close(); } catch(e) { console.error('checkpoint skipped', e.message); }
" 2>/dev/null || true
tar -czf "$OUT" data/onegram.db uploads .env 2>/dev/null || tar -czf "$OUT" data uploads
echo "✅ بکاپ ساخته شد: $OUT ($(du -h "$OUT" | cut -f1))"
# Keep only the last 10 backups
ls -t backups/zirachats-*.tar.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
echo "🧹 بکاپ‌های قدیمی پاک شدند (نگه‌داری ۱۰ تای آخر)."
echo "بازگردانی: tar -xzf $OUT و ری‌استارت کانتینر"
