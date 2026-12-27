"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCheck,
  ExternalLink,
  Lock,
  Menu,
  MessageSquarePlus,
  PenSquare,
  PhoneIncoming,
  PhoneOutgoing,
  Pin,
  Plus,
  Search,
  Sparkles,
  Users,
  Video,
  X,
} from "lucide-react";
import { apiFetch, clearToken, formatTimeFa, getToken } from "@/lib/api";
import { getLangDir, LangCode, tr } from "@/lib/i18n";
import { CallItem, Chat, Message, SponsoredAd, Story, User } from "@/lib/types";
import { ZirraRealtimeClient } from "@/lib/ws";
import { AuthScreen } from "./AuthScreen";
import { BotStudio } from "./BotStudio";
import { BottomNav, NavTab } from "./BottomNav";
import { ActiveCallSession, CallModal } from "./CallModal";
import { ChatWindow } from "./ChatWindow";
import { ContactsModal } from "./ContactsModal";
import { CreateChatModal } from "./CreateModal";
import { NewsFeed } from "./NewsFeed";
import { ProfilePanel } from "./ProfilePanel";
import { ProfileView } from "./ProfileView";
import { SettingsDrawer } from "./SettingsDrawer";
import { StoriesBar } from "./StoriesBar";
import { Avatar, VerifiedBadge, ZirraLogo } from "./ZirraLogo";

const FOLDERS = [
  { id: "all", label: "همه" },
  { id: "personal", label: "شخصی" },
  { id: "groups", label: "گروه‌ها" },
  { id: "channels", label: "کانال‌ها" },
  { id: "bots", label: "ربات‌ها" },
];

export function MessengerApp() {
  const [me, setMe] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [navTab, setNavTab] = useState<NavTab>("chats");
  const [folder, setFolder] = useState("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQ, setSearchQ] = useState("");

  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [ads, setAds] = useState<SponsoredAd[]>([]);
  const [contacts, setContacts] = useState<User[]>([]);
  const [calls, setCalls] = useState<CallItem[]>([]);

  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [mobileShowingChat, setMobileShowingChat] = useState(false);
  const [lang, setLang] = useState<LangCode>("fa");
  const [passcode, setPasscode] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [unlockInput, setUnlockInput] = useState("");
  const [customFolders, setCustomFolders] = useState<{ id: number; name: string; slug: string }[]>([]);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [globalResults, setGlobalResults] = useState<any[]>([]);
  const [isOnline, setIsOnline] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    const savedLang = localStorage.getItem("zirra_lang") as LangCode | null;
    if (savedLang && ["fa", "en", "ar", "tr", "ru"].includes(savedLang)) setLang(savedLang);
    const savedPin = localStorage.getItem("zirra_pin");
    if (savedPin && savedPin.length === 4) {
      setPasscode(savedPin);
      setLocked(true);
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("lang", lang);
    document.documentElement.setAttribute("dir", getLangDir(lang));
  }, [lang]);

  useEffect(() => {
    if (!me) return;
    if (me.language && ["fa", "en", "ar", "tr", "ru"].includes(me.language)) setLang(me.language);
    document.documentElement.setAttribute("data-theme", me.theme || "mono-light");
    document.documentElement.setAttribute("data-accent", me.accent_color || "mono");
  }, [me?.theme, me?.accent_color, me?.language]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setGlobalSearchOpen(true);
      } else if (e.key === "Escape") {
        setGlobalSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Initial session check
  useEffect(() => {
    const token = getToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    apiFetch<{ user: User }>("/api/v1/auth/me")
      .then((res) => setMe(res.user))
      .catch(() => clearToken())
      .finally(() => setAuthChecked(true));
  }, []);

  const loadChats = useCallback(async () => {
    if (!me) return;
    const res = await apiFetch<{ chats: Chat[] }>(
      `/api/v1/chats?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(searchQ)}`
    ).catch(() => ({ chats: [] }));
    setChats(res.chats || []);
  }, [me, folder, searchQ]);

  const loadStories = useCallback(async () => {
    if (!me) return;
    const res = await apiFetch<{ stories: Story[] }>("/api/v1/stories").catch(() => ({ stories: [] }));
    setStories(res.stories || []);
  }, [me]);

  const loadAds = useCallback(async () => {
    const res = await apiFetch<{ ads: SponsoredAd[] }>("/api/v1/ads/active?scope=chat_list").catch(() => ({ ads: [] }));
    setAds(res.ads || []);
  }, []);

  const loadContacts = useCallback(async () => {
    if (!me) return;
    const res = await apiFetch<{ users: User[] }>("/api/v1/users/search").catch(() => ({ users: [] }));
    setContacts((res.users || []).filter((u) => u.id !== me.id));
  }, [me]);

  const loadCalls = useCallback(async () => {
    if (!me) return;
    const res = await apiFetch<{ calls: CallItem[] }>("/api/v1/calls").catch(() => ({ calls: [] }));
    setCalls(res.calls || []);
  }, [me]);

  const loadMessages = useCallback(async (chatId: number) => {
    const res = await apiFetch<{ messages: Message[] }>(`/api/v1/messages/chat/${chatId}`).catch(() => ({ messages: [] }));
    setMessages(res.messages || []);
  }, []);

  useEffect(() => {
    if (!me) return;
    loadChats();
    loadStories();
    loadAds();
    loadContacts();
    loadCalls();
  }, [me, loadChats, loadStories, loadAds, loadContacts, loadCalls]);

  // Real-time stream (SSE + WebSocket upgrade)
  useEffect(() => {
    if (!me) return;
    const rt = new ZirraRealtimeClient((event, data) => {
      if (event === "message.new" && data) {
        if (activeChat && data.chat_id === activeChat.id) {
          setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
        }
        loadChats();
      } else if (event === "message.updated" && data) {
        if (activeChat && data.chat_id === activeChat.id) {
          setMessages((prev) => prev.map((m) => (m.id === data.id ? data : m)));
        }
      } else if (event === "message.deleted" && data) {
        setMessages((prev) =>
          prev.map((m) => (m.id === data.id ? { ...m, is_deleted: true, text: "", media_url: null } : m))
        );
      } else if (event === "presence.update") {
        loadChats();
      }
    });
    rt.connect();
    return () => rt.close();
  }, [me, activeChat?.id, loadChats]);

  async function selectChat(chat: Chat) {
    setActiveChat(chat);
    setShowProfilePanel(false);
    setMobileShowingChat(true);
    await loadMessages(chat.id);
    if (chat.unread_count > 0) {
      await apiFetch(`/api/v1/chats/${chat.id}/read`, { method: "POST" }).catch(() => {});
      setChats((prev) => prev.map((c) => (c.id === chat.id ? { ...c, unread_count: 0 } : c)));
    }
  }

  async function openDirectWithUser(target: User, secret = false) {
    const res = await apiFetch<{ chat: Chat }>("/api/v1/chats", {
      method: "POST",
      body: JSON.stringify({ type: secret ? "secret" : "private", peer_user_id: target.id }),
    });
    setNavTab("chats");
    await loadChats();
    selectChat(res.chat);
  }

  async function startCall(type: "voice" | "video" | "group") {
    if (!activeChat) return;
    const res = await apiFetch<any>("/api/v1/calls/start", {
      method: "POST",
      body: JSON.stringify({
        chat_id: activeChat.id,
        call_type: type,
        callee_id: activeChat.peer_id || undefined,
      }),
    });
    setActiveCall({
      id: res.call.id,
      chatId: activeChat.id,
      peerName: activeChat.title,
      peerColor: activeChat.avatar_color,
      type,
      roomToken: res.call.room_token,
    });
    loadCalls();
  }

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950">
        <div className="animate-pulse">
          <ZirraLogo size={72} />
        </div>
      </div>
    );
  }

  if (!me) {
    return <AuthScreen onAuthenticated={(user) => setMe(user)} />;
  }

  if (locked && passcode) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-black p-6 text-white">
        <Lock className="mb-4 h-10 w-10 text-neutral-300" />
        <h2 className="text-lg font-bold">{tr(lang, "lockApp")}</h2>
        <p className="mt-1 text-xs text-neutral-400">{tr(lang, "passcodeHint")}</p>
        <input
          type="password"
          dir="ltr"
          maxLength={4}
          inputMode="numeric"
          autoFocus
          value={unlockInput}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            setUnlockInput(v);
            if (v === passcode) {
              setLocked(false);
              setUnlockInput("");
            }
          }}
          className="mt-5 w-44 rounded-2xl border border-neutral-700 bg-neutral-950 py-3 text-center font-mono text-2xl tracking-[0.45em] outline-none focus:border-white"
        />
      </div>
    );
  }

  const unreadTotal = chats.reduce((acc, c) => acc + (c.unread_count || 0), 0);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--zirra-bg)] text-[var(--zirra-text)]">
      {/* Sidebar Column */}
      <aside
        className={`relative flex h-full w-full flex-col border-l border-[var(--zirra-border)] bg-[var(--zirra-surface)] md:w-[340px] lg:w-[380px] ${
          mobileShowingChat ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Branded Top Bar (hidden on full-screen News/Profile/Settings views) */}
        {navTab !== "news" && navTab !== "profile" && navTab !== "settings" && (
        <header className="zirra-glass flex items-center justify-between border-b border-[var(--zirra-border)] px-3.5 py-2.5">
          <div className="flex items-center gap-2.5">
            <ZirraLogo size={34} />
            <div>
              <div className="flex items-center gap-1.5 text-sm font-bold leading-tight">
                <span>زیرا چت</span>
                <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[9px] font-bold text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                  ZIRRA
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--zirra-muted)]">
                <span className={`inline-block h-1.5 w-1.5 rounded-full ${isOnline ? "bg-emerald-500" : "bg-rose-500 animate-pulse"}`} />
                {!isOnline
                  ? "در حال اتصال مجدد..."
                  : navTab === "chats"
                  ? "متصل • ZirraSSE + WS"
                  : navTab === "contacts"
                  ? "مخاطبین"
                  : navTab === "calls"
                  ? "تاریخچه تماس‌ها"
                  : navTab === "bots"
                  ? "ربات‌ساز"
                  : "تنظیمات"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {passcode && (
              <button
                onClick={() => setLocked(true)}
                className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
                title={tr(lang, "lockApp")}
              >
                <Lock className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => setGlobalSearchOpen(true)}
              className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
              title="Ctrl+K"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
            >
              <PenSquare className="h-5 w-5" />
            </button>
            <button
              onClick={() => setNavTab("settings")}
              className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </header>
        )}

        {/* TAB: CHATS */}
        {navTab === "chats" && (
          <>
            <StoriesBar stories={stories} me={me} onReload={loadStories} />

            {/* Search */}
            <div className="px-3 pt-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-[var(--zirra-muted)]" />
                <input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="جستجو در چت‌ها..."
                  className="w-full rounded-2xl bg-[var(--zirra-surface-2)] py-2 pr-9 pl-3 text-xs outline-none transition focus:ring-2 focus:ring-sky-500/40"
                />
              </div>
            </div>

            {/* Folder Tabs + Custom Folders */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--zirra-border)] px-3 py-2 text-[11px] font-semibold">
              {FOLDERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFolder(f.id)}
                  className={`shrink-0 rounded-full px-3 py-1 transition ${
                    folder === f.id
                      ? "bg-neutral-900 text-white shadow-sm dark:bg-white dark:text-black"
                      : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                  }`}
                >
                  {f.id === "all" ? tr(lang, "all") : f.id === "personal" ? tr(lang, "personal") : f.id === "groups" ? tr(lang, "groups") : f.id === "channels" ? tr(lang, "channels") : tr(lang, "bots")}
                </button>
              ))}
              {customFolders.map((cf) => (
                <button
                  key={cf.id}
                  onClick={() => setFolder(cf.slug)}
                  className={`shrink-0 rounded-full px-3 py-1 transition ${
                    folder === cf.slug
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-black"
                      : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                  }`}
                >
                  {cf.name}
                </button>
              ))}
              <button
                onClick={() => setUnreadOnly((u) => !u)}
                className={`shrink-0 rounded-full px-3 py-1 transition ${
                  unreadOnly
                    ? "bg-[#2AABEE] text-white"
                    : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                }`}
              >
                خوانده‌نشده
              </button>
              <button
                onClick={() => setNavTab("contacts")}
                className="shrink-0 rounded-full px-3 py-1 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
              >
                مخاطبین
              </button>
              <button
                onClick={() => setNavTab("calls")}
                className="shrink-0 rounded-full px-3 py-1 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
              >
                تماس‌ها
              </button>
              <button
                onClick={() => setNavTab("bots")}
                className="shrink-0 rounded-full px-3 py-1 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)]"
              >
                ربات‌ساز
              </button>
              {chats.some((c) => c.unread_count > 0) && (
                <button
                  onClick={async () => {
                    await apiFetch("/api/v1/chats/mark-all-read", { method: "POST" }).catch(() => {});
                    setChats((prev) => prev.map((c) => ({ ...c, unread_count: 0 })));
                  }}
                  className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                  title="علامت‌گذاری همه به عنوان خوانده‌شده"
                >
                  خواندن همه
                </button>
              )}
              <button
                onClick={async () => {
                  const name = prompt("Folder name:");
                  if (!name?.trim()) return;
                  const r = await apiFetch<{ folder: any }>("/api/v1/chats/folders", {
                    method: "POST",
                    body: JSON.stringify({ name: name.trim() }),
                  }).catch(() => null);
                  if (r?.folder) setCustomFolders((prev) => [...prev, r.folder]);
                }}
                className="shrink-0 rounded-full p-1 text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                title="Add folder"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Chat List */}
            <div className="flex-1 overflow-y-auto px-2 py-1.5 pb-24 md:pb-3">
              {(unreadOnly ? chats.filter((c) => c.unread_count > 0) : chats).map((chat) => {
                const isActive = activeChat?.id === chat.id;
                return (
                  <button
                    key={chat.id}
                    onClick={() => selectChat(chat)}
                    className={`mb-0.5 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-right transition-all duration-200 ${
                      isActive
                        ? "bg-[#2AABEE] text-white shadow-md shadow-[#2AABEE]/25"
                        : "hover:bg-[var(--zirra-surface-2)] active:scale-[0.99]"
                    }`}
                  >
                    <Avatar
                      name={chat.title}
                      url={chat.avatar_url}
                      color={chat.avatar_color}
                      size={46}
                      online={chat.peer_online}
                      secret={chat.type === "secret"}
                      isBot={chat.type === "bot"}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1 text-[13.5px] font-bold">
                          {chat.type === "secret" && (
                            <Lock className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-emerald-200" : "text-emerald-500"}`} />
                          )}
                          <span className="truncate">{chat.title}</span>
                          {chat.is_verified && <VerifiedBadge size={14} />}
                        </div>
                        <span className={`shrink-0 text-[10px] ${isActive ? "text-white/85" : "text-[var(--zirra-muted)]"}`}>
                          {formatTimeFa(chat.last_message?.created_at || chat.updated_at)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <div className={`flex min-w-0 items-center gap-1 truncate text-xs ${isActive ? "text-white/90" : "text-[var(--zirra-muted)]"}`}>
                          {hydrated && localStorage.getItem(`zirra_draft_${chat.id}`) && !isActive ? (
                            <>
                              <span className="shrink-0 font-bold text-rose-500">پیش‌نویس:</span>
                              <span className="truncate">{localStorage.getItem(`zirra_draft_${chat.id}`)}</span>
                            </>
                          ) : (
                            <>
                              {chat.last_message?.is_mine && (
                                <CheckCheck className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-white" : "text-emerald-500"}`} />
                              )}
                              <span className="truncate">{chat.last_message?.text || "بدون پیام"}</span>
                            </>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {chat.is_pinned && <Pin className={`h-3 w-3 ${isActive ? "text-white/80" : "text-[var(--zirra-muted)]"}`} />}
                          {chat.unread_count > 0 && (
                            <span
                              className={`flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                                isActive ? "bg-white text-sky-600" : "bg-emerald-500 text-white"
                              }`}
                            >
                              {chat.unread_count}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}

              {/* Native Sponsored Ad Slot */}
              {ads.length > 0 && (
                <a
                  href={ads[0].cta_url}
                  onClick={() => apiFetch(`/api/v1/ads/${ads[0].id}/click`, { method: "POST" }).catch(() => {})}
                  className="mx-1 mt-3 block rounded-2xl border border-sky-200/70 bg-sky-50/70 p-3 transition hover:border-sky-400 dark:border-sky-900/60 dark:bg-sky-950/40"
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="text-xs font-bold text-sky-800 dark:text-sky-300">{ads[0].title}</span>
                    <span className="rounded-full bg-sky-200/80 px-2 py-0.5 text-[9px] font-bold text-sky-800">
                      {ads[0].badge_text}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{ads[0].body}</p>
                  <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-sky-600">
                    {ads[0].cta_text} <ExternalLink className="h-3 w-3" />
                  </span>
                </a>
              )}
            </div>

            {/* Floating Compose Button */}
            <button
              onClick={() => setShowCreateModal(true)}
              className="fixed bottom-24 left-5 z-20 flex h-13 w-13 items-center justify-center rounded-full bg-[#2AABEE] text-white shadow-xl shadow-[#2AABEE]/40 transition hover:scale-105 hover:bg-[#229ED9] active:scale-95 md:absolute md:bottom-20 md:left-4"
              title="ایجاد گفتگوی جدید"
            >
              <MessageSquarePlus className="h-5 w-5" />
            </button>
          </>
        )}

        {/* TAB: CONTACTS */}
        {navTab === "contacts" && (
          <div className="flex-1 space-y-1 overflow-y-auto p-3">
            <div className="mb-2 flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--zirra-muted)]">
                <Users className="h-4 w-4 text-sky-600" /> کاربران زیرا چت ({contacts.length})
              </div>
              <button
                type="button"
                onClick={() => setShowContactsModal(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#2AABEE] px-3 py-1.5 text-[11px] font-bold text-white shadow-sm transition hover:bg-[#229ED9]"
              >
                <Plus className="h-3.5 w-3.5" />
                ساخت مخاطب
              </button>
            </div>
            {contacts.map((u) => (
              <div key={u.id} className="flex items-center justify-between rounded-2xl p-2 transition hover:bg-[var(--zirra-surface-2)]">
                <Link href={`/profile/${u.id}`} className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={u.full_name} url={u.avatar_url} color={u.avatar_color} size={42} online={u.is_online} isBot={u.is_bot} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate text-xs font-bold">
                      {u.full_name}
                      {u.is_verified && <VerifiedBadge size={12} />}
                    </div>
                    <div className="truncate text-[10px] text-[var(--zirra-muted)]">@{u.username || u.numeric_id}</div>
                  </div>
                </Link>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => openDirectWithUser(u, false)}
                    className="rounded-xl bg-sky-50 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                  >
                    چت
                  </button>
                  <button
                    onClick={() => openDirectWithUser(u, true)}
                    className="rounded-xl bg-emerald-50 p-1.5 text-emerald-600 hover:bg-emerald-100"
                    title="چت محرمانه"
                  >
                    <Lock className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB: CALLS */}
        {navTab === "calls" && (
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            {calls.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center text-xs text-[var(--zirra-muted)]">
                <Video className="mb-2 h-10 w-10 opacity-30" />
                هنوز تماسی ثبت نشده است.
              </div>
            ) : (
              calls.map((c) => (
                <div key={c.id} className="flex items-center justify-between rounded-2xl bg-[var(--zirra-surface-2)] p-3">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={c.peer_name} color={c.peer_color} size={40} />
                    <div>
                      <div className="text-xs font-bold">{c.peer_name}</div>
                      <div className="flex items-center gap-1 text-[10px] text-[var(--zirra-muted)]">
                        {c.direction === "outgoing" ? (
                          <PhoneOutgoing className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <PhoneIncoming className="h-3 w-3 text-sky-500" />
                        )}
                        {c.call_type === "video" ? "تصویری" : c.call_type === "group" ? "گروهی" : "صوتی"} •{" "}
                        {formatTimeFa(c.created_at)}
                      </div>
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--zirra-muted)]">{c.duration_sec}s</span>
                </div>
              ))
            )}
          </div>
        )}

        {/* TAB: BOTS */}
        {navTab === "bots" && (
          <BotStudio
            onOpenBotChat={() => {
              setFolder("bots");
              setNavTab("chats");
              loadChats();
            }}
          />
        )}

        {/* TAB: SETTINGS */}
        {navTab === "settings" && (
          <SettingsDrawer
            me={me}
            lang={lang}
            onLangChange={(l) => {
              setLang(l);
              localStorage.setItem("zirra_lang", l);
            }}
            onUserUpdated={(u) => setMe(u)}
            onLogout={() => setMe(null)}
            hasPasscode={Boolean(passcode)}
            onSetPasscode={(pin) => {
              setPasscode(pin);
              if (pin) localStorage.setItem("zirra_pin", pin);
              else localStorage.removeItem("zirra_pin");
            }}
          />
        )}

        {/* TAB: NEWS FEED (inspired by Telegram-2026 screenshot #5) */}
        {navTab === "news" && (
          <NewsFeed
            onOpenChannel={(chatId) => {
              const found = chats.find((c) => c.id === chatId);
              if (found) {
                setNavTab("chats");
                selectChat(found);
              } else {
                setFolder("channels");
                setNavTab("chats");
                loadChats();
              }
            }}
          />
        )}

        {/* TAB: PROFILE (inspired by Telegram-2026 screenshot #2) */}
        {navTab === "profile" && (
          <ProfileView
            me={me}
            stories={stories}
            onUserUpdated={(u) => setMe(u)}
            onOpenSettings={() => setNavTab("settings")}
            onCreateStory={loadStories}
          />
        )}

        {/* Floating Liquid-Glass Bottom Bar */}
        <BottomNav active={navTab} onChange={setNavTab} unreadTotal={unreadTotal} me={me} />
      </aside>

      {/* Main Chat Pane */}
      <main
        className={`flex h-full min-w-0 flex-1 ${
          mobileShowingChat ? "flex" : "hidden md:flex"
        }`}
      >
        {activeChat ? (
          <>
            <ChatWindow
              chat={activeChat}
              me={me}
              messages={messages}
              onBackMobile={() => setMobileShowingChat(false)}
              onOpenProfile={() => setShowProfilePanel((s) => !s)}
              onMessageSent={(m) => {
                setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
                loadChats();
              }}
              onMessageUpdated={(m) => setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)))}
              onMessageDeleted={(id) =>
                setMessages((prev) => prev.map((x) => (x.id === id ? { ...x, is_deleted: true, text: "", media_url: null } : x)))
              }
              onStartCall={startCall}
              onRefreshChat={() => {
                loadMessages(activeChat.id);
                loadChats();
              }}
            />

            {showProfilePanel && (
              <ProfilePanel
                chat={activeChat}
                onBack={() => setShowProfilePanel(false)}
                onStartCall={(t) => startCall(t)}
              />
            )}
          </>
        ) : (
          <div className="zirra-chat-canvas flex flex-1 flex-col items-center justify-center p-6 text-center">
            <div className="max-w-sm rounded-3xl border border-white/40 bg-white/80 p-8 shadow-xl backdrop-blur-md dark:border-slate-700/60 dark:bg-slate-900/80">
              <div className="mb-4 flex justify-center">
                <ZirraLogo size={68} />
              </div>
              <h2 className="text-xl font-bold">به زیرا چت خوش آمدید</h2>
              <p className="mt-2 text-xs leading-relaxed text-[var(--zirra-muted)]">
                یک گفتگو از لیست انتخاب کنید یا گروه، کانال و ربات اختصاصی خودتان را بسازید.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2 text-[10px] font-bold">
                <span className="inline-flex items-center gap-1 rounded-full bg-neutral-900 px-3 py-1 text-white dark:bg-white dark:text-black">
                  <Sparkles className="h-3 w-3" /> 743 {tr(lang, "featuresCount")}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                  <Lock className="h-3 w-3" /> {tr(lang, "encrypted")}
                </span>
              </div>
            </div>
          </div>
        )}
      </main>

      {showCreateModal && (
        <CreateChatModal
          onClose={() => setShowCreateModal(false)}
          onCreated={async (chat) => {
            await loadChats();
            selectChat(chat);
          }}
        />
      )}

      {activeCall && <CallModal call={activeCall} onClose={() => setActiveCall(null)} />}

      {globalSearchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-20 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-[var(--zirra-border)] bg-[var(--zirra-surface)] p-4 shadow-2xl">
            <div className="flex items-center gap-2 border-b border-[var(--zirra-border)] pb-3">
              <Search className="h-4 w-4 text-[var(--zirra-muted)]" />
              <input
                autoFocus
                value={globalQuery}
                onChange={async (e) => {
                  const val = e.target.value;
                  setGlobalQuery(val);
                  if (val.trim().length >= 2) {
                    const res = await apiFetch<{ results: any[] }>(`/api/v1/messages/search?q=${encodeURIComponent(val)}`).catch(() => ({ results: [] }));
                    setGlobalResults(res.results || []);
                  } else {
                    setGlobalResults([]);
                  }
                }}
                placeholder={tr(lang, "globalSearch")}
                className="flex-1 bg-transparent text-sm outline-none"
              />
              <button onClick={() => setGlobalSearchOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-2 max-h-72 space-y-1 overflow-y-auto">
              {globalResults.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    const target = chats.find((c) => c.id === r.chat_id);
                    if (target) selectChat(target);
                    setGlobalSearchOpen(false);
                  }}
                  className="block w-full rounded-2xl p-2.5 text-right transition hover:bg-[var(--zirra-surface-2)]"
                >
                  <div className="text-xs font-bold">{r.chat_title}</div>
                  <div className="truncate text-[11px] text-[var(--zirra-muted)]">{r.text}</div>
                </button>
              ))}
              {globalQuery.trim().length >= 2 && globalResults.length === 0 && (
                <div className="py-6 text-center text-xs text-[var(--zirra-muted)]">—</div>
              )}
            </div>
          </div>
        </div>
      )}

      <ContactsModal
        open={showContactsModal}
        onClose={() => setShowContactsModal(false)}
        onOpenChatWithUser={async (uid) => {
          try {
            const res = await apiFetch<{ chat: Chat }>("/api/v1/chats", {
              method: "POST",
              body: JSON.stringify({ type: "private", peer_user_id: uid }),
            });
            if (res.chat) {
              setChats((prev) => (prev.some((c) => c.id === res.chat.id) ? prev : [res.chat, ...prev]));
              selectChat(res.chat);
            }
          } catch {}
        }}
      />
    </div>
  );
}
