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
  Search,
  ShieldAlert,
  Sparkles,
  Users,
  Video,
} from "lucide-react";
import { apiFetch, clearToken, formatTimeFa, getToken } from "@/lib/api";
import { CallItem, Chat, Message, SponsoredAd, Story, User } from "@/lib/types";
import { ZirraRealtimeClient } from "@/lib/ws";
import { AuthScreen } from "./AuthScreen";
import { BotStudio } from "./BotStudio";
import { BottomNav, NavTab } from "./BottomNav";
import { ActiveCallSession, CallModal } from "./CallModal";
import { ChatWindow } from "./ChatWindow";
import { CreateChatModal } from "./CreateModal";
import { ProfilePanel } from "./ProfilePanel";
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
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [mobileShowingChat, setMobileShowingChat] = useState(false);

  // Apply theme & accent attributes on root element
  useEffect(() => {
    if (!me) return;
    document.documentElement.setAttribute("data-theme", me.theme === "dark" ? "dark" : "light");
    document.documentElement.setAttribute("data-accent", me.accent_color || "ocean");
  }, [me?.theme, me?.accent_color]);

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

  const unreadTotal = chats.reduce((acc, c) => acc + (c.unread_count || 0), 0);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--zirra-bg)] text-[var(--zirra-text)]">
      {/* Sidebar Column */}
      <aside
        className={`relative flex h-full w-full flex-col border-l border-[var(--zirra-border)] bg-[var(--zirra-surface)] md:w-[340px] lg:w-[380px] ${
          mobileShowingChat ? "hidden md:flex" : "flex"
        }`}
      >
        {/* Branded Top Bar */}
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
              <div className="text-[10px] text-[var(--zirra-muted)]">
                {navTab === "chats"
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
            {me.is_admin && (
              <Link
                href="/admin"
                className="rounded-xl bg-slate-900 px-2.5 py-1.5 text-[10px] font-bold text-sky-300 transition hover:bg-sky-900"
                title="پنل مدیریت کل"
              >
                <ShieldAlert className="inline h-3.5 w-3.5" /> مدیریت
              </Link>
            )}
            <button
              onClick={() => setShowCreateModal(true)}
              className="rounded-xl p-2 text-[var(--zirra-muted)] transition hover:bg-[var(--zirra-surface-2)] hover:text-sky-600"
              title="گروه یا کانال جدید"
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

            {/* Folder Tabs */}
            <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--zirra-border)] px-3 py-2 text-[11px] font-semibold">
              {FOLDERS.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFolder(f.id)}
                  className={`shrink-0 rounded-full px-3 py-1 transition ${
                    folder === f.id
                      ? "bg-gradient-to-l from-sky-600 to-indigo-600 text-white shadow-sm"
                      : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* Chat List */}
            <div className="flex-1 overflow-y-auto px-2 py-1.5">
              {chats.map((chat) => {
                const isActive = activeChat?.id === chat.id;
                return (
                  <button
                    key={chat.id}
                    onClick={() => selectChat(chat)}
                    className={`mb-0.5 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-right transition ${
                      isActive
                        ? "bg-gradient-to-l from-sky-500 to-sky-600 text-white shadow-md shadow-sky-500/20"
                        : "hover:bg-[var(--zirra-surface-2)]"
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
                          {chat.last_message?.is_mine && (
                            <CheckCheck className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-white" : "text-emerald-500"}`} />
                          )}
                          <span className="truncate">{chat.last_message?.text || "بدون پیام"}</span>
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
              className="absolute bottom-20 left-4 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 text-white shadow-lg shadow-sky-600/35 transition hover:scale-110 active:scale-95"
              title="ایجاد گفتگوی جدید"
            >
              <MessageSquarePlus className="h-5 w-5" />
            </button>
          </>
        )}

        {/* TAB: CONTACTS */}
        {navTab === "contacts" && (
          <div className="flex-1 space-y-1 overflow-y-auto p-3">
            <div className="mb-2 flex items-center gap-1.5 px-1 text-xs font-bold text-[var(--zirra-muted)]">
              <Users className="h-4 w-4 text-sky-600" /> کاربران زیرا چت ({contacts.length})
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
          <SettingsDrawer me={me} onUserUpdated={(u) => setMe(u)} onLogout={() => setMe(null)} />
        )}

        {/* Animated Bottom Bar */}
        <BottomNav active={navTab} onChange={setNavTab} unreadTotal={unreadTotal} />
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
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-3 py-1 text-sky-700">
                  <Sparkles className="h-3 w-3" /> 253 قابلیت
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-emerald-700">
                  <Lock className="h-3 w-3" /> ZirraShield v1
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
    </div>
  );
}
