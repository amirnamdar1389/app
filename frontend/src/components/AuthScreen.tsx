"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Globe, KeyRound, Loader2, Moon, QrCode, Smartphone, Sun } from "lucide-react";
import { apiFetch, setToken } from "@/lib/api";
import { getLangDir, LangCode, LANGUAGES, tr } from "@/lib/i18n";
import { User } from "@/lib/types";
import { QrCard } from "./QrCard";
import { ZirraLogo } from "./ZirraLogo";

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: User) => void }) {
  const [lang, setLang] = useState<LangCode>("fa");
  const [dark, setDark] = useState<boolean>(false);
  const [authTab, setAuthTab] = useState<"phone" | "qr">("phone");
  const [step, setStep] = useState<"phone" | "otp" | "2fa">("phone");
  const [phone, setPhone] = useState("");
  const [digits, setDigits] = useState<string[]>(["", "", "", "", ""]);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [twoFaPassword, setTwoFaPassword] = useState("");
  const [twoFaHint, setTwoFaHint] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [qrToken] = useState(() => `zr_${Math.random().toString(36).slice(2, 12)}`);

  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    const dir = getLangDir(lang);
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", dir);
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
    if (!phone.trim()) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/v1/auth/request-otp", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
      setDevCode(res.dev_code || null);
      if (res.dev_code && /^\d{5}$/.test(res.dev_code)) {
        setDigits(res.dev_code.split(""));
      } else {
        setDigits(["", "", "", "", ""]);
      }
      setCountdown(res.retry_after_sec || 60);
      setStep("otp");
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    } catch (err: any) {
      if (err?.retryAfter > 0) {
        setCountdown(err.retryAfter);
      }
      setError(err.message || "Error");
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
          phone,
          code,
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
        // Save chosen language cleanly
        localStorage.setItem("zirra_lang", lang);
        onAuthenticated({ ...res.user, language: lang });
      }
    } catch (err: any) {
      setError(err.message || "Invalid code");
      triggerShake();
    } finally {
      setLoading(false);
    }
  }

  function handleOtpChange(idx: number, raw: string) {
    const clean = raw.replace(/\D/g, "");
    if (clean.length > 1) {
      const pasted = clean.slice(0, 5).split("");
      const next = ["", "", "", "", ""];
      pasted.forEach((ch, i) => (next[i] = ch));
      setDigits(next);
      otpRefs.current[Math.min(pasted.length, 4)]?.focus();
      if (pasted.length === 5) {
        setTimeout(() => submitVerify(undefined, next.join("")), 120);
      }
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

  function handleOtpKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  }

  const isRtl = getLangDir(lang) === "rtl";
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  return (
    <div
      className={`relative flex min-h-screen flex-col items-center justify-center px-4 py-10 transition-colors duration-300 ${
        dark ? "bg-black text-white" : "bg-white text-neutral-950"
      }`}
    >
      {/* Top Minimal Controls: 5-Language Picker + Pure White/Black Toggle */}
      <div className="fixed top-4 right-4 left-4 z-20 mx-auto flex max-w-5xl items-center justify-between">
        <div
          className={`inline-flex items-center gap-1 rounded-full border p-1 ${
            dark ? "border-neutral-800 bg-neutral-950" : "border-neutral-200 bg-neutral-50"
          }`}
        >
          <Globe className="mx-1.5 h-3.5 w-3.5 text-neutral-500" />
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLang(l.code)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                lang === l.code
                  ? dark
                    ? "bg-white text-black"
                    : "bg-black text-white"
                  : "text-neutral-500 hover:text-current"
              }`}
              title={l.native}
            >
              {l.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setDark((d) => !d)}
          className={`flex h-9 w-9 items-center justify-center rounded-full border transition ${
            dark
              ? "border-neutral-800 bg-neutral-950 text-white hover:bg-neutral-900"
              : "border-neutral-200 bg-neutral-50 text-neutral-900 hover:bg-neutral-100"
          }`}
          aria-label="Toggle theme"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      {/* Main Telegram-Grade Monochrome Sign-In Card */}
      <div
        className={`w-full max-w-[400px] transition-all ${shake ? "animate-shake" : ""}`}
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-5">
            <ZirraLogo size={76} className="rounded-[22px] grayscale contrast-125" />
          </div>
          <h1 className="text-[26px] font-bold tracking-tight">
            {step === "2fa" ? tr(lang, "twoFaTitle") : tr(lang, "signInTitle")}
          </h1>
          <p className={`mt-2 max-w-[300px] text-[13.5px] leading-relaxed ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
            {step === "phone"
              ? tr(lang, "signInSub")
              : step === "otp"
              ? `${tr(lang, "codeSentTo")} ${phone}`
              : tr(lang, "twoFaSub")}
          </p>
        </div>

        {/* Phone vs QR Tabs */}
        {step === "phone" && (
          <div
            className={`mb-6 grid grid-cols-2 rounded-2xl border p-1 ${
              dark ? "border-neutral-800 bg-neutral-950" : "border-neutral-200 bg-neutral-100"
            }`}
          >
            <button
              type="button"
              onClick={() => setAuthTab("phone")}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                authTab === "phone"
                  ? dark
                    ? "bg-white text-black shadow"
                    : "bg-black text-white shadow"
                  : "text-neutral-500"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              {tr(lang, "tabPhone")}
            </button>
            <button
              type="button"
              onClick={() => setAuthTab("qr")}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
                authTab === "qr"
                  ? dark
                    ? "bg-white text-black shadow"
                    : "bg-black text-white shadow"
                  : "text-neutral-500"
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              {tr(lang, "tabQr")}
            </button>
          </div>
        )}

        {error && (
          <div
            className={`mb-4 rounded-2xl border px-4 py-2.5 text-center text-xs font-medium ${
              dark ? "border-neutral-700 bg-neutral-900 text-neutral-100" : "border-neutral-900 bg-neutral-950 text-white"
            }`}
          >
            {error}
          </div>
        )}

        {step === "phone" && authTab === "qr" && (
          <div className="flex flex-col items-center space-y-5 text-center">
            <QrCard value={`zirra-login:${qrToken}`} size={184} />
            <p className={`max-w-[260px] text-xs leading-relaxed ${dark ? "text-neutral-400" : "text-neutral-500"}`}>
              {tr(lang, "qrHint")}
            </p>
            <button
              type="button"
              onClick={() => setAuthTab("phone")}
              className={`w-full rounded-2xl border py-3 text-sm font-semibold transition ${
                dark ? "border-neutral-700 hover:bg-neutral-900" : "border-neutral-300 hover:bg-neutral-100"
              }`}
            >
              {tr(lang, "tabPhone")}
            </button>
          </div>
        )}

        {step === "phone" && authTab === "phone" && (
          <form onSubmit={requestCode} className="space-y-4">
            <div className="relative">
              <label
                className={`mb-1.5 block text-xs font-semibold ${
                  dark ? "text-neutral-400" : "text-neutral-600"
                }`}
              >
                {tr(lang, "phoneLabel")}
              </label>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={tr(lang, "phonePlaceholder")}
                required
                autoFocus
                className={`w-full rounded-2xl border px-4 py-3.5 text-left font-mono text-base font-medium tracking-wider outline-none transition ${
                  dark
                    ? "border-neutral-800 bg-neutral-950 text-white placeholder-neutral-600 focus:border-white"
                    : "border-neutral-300 bg-white text-black placeholder-neutral-400 focus:border-black"
                }`}
              />
            </div>

            <button
              type="submit"
              disabled={loading || phone.trim().length < 8}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold transition active:scale-[0.99] disabled:opacity-40 ${
                dark
                  ? "bg-white text-black hover:bg-neutral-200"
                  : "bg-black text-white hover:bg-neutral-800"
              }`}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {tr(lang, "nextBtn")}
            </button>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={submitVerify} className="space-y-5">
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setStep("phone");
                  setError(null);
                  setDevCode(null);
                }}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold underline-offset-4 hover:underline ${
                  dark ? "text-neutral-300" : "text-neutral-700"
                }`}
              >
                <BackIcon className="h-3.5 w-3.5" />
                {tr(lang, "changePhone")}
              </button>
            </div>

            {devCode && (
              <div
                className={`rounded-2xl border px-4 py-2 text-center font-mono text-sm font-bold tracking-[0.35em] ${
                  dark ? "border-neutral-700 bg-neutral-900 text-white" : "border-neutral-200 bg-neutral-100 text-black"
                }`}
                dir="ltr"
              >
                {devCode}
              </div>
            )}

            {/* 5-Cell Segmented OTP Input */}
            <div dir="ltr" className="flex items-center justify-center gap-2.5">
              {digits.map((d, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    otpRefs.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={5}
                  value={d}
                  onChange={(e) => handleOtpChange(idx, e.target.value)}
                  onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                  className={`h-14 w-12 rounded-2xl border-2 text-center font-mono text-2xl font-bold outline-none transition ${
                    dark
                      ? "border-neutral-800 bg-neutral-950 text-white focus:border-white"
                      : "border-neutral-200 bg-neutral-50 text-black focus:border-black focus:bg-white"
                  }`}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={loading || digits.join("").length < 4}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold transition active:scale-[0.99] disabled:opacity-40 ${
                dark ? "bg-white text-black hover:bg-neutral-200" : "bg-black text-white hover:bg-neutral-800"
              }`}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {tr(lang, "verifyBtn")}
            </button>

            <div className="text-center text-xs text-neutral-500">
              {countdown > 0 ? (
                <span>
                  {tr(lang, "resendIn")} {countdown} {tr(lang, "seconds")}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => requestCode()}
                  className="font-semibold underline underline-offset-4 hover:opacity-80"
                >
                  {tr(lang, "resendNow")}
                </button>
              )}
            </div>
          </form>
        )}

        {step === "2fa" && (
          <form onSubmit={submitVerify} className="space-y-4">
            <div className="flex justify-center">
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-2xl border ${
                  dark ? "border-neutral-800 bg-neutral-900" : "border-neutral-200 bg-neutral-100"
                }`}
              >
                <KeyRound className="h-5 w-5" />
              </div>
            </div>
            {twoFaHint && <p className="text-center text-xs text-neutral-500">{twoFaHint}</p>}
            <input
              type="password"
              value={twoFaPassword}
              onChange={(e) => setTwoFaPassword(e.target.value)}
              placeholder={tr(lang, "twoFaPlaceholder")}
              required
              autoFocus
              className={`w-full rounded-2xl border px-4 py-3.5 text-sm outline-none transition ${
                dark
                  ? "border-neutral-800 bg-neutral-950 text-white focus:border-white"
                  : "border-neutral-300 bg-white text-black focus:border-black"
              }`}
            />
            <button
              type="submit"
              disabled={loading}
              className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-bold transition ${
                dark ? "bg-white text-black hover:bg-neutral-200" : "bg-black text-white hover:bg-neutral-800"
              }`}
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {tr(lang, "verifyBtn")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
