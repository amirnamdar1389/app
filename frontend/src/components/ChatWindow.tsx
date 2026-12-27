"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bell,
  BellOff,
  Bookmark,
  Check,
  CheckCheck,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Forward,
  Lock,
  Mic,
  Paperclip,
  Pause,
  Phone,
  Pin,
  Play,
  Reply,
  Search,
  Send,
  Smile,
  Square,
  Timer,
  Trash2,
  Video,
  Volume2,
  X,
} from "lucide-react";
import { apiFetch, formatBytes, formatTimeFa } from "@/lib/api";
import { Chat, Message, User } from "@/lib/types";
import { STICKER_IDS, StickerArt } from "./StickerArt";
import { RichText } from "./RichText";
import { Avatar, VerifiedBadge } from "./ZirraLogo";
import { CreatePollModal } from "./CreateModal";

const QUICK_EMOJIS = ["❤️", "🔥", "👍", "😂", "🎉", "👏", "😍", "🙏", "⚡", "✨", "🚀", "🌊"];

export function ChatWindow({
  chat,
  me,
  messages,
  onBackMobile,
  onOpenProfile,
  onMessageSent,
  onMessageUpdated,
  onMessageDeleted,
  onStartCall,
  onRefreshChat,
}: {
  chat: Chat;
  me: User;
  messages: Message[];
  onBackMobile: () => void;
  onOpenProfile: () => void;
  onMessageSent: (msg: Message) => void;
  onMessageUpdated: (msg: Message) => void;
  onMessageDeleted: (msgId: number) => void;
  onStartCall: (type: "voice" | "video" | "group") => void;
  onRefreshChat: () => void;
}) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<"emoji" | "stickers">("stickers");
  const [showPollModal, setShowPollModal] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<number | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<number>(1);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [selectedMsg, setSelectedMsg] = useState<Message | null>(null);
  const [uploading, setUploading] = useState(false);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [autoDeleteMenu, setAutoDeleteMenu] = useState(false);
  const [autoDeleteSec, setAutoDeleteSec] = useState(chat.auto_delete_sec || 0);
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [allChats, setAllChats] = useState<Chat[]>([]);

  useEffect(() => {
    setAutoDeleteSec(chat.auto_delete_sec || 0);
    try {
      const savedDraft = localStorage.getItem(`zirra_draft_${chat.id}`) || "";
      setText(savedDraft);
    } catch {}
  }, [chat.id, chat.auto_delete_sec]);

  useEffect(() => {
    try {
      if (text.trim()) {
        localStorage.setItem(`zirra_draft_${chat.id}`, text);
      } else {
        localStorage.removeItem(`zirra_draft_${chat.id}`);
      }
    } catch {}
  }, [text, chat.id]);

  async function updateAutoDelete(sec: number) {
    setAutoDeleteMenu(false);
    setAutoDeleteSec(sec);
    await apiFetch(`/api/v1/chats/${chat.id}/auto-delete`, {
      method: "PATCH",
      body: JSON.stringify({ seconds: sec }),
    }).catch(() => {});
  }

  async function openForwardModal(msg: Message) {
    setForwardMsg(msg);
    const res = await apiFetch<{ chats: Chat[] }>("/api/v1/chats").catch(() => ({ chats: [] }));
    setAllChats(res.chats || []);
  }

  async function saveToCloud(msg: Message) {
    const res = await apiFetch<{ chats: Chat[] }>("/api/v1/chats").catch(() => ({ chats: [] }));
    const saved = (res.chats || []).find((c) => c.type === "saved");
    if (saved) {
      await apiFetch(`/api/v1/messages/${msg.id}/forward`, {
        method: "POST",
        body: JSON.stringify({ target_chat_id: saved.id }),
      }).catch(() => {});
    }
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, chat.id]);

  async function handleSend(e?: React.FormEvent) {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    if (editing) {
      const res = await apiFetch<{ message: Message }>(`/api/v1/messages/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({ text: trimmed }),
      });
      onMessageUpdated(res.message);
      setEditing(null);
      setText("");
      return;
    }

    setText("");
    const repId = replyTo?.id;
    setReplyTo(null);
    const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
      method: "POST",
      body: JSON.stringify({
        chat_id: chat.id,
        type: "text",
        text: trimmed,
        reply_to_id: repId,
      }),
    });
    onMessageSent(res.message);
  }

  async function sendSticker(stickerId: string) {
    setShowPicker(false);
    const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
      method: "POST",
      body: JSON.stringify({ chat_id: chat.id, type: "sticker", sticker_id: stickerId, text: "استیکر" }),
    });
    onMessageSent(res.message);
  }

  async function sendPoll(question: string, options: string[], isAnonymous: boolean, isMultiple: boolean) {
    const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
      method: "POST",
      body: JSON.stringify({
        chat_id: chat.id,
        type: "poll",
        poll_question: question,
        poll_options: options,
        poll_anonymous: isAnonymous,
        poll_multiple: isMultiple,
      }),
    });
    onMessageSent(res.message);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const up = await apiFetch<any>("/api/v1/messages/upload", { method: "POST", body: fd });
      const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
        method: "POST",
        body: JSON.stringify({
          chat_id: chat.id,
          type: up.kind === "image" ? "image" : up.kind === "video" ? "video" : "file",
          text: "",
          media_url: up.url,
          media_name: up.name,
          media_size: up.size,
          media_mime: up.mime,
        }),
      });
      onMessageSent(res.message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function startRecording() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      recChunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunksRef.current, { type: "audio/webm" });
        const fd = new FormData();
        fd.append("file", blob, `voice_${Date.now()}.webm`);
        const up = await apiFetch<any>("/api/v1/messages/upload", { method: "POST", body: fd }).catch(() => null);
        const waveform = Array.from({ length: 24 }, () => Math.floor(Math.random() * 75) + 18);
        const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
          method: "POST",
          body: JSON.stringify({
            chat_id: chat.id,
            type: "voice",
            text: "پیام صوتی",
            media_url: up?.url || null,
            duration_sec: Math.max(1, recordSec),
            waveform,
          }),
        });
        onMessageSent(res.message);
        setRecordSec(0);
      };
      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordSec(0);
      recTimerRef.current = setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      // Fallback: send simulated voice note if sandbox lacks mic
      const waveform = Array.from({ length: 24 }, () => Math.floor(Math.random() * 75) + 18);
      const res = await apiFetch<{ message: Message }>("/api/v1/messages", {
        method: "POST",
        body: JSON.stringify({
          chat_id: chat.id,
          type: "voice",
          text: "پیام صوتی",
          duration_sec: 5,
          waveform,
        }),
      });
      onMessageSent(res.message);
    }
  }

  function stopRecording() {
    clearInterval(recTimerRef.current);
    setRecording(false);
    mediaRecRef.current?.stop();
  }

  function toggleVoicePlay(msg: Message) {
    if (playingVoiceId === msg.id) {
      audioRef.current?.pause();
      setPlayingVoiceId(null);
      return;
    }
    setPlayingVoiceId(msg.id);
    if (msg.media_url) {
      if (audioRef.current) audioRef.current.pause();
      const a = new Audio(msg.media_url);
      a.playbackRate = voiceSpeed;
      a.onended = () => setPlayingVoiceId(null);
      a.play().catch(() => setTimeout(() => setPlayingVoiceId(null), 2000));
      audioRef.current = a;
    } else {
      setTimeout(() => setPlayingVoiceId(null), Math.min((msg.duration_sec || 3) * 1000, 4000));
    }
  }

  async function toggleReaction(msgId: number, emoji: string) {
    await apiFetch(`/api/v1/messages/${msgId}/reaction`, {
      method: "POST",
      body: JSON.stringify({ emoji }),
    }).catch(() => {});
    const target = messages.find((m) => m.id === msgId);
    if (target) {
      onRefreshChat();
    }
    setSelectedMsg(null);
  }

  async function votePoll(pollId: number, optionId: number) {
    const res = await apiFetch<{ poll: any }>(`/api/v1/messages/polls/${pollId}/vote`, {
      method: "POST",
      body: JSON.stringify({ option_id: optionId }),
    });
    const target = messages.find((m) => m.poll?.id === pollId);
    if (target) onMessageUpdated({ ...target, poll: res.poll });
  }

  async function deleteMsg(msgId: number) {
    await apiFetch(`/api/v1/messages/${msgId}`, { method: "DELETE" });
    onMessageDeleted(msgId);
    setSelectedMsg(null);
  }

  async function pinMsg(msgId: number) {
    await apiFetch(`/api/v1/messages/${msgId}/pin`, { method: "POST" });
    onRefreshChat();
    setSelectedMsg(null);
  }

  function copyStr(val: string, key: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1600);
  }

  const visibleMessages = searchQuery.trim()
    ? messages.filter((m) => m.text.toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : messages;

  const canPost = chat.type !== "channel" || chat.member_role === "owner" || chat.member_role === "admin" || me.is_admin;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-[var(--zirra-surface)]">
      {/* Floating Liquid-Glass Header (Telegram-2026 aesthetic) */}
      <div className="zirra-glass z-10 flex items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            onClick={onBackMobile}
            className="zirra-glass-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95 md:hidden"
            title="بازگشت"
          >
            <ArrowRight className="h-5 w-5" />
          </button>

          <button
            onClick={onOpenProfile}
            className="zirra-glass-pill flex min-w-0 items-center gap-2.5 rounded-full py-1 pr-1.5 pl-4 text-right transition hover:opacity-90 active:scale-[0.99]"
          >
            <Avatar
              name={chat.title}
              url={chat.avatar_url}
              color={chat.avatar_color}
              size={38}
              online={chat.peer_online}
              secret={chat.type === "secret"}
              isBot={chat.type === "bot"}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1 truncate text-[13.5px] font-bold leading-tight">
                {chat.type === "secret" && <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-500" />}
                <span className="truncate">{chat.title}</span>
                {chat.is_verified && <VerifiedBadge size={14} />}
              </div>
              <div className="truncate text-[11px] text-[var(--zirra-muted)]">
                {chat.type === "group" || chat.type === "channel"
                  ? `${(chat.members_count || 1).toLocaleString("fa-IR")} عضو`
                  : chat.type === "bot"
                  ? "ربات رسمی"
                  : chat.type === "secret"
                  ? "رمزنگاری ZirraShield v1"
                  : chat.peer_online
                  ? "آنلاین"
                  : "آخرین بازدید به تازگی"}
              </div>
            </div>
          </button>
        </div>

        <div className="relative flex items-center gap-1">
          <button
            onClick={async () => {
              await apiFetch(`/api/v1/chats/${chat.id}/prefs`, {
                method: "PATCH",
                body: JSON.stringify({ is_muted: !chat.is_muted }),
              }).catch(() => {});
              onRefreshChat();
            }}
            className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
            title={chat.is_muted ? "فعال‌کردن اعلان" : "بی‌صدا کردن گفتگو"}
          >
            {chat.is_muted ? <BellOff className="h-4.5 w-4.5" /> : <Bell className="h-4.5 w-4.5" />}
          </button>
          <button
            onClick={async () => {
              const data = await apiFetch<any>(`/api/v1/chats/${chat.id}/export`).catch(() => null);
              if (!data) return;
              const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `zirra-chat-${chat.id}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="hidden rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] sm:inline-flex"
            title="خروجی تاریخچه گفتگو (JSON)"
          >
            <Download className="h-4.5 w-4.5" />
          </button>
          <button
            onClick={() => setAutoDeleteMenu((v) => !v)}
            className={`rounded-xl p-2 transition hover:bg-[var(--zirra-surface-2)] ${
              autoDeleteSec > 0 ? "text-emerald-600" : "text-[var(--zirra-muted)]"
            }`}
            title="حذف خودکار پیام"
          >
            <Timer className="h-5 w-5" />
          </button>
          {autoDeleteMenu && (
            <div className="absolute top-11 left-0 z-30 w-40 rounded-2xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-1.5 shadow-xl">
              {[
                { sec: 0, label: "خاموش" },
                { sec: 3600, label: "۱ ساعت" },
                { sec: 86400, label: "۲۴ ساعت" },
                { sec: 604800, label: "۷ روز" },
              ].map((opt) => (
                <button
                  key={opt.sec}
                  onClick={() => updateAutoDelete(opt.sec)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-xs font-semibold hover:bg-[var(--zirra-surface-2)] ${
                    autoDeleteSec === opt.sec ? "text-sky-600" : ""
                  }`}
                >
                  <span>{opt.label}</span>
                  {autoDeleteSec === opt.sec && <Check className="h-3.5 w-3.5" />}
                </button>
              ))}
            </div>
          )}
          <button
            onClick={() => setSearchOpen((s) => !s)}
            className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] hover:text-[var(--zirra-text)]"
            title="جستجو"
          >
            <Search className="h-5 w-5" />
          </button>
          {chat.type !== "channel" && chat.type !== "saved" && (
            <>
              <button
                onClick={() => onStartCall(chat.type === "group" ? "group" : "voice")}
                className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-sky-50 hover:text-sky-600"
                title="تماس صوتی"
              >
                <Phone className="h-5 w-5" />
              </button>
              <button
                onClick={() => onStartCall("video")}
                className="hidden rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-indigo-50 hover:text-indigo-600 sm:flex"
                title="تماس تصویری"
              >
                <Video className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Inline search */}
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2">
          <Search className="h-4 w-4 text-[var(--zirra-muted)]" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در پیام‌های این گفتگو..."
            className="flex-1 bg-transparent text-sm outline-none"
            autoFocus
          />
          <button onClick={() => { setSearchOpen(false); setSearchQuery(""); }}>
            <X className="h-4 w-4 text-[var(--zirra-muted)]" />
          </button>
        </div>
      )}

      {/* Active Group Voice Call Banner (like screenshot #4!) */}
      {chat.active_call && (
        <div className="flex items-center justify-between bg-gradient-to-l from-emerald-500 via-teal-500 to-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/25">
              <Volume2 className="h-3.5 w-3.5" />
            </span>
            <span>{chat.active_call.title}</span>
          </div>
          <button
            onClick={() => onStartCall("group")}
            className="rounded-full bg-white/25 px-3 py-1 text-[11px] font-bold backdrop-blur transition hover:bg-white/35"
          >
            ورود به ویس‌کال
          </button>
        </div>
      )}

      {/* Pinned Message Strip (Click to jump & highlight) */}
      {chat.pinned_message && (
        <button
          type="button"
          onClick={() => {
            const target = document.getElementById(`zirra-msg-${chat.pinned_message?.id}`);
            if (target) {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.classList.add("ring-2", "ring-sky-500", "rounded-2xl");
              setTimeout(() => target.classList.remove("ring-2", "ring-sky-500", "rounded-2xl"), 1800);
            }
          }}
          className="flex w-full items-center gap-2 border-b border-[var(--zirra-border)] bg-[var(--zirra-surface)]/95 px-4 py-1.5 text-right text-xs transition hover:bg-[var(--zirra-surface-2)]"
        >
          <Pin className="h-3.5 w-3.5 shrink-0 text-sky-600" />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-sky-600">پیام سنجاق‌شده (کلیک برای پرش)</div>
            <div className="truncate text-[var(--zirra-muted)]">{chat.pinned_message.text}</div>
          </div>
        </button>
      )}

      {/* Messages Canvas */}
      <div
        className="zirra-chat-canvas relative flex-1 overflow-y-auto px-3 py-4 sm:px-6"
        onScroll={(e) => {
          const el = e.currentTarget;
          setShowScrollDown(el.scrollHeight - el.scrollTop - el.clientHeight > 260);
        }}
      >
        <div className="mx-auto flex max-w-3xl flex-col gap-2.5">
          {visibleMessages.map((msg) => {
            if (msg.type === "system") {
              return (
                <div key={msg.id} className="my-1 flex justify-center">
                  <span className="rounded-full bg-black/30 px-3.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
                    {msg.text}
                  </span>
                </div>
              );
            }

            const isMine = msg.sender_id === me.id;
            const showSenderName = chat.type === "group" && !isMine && msg.sender;

            return (
              <div
                key={msg.id}
                id={`zirra-msg-${msg.id}`}
                className={`animate-bubble group flex items-end gap-2 transition ${isMine ? "justify-start" : "justify-end"}`}
              >
                {/* Peer avatar in groups */}
                {!isMine && chat.type === "group" && (
                  <Avatar
                    name={msg.sender?.full_name || "U"}
                    url={msg.sender?.avatar_url}
                    color={msg.sender?.avatar_color || "#0284c7"}
                    size={28}
                  />
                )}

                <div className={`relative max-w-[84%] sm:max-w-[70%] ${msg.type === "sticker" ? "bg-transparent shadow-none" : ""}`}>
                  {/* Hover quick actions */}
                  {!msg.is_deleted && (
                    <div
                      className={`absolute -top-3 z-20 hidden items-center gap-0.5 rounded-full border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-0.5 shadow-md group-hover:flex ${
                        isMine ? "left-2" : "right-2"
                      }`}
                    >
                      {["❤️", "🔥", "👍"].map((em) => (
                        <button key={em} onClick={() => toggleReaction(msg.id, em)} className="rounded-full px-1.5 py-0.5 text-xs hover:bg-slate-100">
                          {em}
                        </button>
                      ))}
                      <button onClick={() => setReplyTo(msg)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" title="پاسخ">
                        <Reply className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => openForwardModal(msg)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" title="فوروارد">
                        <Forward className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => saveToCloud(msg)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" title="ذخیره در پیام‌های ذخیره شده">
                        <Bookmark className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => copyStr(msg.text || "", `txt_${msg.id}`)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" title="کپی متن">
                        {copiedId === `txt_${msg.id}` ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      <button onClick={() => pinMsg(msg.id)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" title="سنجاق">
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      {isMine && msg.type === "text" && (
                        <button
                          onClick={() => {
                            setEditing(msg);
                            setText(msg.text);
                          }}
                          className="rounded-full p-1 text-slate-500 hover:bg-slate-100"
                          title="ویرایش"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {(isMine || me.is_admin) && (
                        <button onClick={() => deleteMsg(msg.id)} className="rounded-full p-1 text-rose-500 hover:bg-rose-50" title="حذف">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {/* Sticker bubble */}
                  {msg.type === "sticker" && !msg.is_deleted ? (
                    <div className="flex flex-col items-center">
                      <StickerArt id={msg.sticker_id} size={146} />
                      <span className="mt-1 rounded-full bg-black/35 px-2 py-0.5 text-[10px] text-white">
                        {formatTimeFa(msg.created_at)}
                      </span>
                    </div>
                  ) : (
                    <div
                      onClick={() => !msg.is_deleted && setSelectedMsg(selectedMsg?.id === msg.id ? null : msg)}
                      className={`rounded-2xl px-3.5 py-2 shadow-sm transition ${
                        isMine
                          ? "rounded-br-md bg-[var(--zirra-bubble-out)] text-[var(--zirra-bubble-out-text)]"
                          : "rounded-bl-md bg-[var(--zirra-bubble-in)] text-[var(--zirra-text)]"
                      }`}
                    >
                      {showSenderName && (
                        <div className="mb-0.5 flex items-center gap-1 text-[11px] font-bold" style={{ color: msg.sender!.avatar_color }}>
                          {msg.sender!.full_name}
                          {msg.sender!.is_verified && <VerifiedBadge size={12} />}
                        </div>
                      )}

                      {msg.forwarded_from_name && (
                        <div className="mb-1 text-[10px] font-semibold text-sky-600">
                          فوروارد شده از {msg.forwarded_from_name}
                        </div>
                      )}

                      {msg.reply_preview && (
                        <div className="mb-1.5 rounded-lg border-r-2 border-sky-500 bg-black/5 px-2.5 py-1 text-[11px]">
                          <div className="font-bold text-sky-700 dark:text-sky-300">{msg.reply_preview.sender_name}</div>
                          <div className="truncate opacity-80">{msg.reply_preview.text}</div>
                        </div>
                      )}

                      {msg.is_deleted ? (
                        <p className="text-xs italic opacity-60">این پیام حذف شده است</p>
                      ) : (
                        <>
                          {/* Verification Code Header */}
                          {msg.type === "verification" && msg.verification_brand && (
                            <div className="mb-0.5 text-xs font-bold text-sky-600">{msg.verification_brand}</div>
                          )}

                          {/* Image */}
                          {msg.type === "image" && msg.media_url && (
                            <a href={msg.media_url} target="_blank" rel="noreferrer" className="mb-1.5 block overflow-hidden rounded-xl">
                              <img src={msg.media_url} alt={msg.media_name || ""} className="max-h-72 w-full rounded-xl object-cover" />
                            </a>
                          )}

                          {/* Video */}
                          {msg.type === "video" && msg.media_url && (
                            <video src={msg.media_url} controls className="mb-1.5 max-h-72 w-full rounded-xl" />
                          )}

                          {/* File Card (like screenshot #1!) */}
                          {msg.type === "file" && msg.media_url && (
                            <a
                              href={msg.media_url}
                              download={msg.media_name || true}
                              className="mb-1.5 flex items-center gap-3 rounded-xl bg-black/5 p-2.5 transition hover:bg-black/10"
                            >
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500 text-white shadow">
                                {msg.media_mime?.startsWith("image/") ? <Download className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-bold">{msg.media_name || "فایل"}</div>
                                <div className="text-[10px] opacity-70">{formatBytes(msg.media_size)}</div>
                              </div>
                            </a>
                          )}

                          {/* Voice Waveform Player (like screenshot #1!) */}
                          {msg.type === "voice" && (
                            <div className="flex min-w-[210px] items-center gap-2.5 py-1">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleVoicePlay(msg);
                                }}
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow transition hover:bg-emerald-600"
                              >
                                {playingVoiceId === msg.id ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
                              </button>
                              <div className="flex flex-1 flex-col gap-1">
                                <div className="flex h-6 items-end gap-[2px]">
                                  {(msg.waveform?.length ? msg.waveform : [30, 60, 45, 80, 50, 90, 40, 70, 55, 85, 35, 65, 45, 75, 50, 30]).map((h, i) => (
                                    <span
                                      key={i}
                                      className={`w-[3px] rounded-full transition-all ${
                                        playingVoiceId === msg.id ? "bg-emerald-600" : "bg-emerald-500/60"
                                      }`}
                                      style={{ height: `${Math.max(20, Math.min(100, h))}%` }}
                                    />
                                  ))}
                                </div>
                                <div className="flex items-center justify-between text-[10px] opacity-75">
                                  <span className="font-mono">0:{String(msg.duration_sec || 7).padStart(2, "0")}</span>
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setVoiceSpeed((s) => (s === 1 ? 1.5 : s === 1.5 ? 2 : 1));
                                    }}
                                    className="rounded bg-black/10 px-1.5 font-mono font-bold"
                                  >
                                    {voiceSpeed}x
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Poll (like screenshots #3 & #4!) */}
                          {msg.type === "poll" && msg.poll && (
                            <div className="min-w-[230px] space-y-2 py-1">
                              <div className="flex items-center gap-1.5 text-sm font-bold">
                                <BarChart3 className="h-4 w-4 text-sky-600" />
                                {msg.poll.question}
                              </div>
                              <div className="text-[10px] opacity-65">
                                {msg.poll.is_anonymous ? "نظرسنجی ناشناس" : "نظرسنجی عمومی"}
                              </div>
                              <div className="space-y-2">
                                {msg.poll.options.map((opt) => (
                                  <button
                                    key={opt.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      votePoll(msg.poll!.id, opt.id);
                                    }}
                                    className="block w-full rounded-xl bg-black/5 p-2 text-right transition hover:bg-black/10"
                                  >
                                    <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                                      <span className="flex items-center gap-1">
                                        {opt.voted && <Check className="h-3.5 w-3.5 text-sky-600" />}
                                        {opt.text}
                                      </span>
                                      <span className="font-mono text-sky-700 dark:text-sky-300">{opt.percent}%</span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                                      <div
                                        className="h-full rounded-full bg-gradient-to-l from-sky-500 to-indigo-500 transition-all duration-500"
                                        style={{ width: `${opt.percent}%` }}
                                      />
                                    </div>
                                  </button>
                                ))}
                              </div>
                              <div className="text-[10px] opacity-65">
                                {msg.poll.total_votes.toLocaleString("fa-IR")} رأی
                              </div>
                            </div>
                          )}

                          {/* Text with safe formatting */}
                          {msg.text && msg.type !== "poll" && msg.type !== "voice" && (
                            <RichText text={msg.text} />
                          )}

                          {/* Metadata footer */}
                          <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] opacity-60">
                            {msg.encryption_meta && <Lock className="h-2.5 w-2.5 text-emerald-600" />}
                            {chat.type === "channel" && (
                              <span className="inline-flex items-center gap-0.5">
                                <Eye className="h-2.5 w-2.5" /> {msg.views_count.toLocaleString("fa-IR")}
                              </span>
                            )}
                            {msg.is_edited && <span>ویرایش‌شده</span>}
                            <span>{formatTimeFa(msg.created_at)}</span>
                            {isMine && <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Inline Copy Code Button (EXACTLY like Verification Codes screenshot #2!) */}
                  {msg.type === "verification" && msg.verification_code && !msg.is_deleted && (
                    <button
                      onClick={() => copyStr(msg.verification_code!, `otp_${msg.id}`)}
                      className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600/80 py-2 text-xs font-bold text-white shadow-sm backdrop-blur-sm transition hover:bg-emerald-600"
                    >
                      {copiedId === `otp_${msg.id}` ? (
                        <>
                          <Check className="h-3.5 w-3.5" /> کد {msg.verification_code} کپی شد
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> کپی کد ({msg.verification_code})
                        </>
                      )}
                    </button>
                  )}

                  {/* Reactions row */}
                  {msg.reactions?.length > 0 && (
                    <div className={`mt-1 flex flex-wrap gap-1 ${isMine ? "justify-start" : "justify-end"}`}>
                      {msg.reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          onClick={() => toggleReaction(msg.id, rx.emoji)}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold shadow-sm transition ${
                            rx.reacted
                              ? "bg-sky-600 text-white"
                              : "bg-[var(--zirra-surface)] text-[var(--zirra-text)] hover:bg-sky-50"
                          }`}
                        >
                          <span>{rx.emoji}</span>
                          <span className="font-mono">{rx.count}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
        {showScrollDown && (
          <button
            type="button"
            onClick={() => bottomRef.current?.scrollIntoView({ behavior: "smooth" })}
            title="رفتن به آخرین پیام"
            className="sticky bottom-3 float-left z-20 flex h-10 w-10 items-center justify-center rounded-full border border-[var(--zirra-border)] bg-[var(--zirra-surface)] text-lg font-bold shadow-lg transition hover:scale-105"
          >
            ↓
          </button>
        )}
      </div>

      {/* Reply / Edit Strip */}
      {(replyTo || editing) && (
        <div className="flex items-center justify-between border-t border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] px-4 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            {editing ? <Edit3 className="h-4 w-4 text-amber-500" /> : <Reply className="h-4 w-4 text-sky-600" />}
            <div className="min-w-0">
              <div className="font-bold">{editing ? "ویرایش پیام" : `پاسخ به ${replyTo?.sender?.full_name || "پیام"}`}</div>
              <div className="truncate text-[var(--zirra-muted)]">{(editing || replyTo)?.text}</div>
            </div>
          </div>
          <button
            onClick={() => {
              setReplyTo(null);
              setEditing(null);
              setText("");
            }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Emoji & Sticker Picker */}
      {showPicker && (
        <div className="border-t border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-3 shadow-inner">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold">
            <button
              onClick={() => setPickerTab("stickers")}
              className={`rounded-xl px-3 py-1 ${pickerTab === "stickers" ? "bg-sky-100 text-sky-700" : "text-[var(--zirra-muted)]"}`}
            >
              استیکرهای زیرا
            </button>
            <button
              onClick={() => setPickerTab("emoji")}
              className={`rounded-xl px-3 py-1 ${pickerTab === "emoji" ? "bg-sky-100 text-sky-700" : "text-[var(--zirra-muted)]"}`}
            >
              ایموجی
            </button>
            <button
              onClick={() => {
                setShowPicker(false);
                setShowPollModal(true);
              }}
              className="mr-auto inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1 text-indigo-700"
            >
              <BarChart3 className="h-3.5 w-3.5" /> نظرسنجی جدید
            </button>
          </div>
          {pickerTab === "stickers" ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {STICKER_IDS.map((sid) => (
                <button
                  key={sid}
                  onClick={() => sendSticker(sid)}
                  className="flex items-center justify-center rounded-2xl p-2 transition hover:scale-105 hover:bg-[var(--zirra-surface-2)]"
                >
                  <StickerArt id={sid} size={68} />
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  onClick={() => setText((t) => t + em)}
                  className="rounded-xl p-2 text-2xl transition hover:scale-125 hover:bg-[var(--zirra-surface-2)]"
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Quick Rich Formatting Bar & Character Counter */}
      {canPost && text.length > 0 && (
        <div className="flex items-center justify-between border-t border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3 py-1 text-[11px]">
          <div className="flex items-center gap-1">
            {[
              { label: "B", wrap: "**", title: "ضخیم" },
              { label: "I", wrap: "_", title: "مورب" },
              { label: "</>", wrap: "`", title: "کد" },
              { label: "••", wrap: "||", title: "اسپویلر" },
            ].map((fmt) => (
              <button
                key={fmt.label}
                type="button"
                title={fmt.title}
                onClick={() => setText((t) => `${fmt.wrap}${t}${fmt.wrap}`)}
                className="rounded-md border border-[var(--zirra-border)] px-2 py-0.5 font-mono text-[10px] font-bold hover:bg-[var(--zirra-surface-2)]"
              >
                {fmt.label}
              </button>
            ))}
          </div>
          {text.length >= 120 && (
            <span className="font-mono text-[10px] text-[var(--zirra-muted)]">
              {text.length.toLocaleString("fa-IR")} کاراکتر
            </span>
          )}
        </div>
      )}

      {/* Floating Liquid-Glass Composer Pill */}
      {canPost ? (
        <form onSubmit={handleSend} className="flex items-center gap-2 bg-transparent px-3 pb-3 pt-1.5 sm:px-4">
          <div className="zirra-glass-pill flex flex-1 items-center gap-1.5 rounded-full px-2 py-1.5">
            <input ref={fileInputRef} type="file" onChange={handleFileSelect} className="hidden" />
            <button
              type="button"
              onClick={() => setShowPicker((s) => !s)}
              className="rounded-full p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] hover:text-[#2AABEE]"
              title="استیکر و ایموجی"
            >
              <Smile className="h-5 w-5" />
            </button>

            {recording ? (
              <div className="flex flex-1 items-center justify-between rounded-full bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-600" />
                  در حال ضبط... 0:{String(recordSec).padStart(2, "0")}
                </span>
                <button
                  type="button"
                  onClick={stopRecording}
                  className="flex items-center gap-1 rounded-full bg-rose-600 px-3 py-1 text-[11px] text-white"
                >
                  <Square className="h-3 w-3 fill-white" /> ارسال
                </button>
              </div>
            ) : (
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={uploading ? "در حال آپلود فایل..." : "پیام..."}
                className="flex-1 bg-transparent px-1.5 py-1.5 text-sm outline-none placeholder:text-[var(--zirra-muted)]"
              />
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="rounded-full p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] hover:text-[#2AABEE]"
              title="ارسال عکس یا فایل"
            >
              <Paperclip className="h-5 w-5" />
            </button>
          </div>

          {text.trim() ? (
            <button
              type="submit"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2AABEE] text-white shadow-lg shadow-[#2AABEE]/35 transition hover:scale-105 hover:bg-[#229ED9] active:scale-95"
              title="ارسال"
            >
              <Send className="h-4.5 w-4.5 rotate-180" />
            </button>
          ) : !recording ? (
            <button
              type="button"
              onClick={startRecording}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2AABEE] text-white shadow-lg shadow-[#2AABEE]/35 transition hover:scale-105 hover:bg-[#229ED9] active:scale-95"
              title="ضبط پیام صوتی"
            >
              <Mic className="h-5 w-5" />
            </button>
          ) : null}
        </form>
      ) : (
        <div className="border-t border-[var(--zirra-border)] bg-[var(--zirra-surface-2)] py-3 text-center text-xs font-medium text-[var(--zirra-muted)]">
          فقط مدیران کانال می‌توانند پیام ارسال کنند.
        </div>
      )}

      {showPollModal && (
        <CreatePollModal onClose={() => setShowPollModal(false)} onSubmit={sendPoll} />
      )}

      {forwardMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--zirra-surface)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold">فوروارد پیام به...</h3>
              <button onClick={() => setForwardMsg(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto">
              {allChats.map((tc) => (
                <button
                  key={tc.id}
                  onClick={async () => {
                    await apiFetch(`/api/v1/messages/${forwardMsg.id}/forward`, {
                      method: "POST",
                      body: JSON.stringify({ target_chat_id: tc.id }),
                    }).catch(() => {});
                    setForwardMsg(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-2xl p-2 text-right transition hover:bg-[var(--zirra-surface-2)]"
                >
                  <Avatar name={tc.title} url={tc.avatar_url} color={tc.avatar_color} size={36} />
                  <span className="truncate text-xs font-bold">{tc.title}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
