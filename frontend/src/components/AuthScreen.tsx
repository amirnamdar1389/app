"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Delete,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Shield,
  Sun,
} from "lucide-react";
import { apiFetch, setToken } from "@/lib/api";
import { getLangDir, LangCode, LANGUAGES, tr } from "@/lib/i18n";
import { User } from "@/lib/types";

const KEYPAD_KEYS = [
  { num: "1", sub: "" },
  { num: "2", sub: "ABC" },
  { num: "3", sub: "DEF" },
  { num: "4", sub: "GHI" },
  { num: "5", sub: "JKL" },
  { num: "6", sub: "MNO" },
  { num: "7", sub: "PQRS" },
  { num: "8", sub: "TUV" },
  { num: "9", sub: "WXYZ" },
];

function toLatinDigits(raw: string): string {
  const map: Record<string, string> = {
    "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
    "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
    "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  };
  return raw.replace(/[۰-۹٠-٩]/g, (ch) => map[ch] || ch).replace(/\D/g, "");
}

function normalizeIranLocal(raw: string): string {
  let d = toLatinDigits(raw);
  if (d.startsWith("0098")) d = d.slice(4);
  else if (d.startsWith("98") && d.length > 10) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
}

function formatIranDisplay(local: string): string {
  if (local.length <= 3) return local;
  if (local.length <= 6) return `${local.slice(0, 3)} ${local.slice(3)}`;
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6, 10)}`;
}

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: User) => void }) {
  const [lang, setLang] = useState<LangCode>("fa");
  const [dark, setDark] = useState<boolean>(false);
  const [step, setStep] = useState<"phone" | "otp" | "2fa">("phone");

  // Strictly Iran (+98) local 10 digits: 9xxxxxxxxx
  const [localPhone, setLocalPhone] = useState("");
  const [syncContacts, setSyncContacts] = useState(true);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", ""]);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [twoFaPassword, setTwoFaPassword] = useState("");
  const [twoFaHint, setTwoFaHint] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [countdown, setCountdown] = useState(0);

  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);
  const isValidIran = localPhone.length === 10 && localPhone.startsWith("9");
  const fullPhone = `+98${localPhone}`;

  useEffect(() => {
    const savedLang = localStorage.getItem("zirra_lang") as LangCode | null;
    if (savedLang && ["fa", "en", "ar", "tr", "ru"].includes(savedLang)) setLang(savedLang);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", getLangDir(lang));
  }, [lang]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", dark ? "mono-dark" : "mono-light");
  }, [dark]);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [countdown]);

  function triggerShake() {
    setShake(true);
    setTimeout(() => setShake(false), 380);
  }

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
    if (!isValidIran) {
      setError("شماره معتبر ایران وارد کنید (مثال: 912 345 6789).");
      triggerShake();
      return;
    }
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/v1/auth/request-otp", {
        method: "POST",
        body: JSON.stringify({
          phone: fullPhone,
          sync_contacts: syncContacts,
        }),
      });
      setDevCode(res.dev_code || null);
      setNotice(res.notice || null);
      if (res.dev_code && /^\d{5}$/.test(res.dev_code)) {
        setDigits(res.dev_code.split(""));
      } else {
        setDigits(["", "", "", "", ""]);
      }
      setCountdown(res.retry_after_sec || 60);
      setStep("otp");
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    } catch (err: any) {
      if (err?.retryAfter > 0) setCountdown(err.retryAfter);
      setError(err.message || "خطا در ارسال کد تایید.");
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  async function submitVerify(e?: React.FormEvent, forcedCode?: string) {
    e?.preventDefault();
    const code = (forcedCode ?? digits.join("")).trim();
    if (code.length < 4) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/v1/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({
          phone: fullPhone,
          code,
          sync_contacts: syncContacts,
          two_fa_password: step === "2fa" ? twoFaPassword : undefined,
        }),
      });
      if (res.requires_2fa && !res.ok) {
        setTwoFaHint(res.two_fa_hint || "");
        setStep("2fa");
        return;
      }
      if (res.access_token && res.user) {
        setToken(res.access_token);
        localStorage.setItem("zirra_lang", lang);
        onAuthenticated({ ...res.user, language: lang });
      }
    } catch (err: any) {
      setError(err.message || "کد تایید نادرست است.");
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  function handleKeypadDigit(d: string) {
    setError(null);
    if (step === "phone") {
      setLocalPhone((prev) => normalizeIranLocal(prev + d));
    } else if (step === "otp") {
      const idx = digits.findIndex((x) => x === "");
      if (idx === -1) return;
      const next = [...digits];
      next[idx] = d;
      setDigits(next);
      if (idx === 4 && next.every((v) => v.length === 1)) {
        setTimeout(() => submitVerify(undefined, next.join("")), 120);
      }
    }
  }

  function handleKeypadBackspace() {
    setError(null);
    if (step === "phone") {
      setLocalPhone((prev) => prev.slice(0, -1));
    } else if (step === "otp") {
      const lastFilled = [...digits].reverse().findIndex((x) => x !== "");
      if (lastFilled === -1) return;
      const idx = 4 - lastFilled;
      const next = [...digits];
      next[idx] = "";
      setDigits(next);
    }
  }

  function handleOtpChange(idx: number, raw: string) {
    const clean = toLatinDigits(raw);
    if (clean.length > 1) {
      const pasted = clean.slice(0, 5).split("");
      const next = ["", "", "", "", ""];
      pasted.forEach((ch, i) => (next[i] = ch));
      setDigits(next);
      otpRefs.current[Math.min(pasted.length, 4)]?.focus();
      if (pasted.length === 5) setTimeout(() => submitVerify(undefined, next.join("")), 120);
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    setDigits(next);
    if (clean && idx < 4) otpRefs.current[idx + 1]?.focus();
    if (clean && idx === 4 && next.every((d) => d.length === 1)) {
      setTimeout(() => submitVerify(undefined, next.join("")), 120);
    }
  }

  const bgClass = dark ? "bg-[#0a0a0a] text-white" : "bg-white text-[#111111]";
  const mutedClass = dark ? "text-neutral-400" : "text-[#707579]";
  const borderClass = dark ? "border-neutral-800" : "border-[#dfe1e5]";
  const keyBgClass = dark
    ? "bg-neutral-900 hover:bg-neutral-800 active:bg-neutral-700 text-white"
    : "bg-[#f1f3f4] hover:bg-[#e5e7eb] active:bg-[#d1d5db] text-[#111111]";

  return (
    <div className={`flex min-h-screen w-full flex-col justify-between transition-colors duration-200 ${bgClass}`}>
      {/* Top Bar — matches Telegram screenshot: Back arrow on left, Shield + controls on right */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between px-4 pt-4 pb-2">
        <button
          type="button"
          onClick={() => {
            if (step !== "phone") {
              setStep("phone");
              setError(null);
              setNotice(null);
            } else {
              setLocalPhone("");
            }
          }}
          className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
            dark ? "hover:bg-neutral-900 text-neutral-200" : "hover:bg-neutral-100 text-neutral-800"
          }`}
          aria-label="بازگشت"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-1.5">
          <div className={`flex items-center gap-1 rounded-full border px-2 py-1 ${borderClass}`}>
            <Globe className={`h-3.5 w-3.5 ${mutedClass}`} />
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value as LangCode)}
              aria-label="Language"
              className={`bg-transparent text-[11px] font-semibold outline-none ${dark ? "text-white" : "text-neutral-800"}`}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className={dark ? "bg-black text-white" : "bg-white text-black"}>
                  {l.native}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${borderClass} ${
              dark ? "hover:bg-neutral-900" : "hover:bg-neutral-100"
            }`}
            aria-label="تغییر تم"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <div
            title="اتصال امن و رمزنگاری‌شده"
            className={`flex h-9 w-9 items-center justify-center rounded-full ${
              dark ? "text-neutral-200" : "text-neutral-800"
            }`}
          >
            <Shield className="h-5 w-5" strokeWidth={1.9} />
          </div>
        </div>
      </div>

      {/* Main Centered Auth Card */}
      <div className={`mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-4 ${shake ? "animate-shake" : ""}`}>
        {step === "phone" && (
          <form onSubmit={requestCode} className="flex flex-col">
            <h1 className="text-center text-[22px] font-extrabold tracking-tight">
              شماره تلفن شما
            </h1>
            <p className={`mt-2.5 text-center text-[13.5px] leading-relaxed ${mutedClass}`}>
              لطفاً کد کشور خود را تأیید نموده
              <br />
              و شماره تلفن خود را وارد کنید.
            </p>

            {/* Locked Country Selector (Iran Only) */}
            <div
              className={`mt-7 flex items-center justify-between rounded-2xl border px-4 py-3.5 ${borderClass} ${
                dark ? "bg-neutral-950" : "bg-white"
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="text-xl" aria-hidden="true">🇮🇷</span>
                <div className="flex flex-col text-start">
                  <span className="text-[14.5px] font-semibold">ایران (Iran)</span>
                  <span className={`text-[11px] ${mutedClass}`}>ورود فقط با شماره ایران مجاز است</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span dir="ltr" className="text-xs font-bold text-[#2AABEE]">+98</span>
                <Lock className={`h-3.5 w-3.5 ${mutedClass}`} />
              </div>
            </div>

            {/* Outlined Floating-Label Phone Input */}
            <div className="relative mt-5">
              <label
                htmlFor="zirra-phone"
                className={`absolute -top-2.5 right-4 px-1.5 text-[12px] font-medium text-[#2AABEE] ${
                  dark ? "bg-[#0a0a0a]" : "bg-white"
                }`}
              >
                شماره تلفن
              </label>
              <div
                dir="ltr"
                className={`flex items-center gap-2 rounded-2xl border-2 border-[#2AABEE] px-4 py-3.5 transition ${
                  dark ? "bg-neutral-950" : "bg-white"
                }`}
              >
                <span className="select-none text-[17px] font-semibold text-neutral-500">+98</span>
                <span className={`h-5 w-px ${dark ? "bg-neutral-700" : "bg-neutral-300"}`} />
                <input
                  id="zirra-phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  placeholder="912 345 6789"
                  value={formatIranDisplay(localPhone)}
                  onChange={(e) => {
                    setError(null);
                    setLocalPhone(normalizeIranLocal(e.target.value));
                  }}
                  className="w-full bg-transparent text-[18px] font-semibold tracking-wider outline-none placeholder:text-neutral-400"
                />
              </div>
            </div>

            {/* Sync Contacts Checkbox */}
            <button
              type="button"
              onClick={() => setSyncContacts((v) => !v)}
              className="mt-5 flex items-center gap-3 self-start px-1 py-1 text-[13.5px] font-medium"
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-md border-2 transition ${
                  syncContacts
                    ? "border-[#2AABEE] bg-[#2AABEE] text-white"
                    : dark
                    ? "border-neutral-600 bg-transparent"
                    : "border-neutral-400 bg-transparent"
                }`}
              >
                {syncContacts && <Check className="h-3.5 w-3.5 stroke-[3]" />}
              </span>
              <span>همگام‌سازی مخاطبین</span>
            </button>

            {error && (
              <div className="mt-4 rounded-xl bg-rose-500/10 px-3.5 py-2.5 text-center text-xs font-semibold text-rose-500">
                {error}
              </div>
            )}

            {/* Floating Circular Action Button — matches Telegram screenshot */}
            <div className="mt-6 flex items-center justify-between">
              <div className={`text-[11px] font-medium ${mutedClass}`}>
                {isValidIran ? "شماره معتبر ایران ✓" : "۱۰ رقم بدون صفر اول"}
              </div>
              <button
                type="submit"
                disabled={loading || !isValidIran}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#2AABEE] text-white shadow-lg shadow-[#2AABEE]/30 transition hover:bg-[#229ED9] active:scale-95 disabled:opacity-45"
                aria-label="ادامه"
              >
                {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : <ArrowRight className="h-6 w-6" />}
              </button>
            </div>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={(e) => submitVerify(e)} className="flex flex-col">
            <h1 className="text-center text-[22px] font-extrabold tracking-tight">
              کد تأیید را وارد کنید
            </h1>
            <p className={`mt-2 text-center text-[13px] ${mutedClass}`}>
              کد ۵ رقمی برای{" "}
              <span dir="ltr" className="font-mono font-bold text-[#2AABEE]">
                +98 {formatIranDisplay(localPhone)}
              </span>{" "}
              آماده شد.
            </p>

            {/* Demo fallback notice (shown when sms.ir isn't yet configured or fails) */}
            {(notice || devCode) && (
              <div
                className={`mt-4 rounded-2xl border px-4 py-3 text-center text-xs ${
                  dark
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                    : "border-amber-400/70 bg-amber-50 text-amber-900"
                }`}
              >
                {notice && <p className="mb-1.5 leading-relaxed">{notice}</p>}
                {devCode && (
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <span className="font-semibold">کد نمایشی:</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (/^\d{5}$/.test(devCode)) setDigits(devCode.split(""));
                      }}
                      dir="ltr"
                      className="rounded-lg bg-[#2AABEE] px-2.5 py-1 font-mono text-sm font-extrabold tracking-widest text-white"
                    >
                      {devCode}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 5-Cell Segmented OTP Input */}
            <div dir="ltr" className="mt-6 flex items-center justify-center gap-2.5">
              {digits.map((val, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={val}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
                      otpRefs.current[idx - 1]?.focus();
                    }
                  }}
                  className={`h-14 w-12 rounded-2xl border-2 text-center font-mono text-xl font-extrabold outline-none transition ${
                    val
                      ? "border-[#2AABEE]"
                      : dark
                      ? "border-neutral-700 bg-neutral-950 focus:border-[#2AABEE]"
                      : "border-neutral-300 bg-white focus:border-[#2AABEE]"
                  }`}
                />
              ))}
            </div>

            {error && (
              <div className="mt-4 rounded-xl bg-rose-500/10 px-3.5 py-2.5 text-center text-xs font-semibold text-rose-500">
                {error}
              </div>
            )}

            <div className="mt-6 flex items-center justify-between">
              <button
                type="button"
                disabled={countdown > 0 || loading}
                onClick={() => requestCode()}
                className="text-xs font-semibold text-[#2AABEE] disabled:opacity-45"
              >
                {countdown > 0 ? `ارسال مجدد (${countdown} ثانیه)` : tr(lang, "resendOtp")}
              </button>
              <button
                type="submit"
                disabled={loading || digits.join("").length < 5}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-[#2AABEE] text-white shadow-lg shadow-[#2AABEE]/30 transition hover:bg-[#229ED9] active:scale-95 disabled:opacity-45"
                aria-label="تایید کد"
              >
                {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : <ArrowRight className="h-6 w-6" />}
              </button>
            </div>
          </form>
        )}

        {step === "2fa" && (
          <form onSubmit={(e) => submitVerify(e)} className="flex flex-col">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#2AABEE]/15 text-[#2AABEE]">
              <KeyRound className="h-7 w-7" />
            </div>
            <h1 className="text-center text-[22px] font-extrabold">
              {tr(lang, "twoFaTitle")}
            </h1>
            {twoFaHint && (
              <p className={`mt-1.5 text-center text-xs ${mutedClass}`}>
                راهنما: {twoFaHint}
              </p>
            )}
            <input
              type="password"
              value={twoFaPassword}
              onChange={(e) => setTwoFaPassword(e.target.value)}
              placeholder={tr(lang, "twoFaPlaceholder")}
              className={`mt-6 w-full rounded-2xl border-2 border-[#2AABEE] px-4 py-3.5 text-center text-sm font-semibold outline-none ${
                dark ? "bg-neutral-950 text-white" : "bg-white text-black"
              }`}
              autoFocus
            />
            {error && (
              <div className="mt-3 rounded-xl bg-rose-500/10 px-3 py-2 text-center text-xs font-semibold text-rose-500">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading || !twoFaPassword}
              className="mt-5 w-full rounded-2xl bg-[#2AABEE] py-3.5 text-sm font-bold text-white shadow-lg shadow-[#2AABEE]/25 transition hover:bg-[#229ED9] disabled:opacity-45"
            >
              {loading ? <Loader2 className="mx-auto h-5 w-5 animate-spin" /> : tr(lang, "verify")}
            </button>
          </form>
        )}
      </div>

      {/* Tactile Custom Numeric Keypad — matches attached Telegram screenshot */}
      {step !== "2fa" && (
        <div
          dir="ltr"
          className={`mx-auto w-full max-w-md border-t px-3 pt-3 pb-5 ${
            dark ? "border-neutral-900 bg-[#050505]" : "border-neutral-100 bg-[#f8f9fa]"
          }`}
        >
          <div className="grid grid-cols-3 gap-2">
            {KEYPAD_KEYS.map((k) => (
              <button
                key={k.num}
                type="button"
                onClick={() => handleKeypadDigit(k.num)}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl transition active:scale-[0.97] ${keyBgClass}`}
              >
                <span className="text-[20px] font-semibold">{k.num}</span>
                {k.sub && (
                  <span className={`text-[10px] font-semibold tracking-wider ${mutedClass}`}>
                    {k.sub}
                  </span>
                )}
              </button>
            ))}

            {/* Bottom Row: +98 lock indicator, 0, Backspace */}
            <div
              className={`flex h-12 items-center justify-center rounded-xl text-xs font-bold ${mutedClass} ${
                dark ? "bg-neutral-950" : "bg-[#eceff1]"
              }`}
            >
              🇮🇷 +98
            </div>
            <button
              type="button"
              onClick={() => handleKeypadDigit("0")}
              className={`flex h-12 items-center justify-center gap-1.5 rounded-xl transition active:scale-[0.97] ${keyBgClass}`}
            >
              <span className="text-[20px] font-semibold">0</span>
              <span className={`text-[11px] font-semibold ${mutedClass}`}>+</span>
            </button>
            <button
              type="button"
              onClick={handleKeypadBackspace}
              aria-label="پاک کردن"
              className={`flex h-12 items-center justify-center rounded-xl transition active:scale-[0.97] ${keyBgClass}`}
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
