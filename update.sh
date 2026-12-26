#!/usr/bin/env bash
# ZiraChat updater — pulls latest code and rebuilds (data/ and uploads/ are preserved)
set -euo pipefail
cd "$(dirname "$0")"
echo "⬇️  دریافت آخرین نسخه ..."
git pull --ff-only
if docker compose version >/dev/null 2>&1; then DC="docker compose"; elif command -v docker-compose >/dev/null 2>&1; then DC="docker-compose"; else DC=""; fi
if [ -n "$DC" ]; then
  echo "🐳 بازسازی کانتینر ..."
  $DC up -d --build
  PORT=$(grep -E '^PORT=' .env 2>/dev/null | cut -d= -f2 || echo 3000)
  for i in $(seq 1 30); do curl -fsS "http://127.0.0.1:${PORT:-3000}/api/health" >/dev/null 2>&1 && break; sleep 3; done
else
  echo "🔨 ساخت نسخه جدید (بدون Docker) ..."
  npm install --no-audit --no-fund && npm run build
  echo "حالا سرور را ری‌استارت کنید:  npm run start"
fi
echo "✅ زیرا چت به‌روز شد."
