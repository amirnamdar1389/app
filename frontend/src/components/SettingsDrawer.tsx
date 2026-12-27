"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  Copy,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Zap,
} from "lucide-react";
import { apiFetch, clearToken } from "@/lib/api";
import { LangCode, LANGUAGES, tr } from "@/lib/i18n";
import { ProtocolInfo, User } from "@/lib/types";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

const ACCENTS = [
  { id: "mono", color: "#0a0a0a", label: "Mono" },
  { id: "ocean", color: "#0284c7", label: "Ocean" },
  { id: "emerald", color: "#059669", label: "Emerald" },
  { id: "violet", color: "#7c3aed", label: "Violet" },
  { id: "rose", color: "#e11d48", label: "Rose" },
  { id: "amber", color: "#d97706", label: "Amber" },
] as const;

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
  const [pinInput, setPinInput] = useState("");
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
      setSavedMsg("✓");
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
      setSavedMsg("✓");
    } catch (error: any) {
      setErr(error.message);
    }
  }

  async function applyAppearance(patch: Partial<User>) {
    const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
      method: "PUT",
      body: JSON.stringify(patch),
    }).catch(() => ({ user: { ...me, ...patch } as User }));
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
      setSavedMsg("✓");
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
    <div className="flex-1 space-y-4 overflow-y-auto p-4">
      {/* Header Profile Card */}
      <div className="flex flex-col items-center rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-5 text-center">
        <div className="relative">
          <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={84} online />
          <input ref={fileRef} type="file" accept="image/*" onChange={uploadAvatar} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            className="absolute -bottom-1 -left-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-[var(--zirra-surface)] bg-neutral-900 text-white shadow"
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
            className="inline-flex items-center gap-1 rounded-full border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-2.5 py-0.5 font-mono"
          >
            ID: {me.numeric_id} {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
          </button>
          {me.username && <span dir="ltr">@{me.username}</span>}
        </div>
      </div>

      {/* Elevated console link rendered strictly for authorized sessions */}
      {me.is_admin && (
        <Link
          href="/admin"
          className="flex items-center justify-between rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-4 py-3 text-xs font-bold transition hover:bg-[var(--zirra-surface-2)]"
        >
          <span className="inline-flex items-center gap-2">
            <Shield className="h-4 w-4" />
            مدیریت سیستم
          </span>
          <span className="font-mono text-[10px] text-[var(--zirra-muted)]">→</span>
        </Link>
      )}

      {savedMsg && <div className="rounded-xl bg-emerald-50 px-3 py-2 text-center text-xs font-bold text-emerald-700">{savedMsg}</div>}
      {err && <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{err}</div>}

      {/* 5-Language Selector */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Globe className="h-4 w-4" /> {tr(lang, "language")}
        </div>
        <div className="grid grid-cols-5 gap-1">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              onClick={() => {
                onLangChange(l.code);
                applyAppearance({ language: l.code });
              }}
              className={`rounded-xl py-2 text-[11px] font-bold transition ${
                lang === l.code
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-black"
                  : "bg-[var(--zirra-surface)] text-[var(--zirra-muted)] hover:text-[var(--zirra-text)]"
              }`}
              title={l.native}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* Monochrome B&W & Color Themes */}
      <div className="space-y-3 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="text-xs font-bold">{tr(lang, "theme")}</div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold">
          {[
            { id: "mono-light", label: tr(lang, "monoLight"), icon: Sun },
            { id: "mono-dark", label: tr(lang, "monoDark"), icon: Moon },
            { id: "light", label: tr(lang, "colorLight"), icon: Sun },
            { id: "dark", label: tr(lang, "colorDark"), icon: Moon },
          ].map((th) => {
            const Icon = th.icon;
            return (
              <button
                key={th.id}
                onClick={() => applyAppearance({ theme: th.id as any })}
                className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 transition ${
                  me.theme === th.id
                    ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-black"
                    : "border-[var(--zirra-border)] bg-[var(--zirra-surface)] text-[var(--zirra-muted)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {th.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="text-[11px] text-[var(--zirra-muted)]">Accent</span>
          <div className="flex items-center gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                onClick={() => applyAppearance({ accent_color: a.id })}
                title={a.label}
                className={`h-5 w-5 rounded-full border-2 transition ${
                  me.accent_color === a.id ? "scale-125 border-sky-500" : "border-transparent"
                }`}
                style={{ backgroundColor: a.color }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Edit Profile */}
      <form onSubmit={saveProfile} className="space-y-2.5 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="grid grid-cols-2 gap-2">
          <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Name" className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none" />
          <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none" />
        </div>
        <input dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-left text-xs outline-none" />
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Bio..." rows={2} className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none" />
        <button type="submit" className="w-full rounded-xl bg-neutral-900 py-2 text-xs font-bold text-white dark:bg-white dark:text-black">
          {tr(lang, "saveChanges")}
        </button>
      </form>

      {/* In-App 4-Digit Passcode Lock */}
      <div className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center justify-between text-xs font-bold">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-4 w-4" /> {tr(lang, "lockApp")} (4-Digit PIN)
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] ${hasPasscode ? "bg-emerald-100 text-emerald-700" : "bg-neutral-200 text-neutral-600"}`}>
            {hasPasscode ? "ON" : "OFF"}
          </span>
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            dir="ltr"
            maxLength={4}
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
            className="flex-1 rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-center font-mono text-sm tracking-[0.4em] outline-none"
          />
          {hasPasscode ? (
            <button
              onClick={() => { onSetPasscode(null); setPinInput(""); }}
              className="rounded-xl bg-rose-600 px-3 text-xs font-bold text-white"
            >
              OFF
            </button>
          ) : (
            <button
              onClick={() => {
                if (pinInput.length === 4) {
                  onSetPasscode(pinInput);
                  setPinInput("");
                  setSavedMsg("✓");
                }
              }}
              className="rounded-xl bg-neutral-900 px-4 text-xs font-bold text-white dark:bg-white dark:text-black"
            >
              SET
            </button>
          )}
        </div>
      </div>

      {/* Two-Factor Auth */}
      <div className="space-y-2.5 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <KeyRound className="h-4 w-4" /> 2FA
          </span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${me.two_fa_enabled ? "bg-emerald-100 text-emerald-700" : "bg-neutral-200 text-neutral-600"}`}>
            {me.two_fa_enabled ? "ON" : "OFF"}
          </span>
        </div>
        <input
          type="password"
          value={twoFaPass}
          onChange={(e) => setTwoFaPass(e.target.value)}
          placeholder={tr(lang, "twoFaPlaceholder")}
          className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none"
        />
        {!me.two_fa_enabled && (
          <input
            value={twoFaHint}
            onChange={(e) => setTwoFaHint(e.target.value)}
            placeholder="Hint"
            className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none"
          />
        )}
        <button
          onClick={() => toggle2FA(!me.two_fa_enabled)}
          className="w-full rounded-xl bg-neutral-900 py-2 text-xs font-bold text-white dark:bg-white dark:text-black"
        >
          {me.two_fa_enabled ? "Disable 2FA" : "Enable 2FA"}
        </button>
      </div>

      {/* Active Sessions */}
      <div className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Smartphone className="h-4 w-4" /> Sessions ({sessions.length})
        </div>
        {sessions.map((s) => (
          <div key={s.id} className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs">
            <div>
              <div className="font-semibold">
                {s.device_name} {s.is_current && <span className="text-[10px] text-emerald-600">●</span>}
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

      {/* Protocols */}
      <div className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-4">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Zap className="h-4 w-4" /> Protocols ({protocols.length})
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {protocols.map((p) => (
            <div key={p.id} className="rounded-xl bg-[var(--zirra-surface)] px-2.5 py-2 text-[10px]">
              <div className="font-bold">{p.name}</div>
              <div className="mt-0.5 truncate text-[var(--zirra-muted)]">{p.transport}</div>
            </div>
          ))}
        </div>
      </div>

      <button
        onClick={logoutAll}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 py-3 text-xs font-bold text-rose-600 transition hover:bg-rose-100"
      >
        <LogOut className="h-4 w-4" />
        {tr(lang, "logout")}
      </button>
    </div>
  );
}
