#!/usr/bin/env bash
# ZIRAHAME update: pull latest tag/branch, install, build, restart.
# User data lives in DB_PATH / UPLOAD_DIR and is NEVER touched by updates.
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${1:-}"
git fetch --tags --all
if [ -n "$TAG" ]; then git checkout "$TAG"; else git pull --ff-only; fi
echo "Version: $(git describe --tags --always 2>/dev/null || git rev-parse --short HEAD)"
(cd backend && npm ci --omit=dev --no-audit --no-fund)
(cd frontend && npm ci --no-audit --no-fund && npm run build)
if command -v docker >/dev/null 2>&1 && [ -f docker-compose.yml ]; then
  docker compose up -d --build
  docker compose ps
else
  echo "Restart your process manager (pm2 restart zirahame / systemctl restart zirahame)."
fi
curl -fsS http://127.0.0.1:3000/api/health && echo && echo "Update OK"
