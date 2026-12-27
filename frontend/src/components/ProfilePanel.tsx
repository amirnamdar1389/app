"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Ban,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Flag,
  Hash,
  Link2,
  Phone,
  QrCode,
  Shield,
  Video,
  X,
} from "lucide-react";
import { apiFetch, formatBytes } from "@/lib/api";
import { Chat, Message, User } from "@/lib/types";
import { QrCard } from "./QrCard";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

export function ProfilePanel({
  chat,
  user: explicitUser,
  onBack,
  onStartCall,
  isStandalonePage = false,
}: {
  chat?: Chat | null;
  user?: User | null;
  onBack: () => void;
  onStartCall?: (type: "voice" | "video") => void;
  isStandalonePage?: boolean;
}) {
  const [members, setMembers] = useState<User[]>([]);
  const [media, setMedia] = useState<Message[]>([]);
  const [tab, setTab] = useState<"members" | "media" | "files">("media");
  const [copied, setCopied] = useState<string | null>(null);
  const [reportSent, setReportSent] = useState(false);
  const [showQr, setShowQr] = useState(false);

  const profileUser = explicitUser || chat?.peer || null;
  const title = explicitUser?.full_name || chat?.title || "پروفایل";
  const username = explicitUser?.username || chat?.username;
  const bio = explicitUser?.bio || chat?.description || "بدون توضیحات";
  const avatarUrl = explicitUser?.avatar_url || chat?.avatar_url;
  const avatarColor = explicitUser?.avatar_color || chat?.avatar_color || "#0284c7";
  const isVerified = explicitUser?.is_verified || chat?.is_verified || false;
  const numericId = explicitUser ? explicitUser.numeric_id : chat?.peer_id ? String(chat.peer_id) : chat ? String(chat.id) : "";

  useEffect(() => {
    if (!chat) return;
    apiFetch<{ members: User[]; shared_media: Message[] }>(`/api/v1/chats/${chat.id}`)
      .then((res) => {
        setMembers(res.members || []);
        setMedia(res.shared_media || []);
        if (chat.type === "group") setTab("members");
      })
      .catch(() => {});
  }, [chat?.id]);

  function copyValue(val: string, key: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 1600);
  }

  async function reportTarget() {
    const targetType = profileUser ? "user" : "chat";
    const targetId = profileUser ? profileUser.id : chat?.id;
    if (!targetId) return;
    await apiFetch("/api/v1/users/report", {
      method: "POST",
      body: JSON.stringify({ target_type: targetType, target_id: targetId, reason: "گزارش از صفحه پروفایل" }),
    }).catch(() => {});
    setReportSent(true);
  }

  const images = media.filter((m) => m.type === "image");
  const files = media.filter((m) => m.type === "file" || m.type === "voice");

  return (
    <div
      className={`flex h-full flex-col bg-[var(--zirra-surface)] ${
        isStandalonePage ? "mx-auto min-h-screen max-w-2xl border-x border-[var(--zirra-border)] shadow-xl" : "w-full border-r border-[var(--zirra-border)] lg:w-80 xl:w-96"
      }`}
    >
      {/* Top Bar with Explicit Back Button */}
      <div className="zirra-glass sticky top-0 z-10 flex items-center justify-between border-b border-[var(--zirra-border)] px-4 py-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-[var(--zirra-text)] transition hover:bg-[var(--zirra-surface-2)]"
        >
          <ArrowRight className="h-5 w-5" />
          <span>بازگشت</span>
        </button>
        <span className="text-sm font-bold text-[var(--zirra-muted)]">
          {chat?.type === "group" ? "اطلاعات گروه" : chat?.type === "channel" ? "اطلاعات کانال" : "پروفایل کاربر"}
        </span>
        {!isStandalonePage && profileUser && (
          <Link
            href={`/profile/${profileUser.id}`}
            className="rounded-xl p-1.5 text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-900/30"
            title="باز کردن صفحه کامل پروفایل"
          >
            <ExternalLink className="h-4 w-4" />
          </Link>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {/* Hero */}
        <div className="flex flex-col items-center text-center">
          <Avatar
            name={title}
            url={avatarUrl}
            color={avatarColor}
            size={96}
            online={Boolean(profileUser?.is_online || chat?.peer_online)}
            secret={chat?.type === "secret"}
            isBot={Boolean(profileUser?.is_bot || chat?.type === "bot")}
          />
          <h2 className="mt-3 flex items-center gap-1.5 text-xl font-bold">
            <span>{title}</span>
            {isVerified && <VerifiedBadge size={18} />}
          </h2>
          <p className="mt-1 text-xs text-[var(--zirra-muted)]">
            {chat?.type === "group" || chat?.type === "channel"
              ? `${(chat.members_count || 1).toLocaleString("fa-IR")} عضو`
              : profileUser?.is_online || chat?.peer_online
              ? "آنلاین"
              : "آخرین بازدید به تازگی"}
          </p>

          {onStartCall && chat && chat.type !== "channel" && chat.type !== "saved" && (
            <div className="mt-4 flex items-center gap-2">
              <button
                onClick={() => onStartCall("voice")}
                className="flex items-center gap-1.5 rounded-2xl bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100"
              >
                <Phone className="h-4 w-4" /> صوتی
              </button>
              <button
                onClick={() => onStartCall("video")}
                className="flex items-center gap-1.5 rounded-2xl bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <Video className="h-4 w-4" /> تصویری
              </button>
              <button
                onClick={() => setShowQr(true)}
                className="flex items-center gap-1 rounded-2xl bg-[var(--zirra-surface-2)] px-3 py-2 text-xs font-semibold"
                title="QR Code"
              >
                <QrCode className="h-4 w-4" />
              </button>
            </div>
          )}
          {showQr && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
              <div className="flex flex-col items-center gap-3 rounded-3xl bg-white p-6 text-black shadow-2xl">
                <div className="flex w-full items-center justify-between">
                  <span className="text-sm font-bold">{title}</span>
                  <button onClick={() => setShowQr(false)}><X className="h-5 w-5" /></button>
                </div>
                <QrCard value={`zirra://${username || numericId}`} size={180} />
                <span dir="ltr" className="font-mono text-xs text-neutral-500">@{username || numericId}</span>
              </div>
            </div>
          )}
        </div>

        {/* Details Card */}
        <div className="mt-6 space-y-2.5 rounded-2xl bg-[var(--zirra-surface-2)] p-4 text-sm">
          <div>
            <div className="text-[11px] text-[var(--zirra-muted)]">درباره / بیو</div>
            <div className="mt-0.5 leading-relaxed">{bio}</div>
          </div>

          {numericId && (
            <button
              onClick={() => copyValue(numericId, "id")}
              className="flex w-full items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs transition hover:bg-sky-50/50"
            >
              <span className="inline-flex items-center gap-1.5 text-[var(--zirra-muted)]">
                <Hash className="h-3.5 w-3.5" /> آیدی عددی:
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono font-bold text-sky-600">
                {numericId}
                {copied === "id" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </span>
            </button>
          )}

          {username && (
            <button
              onClick={() => copyValue(`@${username}`, "uname")}
              className="flex w-full items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs transition hover:bg-sky-50/50"
            >
              <span className="text-[var(--zirra-muted)]">نام کاربری:</span>
              <span dir="ltr" className="inline-flex items-center gap-1.5 font-mono font-bold text-sky-600">
                @{username}
                {copied === "uname" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </span>
            </button>
          )}

          {profileUser?.phone && (
            <div className="flex items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs">
              <span className="text-[var(--zirra-muted)]">شماره موبایل:</span>
              <span dir="ltr" className="font-mono font-semibold">{profileUser.phone}</span>
            </div>
          )}

          {chat?.invite_link && (
            <button
              onClick={() => copyValue(chat.invite_link!, "inv")}
              className="flex w-full items-center justify-between rounded-xl bg-[var(--zirra-surface)] px-3 py-2 text-xs"
            >
              <span className="inline-flex items-center gap-1 text-[var(--zirra-muted)]">
                <Link2 className="h-3.5 w-3.5" /> لینک دعوت
              </span>
              <span dir="ltr" className="inline-flex items-center gap-1 truncate font-mono text-sky-600">
                {copied === "inv" ? "کپی شد!" : chat.invite_link.replace("https://", "")}
              </span>
            </button>
          )}

          {chat?.type === "secret" && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
              <Shield className="h-4 w-4 shrink-0" />
              رمزنگاری پاکتی ZirraShield v1 فعال است.
            </div>
          )}
        </div>

        {/* Media / Files / Members Tabs */}
        {chat && (
          <div className="mt-5">
            <div className="flex gap-1 rounded-2xl bg-[var(--zirra-surface-2)] p-1 text-xs font-semibold">
              {chat.type === "group" && (
                <button
                  onClick={() => setTab("members")}
                  className={`flex-1 rounded-xl py-2 transition ${tab === "members" ? "bg-[var(--zirra-surface)] text-sky-600 shadow" : "text-[var(--zirra-muted)]"}`}
                >
                  اعضا ({members.length})
                </button>
              )}
              <button
                onClick={() => setTab("media")}
                className={`flex-1 rounded-xl py-2 transition ${tab === "media" ? "bg-[var(--zirra-surface)] text-sky-600 shadow" : "text-[var(--zirra-muted)]"}`}
              >
                رسانه ({images.length})
              </button>
              <button
                onClick={() => setTab("files")}
                className={`flex-1 rounded-xl py-2 transition ${tab === "files" ? "bg-[var(--zirra-surface)] text-sky-600 shadow" : "text-[var(--zirra-muted)]"}`}
              >
                فایل‌ها ({files.length})
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {tab === "members" &&
                members.map((m) => (
                  <Link
                    key={m.id}
                    href={`/profile/${m.id}`}
                    className="flex items-center justify-between rounded-2xl p-2 transition hover:bg-[var(--zirra-surface-2)]"
                  >
                    <div className="flex items-center gap-2.5">
                      <Avatar name={m.full_name} url={m.avatar_url} color={m.avatar_color} size={36} online={m.is_online} />
                      <div>
                        <div className="flex items-center gap-1 text-xs font-bold">
                          {m.full_name}
                          {m.is_verified && <VerifiedBadge size={12} />}
                        </div>
                        <div className="text-[10px] text-[var(--zirra-muted)]">@{m.username || m.numeric_id}</div>
                      </div>
                    </div>
                    {m.member_role === "owner" && (
                      <span className="rounded-lg bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-700">مالک</span>
                    )}
                  </Link>
                ))}

              {tab === "media" && (
                images.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--zirra-muted)]">هنوز عکسی ارسال نشده است.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {images.map((im) => (
                      <a key={im.id} href={im.media_url || "#"} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-[var(--zirra-border)]">
                        <img src={im.media_url || ""} alt="" className="h-20 w-full object-cover" />
                      </a>
                    ))}
                  </div>
                )
              )}

              {tab === "files" && (
                files.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--zirra-muted)]">هنوز فایلی ارسال نشده است.</p>
                ) : (
                  files.map((f) => (
                    <a
                      key={f.id}
                      href={f.media_url || "#"}
                      download={f.media_name || true}
                      className="flex items-center gap-2.5 rounded-2xl bg-[var(--zirra-surface-2)] p-2.5 text-xs hover:bg-sky-50/60"
                    >
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-500 text-white">
                        <FileText className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{f.media_name || "فایل"}</div>
                        <div className="text-[10px] text-[var(--zirra-muted)]">{formatBytes(f.media_size)}</div>
                      </div>
                    </a>
                  ))
                )
              )}
            </div>
          </div>
        )}

        {/* Safety actions */}
        <div className="mt-6 flex items-center gap-2 border-t border-[var(--zirra-border)] pt-4">
          <button
            onClick={reportTarget}
            disabled={reportSent}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-rose-50 py-2.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 disabled:opacity-60"
          >
            <Flag className="h-3.5 w-3.5" />
            {reportSent ? "گزارش ثبت شد" : "گزارش تخلف"}
          </button>
          {profileUser && (
            <button
              onClick={async () => {
                await apiFetch(`/api/v1/users/contacts/${profileUser.id}/block`, { method: "POST" }).catch(() => {});
              }}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[var(--zirra-surface-2)] py-2.5 text-xs font-semibold text-[var(--zirra-muted)] transition hover:bg-slate-200"
            >
              <Ban className="h-3.5 w-3.5" />
              مسدودسازی
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
