"""Jalali (Shamsi) calendar conversion and Persian formatting utilities."""

from __future__ import annotations

import time
from datetime import datetime, timezone, timedelta

IRAN_TZ = timezone(timedelta(hours=3, minutes=30))

PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
ENGLISH_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

JALALI_MONTHS = (
    "",
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
)


def to_english_digits(text: str) -> str:
    return (text or "").translate(ENGLISH_DIGITS)


def gregorian_to_jalali(gy: int, gm: int, gd: int) -> tuple[int, int, int]:
    """Convert Gregorian (gy, gm, gd) to Jalali (jy, jm, jd)."""
    g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    if gy > 1600:
        jy = 979
        gy -= 1600
    else:
        jy = 0
        gy -= 621
    gy2 = gy + 1 if gm > 2 else gy
    days = (
        (365 * gy)
        + ((gy2 + 3) // 4)
        - ((gy2 + 99) // 100)
        + ((gy2 + 399) // 400)
        - 80
        + gd
        + g_d_m[gm - 1]
    )
    jy += 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    if days < 186:
        jm = 1 + (days // 31)
        jd = 1 + (days % 31)
    else:
        jm = 7 + ((days - 186) // 30)
        jd = 1 + ((days - 186) % 30)
    return jy, jm, jd


def format_jalali(ts: int | float | None = None, with_time: bool = True) -> str:
    """Format a Unix timestamp as a clean Jalali date/time in Iran timezone."""
    if ts is None or ts <= 0:
        return "نامحدود ♾️"
    # Handle millisecond timestamps gracefully
    if ts > 1e11:
        ts = ts / 1000.0
    dt = datetime.fromtimestamp(ts, tz=IRAN_TZ)
    jy, jm, jd = gregorian_to_jalali(dt.year, dt.month, dt.day)
    if with_time:
        return f"{jy:04d}/{jm:02d}/{jd:02d} - {dt.hour:02d}:{dt.minute:02d}"
    return f"{jy:04d}/{jm:02d}/{jd:02d} ({jd} {JALALI_MONTHS[jm]} {jy})"


def format_toman(amount: int | float) -> str:
    """Format integer Toman currency with thousand separators."""
    val = int(round(amount))
    if val == 0:
        return "رایگان 🎁"
    return f"{val:,} تومان"


def format_bytes(num_bytes: int | float | None) -> str:
    """Format byte count to human-readable MB/GB/TB or Unlimited."""
    if num_bytes is None or num_bytes <= 0:
        return "نامحدود ♾️"
    b = float(num_bytes)
    gb = b / (1024 ** 3)
    if gb >= 1024:
        return f"{gb / 1024:.2f} ترابایت"
    if gb >= 1:
        return f"{gb:.2f} گیگابایت"
    mb = b / (1024 ** 2)
    return f"{mb:.1f} مگابایت"


def format_remaining_days(expire_ts: int | float | None) -> str:
    """Return remaining days/hours string from Unix timestamp."""
    if not expire_ts or expire_ts <= 0:
        return "نامحدود ♾️"
    if expire_ts > 1e11:
        expire_ts = expire_ts / 1000.0
    diff = int(expire_ts - time.time())
    if diff <= 0:
        return "منقضی شده 🔴"
    days = diff // 86400
    hours = (diff % 86400) // 3600
    if days > 0:
        return f"{days} روز و {hours} ساعت"
    mins = (diff % 3600) // 60
    return f"{hours} ساعت و {mins} دقیقه"


def progress_bar(used: int | float, total: int | float, width: int = 10) -> str:
    """Build a visual Unicode progress bar."""
    if not total or total <= 0:
        return "♾️ نامحدود"
    pct = max(0.0, min(100.0, (float(used) / float(total)) * 100.0))
    filled = int(round((pct / 100.0) * width))
    bar = "▰" * filled + "▱" * (width - filled)
    return f"{bar} {pct:.1f}%"
