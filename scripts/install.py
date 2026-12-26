#!/usr/bin/env python3
"""Interactive one-command installer for Zirra Chat. No third-party Python packages."""
import argparse
import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def prompt(label, default=''):
    value = input(f'{label}' + (f' [{default}]' if default else '') + ': ').strip()
    return value or default


def normalize_phone(phone):
    phone = re.sub(r'[\s()-]', '', phone)
    if re.fullmatch(r'09\d{9}', phone):
        return '+98' + phone[1:]
    if re.fullmatch(r'\+989\d{9}', phone):
        return phone
    raise ValueError('شماره مدیر باید موبایل معتبر ایران باشد؛ مثال: 09123456789')


def main():
    parser = argparse.ArgumentParser(description='Zirra Chat server installer')
    parser.add_argument('--non-interactive', action='store_true')
    parser.add_argument('--domain', default=os.environ.get('DOMAIN', 'app.zirra.ir'))
    parser.add_argument('--admin-phone', default=os.environ.get('ADMIN_PHONE', ''))
    parser.add_argument('--email', default=os.environ.get('ACME_EMAIL', 'admin@zirra.ir'))
    args = parser.parse_args()
    if not shutil.which('docker'):
        print('Docker نصب نیست. ابتدا Docker Engine و Docker Compose را نصب کنید: https://docs.docker.com/engine/install/', file=sys.stderr)
        return 1
    if subprocess.run(['docker', 'compose', 'version'], capture_output=True).returncode:
        print('Docker Compose plugin نصب نیست.', file=sys.stderr)
        return 1
    print('\n  زیرا چت — نصب‌کننده سرور\n  Zirra Chat — one-command installer\n')
    phone = args.admin_phone if args.non_interactive else prompt('شماره موبایل مدیر اصلی (مثال 09123456789)', args.admin_phone)
    try:
        phone = normalize_phone(phone)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    domain = args.domain if args.non_interactive else prompt('دامنه برنامه', args.domain)
    if not re.fullmatch(r'[A-Za-z0-9.-]+', domain):
        print('دامنه معتبر نیست.', file=sys.stderr)
        return 1
    email = args.email if args.non_interactive else prompt('ایمیل مدیریت / گواهی HTTPS', args.email)
    api_key = os.environ.get('SMS_IR_API_KEY', '')
    template = os.environ.get('SMS_IR_TEMPLATE_ID', '')
    if not args.non_interactive:
        api_key = prompt('کلید API سرویس sms.ir (می‌توانید بعداً تنظیم کنید)', api_key)
        template = prompt('شناسه قالب تأیید sms.ir (اختیاری)', template)
    password = secrets.token_urlsafe(32)
    env_path = ROOT / '.env'
    if env_path.exists():
        old = dict(line.split('=', 1) for line in env_path.read_text().splitlines() if '=' in line and not line.startswith('#'))
        password = old.get('POSTGRES_PASSWORD', password)
        api_key = api_key or old.get('SMS_IR_API_KEY', '')
        template = template or old.get('SMS_IR_TEMPLATE_ID', '')
    values = {'DOMAIN': domain, 'ADMIN_PHONE': phone, 'ACME_EMAIL': email, 'POSTGRES_PASSWORD': password, 'SMS_IR_API_KEY': api_key, 'SMS_IR_TEMPLATE_ID': template, 'SMS_IR_CODE_PARAMETER': 'CODE', 'DEMO_MODE': 'false', 'APP_URL': 'https://' + domain}
    env_path.write_text('\n'.join(f'{k}={v}' for k, v in values.items()) + '\n')
    env_path.chmod(0o600)
    print('\nدر حال ساخت و اجرای زیرا چت، PostgreSQL و Caddy...')
    result = subprocess.run(['docker', 'compose', 'up', '-d', '--build'], cwd=ROOT)
    if result.returncode:
        return result.returncode
    print(f'\nنصب انجام شد. آدرس: https://{domain}')
    print('رکورد DNS نوع A دامنه را به IP سرور متصل کنید و پورت‌های 80 و 443 را باز بگذارید.')
    print('برای ورود مدیر، با شماره‌ای که وارد کردید وارد شوید.')
    if not api_key or not template:
        print('توجه: برای ورود واقعی، SMS_IR_API_KEY و SMS_IR_TEMPLATE_ID را در .env تنظیم کنید و docker compose up -d را دوباره اجرا کنید.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
