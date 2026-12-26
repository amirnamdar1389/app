"use client";

import React, { useState } from "react";
import { Lock, Megaphone, Plus, Trash2, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Chat } from "@/lib/types";

export function CreateChatModal({
  initialType = "group",
  onClose,
  onCreated,
}: {
  initialType?: "group" | "channel";
  onClose: () => void;
  onCreated: (chat: Chat) => void;
}) {
  const [type, setType] = useState<"group" | "channel">(initialType);
  const [title, setTitle] = useState("");
  const [username, setUsername] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ chat: Chat }>("/api/v1/chats", {
        method: "POST",
        body: JSON.stringify({ type, title, username: username || undefined, description, is_public: isPublic }),
      });
      onCreated(res.chat);
      onClose();
    } catch (error: any) {
      setErr(error.message || "خطا در ایجاد گفتگو");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-3xl bg-[var(--zirra-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">ایجاد {type === "group" ? "گروه جدید" : "کانال جدید"}</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[var(--zirra-surface-2)] p-1">
          <button
            type="button"
            onClick={() => setType("group")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold transition ${
              type === "group" ? "bg-[var(--zirra-surface)] text-sky-600 shadow" : "text-[var(--zirra-muted)]"
            }`}
          >
            <Users className="h-4 w-4" /> گروه
          </button>
          <button
            type="button"
            onClick={() => setType("channel")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-semibold transition ${
              type === "channel" ? "bg-[var(--zirra-surface)] text-sky-600 shadow" : "text-[var(--zirra-muted)]"
            }`}
          >
            <Megaphone className="h-4 w-4" /> کانال
          </button>
        </div>

        {err && <div className="rounded-xl bg-rose-50 p-2.5 text-xs text-rose-700">{err}</div>}

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={type === "group" ? "نام گروه" : "نام کانال"}
          required
          className="w-full rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2.5 text-sm outline-none focus:border-sky-500"
        />
        <input
          type="text"
          dir="ltr"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="@public_username (اختیاری)"
          className="w-full rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2.5 text-left text-sm outline-none focus:border-sky-500"
        />
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="توضیحات..."
          rows={2}
          className="w-full rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2.5 text-sm outline-none focus:border-sky-500"
        />

        <label className="flex items-center justify-between rounded-2xl bg-[var(--zirra-surface-2)] px-4 py-2.5 text-sm">
          <span className="inline-flex items-center gap-2">
            <Lock className="h-4 w-4 text-sky-600" />
            {isPublic ? "عمومی (قابل جستجو)" : "خصوصی (فقط با لینک دعوت)"}
          </span>
          <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="h-4 w-4 accent-sky-600" />
        </label>

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 py-3 text-sm font-semibold text-white shadow-lg disabled:opacity-60"
        >
          {loading ? "در حال ساخت..." : "ایجاد"}
        </button>
      </form>
    </div>
  );
}

export function CreatePollModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (question: string, options: string[], isAnonymous: boolean, isMultiple: boolean) => void;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [isMultiple, setIsMultiple] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleaned.length < 2) return;
    onSubmit(question.trim(), cleaned, isAnonymous, isMultiple);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <form onSubmit={submit} className="w-full max-w-md space-y-3 rounded-3xl bg-[var(--zirra-surface)] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">ساخت نظرسنجی</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="سؤال نظرسنجی را بنویسید..."
          required
          className="w-full rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2.5 text-sm outline-none focus:border-sky-500"
        />

        <div className="space-y-2">
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                value={opt}
                onChange={(e) => {
                  const copy = [...options];
                  copy[idx] = e.target.value;
                  setOptions(copy);
                }}
                placeholder={`گزینه ${idx + 1}`}
                required={idx < 2}
                className="flex-1 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2 text-sm outline-none focus:border-sky-500"
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                  className="rounded-xl p-2 text-rose-500 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
          {options.length < 8 && (
            <button
              type="button"
              onClick={() => setOptions([...options, ""])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline"
            >
              <Plus className="h-4 w-4" /> افزودن گزینه
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-2xl bg-[var(--zirra-surface-2)] p-3 text-xs">
          <label className="flex items-center justify-between">
            <span>نظرسنجی ناشناس</span>
            <input type="checkbox" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} className="accent-sky-600" />
          </label>
          <label className="flex items-center justify-between">
            <span>امکان انتخاب چند گزینه</span>
            <input type="checkbox" checked={isMultiple} onChange={(e) => setIsMultiple(e.target.checked)} className="accent-sky-600" />
          </label>
        </div>

        <button
          type="submit"
          className="w-full rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 py-3 text-sm font-semibold text-white"
        >
          ارسال نظرسنجی
        </button>
      </form>
    </div>
  );
}
