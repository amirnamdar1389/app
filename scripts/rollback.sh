#!/usr/bin/env bash
# Rollback code to a previous tag. Database/uploads are preserved.
# If the target schema is older, restore backup first (scripts/backup.sh output).
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${1:?Usage: rollback.sh <tag>}"
git fetch --tags
git checkout "$TAG"
(cd backend && npm ci --omit=dev --no-audit --no-fund)
(cd frontend && npm ci --no-audit --no-fund && npm run build)
if command -v docker >/dev/null 2>&1; then docker compose up -d --build; fi
curl -fsS http://127.0.0.1:3000/api/health && echo && echo "Rolled back to $TAG"
