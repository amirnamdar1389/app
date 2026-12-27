#!/usr/bin/env bash
# ==============================================================================
#  `vpnbot` Global Server Management CLI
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

cmd="${1:-menu}"

do_config() {
    echo -ne "${BOLD}🔑 توکن جدید ربات [Enter = بدون تغییر]: ${NC}"
    read -r NEW_TOK </dev/tty
    echo -ne "${BOLD}👑 آیدی عددی مالک جدید [Enter = بدون تغییر]: ${NC}"
    read -r NEW_OWN </dev/tty
    if [[ -n "$NEW_TOK" ]]; then
        sed -i "s|^BOT_TOKEN=.*|BOT_TOKEN=${NEW_TOK}|" "${INSTALL_DIR}/.env"
    fi
    if [[ -n "$NEW_OWN" ]]; then
        sed -i "s|^OWNER_ID=.*|OWNER_ID=${NEW_OWN}|" "${INSTALL_DIR}/.env"
    fi
    systemctl restart "${SERVICE_NAME}"
    echo -e "${GREEN}✅ تنظیمات ذخیره و ربات ری‌استارت شد!${NC}"
}

do_backup() {
    mkdir -p "${INSTALL_DIR}/backups"
    DEST="${INSTALL_DIR}/backups/manual_$(date +%Y%m%d_%H%M%S).db"
    cp -f "${INSTALL_DIR}/data/bot.db" "$DEST"
    echo -e "${GREEN}✅ فایل بکاپ در مسیر زیر ذخیره شد:\n${DEST}${NC}"
}

case "$cmd" in
    update|upgrade)
        bash "${INSTALL_DIR}/update.sh"
        ;;
    status)
        systemctl status "${SERVICE_NAME}" --no-pager
        ;;
    logs|log)
        journalctl -u "${SERVICE_NAME}" -f -n 80
        ;;
    restart)
        systemctl restart "${SERVICE_NAME}"
        echo -e "${GREEN}✅ ربات با موفقیت ری‌استارت شد.${NC}"
        ;;
    stop)
        systemctl stop "${SERVICE_NAME}"
        echo -e "${YELLOW}⏸ ربات متوقف شد.${NC}"
        ;;
    start)
        systemctl start "${SERVICE_NAME}"
        echo -e "${GREEN}▶️ ربات روشن شد.${NC}"
        ;;
    backup)
        do_backup
        ;;
    config)
        do_config
        ;;
    uninstall|remove)
        echo -ne "${RED}⚠️ آیا از حذف سرویس ربات مطمئن هستید؟ (بکاپ دیتابیس در /root حفظ می‌شود) [y/N]: ${NC}"
        read -r ans </dev/tty
        if [[ "$ans" =~ ^[Yy]$ ]]; then
            if [[ -f "${INSTALL_DIR}/data/bot.db" ]]; then
                cp -f "${INSTALL_DIR}/data/bot.db" "/root/vpnbot_final_backup_$(date +%Y%m%d_%H%M%S).db"
            fi
            systemctl stop "${SERVICE_NAME}" || true
            systemctl disable "${SERVICE_NAME}" || true
            rm -f "/etc/systemd/system/${SERVICE_NAME}.service" /usr/local/bin/vpnbot
            systemctl daemon-reload
            rm -rf "${INSTALL_DIR}"
            echo -e "${GREEN}✅ ربات حذف شد و کپی دیتابیس در /root ذخیره گردید.${NC}"
        fi
        ;;
    *)
        echo -e "${CYAN}${BOLD}╔════════════════════════════════════════════════════╗${NC}"
        echo -e "${CYAN}${BOLD}║         👑 پنل مدیریت سرور ربات VPN (vpnbot)       ║${NC}"
        echo -e "${CYAN}${BOLD}╚════════════════════════════════════════════════════╝${NC}"
        echo "  1) 🔄 آپدیت و ارتقاء ربات از گیت‌هاب (vpnbot update)"
        echo "  2) 📊 مشاهده وضعیت سرویس (vpnbot status)"
        echo "  3) 📜 مشاهده لاگ‌های زنده (vpnbot logs)"
        echo "  4) ♻️ ری‌استارت ربات (vpnbot restart)"
        echo "  5) 🔑 تغییر توکن ربات یا آیدی مالک (vpnbot config)"
        echo "  6) 💾 تهیه بکاپ فوری دیتابیس (vpnbot backup)"
        echo "  7) ⏸ توقف ربات (vpnbot stop)"
        echo "  8) ▶️ روشن کردن ربات (vpnbot start)"
        echo "  9) 🗑 حذف ربات (vpnbot uninstall)"
        echo "  0) خروج"
        echo -ne "\n${BOLD}گزینه موردنظر را انتخاب کنید: ${NC}"
        read -r choice </dev/tty
        case "$choice" in
            1) bash "${INSTALL_DIR}/update.sh" ;;
            2) systemctl status "${SERVICE_NAME}" --no-pager ;;
            3) journalctl -u "${SERVICE_NAME}" -f -n 80 ;;
            4) systemctl restart "${SERVICE_NAME}" && echo -e "${GREEN}✅ انجام شد.${NC}" ;;
            5) do_config ;;
            6) do_backup ;;
            7) systemctl stop "${SERVICE_NAME}" ;;
            8) systemctl start "${SERVICE_NAME}" ;;
            9) "$0" uninstall ;;
            *) exit 0 ;;
        esac
        ;;
esac
