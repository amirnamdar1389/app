#!/usr/bin/env bash
# Portal — one-command installer (bootstrap).
#
#   curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/main/install.sh | sudo bash -s -- --domain app.zirra.ir
#
# It downloads the latest release of Portal, then hands over to scripts/install.sh
# which installs WireGuard, Node.js, TLS, the systemd service and the portal CLI.
set -Eeuo pipefail

REPO_URL="${PORTAL_REPO_URL:-https://github.com/amirnamdar1389/app.git}"
REPO_SLUG="${PORTAL_REPO_SLUG:-amirnamdar1389/app}"
BRANCH="${PORTAL_BRANCH:-main}"
TMP_DIR=""

cleanup() { [ -n "$TMP_DIR" ] && rm -rf "$TMP_DIR" || true; }
trap cleanup EXIT

say()  { printf '\033[36m▸\033[0m %s\n' "$*"; }
fail() { printf '\033[31m✖\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || [ "${PORTAL_ALLOW_NONROOT:-0}" = "1" ] || fail "run this installer as root: curl ... | sudo bash"

# 1) local checkout? run its installer directly
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || echo "")"
if [ -n "$SELF_DIR" ] && [ -f "$SELF_DIR/scripts/install.sh" ]; then
  say "using the local source tree at $SELF_DIR"
  exec bash "$SELF_DIR/scripts/install.sh" "$@"
fi

# 2) download a release tarball (fast, no git history)
TMP_DIR="$(mktemp -d)"
TARBALL="$TMP_DIR/portal.tar.gz"
say "downloading Portal (${BRANCH}) from GitHub"
if command -v curl >/dev/null 2>&1; then
  curl -fsSL --retry 3 --connect-timeout 15 -o "$TARBALL" \
    "https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/heads/${BRANCH}" || true
else
  command -v wget >/dev/null 2>&1 || fail "curl or wget is required"
  wget -qO "$TARBALL" "https://codeload.github.com/${REPO_SLUG}/tar.gz/refs/heads/${BRANCH}" || true
fi

if [ -s "$TARBALL" ]; then
  tar -xzf "$TARBALL" -C "$TMP_DIR"
  SRC="$(find "$TMP_DIR" -maxdepth 1 -mindepth 1 -type d | head -n1)"
  if [ ! -f "$SRC/scripts/install.sh" ]; then
    fail "branch '${BRANCH}' does not contain the Portal installer yet.
   Use the branch that does, for example:
     export PORTAL_BRANCH=arena/8dc8b905-app
     curl -fsSL https://raw.githubusercontent.com/${REPO_SLUG}/\${PORTAL_BRANCH}/install.sh | sudo -E bash -s -- --domain app.zirra.ir
   or clone it directly:
     git clone -b <branch> ${REPO_URL} portal && sudo bash portal/install.sh"
  fi
  say "installing from the downloaded release"
  PORTAL_SOURCE_REF="$BRANCH" exec bash "$SRC/scripts/install.sh" --repo "$REPO_URL" --ref "$BRANCH" "$@"
fi

# 3) fallback: git clone
command -v git >/dev/null 2>&1 || fail "git is required for the fallback path (install git or use the tarball)"
say "archive download failed — cloning with git"
git clone --depth 1 --branch "$BRANCH" "$REPO_URL" "$TMP_DIR/portal" || fail "cannot reach $REPO_URL"
PORTAL_SOURCE_REF="$BRANCH" exec bash "$TMP_DIR/portal/scripts/install.sh" --repo "$REPO_URL" --ref "$BRANCH" "$@"
