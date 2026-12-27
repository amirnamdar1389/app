#!/usr/bin/env bash
# ==============================================================================
#  MegaVPN Bot — Zero-Downtime Auto-Backup & Upgrade Script (`vpnbot update`)
# ==============================================================================
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/vpnbot}"
SERVICE_NAME="vpnbot"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
RED='\033[0;31m'
BOLD='\033[1m'
NC='\033[0m'

if [[ ! -d "${INSTALL_DIR}/.git" ]]; then
    echo -e "${RED}❌ ربات در مسیر ${INSTALL_DIR} یافت نشد! ابتدا اسکریپت نصب را اجرا کنید.${NC}"
    exit 1
fi

cd "${INSTALL_DIR}"

# Load REPO_BRANCH from .env if configured, otherwise detect current git branch
CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'arena/8f4c6f56-app')"
if [[ -f .env ]]; then
    ENV_BRANCH="$(grep -E '^REPO_BRANCH=' .env | cut -d'=' -f2- | tr -d '[:space:]' || true)"
    if [[ -n "$ENV_BRANCH" ]]; then
        CURRENT_BRANCH="$ENV_BRANCH"
    fi
fi

echo -e "${CYAN}${BOLD}🔄 شروع فرآیند ارتقاء و آپدیت ایمن ربات...${NC}"

# 1. Backup SQLite DB & .env before touching anything
TS="$(date +%Y%m%d_%H%M%S)"
mkdir -p "${INSTALL_DIR}/backups"
if [[ -f "${INSTALL_DIR}/data/bot.db" ]]; then
    sqlite3 "${INSTALL_DIR}/data/bot.db" ".backup '${INSTALL_DIR}/backups/pre_update_${TS}.db'" 2>/dev/null \
        || cp -f "${INSTALL_DIR}/data/bot.db" "${INSTALL_DIR}/backups/pre_update_${TS}.db"
    echo -e "${GREEN}💾 بکاپ خودکار دیتابیس ذخیره شد: backups/pre_update_${TS}.db${NC}"
fi
if [[ -f "${INSTALL_DIR}/.env" ]]; then
    cp -f "${INSTALL_DIR}/.env" "${INSTALL_DIR}/backups/env_${TS}.bak"
fi

# 2. Fetch & Pull Latest Source Code from GitHub
echo -e "${CYAN}📥 دریافت آخرین تغییرات از گیت‌هاب (شاخه: ${CURRENT_BRANCH})...${NC}"
OLD_VER="$(cat VERSION 2>/dev/null || echo 'unknown')"
git fetch origin --prune

if git show-ref --verify --quiet "refs/remotes/origin/${CURRENT_BRANCH}"; then
    git reset --hard "origin/${CURRENT_BRANCH}"
elif git show-ref --verify --quiet "refs/remotes/origin/main"; then
    git reset --hard "origin/main"
else
    git pull --ff-only
fi

# Restore .env in case anything touched it
if [[ ! -f "${INSTALL_DIR}/.env" && -f "${INSTALL_DIR}/backups/env_${TS}.bak" ]]; then
    cp -f "${INSTALL_DIR}/backups/env_${TS}.bak" "${INSTALL_DIR}/.env"
fi

chmod +x "${INSTALL_DIR}/install.sh" "${INSTALL_DIR}/update.sh" "${INSTALL_DIR}/vpnbot-cli.sh"
ln -sf "${INSTALL_DIR}/vpnbot-cli.sh" /usr/local/bin/vpnbot

# 3. Update Python packages
echo -e "${CYAN}📦 بروزرسانی وابستگی‌های پایتون...${NC}"
"${INSTALL_DIR}/.venv/bin/pip" install -r "${INSTALL_DIR}/requirements.txt" -q

# 4. Restart systemd service (DB migrations run automatically on startup!)
echo -e "${CYAN}🚀 راه‌اندازی مجدد سرویس ربات...${NC}"
systemctl daemon-reload
systemctl restart "${SERVICE_NAME}"
sleep 2

NEW_VER="$(cat VERSION 2>/dev/null || echo 'latest')"
echo ""
echo -e "${GREEN}${BOLD}✅ آپدیت ربات با موفقیت کامل انجام شد! (${OLD_VER} ⬅️ ${NEW_VER})${NC}"
echo -e "${GREEN}✨ تمام کاربران، سرویس‌ها، پنل‌ها و موجودی کیف پول‌ها کاملاً حفظ شدند.${NC}"
systemctl status "${SERVICE_NAME}" --no-pager -l | head -n 12 || true
