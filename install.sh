#!/usr/bin/env bash
# ==============================================================================
#  MegaVPN Multi-Panel Telegram Sales & Reseller Bot — One-Command Installer
#  Supports: Pasargad | 3X-UI | Alireza | Mirza
# ==============================================================================
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/amirnamdar1389/app.git}"
REPO_BRANCH="${REPO_BRANCH:-arena/8f4c6f56-app}"
INSTALL_DIR="${INSTALL_DIR:-/opt/vpnbot}"
SERVICE_NAME="vpnbot"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

BOT_TOKEN_ARG=""
OWNER_ID_ARG=""
PROXY_ARG=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        --token|-t)
            BOT_TOKEN_ARG="${2:-}"
            shift 2
            ;;
        --owner|-o)
            OWNER_ID_ARG="${2:-}"
            shift 2
            ;;
        --proxy|-p)
            PROXY_ARG="${2:-}"
            shift 2
            ;;
        --branch|-b)
            REPO_BRANCH="${2:-$REPO_BRANCH}"
            shift 2
            ;;
        *)
            shift
            ;;
    esac
done

echo -e "${CYAN}${BOLD}"
echo "╔══════════════════════════════════════════════════════════════════╗"
echo "║      🚀 نصب خودکار ربات فروش VPN مولتی‌پنل (نسخه حرفه‌ای)       ║"
echo "║      پاسارگاد  |  3X-UI  |  علیرضا  |  میرزا  |  نمایندگی       ║"
echo "╚══════════════════════════════════════════════════════════════════╝"
echo -e "${NC}"

if [[ "${EUID}" -ne 0 ]]; then
    if command -v sudo >/dev/null 2>&1; then
        echo -e "${YELLOW}⚠️ در حال ارتقاء دسترسی به root با sudo...${NC}"
        TMP_INSTALLER="$(mktemp /tmp/vpnbot_install.XXXXXX.sh)"
        cat "$0" > "$TMP_INSTALLER"
        chmod +x "$TMP_INSTALLER"
        exec sudo REPO_URL="$REPO_URL" REPO_BRANCH="$REPO_BRANCH" INSTALL_DIR="$INSTALL_DIR" \
            bash "$TMP_INSTALLER" --token "$BOT_TOKEN_ARG" --owner "$OWNER_ID_ARG" --proxy "$PROXY_ARG"
    else
        echo -e "${RED}❌ لطفاً این دستور را با کاربر root اجرا کنید.${NC}"
        exit 1
    fi
fi

# 1. Install OS prerequisites
echo -e "${CYAN}[1/6] 📦 بررسی و نصب پیش‌نیازهای سیستم...${NC}"
if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -yq >/dev/null
    apt-get install -yq git curl python3 python3-venv python3-pip sqlite3 ca-certificates >/dev/null
elif command -v dnf >/dev/null 2>&1; then
    dnf install -y git curl python3 python3-pip sqlite ca-certificates >/dev/null
elif command -v yum >/dev/null 2>&1; then
    yum install -y git curl python3 python3-pip sqlite ca-certificates >/dev/null
else
    echo -e "${YELLOW}⚠️ پکیج منیجر استاندارد تشخیص داده نشد؛ فرض بر نصب بودن git و python3 است.${NC}"
fi

# 2. Prompt ONLY for BOT_TOKEN and OWNER_ID if not passed as flags
BOT_TOKEN="$BOT_TOKEN_ARG"
OWNER_ID="$OWNER_ID_ARG"
TELEGRAM_PROXY="$PROXY_ARG"

if [[ -z "$BOT_TOKEN" ]]; then
    while true; do
        echo -ne "${BOLD}${GREEN}🔑 توکن ربات تلگرام (از @BotFather) را وارد کنید: ${NC}"
        read -r BOT_TOKEN </dev/tty
        BOT_TOKEN="$(echo "$BOT_TOKEN" | tr -d '[:space:]')"
        if [[ "$BOT_TOKEN" == *":"* && ${#BOT_TOKEN} -ge 30 ]]; then
            break
        fi
        echo -e "${RED}❌ فرمت توکن معتبر نیست! نمونه صحیح: 123456789:AAHxyz...${NC}"
    done
fi

if [[ -z "$OWNER_ID" ]]; then
    while true; do
        echo -ne "${BOLD}${GREEN}👑 آیدی عددی مالک اصلی ربات (مثلاً از @userinfobot) را وارد کنید: ${NC}"
        read -r OWNER_ID </dev/tty
        OWNER_ID="$(echo "$OWNER_ID" | tr -d '[:space:]')"
        if [[ "$OWNER_ID" =~ ^[0-9]+$ && "$OWNER_ID" -gt 0 ]]; then
            break
        fi
        echo -e "${RED}❌ آیدی عددی باید فقط شامل ارقام انگلیسی باشد (مثلاً 123456789).${NC}"
    done
fi

# Optional connectivity check to api.telegram.org (for Iran servers)
if [[ -z "$TELEGRAM_PROXY" ]]; then
    if ! curl -fsSL --max-time 7 "https://api.telegram.org" >/dev/null 2>&1; then
        echo -e "${YELLOW}⚠️ دسترسی مستقیم سرور به api.telegram.org محدود به نظر می‌رسد (سرور ایران).${NC}"
        echo -ne "${BOLD}🌐 در صورت داشتن پروکسی (مثلاً socks5://127.0.0.1:1080) وارد کنید [Enter = بدون پروکسی]: ${NC}"
        read -r TELEGRAM_PROXY </dev/tty || true
        TELEGRAM_PROXY="$(echo "$TELEGRAM_PROXY" | tr -d '[:space:]')"
    fi
fi

# Verify Telegram Bot Token live (best-effort)
CURL_PROXY_ARGS=()
if [[ -n "$TELEGRAM_PROXY" ]]; then
    CURL_PROXY_ARGS=(--proxy "$TELEGRAM_PROXY")
fi
if ME_JSON="$(curl -fsSL --max-time 10 "${CURL_PROXY_ARGS[@]}" "https://api.telegram.org/bot${BOT_TOKEN}/getMe" 2>/dev/null)"; then
    if echo "$ME_JSON" | grep -q '"ok":true'; then
        BOT_UNAME="$(echo "$ME_JSON" | sed -n 's/.*"username":"\([^"]*\)".*/\1/p')"
        echo -e "${GREEN}✅ توکن تأیید شد! ربات متصل‌شده: @${BOT_UNAME}${NC}"
    else
        echo -e "${RED}❌ تلگرام توکن واردشده را رد کرد! لطفاً از صحت توکن مطمئن شوید.${NC}"
        exit 1
    fi
fi

# 3. Clone or Update Repository safely
echo -e "${CYAN}[2/6] 📥 دریافت سورس ربات از گیت‌هاب...${NC}"
if [[ -d "${INSTALL_DIR}/.git" ]]; then
    mkdir -p "${INSTALL_DIR}/backups"
    if [[ -f "${INSTALL_DIR}/data/bot.db" ]]; then
        cp -f "${INSTALL_DIR}/data/bot.db" "${INSTALL_DIR}/backups/pre_reinstall_$(date +%Y%m%d_%H%M%S).db"
    fi
    git -C "${INSTALL_DIR}" fetch --all --prune
    if git -C "${INSTALL_DIR}" show-ref --verify --quiet "refs/remotes/origin/${REPO_BRANCH}"; then
        git -C "${INSTALL_DIR}" checkout -B "${REPO_BRANCH}" "origin/${REPO_BRANCH}"
    else
        git -C "${INSTALL_DIR}" pull --ff-only || true
    fi
else
    mkdir -p "$(dirname "${INSTALL_DIR}")"
    if ! git clone --branch "${REPO_BRANCH}" "${REPO_URL}" "${INSTALL_DIR}" 2>/dev/null; then
        git clone "${REPO_URL}" "${INSTALL_DIR}"
    fi
fi

mkdir -p "${INSTALL_DIR}/data" "${INSTALL_DIR}/backups" "${INSTALL_DIR}/logs"

# 4. Setup Python Virtualenv & Dependencies
echo -e "${CYAN}[3/6] 🐍 ساخت محیط ایزوله پایتون و نصب کتابخانه‌ها...${NC}"
python3 -m venv "${INSTALL_DIR}/.venv"
"${INSTALL_DIR}/.venv/bin/pip" install --upgrade pip -q
"${INSTALL_DIR}/.venv/bin/pip" install -r "${INSTALL_DIR}/requirements.txt" -q

# 5. Write .env Configuration
echo -e "${CYAN}[4/6] ⚙️ ذخیره تنظیمات امنیتی (.env)...${NC}"
cat > "${INSTALL_DIR}/.env" <<EOF
BOT_TOKEN=${BOT_TOKEN}
OWNER_ID=${OWNER_ID}
DB_PATH=data/bot.db
LOG_LEVEL=INFO
TELEGRAM_PROXY=${TELEGRAM_PROXY}
DEFAULT_RESELLER_BOT_FEE=350000
REPO_BRANCH=${REPO_BRANCH}
EOF
chmod 600 "${INSTALL_DIR}/.env"

# 6. Install Global CLI `vpnbot` & systemd Service
echo -e "${CYAN}[5/6] 🛠 نصب ابزار مدیریتی vpnbot و سرویس systemd...${NC}"
chmod +x "${INSTALL_DIR}/update.sh" "${INSTALL_DIR}/vpnbot-cli.sh"
ln -sf "${INSTALL_DIR}/vpnbot-cli.sh" /usr/local/bin/vpnbot

cat > "/etc/systemd/system/${SERVICE_NAME}.service" <<EOF
[Unit]
Description=MegaVPN Multi-Panel Telegram Sales & Reseller Bot
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=${INSTALL_DIR}/.env
ExecStart=${INSTALL_DIR}/.venv/bin/python ${INSTALL_DIR}/main.py
Restart=always
RestartSec=5
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

echo -e "${CYAN}[6/6] 🚀 راه‌اندازی ربات در پس‌زمینه سرور...${NC}"
systemctl daemon-reload
systemctl enable "${SERVICE_NAME}" >/dev/null
systemctl restart "${SERVICE_NAME}"
sleep 2

echo ""
echo -e "${GREEN}${BOLD}╔══════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}${BOLD}║   🎉 تبریک! ربات فروش VPN شما با موفقیت نصب و روشن شد!          ║${NC}"
echo -e "${GREEN}${BOLD}╚══════════════════════════════════════════════════════════════════╝${NC}"
echo -e "📍 مسیر نصب:        ${CYAN}${INSTALL_DIR}${NC}"
echo -e "👑 آیدی مالک:       ${CYAN}${OWNER_ID}${NC}"
echo -e "🔄 دستور آپدیت:     ${YELLOW}${BOLD}vpnbot update${NC}"
echo -e "📊 مشاهده وضعیت:    ${YELLOW}vpnbot status${NC}"
echo -e "📜 مشاهده لاگ زنده: ${YELLOW}vpnbot logs${NC}"
echo -e "⚙️ منوی مدیریت سرور: ${YELLOW}vpnbot${NC}"
echo ""
echo -e "${GREEN}👉 همین الان در تلگرام وارد ربات خود شوید و دستور /start یا /admin را ارسال کنید!${NC}"
