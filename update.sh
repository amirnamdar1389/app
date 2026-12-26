#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
#  Zirra Chat (زیرا چت) — One-Command Updater
# ==============================================================================

REPO_BRANCH="${REPO_BRANCH:-arena/84d05888-app}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "[+] دریافت آخرین نسخه زیرا چت از شاخه ${REPO_BRANCH} ..."
git fetch origin "$REPO_BRANCH"
git pull --ff-only origin "$REPO_BRANCH"

echo "[+] بازسازی و راه‌اندازی مجدد سرویس‌ها..."
docker compose up -d --build

echo "[+] پاکسازی ایمیج‌های قدیمی..."
docker image prune -f >/dev/null 2>&1 || true

echo ""
echo "✅ زیرا چت با موفقیت آپدیت شد!"
docker compose ps
