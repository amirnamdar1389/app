#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
#  ZiraChat | زیرا چت — نصب‌کننده یک‌کلیکه روی سرور (بدون پورت، HTTPS خودکار)
#  Usage:  git clone -b arena/4101de97-app https://github.com/amirnamdar1389/app.git zirachats && cd zirachats && sudo ./install.sh
#  Or:     curl -fsSL https://raw.githubusercontent.com/amirnamdar1389/app/arena/4101de97-app/install.sh | bash
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail

# If run via curl pipe (no package.json here), clone first and re-exec from the repo.
if [ ! -f "package.json" ]; then
  REPO="${ONEGRAM_REPO:-https://github.com/amirnamdar1389/app.git}"
  BRANCH="${ONEGRAM_BRANCH:-arena/4101de97-app}"
  TARGET="${ONEGRAM_DIR:-$HOME/onegram}"
  echo "Cloning OneGram into $TARGET (branch $BRANCH) ..."
  if [ -d "$TARGET/.git" ]; then (cd "$TARGET" && git pull --ff-only); else git clone -b "$BRANCH" "$REPO" "$TARGET"; fi
  cd "$TARGET"
  exec bash install.sh "$@"
fi

# Read prompts from the terminal even when piped.
TTY="/dev/tty"; [ -r "$TTY" ] || TTY="/dev/stdin"
prompt() { # prompt "question" "default"
  local q="$1" def="${2:-}" ans=""
  if [ -n "${def}" ]; then printf '%s [%s] ' "$q" "$def" > /dev/tty; else printf '%s ' "$q" > /dev/tty; fi
  read -r ans < "$TTY" || ans=""
  [ -z "$ans" ] && ans="$def"
  printf '%s' "$ans"
}

echo ""
echo "  ██████╗ ███╗   ██╗███████╗ ██████╗ ██████╗  █████╗ ███╗   ███╗"
echo "  ██╔═══██╗████╗  ██║██╔════╝██╔═══██╗██╔══██╗██╔══██╗████╗ ████║"
echo "  ██║   ██║██╔██╗ ██║█████╗  ██║   ██║██████╔╝███████║██╔████╔██║"
echo "  ██║   ██║██║╚██╗██║██╔══╝  ██║   ██║██╔══██╗██╔══██║██║╚██╔╝██║"
echo "  ╚██████╔╝██║ ╚████║███████╗╚██████╔╝██║  ██╗██║   ██║██║ ╚═╝ ██║"
echo "  ╚═════╝ ╚═╝  ╚═══╝╚══════╝ ╚═════╝ ╚═╝     ╚═╝   ╚═╝╚═╝  ╚═╝"
echo "        نصب‌کننده وان‌گرام — OneGram Messenger Installer"
echo ""

command -v docker >/dev/null 2>&1 || {
  echo "🐳 Docker یافت نشد؛ در حال نصب ..."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -y && apt-get install -y docker.io docker-compose-v2 || apt-get install -y docker.io docker-compose
  elif command -v yum >/dev/null 2>&1; then
    yum install -y docker docker-compose-plugin || yum install -y docker
    systemctl enable --now docker || true
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y docker docker-compose-plugin; systemctl enable --now docker || true
  else
    echo "❌ سیستم‌عامل پشتیبانی نمی‌شود. Docker را دستی نصب کنید: https://docs.docker.com/engine/install/"
    exit 1
  fi
  systemctl enable --now docker 2>/dev/null || service docker start 2>/dev/null || true
}
command -v openssl >/dev/null 2>&1 || { echo "❌ openssl لازم است."; exit 1; }

COMPOSE="docker compose"
docker compose version >/dev/null 2>&1 || COMPOSE="docker-compose"

# ─── Questions ───
ADMIN_PHONE="${ADMIN_PHONE:-}"
while :; do
  [ -n "$ADMIN_PHONE" ] || ADMIN_PHONE=$(prompt "👑 شماره مدیر (مثال: 09123456789):")
  case "$ADMIN_PHONE" in
    09[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]) break ;;
    *) echo "⚠️  شماره معتبر نیست (باید ۱۱ رقم و با 09 شروع شود)."; ADMIN_PHONE="" ;;
  esac
done
ADMIN_NAME=$(prompt "👤 نام مدیر (پیش‌فرض: مدیر وان‌گرام):" "مدیر وان‌گرام")
PORT="${PORT:-$(prompt "🔌 پورت اجرا (پیش‌فرض: 3000):" "3000")}"
SITE_URL="${SITE_URL:-$(prompt "🌐 آدرس سایت (خالی = http://IP سرور):" "")}"
SEED_ANS="${SEED_DEMO:-$(prompt "🎭 داده آزمایشی (کاربرها و چت‌های نمونه) ساخته شود؟ [y/N]:" "N")}"
case "$(echo "$SEED_ANS" | tr '[:upper:]' '[:lower:]')" in y|yes) SEED_DEMO=1 ;; *) SEED_DEMO=0 ;; esac

SMS_KEY="${SMSIR_API_KEY:-}"
SMS_TPL="${SMSIR_VERIFY_TEMPLATE_ID:-}"
echo ""
echo "📩 تنظیم SMS.ir برای کد تأیید پیامکی (اختیاری — از پنل sms.ir بگیرید)"
SMS_KEY=$(prompt "🔑 کلید API ‏SMS.ir (خالی = حالت توسعه با نمایش کد):" "$SMS_KEY")
[ -n "$SMS_KEY" ] && SMS_TPL=$(prompt "🧩 آیدی قالب تأیید (Verify Template ID):" "$SMS_TPL")

JWT_SECRET=$(openssl rand -hex 32)
ALLOW_DEV=1; [ -n "$SMS_KEY" ] && ALLOW_DEV=0
CF_TOKEN=""
if [ "$MODE" = "tunnel" ]; then CF_TOKEN=$(prompt "🔐 توکن Cloudflare Tunnel (از Zero Trust ← Networks ← Tunnels):" "${CF_TUNNEL_TOKEN:-}"); fi

cat > .env <<EOF
PORT=${PORT}
JWT_SECRET=${JWT_SECRET}
ADMIN_PHONE=${ADMIN_PHONE}
ADMIN_NAME=${ADMIN_NAME}
SITE_URL=${SITE_URL}
SMSIR_API_KEY=${SMS_KEY}
SMSIR_VERIFY_TEMPLATE_ID=${SMS_TPL}
SMSIR_LINE_NUMBER=
ALLOW_DEV_CODES=${ALLOW_DEV}
SEED_DEMO=${SEED_DEMO}
DATABASE_PATH=/app/data/onegram.db
UPLOAD_DIR=/app/uploads
MAX_UPLOAD_MB=100
EOF
echo ""
echo "✅ فایل .env ساخته شد (شماره مدیر: ${ADMIN_PHONE})"
echo "🐳 در حال ساخت و اجرای وان‌گرام با Docker ..."
$COMPOSE up -d --build

echo "⏳ منتظر آماده‌شدن سرور ..."
for i in $(seq 1 40); do
  if $COMPOSE exec -T zirachats wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then break; fi
  if [ "$MODE" = "direct" ] && curl -fsS "http://127.0.0.1:${HOST_PORT}/api/health" >/dev/null 2>&1; then break; fi
  sleep 3
  [ "$i" = "40" ] && { echo "❌ سرور بالا نیامد. لاگ‌ها را ببینید:"; $COMPOSE logs --tail=50; exit 1; }
done

IP=$(curl -s https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo "YOUR-SERVER-IP")
echo ""
echo "╔══════════════════════════════════════════════════════════╗"
echo "║  🎉 وان‌گرام با موفقیت نصب شد!                            ║"
echo "╠══════════════════════════════════════════════════════════╣"
echo "║  آدرس:  http://${IP}:${PORT}"
[ "$SITE_URL" != "http://localhost:${PORT}" ] && echo "║  سایت:  ${SITE_URL}"
echo "║  مدیر:  ${ADMIN_PHONE}"
echo "╚══════════════════════════════════════════════════════════╝"
echo ""
if [ "$ALLOW_DEV" = "1" ]; then
  echo "⚠️  حالت توسعه فعال است: کد تأیید در صفحه ورود نمایش داده می‌شود."
  echo "   برای پیامک واقعی: کلیدهای SMS.ir را در .env بگذارید و ALLOW_DEV_CODES=0 کنید."
else
  echo "📩 کد تأیید مدیر با SMS.ir پیامک شد."
fi
[ "$SEED_DEMO" = "1" ] && echo "🎭 ورود سریع آزمایشی در صفحه اول فعال است (حذف: SEED_DEMO=0 در .env و ری‌استارت)."
echo ""
echo "دستورات مفید:"
echo "  مشاهده لاگ:      $COMPOSE logs -f"
echo "  به‌روزرسانی:     sudo ./update.sh"
echo "  پشتیبان‌گیری:    ./backup.sh"
echo "  HTTPS (دامنه):   cp Caddyfile.example Caddyfile  ← دامنه را وارد کنید، سپس: DATABASE... → $COMPOSE --profile https up -d"
echo ""
