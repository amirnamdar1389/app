"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Camera,
  Check,
  ChevronLeft,
  Copy,
  Folder,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  Palette,
  QrCode,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  User as UserIcon,
  Zap,
} from "lucide-react";
import { apiFetch, clearToken } from "@/lib/api";
import { LangCode, LANGUAGES } from "@/lib/i18n";
import { ProtocolInfo, User } from "@/lib/types";
import { QrCard } from "./QrCard";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

const ACCENTS = [
  { id: "ocean", color: "#2aabee", label: "آبی" },
  { id: "mono", color: "#111111", label: "مشکی" },
  { id: "emerald", color: "#10b981", label: "سبز" },
  { id: "violet", color: "#8b5cf6", label: "بنفش" },
  { id: "rose", color: "#f43f5e", label: "صورتی" },
  { id: "amber", color: "#f59e0b", label: "کهربایی" },
] as const;

type PanelId = null | "account" | "appearance" | "privacy" | "devices" | "language" | "protocols";

export function SettingsDrawer({
  me,
  lang,
  onLangChange,
  onUserUpdated,
  onLogout,
  onSetPasscode,
  hasPasscode,
}: {
  me: User;
  lang: LangCode;
  onLangChange: (l: LangCode) => void;
  onUserUpdated: (u: User) => void;
  onLogout: () => void;
  onSetPasscode: (pin: string | null) => void;
  hasPasscode: boolean;
}) {
  const [panel, setPanel] = useState<PanelId>(null);
  const [firstName, setFirstName] = useState(me.first_name);
  const [lastName, setLastName] = useState(me.last_name);
  const [username, setUsername] = useState(me.username || "");
  const [bio, setBio] = useState(me.bio || "");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [protocols, setProtocols] = useState<ProtocolInfo[]>([]);
  const [twoFaPass, setTwoFaPass] = useState("");
  const [twoFaHint, setTwoFaHint] = useState(me.two_fa_hint || "");
  const [pinDraft, setPinDraft] = useState("");
  const [copiedId, setCopiedId] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<{ sessions: any[] }>("/api/v1/auth/sessions")
      .then((r) => setSessions(r.sessions || []))
      .catch(() => {});
    apiFetch<{ protocols: ProtocolInfo[] }>("/api/v1/protocols")
      .then((r) => setProtocols(r.protocols || []))
      .catch(() => {});
  }, []);

  function flash(msg: string) {
    setSavedMsg(msg);
    setErr(null);
    setTimeout(() => setSavedMsg(null), 2200);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
        method: "PATCH",
        body: JSON.stringify({ first_name: firstName, last_name: lastName, username, bio }),
      });
      onUserUpdated(res.user);
      flash("تغییرات ذخیره شد ✓");
    } catch (e: any) {
      setErr(e.message || "خطا");
    }
  }

  async function updateTheme(theme: string, accent?: string) {
    try {
      const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
        method: "PATCH",
        body: JSON.stringify({ theme, accent_color: accent ?? me.accent_color }),
      });
      onUserUpdated(res.user);
      document.documentElement.setAttribute("data-theme", theme);
      if (accent) document.documentElement.setAttribute("data-accent", accent);
    } catch {}
  }

  async function uploadAvatar(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    try {
      const up = await apiFetch<{ url: string }>("/api/v1/messages/upload", {
        method: "POST",
        body: fd,
      });
      const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
        method: "PATCH",
        body: JSON.stringify({ avatar_url: up.url }),
      });
      onUserUpdated(res.user);
      flash("تصویر پروفایل به‌روز شد ✓");
    } catch (e: any) {
      setErr(e.message || "خطا در آپلود");
    }
  }

  const rows: { id: PanelId; title: string; desc: string; icon: React.ComponentType<any>; color: string }[] = [
    { id: "account", title: "حساب کاربری", desc: "شماره، نام کاربری، بیوگرافی", icon: UserIcon, color: "bg-[#2AABEE]" },
    { id: "appearance", title: "تنظیمات گفتگو", desc: "پس‌زمینه، حالت شب، رنگ تاکیدی", icon: MessageSquare, color: "bg-amber-500" },
    { id: "privacy", title: "حریم خصوصی و امنیت", desc: "تایید دومرحله‌ای، قفل PIN، دسترسی‌ها", icon: KeyRound, color: "bg-emerald-500" },
    { id: "devices", title: "دستگاه‌های متصل", desc: `${sessions.length} نشست فعال`, icon: Smartphone, color: "bg-cyan-500" },
    { id: "language", title: "زبان برنامه", desc: LANGUAGES.find((l) => l.code === lang)?.native || "فارسی", icon: Globe, color: "bg-indigo-500" },
    { id: "protocols", title: "پروتکل‌ها و ارتباط", desc: `${protocols.length || 6} پروتکل فعال`, icon: Zap, color: "bg-violet-500" },
  ];

  // Sub-panel view with explicit Back button
  if (panel) {
    return (
      <div className="flex h-full flex-col overflow-y-auto bg-[var(--zirra-bg)] pb-28 md:pb-8">
        <div className="sticky top-0 z-10 flex items-center gap-3 px-4 pt-3 pb-3">
          <button
            type="button"
            onClick={() => setPanel(null)}
            className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full transition active:scale-95"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <span className="text-base font-extrabold">{rows.find((r) => r.id === panel)?.title}</span>
        </div>

        <div className="space-y-3 px-4">
          {savedMsg && (
            <div className="rounded-2xl bg-emerald-500/12 px-4 py-2 text-center text-xs font-bold text-emerald-600">
              {savedMsg}
            </div>
          )}
          {err && (
            <div className="rounded-2xl bg-rose-500/12 px-4 py-2 text-center text-xs font-bold text-rose-500">
              {err}
            </div>
          )}

          {panel === "account" && (
            <form onSubmit={saveProfile} className="zirra-card space-y-3 rounded-3xl p-4">
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="نام"
                  className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2.5 text-xs outline-none focus:border-[#2AABEE]"
                />
                <input
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="نام خانوادگی"
                  className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2.5 text-xs outline-none focus:border-[#2AABEE]"
                />
              </div>
              <input
                dir="ltr"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username"
                className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2.5 text-left text-xs outline-none focus:border-[#2AABEE]"
              />
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="بیوگرافی کوتاه..."
                className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2.5 text-xs outline-none focus:border-[#2AABEE]"
              />
              <button
                type="submit"
                className="w-full rounded-2xl bg-[#2AABEE] py-2.5 text-xs font-bold text-white shadow-md shadow-[#2AABEE]/25"
              >
                ذخیره اطلاعات
              </button>
            </form>
          )}

          {panel === "appearance" && (
            <div className="zirra-card space-y-4 rounded-3xl p-4">
              <div className="text-xs font-bold">پوسته نمایش</div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: "mono-light", label: "روشن شیشه‌ای", icon: Sun },
                  { id: "mono-dark", label: "تاریک AMOLED", icon: Moon },
                  { id: "light", label: "کلاسیک روشن", icon: Palette },
                  { id: "dark", label: "آبی شب", icon: Moon },
                ].map((t) => {
                  const Icon = t.icon;
                  const active = (me.theme || "mono-light") === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updateTheme(t.id)}
                      className={`flex items-center justify-center gap-1.5 rounded-2xl border py-3 text-xs font-bold transition ${
                        active ? "border-[#2AABEE] bg-[var(--zirra-accent-soft)] text-[#2AABEE]" : "border-[var(--zirra-border)]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 text-xs font-bold">رنگ تاکیدی</div>
              <div className="flex flex-wrap gap-3">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => updateTheme(me.theme || "mono-light", a.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                      me.accent_color === a.id ? "border-[#2AABEE] ring-2 ring-[#2AABEE]/25" : "border-[var(--zirra-border)]"
                    }`}
                  >
                    <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: a.color }} />
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {panel === "privacy" && (
            <div className="space-y-3">
              <div className="zirra-card space-y-2.5 rounded-3xl p-4">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Lock className="h-4 w-4 text-emerald-500" />
                  قفل ۴ رقمی برنامه (PIN Lock)
                </div>
                {hasPasscode ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSetPasscode(null);
                      flash("قفل برنامه برداشته شد.");
                    }}
                    className="w-full rounded-xl bg-rose-500/12 py-2 text-xs font-bold text-rose-500"
                  >
                    حذف قفل ۴ رقمی
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <input
                      dir="ltr"
                      maxLength={4}
                      inputMode="numeric"
                      value={pinDraft}
                      onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="1234"
                      className="flex-1 rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-center font-mono text-sm outline-none"
                    />
                    <button
                      type="button"
                      disabled={pinDraft.length !== 4}
                      onClick={() => {
                        onSetPasscode(pinDraft);
                        setPinDraft("");
                        flash("قفل ۴ رقمی فعال شد ✓");
                      }}
                      className="rounded-xl bg-[#2AABEE] px-4 text-xs font-bold text-white disabled:opacity-40"
                    >
                      فعال‌سازی
                    </button>
                  </div>
                )}
              </div>

              <div className="zirra-card space-y-2.5 rounded-3xl p-4">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Shield className="h-4 w-4 text-[#2AABEE]" />
                  رمز تایید دومرحله‌ای (2FA)
                </div>
                <input
                  type="password"
                  value={twoFaPass}
                  onChange={(e) => setTwoFaPass(e.target.value)}
                  placeholder="رمز دومرحله‌ای جدید"
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none"
                />
                <input
                  value={twoFaHint}
                  onChange={(e) => setTwoFaHint(e.target.value)}
                  placeholder="یادآور رمز (اختیاری)"
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await apiFetch("/api/v1/auth/2fa", {
                        method: "POST",
                        body: JSON.stringify({ enabled: true, new_password: twoFaPass, hint: twoFaHint }),
                      });
                      setTwoFaPass("");
                      flash("تایید دومرحله‌ای فعال شد ✓");
                    } catch (e: any) {
                      setErr(e.message || "خطا");
                    }
                  }}
                  className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold text-white"
                >
                  ذخیره رمز دومرحله‌ای
                </button>
              </div>
            </div>
          )}

          {panel === "devices" && (
            <div className="zirra-card divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="text-xs font-bold">
                      {s.device_name} {s.is_current && <span className="text-emerald-500">• فعلی</span>}
                    </div>
                    <div dir="ltr" className="text-[10.5px] text-[var(--zirra-muted)]">{s.ip_address}</div>
                  </div>
                  {!s.is_current && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/v1/auth/sessions/${s.id}`, { method: "DELETE" }).catch(() => {});
                        setSessions((prev) => prev.filter((x) => x.id !== s.id));
                      }}
                      className="rounded-lg bg-rose-500/12 p-1.5 text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {panel === "language" && (
            <div className="zirra-card divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => {
                    onLangChange(l.code);
                    localStorage.setItem("zirra_lang", l.code);
                    flash(`${l.native} ✓`);
                  }}
                  className="flex w-full items-center justify-between px-4 py-3.5 text-right transition hover:bg-[var(--zirra-surface-2)]"
                >
                  <div>
                    <div className="text-sm font-bold">{l.native}</div>
                    <div className="text-[11px] text-[var(--zirra-muted)]">{l.label}</div>
                  </div>
                  {lang === l.code && <Check className="h-4.5 w-4.5 text-[#2AABEE]" />}
                </button>
              ))}
            </div>
          )}

          {panel === "protocols" && (
            <div className="zirra-card divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
              {protocols.map((p) => (
                <div key={p.id} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="text-xs font-bold">{p.name}</div>
                    <div className="text-[10.5px] text-[var(--zirra-muted)]">{p.transport}</div>
                  </div>
                  <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[10px] font-bold text-emerald-600">
                    فعال
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Main Grouped Settings Screen (inspired by Telegram-2026 screenshot #4!)
  return (
    <div className="relative flex h-full flex-col overflow-y-auto bg-[var(--zirra-bg)] pb-28 md:pb-8">
      {/* Top Floating Circular Actions */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-4 pt-3 pb-2">
        <button
          type="button"
          onClick={() => setShowQr(true)}
          className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
        >
          <QrCode className="h-4.5 w-4.5" />
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateTheme(me.theme === "mono-dark" ? "mono-light" : "mono-dark")}
            className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
            title="تغییر تم"
          >
            {me.theme === "mono-dark" || me.theme === "dark" ? (
              <Sun className="h-4.5 w-4.5" />
            ) : (
              <Moon className="h-4.5 w-4.5" />
            )}
          </button>
        </div>
      </div>

      {/* Centered Avatar Hero */}
      <div className="flex flex-col items-center px-4 pb-4">
        <div className="relative">
          <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={86} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--zirra-bg)] bg-[#2AABEE] text-white shadow-md transition active:scale-90"
            title="تغییر عکس"
          >
            <Camera className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadAvatar(f);
            }}
          />
        </div>
        <div className="mt-2.5 flex items-center gap-1.5 text-lg font-extrabold">
          <span>{me.full_name}</span>
          {me.is_verified && <VerifiedBadge size={17} />}
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(String(me.id)).catch(() => {});
            setCopiedId(true);
            setTimeout(() => setCopiedId(false), 1400);
          }}
          className="mt-0.5 flex items-center gap-1 text-xs text-[var(--zirra-muted)]"
        >
          <span dir="ltr">{me.phone || ""} {me.username ? `• @${me.username}` : ""}</span>
          {copiedId ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3 opacity-60" />}
        </button>
      </div>

      {/* Grouped Colorful Icon Card */}
      <div className="space-y-3 px-4">
        <div className="zirra-card divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
          {rows.map((r) => {
            const Icon = r.icon;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setPanel(r.id)}
                className="flex w-full items-center gap-3 px-4 py-3 text-right transition hover:bg-[var(--zirra-surface-2)] active:scale-[0.99]"
              >
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${r.color}`}>
                  <Icon className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-bold">{r.title}</div>
                  <div className="truncate text-[11px] text-[var(--zirra-muted)]">{r.desc}</div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0 text-[var(--zirra-muted)]" />
              </button>
            );
          })}
        </div>

        {/* Additional Quick Links */}
        <div className="zirra-card divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
          <Link
            href="/bots/docs"
            className="flex items-center gap-3 px-4 py-3 text-right transition hover:bg-[var(--zirra-surface-2)]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500 text-white shadow-sm">
              <Folder className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold">مستندات API ربات‌ساز</div>
              <div className="text-[11px] text-[var(--zirra-muted)]">ZirraBot API v1</div>
            </div>
            <ChevronLeft className="h-4 w-4 shrink-0 text-[var(--zirra-muted)]" />
          </Link>

          <div className="flex items-center gap-3 px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500 text-white shadow-sm">
              <Bell className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-bold">اعلان‌ها و صدا</div>
              <div className="text-[11px] text-[var(--zirra-muted)]">فعال روی این دستگاه</div>
            </div>
          </div>

          {me.is_admin && (
            <Link
              href="/admin"
              className="flex items-center gap-3 px-4 py-3 text-right transition hover:bg-[var(--zirra-surface-2)]"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-900 text-white shadow-sm dark:bg-white dark:text-black">
                <Shield className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold">کنسول تنظیمات</div>
                <div className="text-[11px] text-[var(--zirra-muted)]">مدیریت سیستم</div>
              </div>
              <ChevronLeft className="h-4 w-4 shrink-0 text-[var(--zirra-muted)]" />
            </Link>
          )}
        </div>

        {/* Logout Card */}
        <button
          type="button"
          onClick={() => {
            clearToken();
            onLogout();
          }}
          className="zirra-card flex w-full items-center justify-center gap-2 rounded-3xl py-3.5 text-sm font-bold text-rose-500 transition hover:bg-rose-500/5 active:scale-[0.99]"
        >
          <LogOut className="h-4.5 w-4.5" />
          خروج از حساب کاربری
        </button>
      </div>

      {showQr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setShowQr(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="zirra-card flex w-full max-w-xs flex-col items-center rounded-3xl p-6 text-center">
            <QrCard value={`zirra://user/${me.username || me.id}`} size={200} />
            <div className="mt-3 text-base font-extrabold">{me.full_name}</div>
            <div dir="ltr" className="text-xs font-semibold text-[#2AABEE]">
              {me.username ? `@${me.username}` : `ID: ${me.id}`}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
