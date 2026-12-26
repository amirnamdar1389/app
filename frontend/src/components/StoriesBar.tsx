"use client";

import React, { useState } from "react";
import { Eye, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Story, User } from "@/lib/types";
import { Avatar } from "./ZirraLogo";

const GRADIENTS = [
  "linear-gradient(135deg,#0b192c,#0284c7,#4f46e5)",
  "linear-gradient(135deg,#ec4899,#8b5cf6)",
  "linear-gradient(135deg,#059669,#0284c7)",
  "linear-gradient(135deg,#f59e0b,#ef4444)",
  "linear-gradient(135deg,#1e293b,#334155)",
];

export function StoriesBar({
  stories,
  me,
  onReload,
}: {
  stories: Story[];
  me: User;
  onReload: () => void;
}) {
  const [viewing, setViewing] = useState<Story | null>(null);
  const [creating, setCreating] = useState(false);
  const [caption, setCaption] = useState("");
  const [bg, setBg] = useState(GRADIENTS[0]);
  const [submitting, setSubmitting] = useState(false);

  async function openStory(s: Story) {
    setViewing(s);
    if (!s.viewed) {
      await apiFetch(`/api/v1/stories/${s.id}/view`, { method: "POST" }).catch(() => {});
      onReload();
    }
  }

  async function react(s: Story, emoji: string) {
    await apiFetch(`/api/v1/stories/${s.id}/react`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }).catch(() => {});
    setViewing({ ...s, my_reaction: emoji });
    onReload();
  }

  async function createStory(e: React.FormEvent) {
    e.preventDefault();
    if (!caption.trim()) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/stories", {
        method: "POST",
        body: JSON.stringify({ media_type: "text", bg_gradient: bg, caption }),
      });
      setCaption("");
      setCreating(false);
      onReload();
    } finally {
      setSubmitting(false);
    }
  }

  async function removeStory(id: number) {
    await apiFetch(`/api/v1/stories/${id}`, { method: "DELETE" }).catch(() => {});
    setViewing(null);
    onReload();
  }

  return (
    <>
      <div className="flex items-center gap-3 overflow-x-auto border-b border-[var(--zirra-border)] px-3 py-2.5">
        <button
          onClick={() => setCreating(true)}
          className="group flex shrink-0 flex-col items-center gap-1"
        >
          <div className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-sky-400 bg-sky-50/70 transition group-hover:scale-105 dark:bg-sky-900/30">
            <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={40} />
            <span className="absolute -bottom-0.5 -left-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-sky-500 text-white shadow">
              <Plus className="h-3 w-3" />
            </span>
          </div>
          <span className="max-w-[58px] truncate text-[10px] font-medium text-[var(--zirra-muted)]">
            استوری من
          </span>
        </button>

        {stories.map((s) => (
          <button
            key={s.id}
            onClick={() => openStory(s)}
            className="group flex shrink-0 flex-col items-center gap-1"
          >
            <div
              className={`rounded-full p-[2.5px] transition group-hover:scale-105 ${
                s.viewed
                  ? "bg-slate-300 dark:bg-slate-700"
                  : "bg-gradient-to-tr from-sky-500 via-emerald-400 to-indigo-500"
              }`}
            >
              <div className="rounded-full bg-[var(--zirra-surface)] p-[2px]">
                <Avatar name={s.user.full_name} url={s.user.avatar_url} color={s.user.avatar_color} size={40} />
              </div>
            </div>
            <span className="max-w-[60px] truncate text-[10px] font-medium text-[var(--zirra-text)]">
              {s.user.full_name.split(" ")[0]}
            </span>
          </button>
        ))}
      </div>

      {/* Story Viewer Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div
            className="relative flex h-[78vh] w-full max-w-sm flex-col justify-between overflow-hidden rounded-3xl p-5 text-white shadow-2xl"
            style={{ background: viewing.bg_gradient }}
          >
            <div>
              <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-white/30">
                <div className="h-full w-full rounded-full bg-white" />
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Avatar name={viewing.user.full_name} url={viewing.user.avatar_url} color={viewing.user.avatar_color} size={36} />
                  <div>
                    <div className="text-sm font-bold">{viewing.user.full_name}</div>
                    <div className="flex items-center gap-1 text-[11px] text-white/80">
                      <Eye className="h-3 w-3" /> {viewing.views_count}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  {(viewing.user_id === me.id || me.is_admin) && (
                    <button
                      onClick={() => removeStory(viewing.id)}
                      className="rounded-full bg-black/25 p-2 hover:bg-rose-600/80"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    onClick={() => setViewing(null)}
                    className="rounded-full bg-black/25 p-2 hover:bg-black/40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center px-3 text-center">
              {viewing.media_url && (
                <img src={viewing.media_url} alt="" className="mb-4 max-h-64 rounded-2xl object-contain shadow-lg" />
              )}
              <p className="text-xl font-bold leading-relaxed drop-shadow">{viewing.caption}</p>
            </div>

            <div className="flex items-center justify-center gap-2">
              {["❤️", "🔥", "😂", "👏", "🎉"].map((em) => (
                <button
                  key={em}
                  onClick={() => react(viewing, em)}
                  className={`rounded-full px-3 py-1.5 text-lg transition hover:scale-125 ${
                    viewing.my_reaction === em ? "bg-white/40 ring-2 ring-white" : "bg-black/25"
                  }`}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Story Creator Modal */}
      {creating && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={createStory}
            className="w-full max-w-sm space-y-4 rounded-3xl bg-[var(--zirra-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold">ساخت استوری جدید</h3>
              <button type="button" onClick={() => setCreating(false)} className="rounded-full p-1 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div
              className="flex h-44 items-center justify-center rounded-2xl p-4 text-center text-white"
              style={{ background: bg }}
            >
              <textarea
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="متن استوری خود را بنویسید..."
                rows={3}
                maxLength={280}
                className="w-full resize-none bg-transparent text-center text-lg font-bold text-white placeholder-white/70 outline-none"
              />
            </div>
            <div className="flex items-center justify-center gap-2">
              {GRADIENTS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setBg(g)}
                  className={`h-7 w-7 rounded-full border-2 transition ${bg === g ? "scale-110 border-sky-500" : "border-transparent"}`}
                  style={{ background: g }}
                />
              ))}
            </div>
            <button
              type="submit"
              disabled={submitting || !caption.trim()}
              className="w-full rounded-2xl bg-gradient-to-l from-sky-600 to-indigo-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? "در حال انتشار..." : "انتشار استوری (۲۴ ساعت)"}
            </button>
          </form>
        </div>
      )}
    </>
  );
}
