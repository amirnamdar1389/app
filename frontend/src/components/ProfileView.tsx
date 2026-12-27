"use client";

import React, { useRef, useState } from "react";
import {
  Camera,
  Check,
  Copy,
  Edit3,
  Eye,
  MoreVertical,
  Plus,
  QrCode,
  Settings,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Story, User } from "@/lib/types";
import { QrCard } from "./QrCard";
import { RichText } from "./RichText";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

const STORY_GRADIENTS = [
  "linear-gradient(135deg, #2AABEE 0%, #4f46e5 100%)",
  "linear-gradient(135deg, #10b981 0%, #0d9488 100%)",
  "linear-gradient(135deg, #f43f5e 0%, #f97316 100%)",
  "linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)",
  "linear-gradient(135deg, #0a0a0a 0%, #374151 100%)",
];

export function ProfileView({
  me,
  stories,
  onUserUpdated,
  onOpenSettings,
  onCreateStory,
}: {
  me: User;
  stories: Story[];
  onUserUpdated: (u: User) => void;
  onOpenSettings: () => void;
  onCreateStory: () => void;
}) {
  const [postTab, setPostTab] = useState<"posts" | "archived">("posts");
  const [showQr, setShowQr] = useState(false);
  const [showPostModal, setShowPostModal] = useState(false);
  const [postCaption, setPostCaption] = useState("");
  const [postGrad, setPostGrad] = useState(STORY_GRADIENTS[0]);
  const [posting, setPosting] = useState(false);
  const [editingBio, setEditingBio] = useState(false);
  const [firstName, setFirstName] = useState(me.first_name);
  const [lastName, setLastName] = useState(me.last_name);
  const [bio, setBio] = useState(me.bio || "");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const myStories = stories.filter((s) => s.user?.id === me.id);

  function copyVal(val: string, key: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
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
    } catch {}
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ user: User }>("/api/v1/users/me", {
        method: "PATCH",
        body: JSON.stringify({ first_name: firstName, last_name: lastName, bio }),
      });
      onUserUpdated(res.user);
      setEditingBio(false);
    } catch {}
  }

  return (
    <div className="relative flex h-full flex-col overflow-y-auto bg-[var(--zirra-bg)] pb-28 md:pb-8">
      {/* Top Floating Circular Actions */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-4 pt-3 pb-2">
        <button
          type="button"
          onClick={() => setShowQr(true)}
          className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
          title="کد QR پروفایل"
        >
          <QrCode className="h-4.5 w-4.5" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
          title="گزینه‌ها"
        >
          <MoreVertical className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Centered Hero Profile Card */}
      <div className="flex flex-col items-center px-4 pt-1">
        <div className="relative">
          <div className="rounded-full bg-gradient-to-tr from-[#2AABEE] via-sky-400 to-indigo-400 p-[3px] shadow-xl shadow-[#2AABEE]/20">
            <div className="rounded-full bg-[var(--zirra-surface)] p-[2px]">
              <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={96} />
            </div>
          </div>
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

        <div className="mt-3 flex items-center gap-1.5 text-xl font-extrabold tracking-tight">
          <span>{me.full_name}</span>
          {me.is_verified && <VerifiedBadge size={18} />}
        </div>
        <div className="mt-0.5 text-xs font-medium text-[#2AABEE]">آنلاین</div>

        {/* 3-Column Quick Action Cards (like Telegram-2026 screenshot #2!) */}
        <div className="mt-5 grid w-full max-w-sm grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="zirra-card flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3.5 text-xs font-semibold transition hover:-translate-y-0.5 active:scale-95"
          >
            <Camera className="h-5 w-5 text-[var(--zirra-text)]" />
            <span>تنظیم عکس</span>
          </button>
          <button
            type="button"
            onClick={() => setEditingBio((v) => !v)}
            className="zirra-card flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3.5 text-xs font-semibold transition hover:-translate-y-0.5 active:scale-95"
          >
            <Edit3 className="h-5 w-5 text-[var(--zirra-text)]" />
            <span>ویرایش</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="zirra-card flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3.5 text-xs font-semibold transition hover:-translate-y-0.5 active:scale-95"
          >
            <Settings className="h-5 w-5 text-[var(--zirra-text)]" />
            <span>تنظیمات</span>
          </button>
        </div>

        {/* Inline Quick Edit Card */}
        {editingBio && (
          <form onSubmit={saveProfile} className="zirra-card animate-float-in mt-3 w-full max-w-sm space-y-2.5 rounded-3xl p-4">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="نام"
                className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none focus:border-[#2AABEE]"
              />
              <input
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="نام خانوادگی"
                className="rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none focus:border-[#2AABEE]"
              />
            </div>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="بیوگرافی کوتاه..."
              className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none focus:border-[#2AABEE]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingBio(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--zirra-muted)]"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#2AABEE] px-4 py-1.5 text-xs font-bold text-white shadow"
              >
                ذخیره
              </button>
            </div>
          </form>
        )}

        {/* Grouped Info Card */}
        <div className="zirra-card mt-4 w-full max-w-sm divide-y divide-[var(--zirra-border)] overflow-hidden rounded-3xl">
          {me.phone && (
            <button
              type="button"
              onClick={() => copyVal(me.phone!, "phone")}
              className="flex w-full items-center justify-between px-4 py-3 text-right transition hover:bg-[var(--zirra-surface-2)]"
            >
              <div>
                <div dir="ltr" className="text-sm font-semibold">{me.phone}</div>
                <div className="text-[11px] text-[var(--zirra-muted)]">شماره تلفن</div>
              </div>
              {copiedKey === "phone" ? (
                <Check className="h-4 w-4 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-[var(--zirra-muted)]" />
              )}
            </button>
          )}

          <div className="px-4 py-3 text-right">
            <div className="text-[13px] font-medium">
              {me.bio ? <RichText text={me.bio} /> : <span className="text-[var(--zirra-muted)]">هنوز بیوگرافی ثبت نشده است.</span>}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--zirra-muted)]">بیوگرافی</div>
          </div>

          <button
            type="button"
            onClick={() => copyVal(`@${me.username || me.id}`, "username")}
            className="flex w-full items-center justify-between px-4 py-3 text-right transition hover:bg-[var(--zirra-surface-2)]"
          >
            <div>
              <div dir="ltr" className="text-sm font-semibold text-[#2AABEE]">
                {me.username ? `@${me.username}` : `ID: ${me.id}`}
              </div>
              <div className="text-[11px] text-[var(--zirra-muted)]">نام کاربری</div>
            </div>
            {copiedKey === "username" ? (
              <Check className="h-4 w-4 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[var(--zirra-muted)]" />
            )}
          </button>
        </div>

        {/* Posts / Archived Segmented Pill */}
        <div className="zirra-glass-pill mt-5 flex items-center rounded-full p-1">
          <button
            type="button"
            onClick={() => setPostTab("posts")}
            className={`rounded-full px-5 py-1.5 text-xs font-bold transition-all ${
              postTab === "posts"
                ? "bg-[var(--zirra-accent-soft)] text-[#2AABEE]"
                : "text-[var(--zirra-muted)]"
            }`}
          >
            پست‌ها
          </button>
          <button
            type="button"
            onClick={() => setPostTab("archived")}
            className={`rounded-full px-5 py-1.5 text-xs font-bold transition-all ${
              postTab === "archived"
                ? "bg-[var(--zirra-accent-soft)] text-[#2AABEE]"
                : "text-[var(--zirra-muted)]"
            }`}
          >
            بایگانی‌شده
          </button>
        </div>

        {/* Stories / Posts Grid */}
        <div className="mt-4 grid w-full max-w-sm grid-cols-3 gap-2">
          {postTab === "posts" && myStories.length > 0 ? (
            myStories.map((st) => (
              <div
                key={st.id}
                className="relative aspect-[3/4] overflow-hidden rounded-2xl shadow-sm"
                style={{ background: st.bg_gradient || "linear-gradient(135deg,#0284c7,#4f46e5)" }}
              >
                {st.media_url && (
                  <img src={st.media_url} alt="" className="h-full w-full object-cover" />
                )}
                {st.caption && !st.media_url && (
                  <div className="flex h-full items-center justify-center p-2 text-center text-[10px] font-bold text-white">
                    {st.caption}
                  </div>
                )}
                <div className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-0.5 rounded-full bg-black/50 px-1.5 py-0.5 text-[9.5px] font-bold text-white backdrop-blur-sm">
                  <Eye className="h-2.5 w-2.5" /> {st.views_count || 1}
                </div>
              </div>
            ))
          ) : (
            <div className="zirra-card col-span-3 rounded-3xl py-8 text-center text-xs text-[var(--zirra-muted)]">
              {postTab === "posts" ? "هنوز پستی منتشر نکرده‌اید." : "پست بایگانی‌شده‌ای وجود ندارد."}
            </div>
          )}
        </div>

        {/* Floating Pill Add Post CTA */}
        <button
          type="button"
          onClick={() => setShowPostModal(true)}
          className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#2AABEE] px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-[#2AABEE]/30 transition hover:bg-[#229ED9] active:scale-95"
        >
          <Plus className="h-4 w-4" />
          افزودن پست
        </button>
      </div>

      {/* Inline Post / Story Composer Modal */}
      {showPostModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setShowPostModal(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!postCaption.trim()) return;
              setPosting(true);
              try {
                await apiFetch("/api/v1/stories", {
                  method: "POST",
                  body: JSON.stringify({
                    media_type: "text",
                    bg_gradient: postGrad,
                    caption: postCaption.trim(),
                  }),
                });
                setPostCaption("");
                setShowPostModal(false);
                onCreateStory();
              } catch {}
              setPosting(false);
            }}
            className="zirra-card animate-float-in w-full max-w-xs space-y-3 rounded-3xl p-5"
          >
            <div className="text-center text-sm font-extrabold">پست / استوری جدید</div>
            <div
              className="flex h-44 items-center justify-center rounded-2xl p-4 text-center text-sm font-bold text-white shadow-inner"
              style={{ background: postGrad }}
            >
              {postCaption.trim() || "پیش‌نمایش متن شما..."}
            </div>
            <div className="flex justify-center gap-2">
              {STORY_GRADIENTS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setPostGrad(g)}
                  className={`h-7 w-7 rounded-full border-2 transition ${postGrad === g ? "scale-110 border-[#2AABEE]" : "border-transparent"}`}
                  style={{ background: g }}
                />
              ))}
            </div>
            <textarea
              rows={2}
              value={postCaption}
              onChange={(e) => setPostCaption(e.target.value)}
              placeholder="متن پست یا استوری..."
              className="w-full rounded-xl border border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-3 py-2 text-xs outline-none focus:border-[#2AABEE]"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPostModal(false)}
                className="rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--zirra-muted)]"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={posting || !postCaption.trim()}
                className="rounded-xl bg-[#2AABEE] px-4 py-1.5 text-xs font-bold text-white disabled:opacity-45"
              >
                {posting ? "در حال انتشار..." : "انتشار"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Modal */}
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
