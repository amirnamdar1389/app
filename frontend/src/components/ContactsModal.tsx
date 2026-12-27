"use client";

import React, { useEffect, useState } from "react";
import { Ban, Check, MessageCircle, Search, Trash2, UserPlus, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { User } from "@/lib/types";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

interface ContactItem extends User {
  alias?: string | null;
  is_blocked?: boolean;
}

export function ContactsModal({
  open,
  onClose,
  onOpenChatWithUser,
}: {
  open: boolean;
  onClose: () => void;
  onOpenChatWithUser: (userId: number) => void;
}) {
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [suggestions, setSuggestions] = useState<User[]>([]);
  const [tab, setTab] = useState<"list" | "add">("list");
  const [q, setQ] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [alias, setAlias] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadData = async () => {
    try {
      const [cRes, sRes] = await Promise.all([
        apiFetch("/api/v1/users/contacts"),
        apiFetch("/api/v1/users/suggestions"),
      ]);
      setContacts(cRes.contacts || []);
      setSuggestions(sRes.users || []);
    } catch {}
  };

  useEffect(() => {
    if (open) {
      setFeedback(null);
      loadData();
    }
  }, [open]);

  if (!open) return null;

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = identifier.trim();
    if (!raw) return;
    setSaving(true);
    setFeedback(null);
    const body: Record<string, any> = { alias: alias.trim() || undefined };
    if (/^\d{1,7}$/.test(raw)) {
      body.user_id = Number(raw);
    } else if (/^(\+?98|09)\d{8,10}$/.test(raw.replace(/[\s-]/g, ""))) {
      body.phone = raw.replace(/[\s-]/g, "");
    } else {
      body.username = raw.replace(/^@/, "");
    }
    try {
      const res = await apiFetch("/api/v1/users/contacts", {
        method: "POST",
        body: JSON.stringify(body),
      });
      setIdentifier("");
      setAlias("");
      setFeedback({ type: "ok", text: `مخاطب «${res.contact?.full_name || ""}» با موفقیت ذخیره شد.` });
      await loadData();
      setTab("list");
    } catch (err: any) {
      setFeedback({ type: "err", text: err?.message || "مخاطب با این مشخصات پیدا نشد." });
    }
    setSaving(false);
  };

  const handleQuickAdd = async (u: User) => {
    try {
      await apiFetch("/api/v1/users/contacts", {
        method: "POST",
        body: JSON.stringify({ user_id: u.id }),
      });
      setFeedback({ type: "ok", text: `«${u.full_name}» به مخاطبین اضافه شد.` });
      await loadData();
    } catch {}
  };

  const handleRemove = async (id: number) => {
    try {
      await apiFetch(`/api/v1/users/contacts/${id}`, { method: "DELETE" });
      setContacts((prev) => prev.filter((c) => c.id !== id));
    } catch {}
  };

  const handleToggleBlock = async (id: number) => {
    try {
      const res = await apiFetch(`/api/v1/users/contacts/${id}/block`, { method: "POST" });
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, is_blocked: res.is_blocked } : c)));
    } catch {}
  };

  const filtered = contacts.filter((c) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      (c.full_name || "").toLowerCase().includes(term) ||
      (c.alias || "").toLowerCase().includes(term) ||
      (c.username || "").toLowerCase().includes(term) ||
      String(c.id).includes(term)
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="zirra-card animate-float-in flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--zirra-border)] px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <UserPlus className="h-4 w-4 text-[#2AABEE]" />
            مخاطبین و ساخت مخاطب
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1.5 border-b border-[var(--zirra-border)] px-4 py-2">
          <button
            type="button"
            onClick={() => setTab("list")}
            className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
              tab === "list" ? "bg-[#2AABEE] text-white" : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
            }`}
          >
            لیست مخاطبین ({contacts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`flex-1 rounded-xl py-2 text-xs font-bold transition ${
              tab === "add" ? "bg-[#2AABEE] text-white" : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
            }`}
          >
            + ساخت مخاطب جدید
          </button>
        </div>

        {feedback && (
          <div
            className={`mx-4 mt-3 rounded-xl px-3 py-2 text-xs font-semibold ${
              feedback.type === "ok"
                ? "bg-emerald-500/12 text-emerald-600"
                : "bg-rose-500/12 text-rose-600"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {tab === "add" ? (
            <form onSubmit={handleAddContact} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--zirra-muted)]">
                  شماره موبایل، نام کاربری (@username) یا شناسه عددی
                </label>
                <input
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="مثلاً: 09123456789 یا @ali یا 2"
                  dir="ltr"
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3.5 py-2.5 text-sm outline-none focus:border-[#2AABEE]"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--zirra-muted)]">
                  نام نمایشی دلخواه (اختیاری)
                </label>
                <input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="مثلاً: همکار دفتر"
                  className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3.5 py-2.5 text-sm outline-none focus:border-[#2AABEE]"
                />
              </div>
              <button
                type="submit"
                disabled={saving || !identifier.trim()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2AABEE] py-2.5 text-xs font-bold text-white transition hover:bg-[#229ED9] disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {saving ? "در حال ذخیره..." : "ذخیره مخاطب"}
              </button>

              {suggestions.length > 0 && (
                <div className="pt-3">
                  <div className="mb-2 text-[11px] font-bold text-[var(--zirra-muted)]">مخاطبین پیشنهادی</div>
                  <div className="space-y-1.5">
                    {suggestions.slice(0, 6).map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center gap-2.5 rounded-2xl bg-[var(--zirra-surface-2)] px-3 py-2"
                      >
                        <Avatar name={u.full_name} url={u.avatar_url} color={u.avatar_color} size={34} online={u.is_online} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1 truncate text-xs font-bold">
                            {u.full_name}
                            {u.is_verified && <VerifiedBadge size={12} />}
                          </div>
                          <div dir="ltr" className="text-[10px] text-[var(--zirra-muted)]">
                            {u.username ? `@${u.username}` : `ID: ${u.id}`}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleQuickAdd(u)}
                          className="rounded-lg bg-[#2AABEE]/15 px-2.5 py-1 text-[10px] font-bold text-[#2AABEE] hover:bg-[#2AABEE]/25"
                        >
                          افزودن
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2 rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2">
                <Search className="h-3.5 w-3.5 text-[var(--zirra-muted)]" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="جستجو در مخاطبین..."
                  className="w-full bg-transparent text-xs outline-none"
                />
              </div>

              {filtered.length === 0 ? (
                <div className="py-8 text-center text-xs text-[var(--zirra-muted)]">
                  هنوز مخاطبی ثبت نشده است.
                  <button
                    type="button"
                    onClick={() => setTab("add")}
                    className="mx-auto mt-3 block rounded-full bg-[#2AABEE] px-4 py-1.5 text-xs font-bold text-white"
                  >
                    + ساخت اولین مخاطب
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filtered.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center gap-2.5 rounded-2xl bg-[var(--zirra-surface-2)] px-3 py-2"
                    >
                      <Avatar name={c.alias || c.full_name} url={c.avatar_url} color={c.avatar_color} size={38} online={c.is_online} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 truncate text-xs font-bold">
                          {c.alias || c.full_name}
                          {c.is_verified && <VerifiedBadge size={12} />}
                          {c.is_blocked && <span className="rounded bg-rose-500/15 px-1 text-[9px] text-rose-500">مسدود</span>}
                        </div>
                        <div dir="ltr" className="truncate text-[10px] text-[var(--zirra-muted)]">
                          {c.username ? `@${c.username}` : `ID: ${c.id}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChatWithUser(c.id);
                          onClose();
                        }}
                        title="شروع چت"
                        className="rounded-lg bg-[#2AABEE]/15 p-1.5 text-[#2AABEE] hover:bg-[#2AABEE]/25"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(c.id)}
                        title={c.is_blocked ? "رفع مسدودیت" : "مسدودسازی"}
                        className="rounded-lg bg-amber-500/15 p-1.5 text-amber-600"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemove(c.id)}
                        title="حذف مخاطب"
                        className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
