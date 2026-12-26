'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Auth from '@/components/Auth.js';
import BottomNav from '@/components/BottomNav.js';
import ChatList from '@/components/ChatList.js';
import ChatWindow from '@/components/ChatWindow.js';
import CallModal from '@/components/CallModal.js';
import Admin from '@/components/Admin.js';
import Settings from '@/components/Settings.js';
import { ContactsPage, CallsPage } from '@/components/SidePages.js';
import { StoriesPage, StoryComposer, StoryViewer } from '@/components/Stories.js';
import { ComposeModal, FeaturesModal, ForwardModal } from '@/components/Modals.js';
import ProfilePage from '@/components/ProfilePage.js';
import { Logo } from '@/components/icons.js';
import { Toasts } from '@/components/ui.js';
import { api, toast } from '@/lib/api.js';
import { makeT } from '@/lib/i18n.js';

function PinLock({ t, lang, onUnlock }) {
  const [pin, setPin] = useState('');
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true); setBad(false);
    try {
      const r = await api('/me/pin/verify', { method: 'POST', body: { pin } });
      if (r.verified) { onUnlock(); return; }
      setBad(true); setPin('');
    } catch { setBad(true); setPin(''); }
    finally { setBusy(false); }
  }
  return (
    <div className="pinlock-wrap">
      <div className="pinlock-card">
        <div className="logo-big"><Logo size={44} /></div>
        <h3 style={{ margin: '8px 0 4px' }}>{t('pinLock')}</h3>
        <p style={{ color: 'var(--text2)', fontSize: 13, marginTop: 0 }}>{t('enterPin')}</p>
        {bad && <div className="err-box">⚠️ {t('wrongPin')}</div>}
        <input className="input pin-input" dir="ltr" inputMode="numeric" autoFocus maxLength={8} type="password"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && pin.length >= 4 && submit()} placeholder="••••" />
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 10 }} disabled={busy || pin.length < 4} onClick={submit}>{t('unlock')}</button>
      </div>
    </div>
  );
}

export default function Home() {
  const [boot, setBoot] = useState('loading');
  const [setup, setSetup] = useState(null);
  const [me, setMe] = useState(null);
  const [chats, setChats] = useState([]);
  const [ads, setAds] = useState([]);
  const [tab, setTab] = useState('chats');
  const [selectedChatId, setSelectedChatId] = useState(null);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [messagesCache, setMessagesCache] = useState({});
  const [detailCache, setDetailCache] = useState({});
  const [typingMap, setTypingMap] = useState({});
  const [storyGroups, setStoryGroups] = useState([]);
  const [storyViewerIdx, setStoryViewerIdx] = useState(null);
  const [storyComposer, setStoryComposer] = useState(false);
  const [fullProfileId, setFullProfileId] = useState(null);
  const [pinDone, setPinDone] = useState(() => { try { return sessionStorage.getItem('zc_pin_ok') === '1'; } catch { return false; } });
  useEffect(() => {
    if (me && me.pinEnabled) {
      try {
        if (sessionStorage.getItem('zc_pin_user') !== String(me.id)) { sessionStorage.removeItem('zc_pin_ok'); setPinDone(false); }
      } catch {}
    }
  }, [me && me.id, me && me.pinEnabled]); // eslint-disable-line
  const [composeMode, setComposeMode] = useState(null);
  const [forwardMsg, setForwardMsg] = useState(null);
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [callInfo, setCallInfo] = useState(null);
  const [focusMsgId, setFocusMsgId] = useState(null);
  const [contactsRefresh, setContactsRefresh] = useState(0);
  const [callsRefresh, setCallsRefresh] = useState(0);
  const [sseOk, setSseOk] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);

  const lang = me?.lang || 'fa';
  const t = useMemo(() => makeT(lang), [lang]);
  const selectedIdRef = useRef(null);
  selectedIdRef.current = selectedChatId;
  const meRef = useRef(null);
  meRef.current = me;
  const callBusRef = useRef(null);
  const typingTsRef = useRef({});
  const chatsTimerRef = useRef(null);
  const readThrottleRef = useRef({});
  const deepLinkedRef = useRef(false);

  // ── theme / lang apply ──
  useEffect(() => {
    const th = me?.theme || {};
    const mode = th.mode || 'light';
    const dark = mode === 'dark' || (mode === 'auto' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.dataset.accent = th.accent || 'blue';
    document.documentElement.style.setProperty('--font-scale', th.fontSize === 'sm' ? '0.92' : th.fontSize === 'lg' ? '1.09' : '1');
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  }, [me?.theme, lang]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 901px)');
    const fn = () => setIsDesktop(mq.matches);
    fn();
    mq.addEventListener?.('change', fn);
    return () => mq.removeEventListener?.('change', fn);
  }, []);

  // ── boot ──
  useEffect(() => {
    (async () => {
      try { const s = await api('/setup'); setSetup(s); } catch {}
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
      try {
        const r = await api('/me');
        setMe(r.user);
      } catch {}
      setBoot('ready');
    })();
  }, []);

  const loadChats = useCallback(async () => {
    try {
      const r = await api('/chats');
      setChats(r.chats);
      setAds(r.ads || []);
      return r.chats;
    } catch { return []; }
  }, []);
  const loadStories = useCallback(async () => {
    try { const r = await api('/stories'); setStoryGroups(r.groups || []); } catch {}
  }, []);
  const debounceChats = useCallback(() => {
    clearTimeout(chatsTimerRef.current);
    chatsTimerRef.current = setTimeout(() => loadChats(), 220);
  }, [loadChats]);

  useEffect(() => {
    if (!me) return;
    loadChats();
    loadStories();
    // deep links ?u=username ?c=channel
    if (!deepLinkedRef.current) {
      deepLinkedRef.current = true;
      const sp = new URLSearchParams(window.location.search);
      const u = sp.get('u'), c = sp.get('c');
      (async () => {
        if (u) {
          try { const r = await api('/users/find', { method: 'POST', body: { query: u } }); setFullProfileId(r.user.id); } catch {}
        }
        if (c) {
          try {
            const r = await api('/chats/join', { method: 'POST', body: { username: c } });
            await loadChats();
            openChat(r.chat);
          } catch {}
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  // ── SSE ──
  useEffect(() => {
    if (!me) return;
    const es = new EventSource('/api/events');
    const upsert = (chatId, msg) => {
      if (!msg) return;
      setMessagesCache((prev) => {
        const cur = prev[chatId] || [];
        const ix = cur.findIndex((x) => x.id === msg.id);
        const next = ix >= 0 ? cur.map((x) => (x.id === msg.id ? msg : x)) : [...cur, msg];
        next.sort((a, b2) => (a.createdAt - b2.createdAt) || ((a.id > b2.id) ? 1 : -1));
        return { ...prev, [chatId]: next };
      });
    };
    es.onopen = () => setSseOk(true);
    es.onerror = () => setSseOk(false);
    es.onmessage = (ev) => {
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      const myId = meRef.current?.id;
      switch (data.type) {
        case 'message': {
          upsert(data.chatId, data.message);
          if (data.chatId === selectedIdRef.current && data.message && data.message.senderId !== myId) {
            const nowTs = Date.now();
            if (nowTs - (readThrottleRef.current[data.chatId] || 0) > 700) {
              readThrottleRef.current[data.chatId] = nowTs;
              api(`/chats/${data.chatId}/read`, { method: 'POST', body: { messageId: data.message.id } }).catch(() => {});
            }
          }
          debounceChats();
          break;
        }
        case 'message.updated': upsert(data.chatId, data.message); break;
        case 'message.deleted': {
          setMessagesCache((prev) => {
            const cur = prev[data.chatId] || [];
            const next = data.everyone
              ? cur.map((x) => (x.id === data.messageId ? { ...x, deleted: true, body: '', fileUrl: null } : x))
              : cur.filter((x) => x.id !== data.messageId);
            return { ...prev, [data.chatId]: next };
          });
          debounceChats();
          break;
        }
        case 'read': {
          setDetailCache((prev) => {
            const d = prev[data.chatId];
            if (!d) return prev;
            return { ...prev, [data.chatId]: { ...d, members: d.members.map((m) => (m.user.id === data.userId ? { ...m, lastReadMsgId: data.lastReadId } : m)) } };
          });
          debounceChats();
          break;
        }
        case 'typing': {
          typingTsRef.current[`${data.chatId}:${data.userId}`] = Date.now();
          setTypingMap((prev) => {
            const arr = new Set(prev[data.chatId] || []);
            arr.add(data.userId);
            return { ...prev, [data.chatId]: [...arr] };
          });
          break;
        }
        case 'chat.created':
        case 'chat.updated': {
          debounceChats();
          if (data.chatId === selectedIdRef.current) fetchDetail(data.chatId, true);
          break;
        }
        case 'chat.cleared': {
          if (data.chatId === selectedIdRef.current) { setMessagesCache((p) => ({ ...p, [data.chatId]: [] })); fetchDetail(data.chatId, true); }
          debounceChats();
          break;
        }
        case 'chat.left':
        case 'chat.deleted': {
          if (data.chatId === selectedIdRef.current) { setSelectedChatId(null); setMobileChatOpen(false); }
          debounceChats();
          break;
        }
        case 'call.ringing': {
          if (data.call) {
            setCallInfo((cur) => cur || {
              callId: data.call.id, other: { ...data.call.other, id: data.call.callerId, name: data.call.other?.direction === 'out' ? data.call.other.name : data.call.other?.name },
              type: data.call.type, chatId: data.call.chatId, direction: 'in',
            });
          }
          break;
        }
        case 'call.signal': callBusRef.current?.onSignal?.({ kind: data.kind, data: data.data }); break;
        case 'call.state': {
          callBusRef.current?.onState?.(data.call || { status: data.status });
          setCallsRefresh((v) => v + 1);
          debounceChats();
          break;
        }
        case 'story.new': loadStories(); break;
        case 'story.viewed': loadStories(); break;
        case 'report.new': if (meRef.current?.isAdmin) toast(lang === 'fa' ? '🚩 گزارش جدید ثبت شد' : '🚩 New report', 'flag'); break;
        default: break;
      }
    };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  // typing prune + presence + polling fallback
  useEffect(() => {
    if (!me) return;
    const prune = setInterval(() => {
      const nowTs = Date.now();
      let changed = false;
      for (const k of Object.keys(typingTsRef.current)) {
        if (nowTs - typingTsRef.current[k] > 4200) { delete typingTsRef.current[k]; changed = true; }
      }
      if (changed) {
        setTypingMap(() => {
          const out = {};
          for (const k of Object.keys(typingTsRef.current)) {
            const [cid, uid] = k.split(':');
            (out[cid] = out[cid] || []).push(Number(uid));
          }
          return out;
        });
      }
    }, 2000);
    const presence = setInterval(() => api('/presence', { method: 'POST', body: {} }).catch(() => {}), 20000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        api('/presence', { method: 'POST', body: {} }).catch(() => {});
        loadChats();
        if (selectedIdRef.current) fetchMessages(selectedIdRef.current, true);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(prune); clearInterval(presence); document.removeEventListener('visibilitychange', onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  useEffect(() => {
    if (!me || sseOk) return;
    const id = setInterval(() => {
      loadChats();
      if (selectedIdRef.current) fetchMessages(selectedIdRef.current, true);
    }, 12000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, sseOk]);

  // ── messages / detail ──
  const fetchMessages = useCallback(async (chatId, force = false) => {
    if (!force && messagesCache[chatId]) return messagesCache[chatId];
    try {
      const r = await api(`/chats/${chatId}/messages?limit=50`);
      setMessagesCache((p) => ({ ...p, [chatId]: force ? r.messages : (p[chatId] ? mergeMsgs(p[chatId], r.messages) : r.messages) }));
      return r.messages;
    } catch { return []; }
  }, [messagesCache]);

  const fetchDetail = useCallback(async (chatId, force = false) => {
    if (!force && detailCache[chatId]) return detailCache[chatId];
    try {
      const r = await api(`/chats/${chatId}`);
      setDetailCache((p) => ({ ...p, [chatId]: { chat: r.chat, members: r.members } }));
      return r;
    } catch { return null; }
  }, [detailCache]);

  async function markRead(chatId, msgs) {
    const list = msgs?.length ? msgs : messagesCache[chatId];
    const lastMine = [...(list || [])].reverse().find((m) => !m.deleted);
    if (lastMine) {
      try { await api(`/chats/${chatId}/read`, { method: 'POST', body: { messageId: lastMine.id } }); } catch {}
    }
  }

  const openChat = useCallback(async (chat, focusMsg = null) => {
    if (!chat) return;
    setSelectedChatId(chat.id);
    selectedIdRef.current = chat.id;
    setMobileChatOpen(true);
    setFocusMsgId(focusMsg);
    if (tab === 'admin') setTab('chats');
    const msgs = await fetchMessages(chat.id);
    fetchDetail(chat.id, true);
    markRead(chat.id, msgs);
    loadChats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadOlder(chatId) {
    const cur = messagesCache[chatId] || [];
    if (!cur.length) return 0;
    const first = cur[0];
    try {
      const r = await api(`/chats/${chatId}/messages?before=${first.id}&limit=50`);
      if (!r.messages.length) return 0;
      setMessagesCache((p) => ({ ...p, [chatId]: mergeMsgs(r.messages, p[chatId] || []) }));
      return r.messages.length;
    } catch { return 0; }
  }

  // ── message ops ──
  function upsertLocal(chatId, msg) {
    setMessagesCache((p) => {
      const cur = p[chatId] || [];
      const ix = cur.findIndex((x) => x.id === msg.id);
      const next = ix >= 0 ? cur.map((x) => (x.id === msg.id ? msg : x)) : [...cur, msg];
      next.sort((a, b) => (a.createdAt - b.createdAt) || ((a.id > b.id) ? 1 : -1));
      return { ...p, [chatId]: next };
    });
  }
  async function sendMessage(chatId, payload) {
    const tmpId = -Date.now();
    const tmp = {
      id: tmpId, chatId, type: payload.type || 'text', body: payload.body || '',
      fileUrl: payload.fileUrl || null, fileName: payload.fileName || null, fileMime: payload.fileMime || null,
      fileSize: payload.fileSize || 0, duration: payload.duration || 0, meta: payload.meta || {},
      poll: payload.type === 'poll' ? { question: payload.meta?.question, options: payload.meta?.options || [], counts: (payload.meta?.options || []).map(() => 0), myVotes: [], multiple: !!payload.meta?.multiple, total: 0 } : null,
      reactions: [], views: 0, mine: true, senderId: me.id,
      sender: { id: me.id, name: me.name }, replyTo: payload.replyTo ? (messagesCache[chatId] || []).find((m) => m.id === payload.replyTo) || null : null,
      createdAt: Date.now(), optimistic: true,
    };
    upsertLocal(chatId, tmp);
    try {
      const r = await api(`/chats/${chatId}/messages`, { method: 'POST', body: payload });
      setMessagesCache((p) => ({ ...p, [chatId]: (p[chatId] || []).filter((x) => x.id !== tmpId) }));
      upsertLocal(chatId, r.message);
      loadChats();
      markRead(chatId, null);
      return r.message;
    } catch (e) {
      setMessagesCache((p) => ({ ...p, [chatId]: (p[chatId] || []).filter((x) => x.id !== tmpId) }));
      throw e;
    }
  }
  async function editMessage(msg, body) {
    const r = await api(`/messages/${msg.id}`, { method: 'PATCH', body: { body } });
    upsertLocal(r.message.chatId, r.message);
  }
  async function deleteMessage(msg, everyone) {
    await api(`/messages/${msg.id}`, { method: 'DELETE', body: { everyone } });
    if (everyone) upsertLocal(msg.chatId, { ...msg, deleted: true, body: '', fileUrl: null });
    else setMessagesCache((p) => ({ ...p, [msg.chatId]: (p[msg.chatId] || []).filter((x) => x.id !== msg.id) }));
    loadChats();
  }
  async function reactToMessage(msg, emoji) {
    const r = await api(`/messages/${msg.id}/react`, { method: 'POST', body: { emoji } });
    upsertLocal(r.message.chatId, r.message);
  }
  async function votePoll(msg, idx) {
    const r = await api(`/messages/${msg.id}/poll/vote`, { method: 'POST', body: { optionIndex: idx } });
    upsertLocal(r.message.chatId, r.message);
  }
  async function doForward(chatIds) {
    for (const cid of chatIds) {
      try { await api(`/chats/${cid}/messages`, { method: 'POST', body: { forwardFromMessageId: forwardMsg.id } }); }
      catch {}
    }
    toast(lang === 'fa' ? 'بازارسال شد ↪' : 'Forwarded ↪', 'share');
    loadChats();
    if (chatIds.includes(selectedChatId)) fetchMessages(selectedChatId, true);
  }

  // ── calls ──
  async function startCall(other, type, chatId) {
    if (!other) return;
    if (callInfo) { toast(lang === 'fa' ? 'شما در تماس هستید' : 'You are in a call', 'phoneOff'); return; }
    try {
      const dmId = chatId || chats.find((c) => c.type === 'dm' && c.otherUser?.id === other.id)?.id || null;
      const r = await api('/calls', { method: 'POST', body: { calleeId: other.id, type, chatId: dmId } });
      setCallInfo({ callId: r.call.id, other, type, chatId: dmId, direction: 'out' });
    } catch (e) {
      toast(e.code === 'blocked' ? (lang === 'fa' ? 'کاربر مسدود شده است' : 'Blocked') : t('errorGeneric'), 'x');
    }
  }

  async function openDmForUser(user) {
    try {
      const r = await api('/chats/dm', { method: 'POST', body: { userId: user.id } });
      await loadChats();
      openChat(r.chat);
      return r.chat;
    } catch (e) {
      toast(e.code === 'blocked' ? (lang === 'fa' ? 'مسدود شده' : 'Blocked') : t('errorGeneric'), 'x');
      return null;
    }
  }

  async function replyToStory(user, text) {
    const chat = await openDmForUser(user);
    if (chat) {
      setTimeout(async () => {
        try { await sendMessage(chat.id, { type: 'text', body: text }); } catch {}
      }, 250);
    }
  }

  const selectedChat = chats.find((c) => c.id === selectedChatId) || detailCache[selectedChatId]?.chat || null;
  const selectedDetail = selectedChatId ? detailCache[selectedChatId] : null;
  const unreadTotal = chats.reduce((s, c) => s + (c.unread || 0), 0);
  const wallpaper = me?.theme?.wallpaper || 'telegram';

  if (boot === 'loading') {
    return (
      <div className="auth-wrap">
        <div style={{ textAlign: 'center', color: '#fff' }}>
          <div className="logo-big"><Logo size={46} /></div>
          <div className="spinner" style={{ margin: '18px auto', borderColor: 'rgba(255,255,255,.3)', borderTopColor: '#fff' }} />
          <b>ZiraChat | زیرا چت</b>
        </div>
      </div>
    );
  }
  if (!me) {
    return (
      <>
        <Auth t={t} lang={lang} setup={setup} onLoggedIn={(u) => { setMe(u); }} />
        <Toasts />
      </>
    );
  }

  const showAdminMain = tab === 'admin' && isDesktop && me.isAdmin;
  const sidebarTab = (tab === 'admin' && isDesktop) ? 'chats' : tab;

  return (
    <>
      <div className={'shell' + (mobileChatOpen ? ' chat-open' : '')}>
        <aside className="sidebar">
          {sidebarTab === 'chats' && (
            <ChatList
              me={me} chats={chats} ads={ads} t={t} lang={lang}
              selectedChatId={selectedChatId} typingMap={typingMap}
              onOpenChat={openChat} onOpenDm={(u) => openDmForUser(u)} onChanged={loadChats}
              storyGroups={storyGroups}
              onOpenStory={(i) => setStoryViewerIdx(i)}
              onCreateStory={() => setStoryComposer(true)}
              onNewDm={() => setComposeMode('dm')}
              onNewGroup={() => setComposeMode('group')}
              onNewChannel={() => setComposeMode('channel')}
              onOpenSettings={() => setTab('settings')}
              onOpenAdmin={() => setTab('admin')}
              onOpenSaved={() => {
                const s = chats.find((c) => c.type === 'saved');
                if (s) openChat(s);
              }}
            />
          )}
          {sidebarTab === 'calls' && (
            <CallsPage me={me} t={t} lang={lang} onCall={startCall} refreshKey={callsRefresh} />
          )}
          {sidebarTab === 'contacts' && (
            <ContactsPage
              me={me} t={t} lang={lang} refreshKey={contactsRefresh}
              onOpenChat={(c) => openChat(c)}
              onCall={startCall}
              onOpenUser={(u) => setFullProfileId(u.id)}
            />
          )}
          {sidebarTab === 'stories' && (
            <StoriesPage
              me={me} groups={storyGroups} t={t} lang={lang}
              onOpen={(i) => setStoryViewerIdx(i)}
              onCreate={() => setStoryComposer(true)}
              onRefresh={loadStories}
            />
          )}
          {sidebarTab === 'settings' && (
            <Settings
              me={me} t={t} lang={lang} setup={setup}
              onMeUpdated={setMe}
              onLogout={() => { setMe(null); setChats([]); setSelectedChatId(null); setMessagesCache({}); setDetailCache({}); }}
              onOpenAdmin={() => setTab('admin')}
              onOpenSaved={() => { const s = chats.find((c) => c.type === 'saved'); if (s) openChat(s); }}
            />
          )}
          {sidebarTab === 'admin' && me.isAdmin && <Admin me={me} t={t} lang={lang} />}
        </aside>

        <main className={'mainpane wp-' + wallpaper}>
          {showAdminMain ? (
            <Admin me={me} t={t} lang={lang} />
          ) : selectedChat ? (
            <ChatWindow
              key={selectedChat.id}
              chat={selectedChat}
              detail={selectedDetail}
              messages={messagesCache[selectedChat.id] || []}
              me={me} t={t} lang={lang}
              typingIds={typingMap[selectedChat.id] || []}
              focusMsgId={focusMsgId}
              onBack={() => setMobileChatOpen(false)}
              onSend={(payload) => sendMessage(selectedChat.id, payload)}
              onEditMsg={editMessage}
              onDeleteMsg={deleteMessage}
              onReact={reactToMessage}
              onVote={votePoll}
              onForward={(m) => setForwardMsg(m)}
              onCall={startCall}
              onOpenUser={(u) => setFullProfileId(u.id)}
              onLoadOlder={loadOlder}
              onChanged={() => { loadChats(); fetchDetail(selectedChat.id, true); }}
              onChannelView={async (mid) => {
                try { await api(`/messages/${mid}/view`, { method: 'POST', body: {} }); } catch {}
              }}
            />
          ) : (
            <div className="empty-state" style={{ margin: 'auto', maxWidth: 420 }}>
              <div className="logo-big" style={{ marginBottom: 16 }}><Logo size={44} /></div>
              <h2 style={{ margin: '0 0 6px' }}>{t('appName')}</h2>
              <p style={{ lineHeight: 1.9 }}>{t('selectChat')}</p>
              <p style={{ fontSize: 13.5 }}>{lang === 'fa' ? 'پیام‌رسان سریع و امن با ۴۰۳ قابلیت اختصاصی' : 'Fast & secure messenger with 403 proprietary features'}</p>
              <div style={{ display: 'flex', gap: 9, justifyContent: 'center', marginTop: 16, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={() => setComposeMode('dm')}>💬 {t('newMessage')}</button>
                {me.isAdmin && <button className="btn btn-ghost" onClick={() => setFeaturesOpen(true)}>✨ {t('allFeatures')}</button>}
              </div>
            </div>
          )}
        </main>
      </div>

      {!mobileChatOpen && (
        <BottomNav tab={tab} onChange={setTab} t={t} lang={lang} unreadTotal={unreadTotal} />
      )}

      {composeMode && (
        <ComposeModal
          mode={composeMode} me={me} t={t} lang={lang}
          onClose={() => setComposeMode(null)}
          onDone={async (chat) => { setComposeMode(null); await loadChats(); setContactsRefresh((v) => v + 1); openChat(chat); toast(lang === 'fa' ? 'ساخته شد 🎉' : 'Created 🎉', 'check'); }}
        />
      )}
      {fullProfileId && (
        <ProfilePage
          userId={fullProfileId} me={me} t={t} lang={lang} chats={chats}
          onClose={() => setFullProfileId(null)}
          onOpenDm={async (u) => { const c = await openDmForUser(u); return c; }}
          onCall={(u, type) => startCall(u, type)}
          onChanged={() => { loadChats(); setContactsRefresh((v) => v + 1); }}
          onOpenSettings={() => { setTab('settings'); setFullProfileId(null); }}
        />
      )}
      {me && me.pinEnabled && !pinDone && (
        <PinLock t={t} lang={lang} onUnlock={() => { try { sessionStorage.setItem('zc_pin_ok', '1'); sessionStorage.setItem('zc_pin_user', String(me.id)); } catch {} setPinDone(true); }} />
      )}
      {forwardMsg && (
        <ForwardModal msg={forwardMsg} chats={chats} t={t} lang={lang} onClose={() => setForwardMsg(null)} onForward={doForward} />
      )}
      <FeaturesModal open={featuresOpen} onClose={() => setFeaturesOpen(false)} t={t} lang={lang} />
      {storyViewerIdx !== null && storyGroups[storyViewerIdx] && (
        <StoryViewer
          groups={storyGroups} startIndex={storyViewerIdx} me={me} t={t} lang={lang}
          onClose={() => { setStoryViewerIdx(null); loadStories(); }}
          onReply={replyToStory}
          onChanged={() => loadStories()}
        />
      )}
      <StoryComposer
        open={storyComposer} onClose={() => setStoryComposer(false)} t={t} lang={lang}
        onPublished={() => { loadStories(); }}
      />
      {callInfo && (
        <CallModal
          info={callInfo} me={me} t={t} lang={lang} busRef={callBusRef}
          onClose={() => setCallInfo(null)}
          onEnded={() => { setCallsRefresh((v) => v + 1); loadChats(); }}
        />
      )}
      <Toasts />
    </>
  );
}

function mergeMsgs(a, b) {
  const seen = new Map();
  for (const m of [...(a || []), ...(b || [])]) seen.set(m.id, m);
  return [...seen.values()].sort((x, y) => (x.createdAt - y.createdAt) || ((x.id > y.id) ? 1 : -1));
}
