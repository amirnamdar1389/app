#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v python3 >/dev/null 2>&1; then
  echo 'Python 3 is required. Install it first: sudo apt install -y python3' >&2
  exit 1
fi
python3 scripts/install.py "$@"
