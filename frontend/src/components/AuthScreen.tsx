"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft, KeyRound, Loader2, ShieldCheck, Smartphone, Sparkles } from "lucide-react";
import { apiFetch, setToken } from "@/lib/api";
import { User } from "@/lib/types";
import { ZirraLogo } from "./ZirraLogo";

export function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: User) => void }) {
  const [step, setStep] = useState<"phone" | "otp" | "2fa">("phone");
  const [phone, setPhone] = useState("09120000000");
  const [code, setCode] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(true);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [isNewUser, setIsNewUser] = useState(false);
  const [twoFaPassword, setTwoFaPassword] = useState("");
  const [twoFaHint, setTwoFaHint] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(0);

  useEffect(() => {
    apiFetch<{ demo_otp_mode: boolean }>("/api/v1/auth/config")
      .then((res) => setDemoMode(res.demo_otp_mode))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [countdown]);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/v1/auth/request-otp", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
      setIsNewUser(Boolean(res.is_new_user));
      setTwoFaHint(res.two_fa_hint || "");
      setDemoCode(res.demo_code || null);
      if (res.demo_code) setCode(res.demo_code);
      setCountdown(120);
      setStep("otp");
    } catch (err: any) {
      setError(err.message || "خطا در ارسال کد تایید");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<any>("/api/v1/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({
          phone,
          code,
          first_name: isNewUser ? firstName || "کاربر" : undefined,
          last_name: isNewUser ? lastName || "زیرا" : undefined,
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
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      setError(err.message || "کد تایید نامعتبر است");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-sky-950 to-indigo-950 p-4">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-sky-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-indigo-500/25 blur-3xl" />

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/15 bg-white/95 p-7 shadow-2xl backdrop-blur-xl dark:bg-slate-900/95">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="animate-float mb-3">
            <ZirraLogo size={68} />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            زیرا چت <span className="text-sky-600">Zirra Chat</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            پیام‌رسان مدرن، سریع و امن • احراز هویت با sms.ir
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
            {error}
          </div>
        )}

        {step === "phone" && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                شماره موبایل
              </label>
              <div className="relative">
                <Smartphone className="pointer-events-none absolute right-3.5 top-3.5 h-5 w-5 text-slate-400" />
                <input
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="09120000000"
                  required
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3 pr-11 pl-4 text-left text-base font-medium tracking-wider text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/15"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 py-3.5 text-sm font-semibold text-white shadow-lg shadow-sky-600/25 transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              دریافت کد تایید (SMS.ir)
            </button>

            {demoMode && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/80 p-3 text-xs leading-relaxed text-sky-900">
                <div className="font-semibold">حالت پیش‌نمایش فعال است</div>
                <div>
                  شماره مدیر پیش‌فرض: <code dir="ltr" className="font-bold">09120000000</code> (کد تایید روی صفحه نمایش داده می‌شود). در سرور واقعی با <code>install.sh</code>، سرویس sms.ir متصل می‌گردد.
                </div>
              </div>
            )}
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={handleVerify} className="space-y-4">
            <button
              type="button"
              onClick={() => setStep("phone")}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
              تغییر شماره ({phone})
            </button>

            {demoCode && (
              <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
                <span>کد تایید آزمایشی:</span>
                <span dir="ltr" className="font-mono text-lg font-bold tracking-widest">
                  {demoCode}
                </span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                کد ۵ رقمی پیامک‌شده
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="• • • • •"
                required
                className="w-full rounded-2xl border border-slate-200 bg-slate-50 py-3.5 text-center font-mono text-2xl font-bold tracking-[0.45em] text-slate-900 outline-none transition focus:border-sky-500 focus:bg-white focus:ring-4 focus:ring-sky-500/15"
              />
            </div>

            {isNewUser && (
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="نام"
                  className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-sky-500 focus:bg-white"
                />
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="نام خانوادگی"
                  className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-sky-500 focus:bg-white"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading || code.length < 4}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 py-3.5 text-sm font-semibold text-white shadow-lg shadow-sky-600/25 transition hover:brightness-110 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              ورود امن به زیرا چت
            </button>

            <div className="text-center text-xs text-slate-500">
              {countdown > 0 ? `ارسال مجدد تا ${countdown} ثانیه دیگر` : "می‌توانید مجدداً درخواست کد دهید."}
            </div>
          </form>
        )}

        {step === "2fa" && (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="flex flex-col items-center text-center">
              <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                <KeyRound className="h-6 w-6" />
              </div>
              <h2 className="font-bold text-slate-900">تایید دومرحله‌ای (2FA)</h2>
              {twoFaHint && <p className="mt-1 text-xs text-slate-500">راهنما: {twoFaHint}</p>}
            </div>

            <input
              type="password"
              value={twoFaPassword}
              onChange={(e) => setTwoFaPassword(e.target.value)}
              placeholder="رمز تایید دومرحله‌ای خود را وارد کنید"
              required
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-indigo-500 focus:bg-white focus:ring-4 focus:ring-indigo-500/15"
            />

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-indigo-600 to-sky-600 py-3.5 text-sm font-semibold text-white shadow-lg"
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
              تایید و ورود
            </button>
          </form>
        )}

        <div className="mt-6 flex items-center justify-center gap-4 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
          <span>TLS 1.3</span>
          <span>•</span>
          <span>ZirraShield v1</span>
          <span>•</span>
          <span>zirra.ir</span>
        </div>
      </div>
    </div>
  );
}
