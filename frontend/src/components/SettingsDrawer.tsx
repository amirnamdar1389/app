"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Moon,
  Shield,
  ShieldAlert,
  Smartphone,
  Sun,
  Trash2,
  Zap,
} from "lucide-react";
import { apiFetch, clearToken } from "@/lib/api";
import { ProtocolInfo, User } from "@/lib/types";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

const ACCENTS = [
  { id: "ocean", color: "#0284c7", label: "آبی زیرا" },
  { id: "emerald", color: "#059669", label: "سبز زمردی" },
  { id: "violet", color: "#7c3aed", label: "بنفش" },
  { id: "rose", color: "#e11d48", label: "سرخ" },
  { id: "amber", color: "#d97706", label: "کهربایی" },
] as const;

export function SettingsDrawer({
  me,
  onUserUpdated,
  onLogout,
}: {
  me: User;
  onUserUpdated: (u: User) => void;
  onLogout: () => void;
}) {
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
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    apiFetch<{ sessions: any[] }>("/api/v1/auth/sessions")
      .then((r) => setSessions(r.sessions || []))
      .catch(() => {});
    apiFetch<{ protocols: ProtocolInfo[] }>("/api/v1/protocols")
      .then((r) => setProtocols(r.protocols || []))
      .catch(() => {});
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSavedMsg(null);
    try {
      const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
        method: "PUT",
        body: JSON.stringify({ first_name: firstName, last_name: lastName, username, bio }),
      });
      onUserUpdated(res.user);
      setSavedMsg("تغییرات پروفایل ذخیره شد.");
    } catch (error: any) {
      setErr(error.message);
    }
  }

  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    try {
      const res = await apiFetch<{ avatar_url: string }>("/api/v1/users/me/avatar", {
        method: "POST",
        body: fd,
      });
      onUserUpdated({ ...me, avatar_url: res.avatar_url });
      setSavedMsg("عکس پروفایل به‌روزرسانی شد.");
    } catch (error: any) {
      setErr(error.message);
    }
  }

  async function applyAppearance(patch: Partial<User>) {
    const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
    onUserUpdated(res.user);
  }

  async function toggle2FA(enable: boolean) {
    setErr(null);
    try {
      const res = await apiFetch<any>("/api/v1/auth/2fa", {
        method: "POST",
        body: JSON.stringify({
          enabled: enable,
          new_password: enable ? twoFaPass : undefined,
          current_password: !enable ? twoFaPass : undefined,
          hint: twoFaHint,
        }),
      });
      onUserUpdated({ ...me, two_fa_enabled: res.two_fa_enabled, two_fa_hint: res.two_fa_hint });
      setTwoFaPass("");
      setSavedMsg(enable ? "تایید دومرحله‌ای فعال شد." : "تایید دومرحله‌ای غیرفعال شد.");
    } catch (error: any) {
      setErr(error.message);
    }
  }

  async function revokeSession(id: number) {
    await apiFetch(`/api/v1/auth/sessions/${id}`, { method: "DELETE" }).catch(() => {});
    setSessions((prev) => prev.filter((s) => s.id !== id));
  }

  async function logoutAll() {
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => {});
    clearToken();
    onLogout();
  }

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-4">
      {/* Header Profile Card */}
      <div className="flex flex-col items-center rounded-3xl bg-gradient-to-br from-sky-600/10 via-indigo-600/10 to-transparent p-5 text-center">
        <div className="relative">
          <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={84} online />
          <input ref={fileRef} type="file" accept="image/*" onChange={uploadAvatar} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            className="absolute -bottom-1 -left-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-sky-600 text-white shadow hover:bg-sky-700"
            title="تغییر عکس پروفایل"
          >
            <Camera className="h-4 w-4" />
          </button>
        </div>
        <h3 className="mt-3 flex items-center gap-1 text-lg font-bold">
          {me.full_name}
          {me.is_verified && <VerifiedBadge size={16} />}
        </h3>
        <div className="mt-1 flex items-center gap-2 text-xs text-[var(--zirra-muted)]">
          <button
            onClick={() => {
              navigator.clipboard?.writeText(me.numeric_id).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
            className="inline-flex items-center gap-1 rounded-full bg-[var(--zirra-surface-2)] px-2.5 py-0.5 font-mono"
          >
            ID: {me.numeric_id} {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          </button>
          {me.username && <span dir="ltr">@{me.username}</span>}
        </div>
      </div>

      {/* Super Admin Shortcut — Strictly visible ONLY to Admin accounts */}
      {me.is_admin && (
        <Link
          href="/admin"
          className="flex items-center justify-between rounded-2xl bg-gradient-to-l from-slate-900 to-sky-900 p-4 text-white shadow-lg transition hover:brightness-110"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <ShieldAlert className="h-5 w-5 text-sky-300" />
            </div>
            <div>
              <div className="text-sm font-bold">پنل مدیریت کل زیرا چت</div>
              <div className="text-[11px] text-sky-200">کاربران، گزارش‌ها، گروه‌ها، تبلیغات، sms.ir و قابلیت‌ها</div>
            </div>
          </div>
          <span className="rounded-full bg-sky-500 px-2.5 py-1 text-[10px] font-bold">ADMIN</span>
        </Link>
      )}

      {savedMsg && <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{savedMsg}</div>}
      {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}

      {/* Edit Profile */}
      <form onSubmit={saveProfile} className="space-y-3 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="text-xs font-bold text-[var(--zirra-muted)]">ویرایش اطلاعات حساب</div>
        <div className="grid grid-cols-2 gap-2">
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="نام" className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none focus:border-sky-500" />
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="نام خانوادگی" className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none focus:border-sky-500" />
        </div>
        <input dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-left text-xs outline-none focus:border-sky-500" />
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="بیو..." rows={2} className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none focus:border-sky-500" />
        <button type="submit" className="w-full rounded-xl bg-sky-600 py-2 text-xs font-bold text-white hover:bg-sky-700">
          ذخیره تغییرات
        </button>
      </form>

      {/* Theme & Accent */}
      <div className="space-y-3 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold">پوسته نمایش</span>
          <div className="flex gap-1 rounded-xl bg-[var(--zirra-surface)] p-1">
            <button
              onClick={() => applyAppearance({ theme: "light" })}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                me.theme !== "dark" ? "bg-sky-500 text-white" : "text-[var(--zirra-muted)]"
              }`}
            >
              <Sun className="h-3.5 w-3.5" /> روشن
            </button>
            <button
              onClick={() => applyAppearance({ theme: "dark" })}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                me.theme === "dark" ? "bg-sky-500 text-white" : "text-[var(--zirra-muted)]"
              }`}
            >
              <Moon className="h-3.5 w-3.5" /> تاریک
            </button>
          </div>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold">رنگ تاکیدی</span>
          <div className="flex items-center gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                onClick={() => applyAppearance({ accent_color: a.id })}
                title={a.label}
                className={`h-6 w-6 rounded-full border-2 transition ${
                  me.accent_color === a.id ? "scale-125 border-slate-900 dark:border-white" : "border-transparent"
                }`}
                style={{ backgroundColor: a.color }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Two-Factor Auth */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <KeyRound className="h-4 w-4 text-indigo-600" /> تایید دومرحله‌ای (2FA)
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${me.two_fa_enabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>
            {me.two_fa_enabled ? "فعال" : "غیرفعال"}
          </span>
        </div>
        <input
          type="password"
          value={twoFaPass}
          onChange={(e) => setTwoFaPass(e.target.value)}
          placeholder={me.two_fa_enabled ? "رمز فعلی برای غیرفعال‌سازی" : "رمز جدید (حداقل ۴ کاراکتر)"}
          className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none"
        />
        {!me.two_fa_enabled && (
          <input
            value={twoFaHint}
            onChange={(e) => setTwoFaHint(e.target.value)}
            placeholder="راهنمای رمز (اختیاری)"
            className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none"
          />
        )}
        <button
          onClick={() => toggle2FA(!me.two_fa_enabled)}
          className={`w-full rounded-xl py-2 text-xs font-bold text-white ${me.two_fa_enabled ? "bg-rose-600" : "bg-indigo-600"}`}
        >
          {me.two_fa_enabled ? "غیرفعال کردن 2FA" : "فعال کردن تایید دومرحله‌ای"}
        </button>
      </div>

      {/* Active Sessions */}
      <div className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Smartphone className="h-4 w-4 text-sky-600" /> نشست‌های فعال ({sessions.length})
        </div>
        {sessions.map((s) => (
          <div key={s.id} className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs">
            <div>
              <div className="font-semibold">
                {s.device_name} {s.is_current && <span className="text-[10px] text-emerald-600">(این دستگاه)</span>}
              </div>
              <div dir="ltr" className="text-[10px] text-[var(--zirra-muted)]">{s.ip_address}</div>
            </div>
            {!s.is_current && (
              <button onClick={() => revokeSession(s.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Active Protocols */}
      <div className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Zap className="h-4 w-4 text-emerald-600" /> پروتکل‌های فعال ({protocols.length})
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {protocols.map((p) => (
            <div key={p.id} className="rounded-xl bg-[var(--zirra-surface)] px-2.5 py-2 text-[10px]">
              <div className="flex items-center gap-1 font-bold text-sky-700 dark:text-sky-400">
                <Shield className="h-3 w-3 text-emerald-500" />
                {p.name}
              </div>
              <div className="mt-0.5 truncate text-[var(--zirra-muted)]">{p.transport}</div>
            </div>
          ))}
        </div>
      </div>

      <button
        onClick={logoutAll}
        className="flex w-full items-center justify-center gap-2 rounded-2xl bg-rose-50 py-3 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
      >
        <LogOut className="h-4 w-4" />
        خروج از حساب کاربری
      </button>
    </div>
  );
}
