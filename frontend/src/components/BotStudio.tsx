"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, Bot, Check, Copy, Plus, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { BotInfo } from "@/lib/types";

export function BotStudio({ onOpenBotChat }: { onOpenBotChat?: () => void }) {
  const [bots, setBots] = useState<BotInfo[]>([]);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [desc, setDesc] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);

  async function load() {
    const res = await apiFetch<{ bots: BotInfo[] }>("/api/v1/bots").catch(() => ({ bots: [] }));
    setBots(res.bots || []);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setCreating(true);
    try {
      await apiFetch("/api/v1/bots", {
        method: "POST",
        body: JSON.stringify({ name, username, description: desc }),
      });
      setName("");
      setUsername("");
      setDesc("");
      await load();
      onOpenBotChat?.();
    } catch (error: any) {
      setErr(error.message);
    } finally {
      setCreating(false);
    }
  }

  async function revoke(id: number) {
    await apiFetch(`/api/v1/bots/${id}/revoke-token`, { method: "POST" });
    load();
  }

  async function remove(id: number) {
    await apiFetch(`/api/v1/bots/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4">
      <div className="flex items-center justify-between rounded-2xl bg-gradient-to-l from-indigo-600 to-sky-600 p-4 text-white shadow">
        <div>
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <Bot className="h-5 w-5" /> ربات‌ساز زیرا چت
          </div>
          <p className="mt-0.5 text-[11px] text-white/85">ساخت ربات + دریافت توکن + API سازگار</p>
        </div>
        <Link
          href="/bots/docs"
          className="inline-flex items-center gap-1 rounded-xl bg-white/20 px-3 py-1.5 text-[11px] font-bold backdrop-blur hover:bg-white/30"
        >
          <BookOpen className="h-3.5 w-3.5" /> مستندات API
        </Link>
      </div>

      <form onSubmit={handleCreate} className="space-y-2.5 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-bold">
          <Plus className="h-4 w-4 text-sky-600" /> ایجاد ربات جدید
        </div>
        {err && <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">{err}</div>}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="نام ربات (مثلاً: ربات فروشگاهی من)"
          required
          className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none focus:border-sky-500"
        />
        <input
          dir="ltr"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="MyShopBot (باید به Bot ختم شود)"
          required
          className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-left text-xs outline-none focus:border-sky-500"
        />
        <input
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="توضیحات کوتاه..."
          className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-2 text-xs outline-none focus:border-sky-500"
        />
        <button
          type="submit"
          disabled={creating}
          className="w-full rounded-xl bg-indigo-600 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {creating ? "در حال ساخت..." : "ساخت ربات و دریافت توکن"}
        </button>
      </form>

      <div className="space-y-2.5">
        {bots.length === 0 ? (
          <p className="py-4 text-center text-xs text-[var(--zirra-muted)]">هنوز رباتی نساخته‌اید.</p>
        ) : (
          bots.map((b) => (
            <div key={b.id} className="space-y-2 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-3.5 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-sm font-bold">{b.name}</div>
                  <div dir="ltr" className="text-[11px] font-mono text-indigo-600">@{b.username}</div>
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => revoke(b.id)} className="rounded-lg p-1.5 text-amber-600 hover:bg-amber-50" title="تولید مجدد توکن">
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => remove(b.id)} className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50" title="حذف ربات">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(b.token).catch(() => {});
                  setCopiedId(b.id);
                  setTimeout(() => setCopiedId(null), 1500);
                }}
                className="flex w-full items-center justify-between rounded-xl bg-[var(--zirra-surface-2)] px-3 py-2 text-[10px]"
              >
                <span dir="ltr" className="truncate font-mono text-[var(--zirra-muted)]">{b.token}</span>
                {copiedId === b.id ? <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" /> : <Copy className="h-3.5 w-3.5 shrink-0 text-sky-600" />}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
