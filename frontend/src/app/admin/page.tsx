"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  Flag,
  LayoutDashboard,
  Megaphone,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  Sliders,
  Trash2,
  Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { ZirraLogo } from "@/components/ZirraLogo";

type AdminTab =
  | "overview"
  | "users"
  | "chats"
  | "reports"
  | "ads"
  | "bots"
  | "features"
  | "settings"
  | "audit";

export default function AdminDashboardPage() {
  const [tab, setTab] = useState<AdminTab>("overview");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [chats, setChats] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [ads, setAds] = useState<any[]>([]);
  const [bots, setBots] = useState<any[]>([]);
  const [features, setFeatures] = useState<any[]>([]);
  const [featureCat, setFeatureCat] = useState("all");
  const [featureQ, setFeatureQ] = useState("");
  const [logs, setLogs] = useState<any[]>([]);
  const [sysSettings, setSysSettings] = useState<any>({});
  const [broadcastText, setBroadcastText] = useState("");
  const [newAd, setNewAd] = useState({ title: "", body: "", cta_text: "مشاهده", cta_url: "/" });
  const [smsKey, setSmsKey] = useState("");
  const [smsTpl, setSmsTpl] = useState("");
  const [smsParam, setSmsParam] = useState("CODE");
  const [smsLine, setSmsLine] = useState("");
  const [smsDiag, setSmsDiag] = useState<any>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadAll() {
    try {
      const ov = await apiFetch<any>("/api/v1/admin/overview");
      setOverview(ov);
      setAllowed(true);
      const [u, c, r, a, b, f, s, l] = await Promise.all([
        apiFetch<any>("/api/v1/admin/users"),
        apiFetch<any>("/api/v1/admin/chats"),
        apiFetch<any>("/api/v1/admin/reports"),
        apiFetch<any>("/api/v1/admin/ads"),
        apiFetch<any>("/api/v1/admin/bots"),
        apiFetch<any>("/api/v1/admin/features"),
        apiFetch<any>("/api/v1/admin/settings"),
        apiFetch<any>("/api/v1/admin/audit-logs"),
      ]);
      setUsers(u.users || []);
      setChats(c.chats || []);
      setReports(r.reports || []);
      setAds(a.ads || []);
      setBots(b.bots || []);
      setFeatures(f.features || []);
      setSysSettings(s.settings || {});
      setSmsTpl(s.settings?.sms_ir_template_id || "");
      setLogs(l.logs || []);
    } catch {
      setAllowed(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function flash(msg: string) {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2500);
  }

  if (allowed === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sky-300">
        در حال بررسی سطح دسترسی...
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black p-6 text-center text-white">
        <div className="font-mono text-6xl font-extrabold text-neutral-700">404</div>
        <h1 className="mt-2 text-lg font-bold text-neutral-200">صفحه مورد نظر یافت نشد</h1>
        <Link href="/" className="mt-5 rounded-full bg-white px-6 py-2.5 text-sm font-bold text-black">
          بازگشت
        </Link>
      </div>
    );
  }

  const stats = overview?.stats || {};
  const tabs: { id: AdminTab; label: string; icon: React.ComponentType<any> }[] = [
    { id: "overview", label: "داشبورد", icon: LayoutDashboard },
    { id: "users", label: "کاربران", icon: Users },
    { id: "chats", label: "گروه و کانال", icon: Megaphone },
    { id: "reports", label: "گزارش‌ها", icon: Flag },
    { id: "ads", label: "تبلیغات", icon: Send },
    { id: "bots", label: "ربات‌ها", icon: Bot },
    { id: "features", label: "قابلیت‌ها", icon: Sliders },
    { id: "settings", label: "تنظیمات / sms.ir", icon: Settings },
    { id: "audit", label: "لاگ امنیتی", icon: Activity },
  ];

  const categories = ["all", ...Array.from(new Set(features.map((f) => f.category)))];
  const filteredFeatures = featureCat === "all" ? features : features.filter((f) => f.category === featureCat);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--zirra-bg)] text-[var(--zirra-text)] lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full border-b border-[var(--zirra-border)] bg-slate-950 p-4 text-slate-200 lg:w-64 lg:border-b-0 lg:border-l">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ZirraLogo size={36} />
            <div>
              <div className="text-sm font-bold text-white">کنسول کنترل</div>
              <div dir="ltr" className="text-[10px] text-neutral-400">v3.0</div>
            </div>
          </div>
        </div>

        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  tab === t.id ? "bg-sky-600 text-white shadow" : "text-slate-400 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </nav>

        <Link
          href="/"
          className="mt-5 hidden w-full items-center justify-center gap-1.5 rounded-xl bg-white/10 py-2.5 text-xs font-bold text-white hover:bg-white/20 lg:flex"
        >
          <ArrowRight className="h-4 w-4" /> بازگشت به چت‌ها
        </Link>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        {notice && (
          <div className="mb-4 rounded-2xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow">
            {notice}
          </div>
        )}

        {tab === "overview" && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {[
                { label: "کل کاربران", val: stats.total_users, color: "text-sky-600" },
                { label: "آنلاین همین الان", val: stats.online_users, color: "text-emerald-600" },
                { label: "کل پیام‌ها", val: stats.total_messages, color: "text-indigo-600" },
                { label: "گروه‌ها و کانال‌ها", val: (stats.total_groups || 0) + (stats.total_channels || 0), color: "text-violet-600" },
                { label: "ربات‌های فعال", val: stats.total_bots, color: "text-blue-600" },
                { label: "استوری‌های فعال", val: stats.active_stories, color: "text-pink-600" },
                { label: "گزارش‌های باز", val: stats.open_reports, color: "text-rose-600" },
                { label: "قابلیت‌های فعال", val: `${stats.enabled_features || 0}/${stats.total_features || 0}`, color: "text-teal-600" },
              ].map((k) => (
                <div key={k.label} className="rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 shadow-sm">
                  <div className="text-xs text-[var(--zirra-muted)]">{k.label}</div>
                  <div className={`mt-1 font-mono text-2xl font-bold ${k.color}`}>{k.val}</div>
                </div>
              ))}
            </div>

            {/* Broadcast */}
            <div className="rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5 shadow-sm">
              <h2 className="mb-2 text-sm font-bold">ارسال اعلان همگانی به کانال رسمی و کاربران آنلاین</h2>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={broadcastText}
                  onChange={(e) => setBroadcastText(e.target.value)}
                  placeholder="متن اطلاعیه..."
                  className="flex-1 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2.5 text-sm outline-none"
                />
                <button
                  onClick={async () => {
                    if (!broadcastText.trim()) return;
                    await apiFetch("/api/v1/admin/broadcast", { method: "POST", body: JSON.stringify({ text: broadcastText }) });
                    setBroadcastText("");
                    flash("اعلان همگانی ارسال شد.");
                  }}
                  className="rounded-2xl bg-sky-600 px-5 py-2.5 text-xs font-bold text-white"
                >
                  ارسال
                </button>
              </div>
            </div>

            {/* Protocols */}
            <div className="rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5 shadow-sm">
              <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold">
                <Shield className="h-4 w-4 text-emerald-600" /> پروتکل‌های ارتباطی فعال
              </h2>
              <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                {(overview?.protocols || []).map((p: any) => (
                  <div key={p.id} className="rounded-2xl bg-[var(--zirra-surface-2)] p-3.5 text-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span className="text-sky-600">{p.name}</span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] text-emerald-700">ACTIVE</span>
                    </div>
                    <div className="mt-1 text-[10px] text-[var(--zirra-muted)]">{p.transport}</div>
                    <div className="mt-1 text-[11px]">{p.description_fa}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "users" && (
          <div className="overflow-x-auto rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 shadow-sm">
            <table className="w-full min-w-[640px] text-right text-xs">
              <thead className="border-b border-[var(--zirra-border)] text-[var(--zirra-muted)]">
                <tr>
                  <th className="p-2.5">آیدی عددی</th>
                  <th className="p-2.5">نام</th>
                  <th className="p-2.5">شماره</th>
                  <th className="p-2.5">نقش</th>
                  <th className="p-2.5">عملیات</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-[var(--zirra-border)]/50">
                    <td className="p-2.5 font-mono">{u.numeric_id}</td>
                    <td className="p-2.5 font-bold">{u.full_name}</td>
                    <td dir="ltr" className="p-2.5 text-right font-mono">{u.phone}</td>
                    <td className="p-2.5">{u.role}</td>
                    <td className="flex gap-1.5 p-2.5">
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/v1/admin/users/${u.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ is_verified: !u.is_verified }),
                          });
                          loadAll();
                        }}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold ${u.is_verified ? "bg-sky-600 text-white" : "bg-slate-200 text-slate-700"}`}
                      >
                        <CheckCircle2 className="inline h-3 w-3" /> تایید
                      </button>
                      <button
                        onClick={async () => {
                          await apiFetch(`/api/v1/admin/users/${u.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ is_banned: !u.is_banned }),
                          });
                          loadAll();
                        }}
                        className={`rounded-lg px-2 py-1 text-[10px] font-bold ${u.is_banned ? "bg-rose-600 text-white" : "bg-rose-50 text-rose-600"}`}
                      >
                        <Ban className="inline h-3 w-3" /> {u.is_banned ? "رفع مسدود" : "مسدود"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "chats" && (
          <div className="grid gap-3 md:grid-cols-2">
            {chats.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4">
                <div>
                  <div className="text-sm font-bold">{c.title}</div>
                  <div className="text-[11px] text-[var(--zirra-muted)]">{c.type} • @{c.username || "private"} • {c.members_count} عضو</div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/v1/admin/chats/${c.id}/verify`, { method: "POST" });
                      loadAll();
                    }}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-bold ${c.is_verified ? "bg-sky-600 text-white" : "bg-slate-200 text-slate-700"}`}
                  >
                    تیک رسمی
                  </button>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/v1/admin/chats/${c.id}`, { method: "DELETE" });
                      loadAll();
                    }}
                    className="rounded-lg bg-rose-50 p-1.5 text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === "reports" && (
          <div className="space-y-3">
            {reports.length === 0 ? (
              <div className="rounded-2xl bg-[var(--zirra-surface)] p-8 text-center text-xs text-[var(--zirra-muted)]">گزارش بازی وجود ندارد.</div>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 text-xs">
                  <div>
                    <div className="font-bold">{r.reason} ({r.target_type} #{r.target_id})</div>
                    <div className="text-[var(--zirra-muted)]">{r.details || "—"} • وضعیت: {r.status}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/v1/admin/reports/${r.id}`, { method: "PATCH", body: JSON.stringify({ status: "resolved" }) });
                        loadAll();
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white"
                    >
                      حل شد
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/v1/admin/reports/${r.id}`, { method: "PATCH", body: JSON.stringify({ status: "dismissed" }) });
                        loadAll();
                      }}
                      className="rounded-lg bg-slate-200 px-3 py-1.5 font-bold text-slate-700"
                    >
                      رد
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "ads" && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch("/api/v1/admin/ads", { method: "POST", body: JSON.stringify(newAd) });
                setNewAd({ title: "", body: "", cta_text: "مشاهده", cta_url: "/" });
                flash("تبلیغ جدید ایجاد شد.");
                loadAll();
              }}
              className="grid gap-3 rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5 md:grid-cols-2"
            >
              <input value={newAd.title} onChange={(e) => setNewAd({ ...newAd, title: e.target.value })} placeholder="عنوان تبلیغ" required className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs" />
              <input dir="ltr" value={newAd.cta_url} onChange={(e) => setNewAd({ ...newAd, cta_url: e.target.value })} placeholder="/" className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-left text-xs" />
              <input value={newAd.body} onChange={(e) => setNewAd({ ...newAd, body: e.target.value })} placeholder="متن تبلیغ..." required className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs md:col-span-2" />
              <button type="submit" className="rounded-xl bg-sky-600 py-2.5 text-xs font-bold text-white md:col-span-2">ایجاد تبلیغ اسپانسری</button>
            </form>

            <div className="space-y-2.5">
              {ads.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 text-xs">
                  <div>
                    <div className="font-bold">{a.title}</div>
                    <div className="text-[var(--zirra-muted)]">{a.body} • نمایش: {a.impressions} • کلیک: {a.clicks}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/v1/admin/ads/${a.id}/toggle`, { method: "POST" });
                        loadAll();
                      }}
                      className={`rounded-lg px-2.5 py-1 font-bold ${a.is_active ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700"}`}
                    >
                      {a.is_active ? "فعال" : "خاموش"}
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/v1/admin/ads/${a.id}`, { method: "DELETE" });
                        loadAll();
                      }}
                      className="rounded-lg bg-rose-50 p-1.5 text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "bots" && (
          <div className="grid gap-3 md:grid-cols-2">
            {bots.map((b) => (
              <div key={b.id} className="rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 text-xs">
                <div className="text-sm font-bold">{b.name}</div>
                <div dir="ltr" className="font-mono text-indigo-600">@{b.username}</div>
                <div className="mt-1 text-[var(--zirra-muted)]">آپدیت‌ها: {b.updates_count} • وضعیت: {b.is_active ? "فعال" : "غیرفعال"}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "features" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={featureQ}
                onChange={(e) => setFeatureQ(e.target.value)}
                placeholder={`جستجو در میان ${features.length} قابلیت...`}
                className="w-full max-w-xs rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-4 py-2 text-xs outline-none focus:border-[#2AABEE]"
              />
              <span className="rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-600">
                {features.filter((x) => x.is_enabled).length} / {features.length} فعال
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setFeatureCat(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    featureCat === cat ? "bg-sky-600 text-white" : "bg-[var(--zirra-surface)] text-[var(--zirra-muted)]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-3">
              {filteredFeatures
                .filter((f) => {
                  const q = featureQ.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (f.title_fa || "").toLowerCase().includes(q) ||
                    (f.title_en || "").toLowerCase().includes(q) ||
                    (f.key || "").toLowerCase().includes(q)
                  );
                })
                .map((f) => (
                <div key={f.key} className="flex items-center justify-between rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-3 text-xs">
                  <div>
                    <div className="font-bold">{f.title_fa}</div>
                    <div dir="ltr" className="text-[10px] text-[var(--zirra-muted)]">{f.title_en}</div>
                  </div>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/v1/admin/features/${f.key}`, {
                        method: "PATCH",
                        body: JSON.stringify({ is_enabled: !f.is_enabled }),
                      });
                      setFeatures((prev) => prev.map((x) => (x.key === f.key ? { ...x, is_enabled: !x.is_enabled } : x)));
                    }}
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                      f.is_enabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {f.is_enabled ? "فعال" : "خاموش"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "settings" && (
          <div className="max-w-xl space-y-4 rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-5 shadow-sm">
            <h2 className="text-sm font-bold">پیکربندی سرویس پیامک (sms.ir RESTful API v1)</h2>
            <div>
              <label className="mb-1 block text-xs text-[var(--zirra-muted)]">X-API-KEY (ذخیره رمزنگاری‌شده AES+HMAC)</label>
              <input
                type="password"
                dir="ltr"
                value={smsKey}
                onChange={(e) => setSmsKey(e.target.value)}
                placeholder={sysSettings.sms_ir_api_key || "API Key"}
                className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-left text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-[var(--zirra-muted)]">Template ID</label>
                <input
                  dir="ltr"
                  value={smsTpl}
                  onChange={(e) => setSmsTpl(e.target.value)}
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-left text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--zirra-muted)]">Parameter Name</label>
                <input
                  dir="ltr"
                  value={smsParam}
                  onChange={(e) => setSmsParam(e.target.value)}
                  placeholder="CODE"
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-left text-xs"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--zirra-muted)]">Line Number (اختیاری)</label>
              <input
                dir="ltr"
                value={smsLine}
                onChange={(e) => setSmsLine(e.target.value)}
                placeholder="3000..."
                className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-left text-xs"
              />
            </div>

            <div className="flex flex-col gap-2 text-xs">
              <label className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface-2)] px-3 py-2.5">
                <span>حالت آزمایشی OTP (در نبود کلید)</span>
                <input
                  type="checkbox"
                  checked={sysSettings.demo_otp_mode === "true"}
                  onChange={(e) => setSysSettings({ ...sysSettings, demo_otp_mode: e.target.checked ? "true" : "false" })}
                  className="accent-neutral-900"
                />
              </label>
              <label className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface-2)] px-3 py-2.5">
                <span>نمایش تبلیغات</span>
                <input
                  type="checkbox"
                  checked={sysSettings.ads_enabled !== "false"}
                  onChange={(e) => setSysSettings({ ...sysSettings, ads_enabled: e.target.checked ? "true" : "false" })}
                  className="accent-neutral-900"
                />
              </label>
              <label className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface-2)] px-3 py-2.5">
                <span>باز بودن ثبت‌نام</span>
                <input
                  type="checkbox"
                  checked={sysSettings.registration_open !== "false"}
                  onChange={(e) => setSysSettings({ ...sysSettings, registration_open: e.target.checked ? "true" : "false" })}
                  className="accent-neutral-900"
                />
              </label>
            </div>
            <div className="flex gap-2">
              <button
                onClick={async () => {
                  await apiFetch("/api/v1/admin/settings", {
                    method: "PUT",
                    body: JSON.stringify({
                      sms_ir_api_key: smsKey || undefined,
                      sms_ir_template_id: smsTpl,
                      sms_ir_param_name: smsParam,
                      sms_ir_line_number: smsLine,
                      demo_otp_mode: sysSettings.demo_otp_mode === "true",
                      ads_enabled: sysSettings.ads_enabled !== "false",
                      registration_open: sysSettings.registration_open !== "false",
                    }),
                  });
                  setSmsKey("");
                  flash("تنظیمات با موفقیت ذخیره شد.");
                  loadAll();
                }}
                className="flex-1 rounded-2xl bg-neutral-900 py-3 text-xs font-bold text-white dark:bg-white dark:text-black"
              >
                ذخیره تنظیمات
              </button>
              <button
                onClick={async () => {
                  const res = await apiFetch<any>("/api/v1/admin/sms/status").catch(() => null);
                  setSmsDiag(res);
                }}
                className="rounded-2xl border border-[var(--zirra-border)] px-4 py-3 text-xs font-bold"
              >
                استعلام اعتبار
              </button>
            </div>
            {smsDiag && (
              <pre dir="ltr" className="overflow-auto rounded-xl bg-neutral-950 p-3 text-left font-mono text-[10px] text-emerald-300">
                {JSON.stringify(smsDiag, null, 2)}
              </pre>
            )}
          </div>
        )}

        {tab === "audit" && (
          <div className="space-y-2">
            {logs.map((l) => (
              <div key={l.id} className="flex items-center justify-between rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-4 py-2.5 text-xs">
                <div>
                  <span className="font-mono font-bold text-sky-600">{l.action}</span>
                  {l.hash_prefix && (
                    <span dir="ltr" className="mr-2 rounded bg-[var(--zirra-surface-2)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--zirra-muted)]">
                      #{l.hash_prefix}
                    </span>
                  )}
                  {l.target && <span className="mr-2 text-[var(--zirra-muted)]">{l.target}</span>}
                </div>
                <span dir="ltr" className="font-mono text-[10px] text-[var(--zirra-muted)]">{l.ip_address}</span>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
