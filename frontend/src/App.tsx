import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken, setToken, Socket, faNum, fmtTime, fmtDate } from './api';
import { Installer, AuthScreen } from './auth';
import ChatWindow from './ChatWindow';
import { AdminPanel, ProfilePanel } from './panels';
import { CloudPanel, MarketPanel, SocialPanel, BotsPanel, AiPanel, OrgPanel } from './panels2';
import { Avatar, Icon, icons, Logo, Modal, Spinner, EmptyState } from './ui';

type View = 'chats' | 'social' | 'cloud' | 'bots' | 'ai' | 'market' | 'org' | 'admin' | 'profile';
interface Toast { id: number; msg: string; kind: 'ok' | 'err' | 'info' }

export default function App() {
  const [booted, setBooted] = useState(false);
  const [installed, setInstalled] = useState(true);
  const [me, setMe] = useState<any>(null);
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<View>('chats');
  const [chats, setChats] = useState<any[]>([]);
  const [folder, setFolder] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [listQ, setListQ] = useState('');
  const [incomingMsg, setIncomingMsg] = useState<any>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notifUnread, setNotifUnread] = useState(0);
  const [theme, setTheme] = useState(() => localStorage.getItem('zira_theme') || 'dark');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [stories, setStories] = useState<any[]>([]);
  const [storyViewer, setStoryViewer] = useState<{ g: number; i: number } | null>(null);
  const [storyCreate, setStoryCreate] = useState(false);
  const [profileFix, setProfileFix] = useState(false);
  const [rowMenu, setRowMenu] = useState('');

  const socketRef = useRef<Socket | null>(null);
  const chatsRef = useRef<any[]>([]);
  const selectedRef = useRef('');
  useEffect(() => { chatsRef.current = chats; }, [chats]);
  useEffect(() => { selectedRef.current = selectedId; }, [selectedId]);

  const notify = useCallback((msg: string, kind: 'ok' | 'err' | 'info' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t.slice(-3), { id, msg, kind }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4200);
  }, []);

  const featureOn = useCallback((k: string) => features[k] !== false, [features]);

  /* ---------- boot ---------- */
  const refreshMe = useCallback(async () => {
    try { const r: any = await api('GET', '/me'); setMe(r.user); if (r.user.username?.startsWith('u_')) setProfileFix(true); return r.user; }
    catch { setToken(''); setMe(null); return null; }
  }, []);

  useEffect(() => {
    document.body.dataset.theme = theme;
    localStorage.setItem('zira_theme', theme);
  }, [theme]);

  useEffect(() => {
    (async () => {
      try { const s: any = await api('GET', '/install/status'); setInstalled(s.installed); } catch { setInstalled(true); }
      try { const f: any = await api('GET', '/features'); const m: Record<string, boolean> = {}; f.features.forEach((x: any) => { m[x.key] = x.enabled; }); setFeatures(m); } catch {}
      if (getToken()) await refreshMe();
      setBooted(true);
    })();
  }, []); // eslint-disable-line

  const loadChats = useCallback(async () => {
    try { const r: any = await api('GET', `/chats?folder=${folder}`); setChats(r.chats); } catch {}
  }, [folder]);
  useEffect(() => { if (me) loadChats(); }, [me, loadChats]);

  const loadStories = useCallback(async () => {
    if (!featureOn('story.view')) return;
    try { const r: any = await api('GET', '/stories'); setStories(r.stories); } catch {}
  }, [featureOn]);
  useEffect(() => { if (me) loadStories(); }, [me, loadStories]);

  useEffect(() => {
    if (!me) return;
    api('GET', '/notifications').then((r: any) => setNotifUnread(r.unread || 0)).catch(() => {});
    // deep links: /join/:code , /u/:username , /chat/:id
    const path = location.pathname;
    const joinM = path.match(/^\/join\/(.+)$/); const uM = path.match(/^\/u\/(.+)$/); const chatM = path.match(/^\/chat\/(.+)$/);
    (async () => {
      try {
        if (joinM) { const r: any = await api('POST', `/join/${joinM[1]}`, {}); notify('به گفتگو پیوستید ✓'); setSelectedId(r.chat.id); history.replaceState({}, '', '/'); loadChats(); }
        else if (uM) { const r: any = await api('GET', `/users/${uM[1]}`); const dm: any = await api('POST', '/chats/dm', { user_id: r.user.id }); setSelectedId(dm.chat.id); history.replaceState({}, '', '/'); loadChats(); }
        else if (chatM) { setSelectedId(chatM[1]); history.replaceState({}, '', '/'); }
      } catch (e: any) { notify(e.message, 'err'); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  /* ---------- realtime ---------- */
  useEffect(() => {
    if (!me) return;
    const sock = new Socket();
    socketRef.current = sock;
    let chatRefreshTimer: any = null;
    sock.handler = (event, data) => {
      if (event === 'message:new' || event === 'message:sent') {
        setIncomingMsg({ kind: 'new', chat_id: data.chat_id, message: data, _t: Date.now() });
        clearTimeout(chatRefreshTimer); chatRefreshTimer = setTimeout(loadChats, 350);
        if (data.chat_id !== selectedRef.current && data.sender?.id !== me.id) {
          // soft notification via browser Notification if permitted
          if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
            new Notification('پیام جدید — زیرا همه', { body: String(data.body || 'رسانه').slice(0, 120), icon: '/icon.svg' });
          }
        }
      } else if (event === 'message:edited') setIncomingMsg({ kind: 'edited', chat_id: data.chat_id, message: data, _t: Date.now() });
      else if (event === 'message:deleted') { setIncomingMsg({ kind: 'deleted', chat_id: data.chat_id, data, _t: Date.now() }); loadChats(); }
      else if (event === 'message:reaction') setIncomingMsg({ kind: 'reaction', chat_id: data.chat_id, data, _t: Date.now() });
      else if (event === 'typing') setIncomingMsg({ kind: 'typing', chat_id: data.chat_id, data, _t: Date.now() });
      else if (event === 'message:read') setIncomingMsg({ kind: 'read', chat_id: data.chat_id, data, _t: Date.now() });
      else if (event === 'notification') { setNotifUnread(n => n + 1); notify(data.title || 'اعلان جدید', 'info'); }
      else if (event === 'story:new') loadStories();
      else if (event.startsWith('call:')) handleCallSignal(event, data);
    };
    sock.connect();
    const iv = setInterval(() => sock.send('ping', {}), 30000);
    return () => { clearInterval(iv); sock.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  const socketSend = useCallback((e: string, d: any) => socketRef.current?.send(e, d), []);

  /* ---------- calls (WebRTC) ---------- */
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const pendingRef = useRef<any[]>([]);
  const callIdRef = useRef('');
  const peerRef = useRef('');
  const camTrackRef = useRef<MediaStreamTrack | null>(null);
  const [incomingCall, setIncomingCall] = useState<any>(null);
  const [activeCall, setActiveCall] = useState<any>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [callConnected, setCallConnected] = useState(false);
  const ringRef = useRef<any>(null);

  const stopRing = () => { if (ringRef.current) { clearInterval(ringRef.current); ringRef.current = null; } };
  const startRing = () => {
    stopRing();
    try {
      const ctx = new AudioContext();
      const beep = () => {
        [0, 0.35].forEach((off) => {
          const o = ctx.createOscillator(); const g = ctx.createGain();
          o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
          g.gain.setValueAtTime(0.12, ctx.currentTime + off);
          g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + off + 0.25);
          o.start(ctx.currentTime + off); o.stop(ctx.currentTime + off + 0.3);
        });
      };
      beep(); ringRef.current = setInterval(beep, 2200);
    } catch {}
  };

  const setupPc = (peerId: string, callId: string) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pcRef.current = pc; peerRef.current = peerId; callIdRef.current = callId;
    pc.ontrack = (ev) => setRemoteStream(ev.streams[0]);
    pc.onicecandidate = (ev) => { if (ev.candidate) socketSend('call:signal', { call_id: callId, to: peerId, payload: { type: 'ice', candidate: ev.candidate } }); };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') setCallConnected(true);
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') { /* keep UI; user can hang up */ }
    };
    localRef.current?.getTracks().forEach(t => pc.addTrack(t, localRef.current!));
    return pc;
  };

  const processSignal = async (payload: any, from: string, callId: string) => {
    const pc = pcRef.current;
    if (!pc) { pendingRef.current.push({ payload, from, callId }); return; }
    try {
      if (payload.type === 'offer') {
        await pc.setRemoteDescription(payload.sdp);
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        socketSend('call:signal', { call_id: callId, to: from, payload: { type: 'answer', sdp: pc.localDescription } });
      } else if (payload.type === 'answer') await pc.setRemoteDescription(payload.sdp);
      else if (payload.type === 'ice' && payload.candidate) await pc.addIceCandidate(payload.candidate).catch(() => {});
    } catch (e) { console.warn('signal', e); }
  };

  const handleCallSignal = (event: string, data: any) => {
    if (event === 'call:incoming') {
      setIncomingCall({ call_id: data.call_id, type: data.type, from: data.from, chat_id: data.chat_id });
      startRing();
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    } else if (event === 'call:signal') {
      const payload = data.payload || {};
      if (payload.type === 'hangup') { endCallLocal(); return; }
      processSignal(payload, data.from, data.call_id);
    } else if (event === 'call:ended') { endCallLocal(); notify('تماس پایان یافت', 'info'); }
    else if (event === 'call:answered') setCallConnected(true);
  };

  const startCall = async (peerId: string, type: 'audio' | 'video', chatId: string) => {
    if (!featureOn(type === 'video' ? 'call.video' : 'call.voice') && type === 'video') { notify('تماس تصویری در Feature Registry غیرفعال است', 'err'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: type === 'video' ? { facingMode: 'user' } : false });
      localRef.current = stream; setLocalStream(stream);
      if (type === 'video') camTrackRef.current = stream.getVideoTracks()[0] || null;
      const r: any = await api('POST', '/calls', { callee_id: peerId, chat_id: chatId, type });
      const pc = setupPc(peerId, r.call_id);
      setActiveCall({ call_id: r.call_id, type, peerId, muted: false, camOff: false, sharing: false, startedAt: Date.now() });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socketSend('call:signal', { call_id: r.call_id, to: peerId, payload: { type: 'offer', sdp: pc.localDescription } });
      notify('در حال زنگ خوردن…');
    } catch (e: any) { notify(e.message || 'دسترسی به دوربین/میکروفون ممکن نیست', 'err'); cleanupStream(); }
  };

  const acceptCall = async () => {
    if (!incomingCall) return;
    stopRing();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: incomingCall.type === 'video' ? { facingMode: 'user' } : false });
      localRef.current = stream; setLocalStream(stream);
      if (incomingCall.type === 'video') camTrackRef.current = stream.getVideoTracks()[0] || null;
      await api('POST', `/calls/${incomingCall.call_id}/answer`, {});
      setupPc(incomingCall.from.id, incomingCall.call_id);
      setActiveCall({ call_id: incomingCall.call_id, type: incomingCall.type, peerId: incomingCall.from.id, peerName: incomingCall.from.display_name, muted: false, camOff: false, sharing: false, startedAt: Date.now() });
      const queued = pendingRef.current.splice(0);
      for (const q of queued) processSignal(q.payload, q.from, q.callId);
      setIncomingCall(null);
    } catch (e: any) { notify(e.message || 'خطا در برقراری تماس', 'err'); }
  };

  const cleanupStream = () => {
    localRef.current?.getTracks().forEach(t => t.stop());
    localRef.current = null; setLocalStream(null); setRemoteStream(null);
    try { pcRef.current?.close(); } catch {}
    pcRef.current = null; pendingRef.current = []; callConnected && setCallConnected(false);
  };
  const endCallLocal = () => {
    stopRing(); setIncomingCall(null); setActiveCall(null); setCallConnected(false); cleanupStream();
  };
  const hangup = async (status = 'ended') => {
    stopRing();
    const cid = activeCall?.call_id || incomingCall?.call_id || callIdRef.current;
    const peer = activeCall?.peerId || incomingCall?.from?.id || peerRef.current;
    if (peer && cid) socketSend('call:signal', { call_id: cid, to: peer, payload: { type: 'hangup' } });
    if (cid) { try { await api('POST', `/calls/${cid}/end`, { status }); } catch {} }
    endCallLocal();
  };

  const toggleTrack = (kind: 'audio' | 'video') => {
    const tracks = localRef.current?.getAudioTracks ? (kind === 'audio' ? localRef.current.getAudioTracks() : localRef.current.getVideoTracks()) : [];
    tracks.forEach(t => { t.enabled = !t.enabled; });
    if (kind === 'audio') setActiveCall({ ...activeCall, muted: tracks[0] ? !tracks[0].enabled : false });
    else setActiveCall({ ...activeCall, camOff: tracks[0] ? !tracks[0].enabled : false });
    setLocalStream(localRef.current);
  };
  const toggleScreen = async () => {
    if (!pcRef.current || !activeCall) return;
    try {
      if (!activeCall.sharing) {
        const ds = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const track = ds.getVideoTracks()[0];
        const sender = pcRef.current.getSenders().find(s => s.track?.kind === 'video');
        if (sender) await sender.replaceTrack(track);
        track.onended = () => toggleScreen();
        setActiveCall({ ...activeCall, sharing: true });
      } else {
        const sender = pcRef.current.getSenders().find(s => s.track?.kind === 'video');
        if (sender && camTrackRef.current) await sender.replaceTrack(camTrackRef.current);
        setActiveCall({ ...activeCall, sharing: false });
      }
    } catch (e: any) { notify('اشتراک صفحه ممکن نشد', 'err'); }
  };

  /* ---------- navigation helpers ---------- */
  const selectedChat = chats.find(c => c.id === selectedId) || null;
  const openChatById = useCallback(async (id: string) => {
    if (!id) { setSelectedId(''); return; }
    if (id.startsWith('dm:')) {
      try { const r: any = await api('POST', '/chats/dm', { user_id: id.slice(3) }); setView('chats'); setSelectedId(r.chat.id); loadChats(); return; }
      catch (e: any) { notify(e.message, 'err'); return; }
    }
    setView('chats');
    if (!chatsRef.current.some(c => c.id === id)) await loadChats();
    setSelectedId(id);
  }, [loadChats, notify]);

  const handleAuthDone = (token: string) => {
    setToken(token);
    refreshMe().then(() => notify('خوش آمدید 👋'));
  };

  if (!booted) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4" style={{ background: '#071a13' }}>
        <Logo size={72} />
        <div className="w-10 h-10 rounded-full border-4 border-emerald-500/25 border-t-emerald-400 animate-spin" />
        <p className="text-sm opacity-70">زیرا همه — ارتباطی فراتر از پیام‌رسانی</p>
      </div>
    );
  }
  if (!installed && !me) return <Installer onDone={(token) => { setInstalled(true); handleAuthDone(token); }} />;
  if (!me) return <AuthScreen onDone={handleAuthDone} />;

  const isAdmin = me.role === 'owner' || me.role === 'admin';
  const rail: { key: View; icon: string; label: string; show?: boolean }[] = [
    { key: 'chats', icon: icons.chat, label: 'گفتگوها' },
    { key: 'social', icon: icons.compass, label: 'اجتماعی', show: featureOn('social.feed') },
    { key: 'cloud', icon: icons.cloud, label: 'ابری', show: featureOn('cloud.files') },
    { key: 'bots', icon: icons.bot, label: 'ربات‌ها', show: featureOn('bot.create') },
    { key: 'ai', icon: icons.sparkles, label: 'هوش مصنوعی', show: featureOn('ai.chat') },
    { key: 'market', icon: icons.wallet, label: 'بازار', show: featureOn('market.wallet') },
    { key: 'org', icon: icons.briefcase, label: 'سازمان', show: featureOn('org.workspace') },
    { key: 'admin', icon: icons.shield, label: 'مدیریت', show: isAdmin },
  ];

  return (
    <div className="h-full flex" dir="rtl">
      {/* rail (desktop) */}
      <aside className="hidden md:flex flex-col items-center gap-1 py-3 px-2 glass z-20" style={{ borderRadius: 0, width: 68 }}>
        <Logo size={44} />
        <div className="mt-4 flex flex-col gap-1 items-center">
          {rail.filter(r => r.show !== false).map(r => (
            <button key={r.key} title={r.label} onClick={() => setView(r.key)} className={`icon-btn !w-12 !h-12 !rounded-2xl relative ${view === r.key ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-900/40' : 'text-emerald-200/70'}`}>
              <Icon d={r.icon} size={22} />
              {r.key === 'chats' && chats.reduce((a, c) => a + (c.unread_count || 0), 0) > 0 && (
                <span className="absolute -top-1 -left-1 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-5 h-5 flex items-center justify-center px-1">{faNum(chats.reduce((a, c) => a + (c.unread_count || 0), 0))}</span>
              )}
            </button>
          ))}
        </div>
        <div className="mt-auto flex flex-col items-center gap-1.5">
          <button className="icon-btn" title={theme === 'dark' ? 'حالت روشن' : 'حالت تاریک'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon d={theme === 'dark' ? icons.sun : icons.moon} /></button>
          <button onClick={() => setView('profile')} title="پروفایل"><Avatar user={me} size={42} /></button>
          {notifUnread > 0 && <button className="chip text-[10px]" onClick={async () => { await api('POST', '/notifications/read-all', {}); setNotifUnread(0); notify('اعلان‌ها خوانده شد'); }}>{faNum(notifUnread)} اعلان</button>}
        </div>
      </aside>

      {/* main */}
      <main className="flex-1 flex min-w-0 relative">
        {view === 'chats' && (
          <>
            {/* list */}
            <section className={`${selectedId ? 'hidden sm:flex' : 'flex'} w-full sm:w-[380px] flex-none flex-col border-l border-white/5`} style={{ background: 'rgba(6,24,17,.55)' }}>
              <header className="px-4 pt-3 pb-2">
                <div className="flex items-center gap-2">
                  <span className="md:hidden"><Logo size={36} /></span>
                  <div className="flex-1 min-w-0">
                    <h1 className="font-extrabold leading-6">زیرا همه</h1>
                    <p className="text-[11px] opacity-55 truncate">{me.display_name} {me.role === 'owner' && '· مالک سیستم'}</p>
                  </div>
                  <button className="icon-btn" title="جستجوی سراسری" onClick={() => setSearchOpen(true)}><Icon d={icons.search} /></button>
                  <button className="icon-btn md:hidden" title={theme === 'dark' ? 'روشن' : 'تاریک'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><Icon d={theme === 'dark' ? icons.sun : icons.moon} /></button>
                  <button className="icon-btn !bg-emerald-500 text-white hover:!bg-emerald-400" title="گفتگوی جدید" onClick={() => setNewChatOpen(true)}><Icon d={icons.plus} /></button>
                </div>
                <input className="field mt-2.5 !py-2" placeholder="جستجو در گفتگوها…" value={listQ} onChange={(e) => setListQ(e.target.value)} />
                <div className="flex gap-1.5 mt-2.5 overflow-x-auto scroll-thin pb-1">
                  {[['all', 'همه'], ['unread', 'خوانده‌نشده'], ['groups', 'گروه‌ها'], ['channels', 'کانال‌ها'], ['archived', 'آرشیو']].map(([k, l]) => (
                    <button key={k} className={`chip ${folder === k ? 'active' : ''}`} onClick={() => setFolder(k)}>{l}</button>
                  ))}
                  <button className="chip" onClick={async () => { const r: any = await api('POST', '/chats/saved', {}); setSelectedId(r.chat.id); }}>🔖 ذخیره‌شده‌ها</button>
                </div>
                {/* mobile panel shortcuts */}
                <div className="flex md:hidden gap-1.5 mt-1 overflow-x-auto scroll-thin pb-1">
                  {rail.filter(r => r.key !== 'chats' && r.show !== false).map(r => (
                    <button key={r.key} className="chip inline-flex items-center gap-1" onClick={() => setView(r.key)}><Icon d={r.icon} size={13} />{r.label}</button>
                  ))}
                </div>
              </header>

              {featureOn('story.view') && (
                <div className="px-3 pb-2 flex gap-3 overflow-x-auto scroll-thin flex-none">
                  <button className="flex flex-col items-center gap-1 flex-none" onClick={() => setStoryCreate(true)}>
                    <span className="relative"><Avatar user={me} size={52} /><span className="absolute bottom-0 left-0 bg-emerald-500 text-white w-5 h-5 rounded-full flex items-center justify-center border-2 border-[#06231a]"><Icon d={icons.plus} size={12} /></span></span>
                    <span className="text-[10px] opacity-70">استوری من</span>
                  </button>
                  {stories.map((g: any, gi: number) => (
                    <button key={g.user?.id} className="flex flex-col items-center gap-1 flex-none" onClick={() => { setStoryViewer({ g: gi, i: 0 }); }}>
                      <span className="rounded-full p-[2.5px] bg-gradient-to-bl from-emerald-400 via-teal-400 to-lime-300"><Avatar user={g.user} size={52} /></span>
                      <span className="text-[10px] opacity-70 max-w-[60px] truncate">{g.user?.display_name}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto scroll-thin px-2 pb-24 md:pb-3">
                {chats.filter(c => !listQ || c.title.includes(listQ)).map(c => {
                  const last: any = c.last_message;
                  const snippet = last ? last.type === 'system' ? last.body : last.sender?.id === me.id ? 'شما: ' + (last.body || last.file?.name || 'رسانه') : (last.body || last.file?.name || (last.type === 'voice' ? 'پیام صوتی' : last.type === 'location' ? 'موقعیت' : last.type === 'poll' ? 'نظرسنجی' : last.type === 'contact' ? 'مخاطب' : 'رسانه'))
                    : 'هنوز پیامی نیست';
                  return (
                    <div key={c.id} className={`relative flex items-center gap-3 rounded-2xl px-2.5 py-2.5 cursor-pointer transition ${selectedId === c.id ? 'bg-emerald-500/18 ring-1 ring-emerald-500/40' : 'hover:bg-white/5'} ${rowMenu === c.id ? 'bg-white/8' : ''}`}
                      onClick={() => setSelectedId(c.id)}>
                      <span className="relative flex-none">
                        <Avatar user={c.other_user} chat={c.type !== 'dm' ? c : undefined} size={50} />
                        {c.other_user?.is_online && <span className="absolute bottom-0 left-0 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#06231a]" />}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm flex items-center gap-1.5">
                          <span className="truncate">{c.title}</span>
                          {c.other_user?.is_verified && <span className="text-emerald-400 text-xs flex-none">✓</span>}
                          {c.type === 'channel' && <span className="text-[9px] bg-emerald-500/25 text-emerald-300 rounded-full px-1.5 py-0.5 flex-none">کانال</span>}
                          {c.type === 'group' && <span className="text-[9px] bg-sky-500/25 text-sky-300 rounded-full px-1.5 py-0.5 flex-none">گروه</span>}
                          {c.pinned && <span className="text-emerald-400/80 flex-none"><Icon d={icons.pin} size={12} /></span>}
                        </p>
                        <p className={`text-xs truncate ${c.unread_count ? 'font-bold opacity-90' : 'opacity-55'}`}>
                          {c.draft ? <span className="text-red-300">پیش‌نویس: {c.draft}</span> : snippet}
                          {c.muted ? ' · بی‌صدا' : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 flex-none">
                        <span className="text-[10px] opacity-55">{last ? (sameDay(last.created_at) ? fmtTime(last.created_at) : fmtDate(last.created_at)) : ''}</span>
                        {c.unread_count > 0 && !c.muted && <span className="bg-emerald-500 text-white text-[11px] font-bold rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center">{faNum(c.unread_count)}</span>}
                        {c.muted && c.unread_count > 0 && <span className="bg-white/20 text-[11px] font-bold rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center">{faNum(c.unread_count)}</span>}
                      </div>
                      <button className="icon-btn !w-7 !h-7 opacity-50 flex-none" onClick={(e) => { e.stopPropagation(); setRowMenu(rowMenu === c.id ? '' : c.id); }} aria-label="گزینه‌ها"><Icon d="M12 5h.01M12 12h.01M12 19h.01" size={17} /></button>
                      {rowMenu === c.id && (
                        <div className="absolute left-2 top-full z-30 glass rounded-2xl p-1.5 flex flex-col text-sm w-44 shadow-2xl" style={{ background: 'rgba(8,32,22,.97)' }} onClick={(e) => e.stopPropagation()}>
                          <RowAct label={c.pinned ? 'برداشتن سنجاق' : 'سنجاق بالا'} onClick={() => pref(c.id, { pinned: !c.pinned })} />
                          <RowAct label={c.muted ? 'با صدا کردن' : 'بی‌صدا'} onClick={() => pref(c.id, { muted: !c.muted })} />
                          <RowAct label={c.archived ? 'خارج از آرشیو' : 'آرشیو'} onClick={() => pref(c.id, { archived: !c.archived })} />
                          <RowAct label="خوانده‌نشده علامت بزن" onClick={() => pref(c.id, { mark_unread: true })} />
                          <RowAct label="اطلاعات گفتگو" onClick={() => { setRowMenu(''); setSelectedId(c.id); setInfoOpen(true); }} />
                        </div>
                      )}
                    </div>
                  );
                })}
                {!chats.length && (
                  <EmptyState icon={icons.chat} title="گفتگویی ندارید" subtitle="با دکمه + یک گفتگوی خصوصی شروع کنید، گروه یا کانال بسازید، یا با لینک دعوت وارد شوید." action={<button className="btn-primary" onClick={() => setNewChatOpen(true)}>شروع گفتگو</button>} />
                )}
              </div>
            </section>

            {/* chat area */}
            <section className={`${selectedId ? 'flex' : 'hidden sm:flex'} flex-1 flex-col min-w-0 pb-16 md:pb-0`}>
              {selectedChat ? (
                <>
                  <div className="flex items-center px-3 py-1.5 glass" style={{ borderRadius: 0 }}>
                    <span className="text-xs opacity-60 flex-1 truncate">{selectedChat.description || ''}</span>
                    <button className="chip text-[11px]" onClick={() => setInfoOpen(true)}>اطلاعات گفتگو</button>
                    {selectedChat.type === 'dm' && selectedChat.locked === false && <button className="chip text-[11px] mr-1.5" onClick={() => lockCurrent()}>🔒 قفل گفتگو</button>}
                  </div>
                  <ChatWindow
                    chat={selectedChat} me={me} socketSend={socketSend} notify={notify}
                    onOpenChat={openChatById} onCall={startCall} onChatChanged={loadChats}
                    incomingMsg={incomingMsg} featureOn={featureOn}
                  />
                </>
              ) : (
                <div className="flex-1 wallpaper flex flex-col items-center justify-center text-center p-8">
                  <Logo size={96} />
                  <h2 className="text-2xl font-extrabold mt-4">به زیرا همه خوش آمدید</h2>
                  <p className="text-sm opacity-65 mt-1 max-w-md leading-7">ارتباطی فراتر از پیام‌رسانی — گفتگو، گروه، کانال، تماس، ربات و هوش مصنوعی در یک پلتفرم.</p>
                  <div className="flex gap-2 mt-5 flex-wrap justify-center">
                    <button className="btn-primary" onClick={() => setNewChatOpen(true)}>شروع گفتگو</button>
                    <button className="btn-ghost" onClick={() => setStoryCreate(true)}>ساخت استوری</button>
                    <button className="btn-ghost" onClick={() => setSearchOpen(true)}>جستجوی سراسری</button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}

        {view === 'social' && <SocialPanel me={me} notify={notify} />}
        {view === 'cloud' && <CloudPanel notify={notify} />}
        {view === 'bots' && <BotsPanel notify={notify} openChat={(c) => { setView('chats'); loadChats().then(() => setSelectedId(c.id)); }} />}
        {view === 'ai' && <AiPanel notify={notify} currentChatId={selectedId || undefined} />}
        {view === 'market' && <MarketPanel notify={notify} refreshMe={refreshMe} />}
        {view === 'org' && <OrgPanel notify={notify} />}
        {view === 'admin' && isAdmin && <AdminPanel notify={notify} />}
        {view === 'profile' && <ProfilePanel me={me} notify={notify} refreshMe={refreshMe} socketSend={socketSend} />}
      </main>

      {/* mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 glass flex justify-around py-1.5" style={{ borderRadius: 0, background: 'rgba(6,24,17,.92)', paddingBottom: 'max(.4rem, env(safe-area-inset-bottom))' }}>
        {([
          ['chats', icons.chat, 'گفتگو'], ['social', icons.compass, 'اجتماعی'], ['cloud', icons.cloud, 'ابری'], ['ai', icons.sparkles, 'AI'], ['profile', icons.user, 'پروفایل'],
        ] as [View, string, string][]).map(([k, ic, label]) => (
          <button key={k} onClick={() => setView(k)} className={`flex flex-col items-center gap-0.5 text-[10px] px-2 py-1 rounded-xl ${view === k ? 'text-emerald-300' : 'opacity-65'}`}>
            <Icon d={ic} size={21} />{label}
            {k === 'chats' && chats.reduce((a, c) => a + (c.unread_count || 0), 0) > 0 && <span className="absolute -mt-1 mr-6 bg-red-500 text-white text-[9px] font-bold rounded-full min-w-4 h-4 flex items-center justify-center px-0.5">{faNum(chats.reduce((a, c) => a + (c.unread_count || 0), 0))}</span>}
          </button>
        ))}
        <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center gap-0.5 text-[10px] px-2 py-1 rounded-xl opacity-65"><Icon d={icons.grid} size={21} />بیشتر</button>
      </nav>

      {/* toasts */}
      <div className="fixed top-3 inset-x-0 z-[90] flex flex-col items-center gap-2 pointer-events-none px-4">
        {toasts.map(t => (
          <div key={t.id} className={`anim-pop pointer-events-auto rounded-full px-4 py-2.5 text-sm font-bold shadow-2xl flex items-center gap-2 ${t.kind === 'err' ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'}`}>
            <Icon d={t.kind === 'err' ? icons.x : icons.check} size={16} />{t.msg}
          </div>
        ))}
      </div>

      {/* incoming call */}
      {incomingCall && !activeCall && (
        <div className="fixed inset-0 z-[80] modal-bg flex items-center justify-center p-4">
          <div className="glass card p-6 w-full max-w-sm text-center anim-pop" style={{ background: 'rgba(8,32,22,.96)' }}>
            <div className="pulse-ring w-24 h-24 mx-auto rounded-full"><Avatar user={incomingCall.from} size={96} /></div>
            <h3 className="font-extrabold text-xl mt-3">{incomingCall.from?.display_name}</h3>
            <p className="text-sm opacity-65">تماس {incomingCall.type === 'video' ? 'تصویری' : 'صوتی'} ورودی…</p>
            <div className="flex justify-center gap-3 mt-5">
              <button className="w-14 h-14 rounded-full bg-red-500 text-white flex items-center justify-center rotate-[135deg] hover:bg-red-400 transition" onClick={() => hangup('rejected')} aria-label="رد تماس"><Icon d={icons.phone} size={24} /></button>
              <button className="w-14 h-14 rounded-full bg-emerald-500 text-white flex items-center justify-center pulse-ring hover:bg-emerald-400 transition" onClick={acceptCall} aria-label="پاسخ"><Icon d={icons.phone} size={24} /></button>
            </div>
          </div>
        </div>
      )}

      {/* active call */}
      {activeCall && (
        <div className="fixed inset-0 z-[80] bg-[#04120c] flex flex-col">
          <div className="flex-1 relative flex items-center justify-center p-3 gap-3 flex-wrap">
            {activeCall.type === 'video' || remoteStream?.getVideoTracks().length ? (
              <>
                <video ref={(el) => { if (el && remoteStream) el.srcObject = remoteStream; }} autoPlay playsInline className="call-video rounded-3xl max-h-full w-full sm:w-auto aspect-video shadow-2xl" />
                {localStream && <video ref={(el) => { if (el) el.srcObject = localStream; }} autoPlay playsInline muted className="call-video rounded-2xl w-32 sm:w-44 aspect-[3/4] absolute bottom-24 left-4 shadow-xl border border-white/20 -scale-x-100" style={{ transform: 'scaleX(-1)' }} />}
              </>
            ) : (
              <div className="text-center">
                <div className="pulse-ring w-28 h-28 mx-auto rounded-full"><Avatar user={{ display_name: activeCall.peerName || 'مخاطب' }} size={112} /></div>
                <h3 className="font-extrabold text-xl mt-3">{activeCall.peerName || 'در حال تماس…'}</h3>
                <p className="text-sm opacity-65">{callConnected ? 'متصل' : 'در حال اتصال…'}</p>
              </div>
            )}
          </div>
          <div className="pb-8 pt-2 flex justify-center gap-2.5 flex-wrap px-3">
            <CallBtn icon={icons.mic} off={activeCall.muted} label={activeCall.muted ? 'روشن' : 'بی‌صدا'} onClick={() => toggleTrack('audio')} />
            {activeCall.type === 'video' && <CallBtn icon={icons.video} off={activeCall.camOff} label="دوربین" onClick={() => toggleTrack('video')} />}
            {featureOn('call.screen') && <CallBtn icon={icons.share} off={false} active={activeCall.sharing} label="صفحه" onClick={toggleScreen} />}
            <button className="w-14 h-14 rounded-full bg-red-500 text-white flex items-center justify-center rotate-[135deg] hover:bg-red-400 transition shadow-lg" onClick={() => hangup('ended')} aria-label="قطع تماس"><Icon d={icons.phone} size={24} /></button>
          </div>
          <p className="absolute top-3 right-4 text-xs bg-black/40 text-white rounded-full px-3 py-1.5">{callConnected ? '● متصل (WebRTC)' : 'در حال برقراری اتصال WebRTC…'}</p>
        </div>
      )}

      {newChatOpen && <NewChatModal notify={notify} onClose={() => setNewChatOpen(false)} onOpen={openChatById} />}
      {searchOpen && <GlobalSearchModal notify={notify} onClose={() => setSearchOpen(false)} onOpen={openChatById} goView={(v: any) => { setSearchOpen(false); setView(v as View); }} />}
      {moreOpen && (
        <Modal title="دسترسی سریع" onClose={() => setMoreOpen(false)}>
          <div className="grid grid-cols-3 gap-2.5">
            {rail.filter(r => r.show !== false).map(r => (
              <button key={r.key} className="glass rounded-2xl p-3 flex flex-col items-center gap-1.5 text-xs hover:ring-1 hover:ring-emerald-400 transition" onClick={() => { setView(r.key); setMoreOpen(false); }}>
                <span className="text-emerald-300"><Icon d={r.icon} size={24} /></span>{r.label}
              </button>
            ))}
            <button className="glass rounded-2xl p-3 flex flex-col items-center gap-1.5 text-xs" onClick={() => { setView('profile'); setMoreOpen(false); }}><Avatar user={me} size={26} />پروفایل</button>
            <button className="glass rounded-2xl p-3 flex flex-col items-center gap-1.5 text-xs" onClick={() => { api('POST', '/auth/logout', {}).finally(() => { setToken(''); location.reload(); }); }}><span className="text-red-300"><Icon d={icons.logout} size={24} /></span>خروج</button>
          </div>
          <div className="mt-4 space-y-1.5 text-sm">
            <button className="btn-ghost w-full text-right" onClick={async () => { try { const r: any = await api('POST', '/chats/saved', {}); setView('chats'); setSelectedId(r.chat.id); setMoreOpen(false); } catch {} }}>🔖 پیام‌های ذخیره‌شده</button>
            <button className="btn-ghost w-full text-right" onClick={async () => { await api('POST', '/notifications/read-all', {}); setNotifUnread(0); setMoreOpen(false); }}>🔔 خواندن همه اعلان‌ها</button>
          </div>
        </Modal>
      )}

      {infoOpen && selectedChat && (
        <ChatInfoModal chat={selectedChat} me={me} notify={notify} onClose={() => setInfoOpen(false)} onChanged={() => { loadChats(); setInfoOpen(false); }} onLeft={() => { setInfoOpen(false); setSelectedId(''); loadChats(); }} />
      )}

      {storyViewer && (
        <StoryViewer stories={stories} state={storyViewer} setState={setStoryViewer} me={me} notify={notify} onReply={(chatId: any) => { setStoryViewer(null); setView('chats'); openChatById(chatId); }} />
      )}
      {storyCreate && <CreateStoryModal notify={notify} onClose={() => setStoryCreate(false)} onDone={() => { setStoryCreate(false); loadStories(); }} />}

      {profileFix && (
        <Modal title="تکمیل پروفایل" onClose={() => setProfileFix(false)}>
          <ProfileFixForm me={me} notify={notify} done={async () => { setProfileFix(false); await refreshMe(); }} />
        </Modal>
      )}
    </div>
  );

  async function pref(chatId: string, body: any) {
    try { await api('POST', `/chats/${chatId}/prefs`, body); setRowMenu(''); loadChats(); }
    catch (e: any) { notify(e.message, 'err'); }
  }
  async function lockCurrent() {
    if (!selectedChat) return;
    const pin = prompt('PIN چهار تا هشت رقمی برای این گفتگو:');
    if (!pin) return;
    try { await api('POST', `/chats/${selectedChat.id}/lock`, { pin }); notify('گفتگو قفل شد 🔒 (برای باز کردن روی آن کلیک کنید)'); loadChats(); }
    catch (e: any) { notify(e.message, 'err'); }
  }
}

function sameDay(iso: string) {
  const d = new Date(iso); const n = new Date();
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
}
function RowAct({ label, onClick }: any) {
  return <button className="text-right px-3 py-2 rounded-xl hover:bg-white/10 transition" onClick={onClick}>{label}</button>;
}
function CallBtn({ icon, label, onClick, off, active }: any) {
  return (
    <button onClick={onClick} className={`flex flex-col items-center gap-1 text-[10px] ${off ? 'text-red-300' : 'text-white'}`}>
      <span className={`w-12 h-12 rounded-full flex items-center justify-center transition ${off ? 'bg-red-500/80' : active ? 'bg-emerald-500' : 'bg-white/15 hover:bg-white/25'}`}><Icon d={icon} size={20} /></span>{label}
    </button>
  );
}
function ProfileFixForm({ me, notify, done }: any) {
  const [form, setForm] = useState({ display_name: me.display_name === 'کاربر زیرا' ? '' : me.display_name || '', username: me.username?.startsWith('u_') ? '' : me.username || '' });
  return (
    <div className="space-y-3">
      <p className="text-xs opacity-65 leading-6">حساب شما با ورود پیامکی ساخته شد. برای ادامه، نام و نام کاربری انتخاب کنید.</p>
      <input className="field" placeholder="نام نمایشی" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
      <input className="field" dir="ltr" placeholder="نام کاربری (انگلیسی)" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
      <button className="btn-primary w-full" disabled={!form.display_name || !form.username} onClick={async () => { try { await api('PATCH', '/me', form); notify('پروفایل تکمیل شد ✓'); done(); } catch (e: any) { notify(e.message, 'err'); } }}>ذخیره و ادامه</button>
    </div>
  );
}

/* ---------------- New chat modal ---------------- */
function NewChatModal({ notify, onClose, onOpen }: any) {
  const [tab, setTab] = useState<'dm' | 'group' | 'channel' | 'join'>('dm');
  const [q, setQ] = useState(''); const [users, setUsers] = useState<any[]>([]);
  useEffect(() => { api(`GET`, `/users?q=${encodeURIComponent(q)}`).then((r: any) => setUsers(r.users)).catch(() => {}); }, [q]);
  useEffect(() => { api('GET', '/users').then((r: any) => setUsers(r.users)).catch(() => {}); }, []);
  const [picked, setPicked] = useState<string[]>([]);
  const [groupName, setGroupName] = useState('');
  const [chan, setChan] = useState({ title: '', username: '', is_public: true });
  const [joinVal, setJoinVal] = useState('');
  const [busy, setBusy] = useState(false);
  const allUsers = users;
  return (
    <Modal title="گفتگوی جدید" onClose={onClose} wide>
      <div className="flex gap-1.5 flex-wrap mb-4">
        {([['dm', 'چت خصوصی'], ['group', 'گروه جدید'], ['channel', 'کانال جدید'], ['join', 'عضویت با لینک/آدرس']] as const).map(([k, l]) => (
          <button key={k} className={`chip ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'dm' && (
        <div>
          <input className="field mb-3" placeholder="جستجوی کاربر (نام، نام کاربری یا شماره)…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="space-y-1.5 max-h-80 overflow-y-auto scroll-thin">
            {allUsers.map(u => (
              <button key={u.id} className="w-full flex items-center gap-3 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2.5 text-right transition" onClick={async () => { try { const r: any = await api('POST', '/chats/dm', { user_id: u.id }); onClose(); onOpen(r.chat.id); } catch (e: any) { notify(e.message, 'err'); } }}>
                <Avatar user={u} size={42} />
                <span className="flex-1 min-w-0"><b className="block truncate text-sm">{u.display_name}</b><span className="text-[11px] opacity-55" dir="ltr">@{u.username}</span></span>
                {u.is_online && <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 flex-none" />}
              </button>
            ))}
            {!allUsers.length && <p className="text-sm opacity-60 text-center py-6">کاربری یافت نشد.</p>}
          </div>
        </div>
      )}
      {tab === 'group' && (
        <div className="space-y-3">
          <input className="field" placeholder="نام گروه" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
          <p className="text-xs opacity-65">اعضا را انتخاب کنید:</p>
          <div className="space-y-1.5 max-h-64 overflow-y-auto scroll-thin">
            {allUsers.map(u => (
              <label key={u.id} className="flex items-center gap-2.5 bg-white/5 rounded-2xl px-3 py-2 cursor-pointer">
                <input type="checkbox" className="accent-emerald-500 w-4 h-4" checked={picked.includes(u.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, u.id] : picked.filter(x => x !== u.id))} />
                <Avatar user={u} size={34} /><span className="text-sm font-bold">{u.display_name}</span>
              </label>
            ))}
          </div>
          <button className="btn-primary w-full" disabled={busy || !groupName.trim()} onClick={async () => {
            setBusy(true);
            try { const r: any = await api('POST', '/chats/group', { title: groupName, member_ids: picked }); onClose(); onOpen(r.chat.id); }
            catch (e: any) { notify(e.message, 'err'); }
            setBusy(false);
          }}>ساخت گروه ({faNum(picked.length)} عضو)</button>
        </div>
      )}
      {tab === 'channel' && (
        <div className="space-y-3">
          <p className="text-xs opacity-65 leading-6">در کانال فقط مدیران پست منتشر می‌کنند؛ اعضا می‌توانند ببینند، واکنش بدهند و رأی بدهند.</p>
          <input className="field" placeholder="نام کانال" value={chan.title} onChange={(e) => setChan({ ...chan, title: e.target.value })} />
          <input className="field" dir="ltr" placeholder="آدرس عمومی (اختیاری) مثل mychannel" value={chan.username} onChange={(e) => setChan({ ...chan, username: e.target.value })} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-emerald-500" checked={chan.is_public} onChange={(e) => setChan({ ...chan, is_public: e.target.checked })} /> عمومی (قابل جستجو)</label>
          <button className="btn-primary w-full" disabled={busy || !chan.title.trim()} onClick={async () => {
            setBusy(true);
            try { const r: any = await api('POST', '/chats/channel', chan); onClose(); onOpen(r.chat.id); }
            catch (e: any) { notify(e.message, 'err'); }
            setBusy(false);
          }}>ساخت کانال 📢</button>
        </div>
      )}
      {tab === 'join' && (
        <div className="space-y-3">
          <p className="text-xs opacity-65 leading-6">لینک دعوت یا آدرس عمومی گروه/کانال (مثل mychannel) را وارد کنید.</p>
          <input className="field" dir="ltr" placeholder="invite code or @username" value={joinVal} onChange={(e) => setJoinVal(e.target.value)} />
          <button className="btn-primary w-full" disabled={busy || !joinVal.trim()} onClick={async () => {
            setBusy(true);
            const v = joinVal.trim().replace('@', '');
            try { const r: any = await api('POST', `/join/${v}`, {}); onClose(); onOpen(r.chat.id); notify('وارد شدید ✓'); }
            catch { try { const r: any = await api('POST', `/chats/${v}/join`, {}); onClose(); onOpen(r.chat.id); notify('وارد شدید ✓'); } catch (e: any) { notify(e.message, 'err'); } }
            setBusy(false);
          }}>پیوستن</button>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Global search ---------------- */
function GlobalSearchModal({ notify, onClose, onOpen, goView }: any) {
  const [q, setQ] = useState(''); const [res, setRes] = useState<any>(null); const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!q.trim()) { setRes(null); return; }
    setBusy(true);
    const t = setTimeout(async () => {
      try { setRes(await api('GET', `/search?q=${encodeURIComponent(q)}`)); }
      catch (e: any) { notify(e.message, 'err'); }
      setBusy(false);
    }, 350);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line
  return (
    <Modal title="جستجوی سراسری" onClose={onClose} wide>
      <input className="field mb-3" autoFocus placeholder="کاربر، گروه، کانال، پیام، فایل، پست، ربات…" value={q} onChange={(e) => setQ(e.target.value)} />
      {busy && <p className="text-xs opacity-60 text-center py-4">در حال جستجو…</p>}
      {res && !busy && (
        <div className="space-y-4 max-h-[60vh] overflow-y-auto scroll-thin">
          {res.users?.length > 0 && <SearchSection title="کاربران">{res.users.map((u: any) => (
            <button key={u.id} className="w-full flex items-center gap-2.5 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-right transition" onClick={async () => { onClose(); onOpen('dm:' + u.id); }}>
              <Avatar user={u} size={38} /><span className="text-sm font-bold">{u.display_name}</span><span className="text-[11px] opacity-55" dir="ltr">@{u.username}</span>
            </button>))}</SearchSection>}
          {res.chats?.length > 0 && <SearchSection title="گروه‌ها و کانال‌ها">{res.chats.map((c: any) => (
            <button key={c.id} className="w-full flex items-center gap-2.5 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-right transition" onClick={async () => { try { const r: any = await api('POST', `/chats/${c.id}/join`, {}); onClose(); onOpen(r.chat.id); } catch (e: any) { notify(e.message, 'err'); } }}>
              <Avatar chat={c} size={38} /><span className="text-sm font-bold flex-1">{c.title}</span><span className="text-[11px] opacity-55">{c.type === 'channel' ? 'کانال' : 'گروه'} · {faNum(c.members)} عضو</span>
            </button>))}</SearchSection>}
          {res.messages?.length > 0 && <SearchSection title="پیام‌ها">{res.messages.slice(0, 10).map((m: any) => (
            <button key={m.id} className="w-full bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-right transition" onClick={() => { onClose(); onOpen(m.chat_id); }}>
              <span className="block text-sm truncate">{m.body}</span><span className="text-[11px] opacity-55">{m.sender?.display_name} · {fmtDate(m.created_at)}</span>
            </button>))}</SearchSection>}
          {res.files?.length > 0 && <SearchSection title="فایل‌های من">{res.files.map((f: any) => (
            <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-sm transition"><Icon d={icons.paperclip} size={16} /><span className="flex-1 truncate">{f.name}</span></a>
          ))}</SearchSection>}
          {res.posts?.length > 0 && <SearchSection title="پست‌ها">{res.posts.map((p: any) => (
            <button key={p.id} className="w-full bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-right transition" onClick={() => goView('social')}>
              <span className="block text-sm truncate">{p.body}</span><span className="text-[11px] opacity-55">{p.author?.display_name}</span>
            </button>))}</SearchSection>}
          {res.bots?.length > 0 && <SearchSection title="ربات‌ها">{res.bots.map((b: any) => (
            <button key={b.id} className="w-full flex items-center gap-2.5 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2 text-right transition" onClick={() => goView('bots')}>
              <span className="text-emerald-300"><Icon d={icons.bot} /></span><span className="text-sm font-bold flex-1">{b.name}</span><span className="text-[11px] opacity-55" dir="ltr">@{b.username}</span>
            </button>))}</SearchSection>}
          {!res.users?.length && !res.chats?.length && !res.messages?.length && !res.files?.length && !res.posts?.length && !res.bots?.length && (
            <p className="text-sm opacity-60 text-center py-8">نتیجه‌ای برای «{q}» یافت نشد.</p>
          )}
        </div>
      )}
    </Modal>
  );
}
function SearchSection({ title, children }: any) {
  return <div><h4 className="text-xs font-extrabold opacity-60 mb-1.5">{title}</h4><div className="space-y-1.5">{children}</div></div>;
}

/* ---------------- Chat info ---------------- */
function ChatInfoModal({ chat, me, notify, onClose, onChanged, onLeft }: any) {
  const [members, setMembers] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [addId, setAddId] = useState('');
  const [invite, setInvite] = useState<any>(null);
  const [stats, setStats] = useState<any>(null);
  const [desc, setDesc] = useState(chat.description || '');
  const myMember = members.find(m => m.id === me.id);
  const isMgr = ['owner', 'admin'].includes(myMember?.role || '');
  useEffect(() => {
    api('GET', `/chats/${chat.id}/members`).then((r: any) => setMembers(r.members)).catch(() => {});
    api('GET', '/users').then((r: any) => setUsers(r.users)).catch(() => {});
    api('GET', `/chats/${chat.id}/stats`).then(setStats).catch(() => {});
    if (['group', 'channel'].includes(chat.type)) api('GET', `/chats/${chat.id}/invite`).then(setInvite).catch(() => {});
  }, [chat.id]); // eslint-disable-line
  const reload = () => api('GET', `/chats/${chat.id}/members`).then((r: any) => setMembers(r.members)).catch(() => {});
  const peer = chat.other_user;
  return (
    <Modal title="اطلاعات گفتگو" onClose={onClose} wide>
      <div className="flex items-center gap-3 mb-4">
        <Avatar user={peer} chat={chat.type !== 'dm' ? chat : undefined} size={56} />
        <div className="flex-1 min-w-0">
          <h3 className="font-extrabold flex items-center gap-1.5">{chat.title} {peer?.is_verified && <span className="text-emerald-400">✓</span>}</h3>
          <p className="text-xs opacity-60">{chat.type === 'dm' ? (peer?.is_online ? 'آنلاین' : 'آفلاین') : `${faNum(chat.member_count)} عضو`} {chat.username && `· @${chat.username}`}</p>
          {peer?.bio && <p className="text-xs opacity-70 mt-0.5 truncate">{peer.bio}</p>}
        </div>
        {chat.type === 'dm' && peer && <button className="chip" onClick={async () => { try { await api('POST', `/users/${peer.id}/follow`, {}); notify('دنبال شد'); } catch (e: any) { notify(e.message, 'err'); } }}>دنبال کردن</button>}
      </div>

      {isMgr && (
        <div className="mb-4 space-y-2">
          <label className="block text-xs opacity-70">توضیحات (فقط مدیران)
            <textarea className="field mt-1" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
          <button className="btn-ghost text-sm" onClick={async () => { try { await api('PATCH', `/chats/${chat.id}`, { description: desc }); notify('ذخیره شد'); onChanged(); } catch (e: any) { notify(e.message, 'err'); } }}>ذخیره توضیحات</button>
        </div>
      )}

      {stats && (
        <div className="grid grid-cols-3 gap-2 mb-4 text-center">
          <div className="bg-white/5 rounded-2xl py-2.5"><b className="block">{faNum(stats.members)}</b><span className="text-[10px] opacity-60">اعضا</span></div>
          <div className="bg-white/5 rounded-2xl py-2.5"><b className="block">{faNum(stats.messages)}</b><span className="text-[10px] opacity-60">پیام</span></div>
          <div className="bg-white/5 rounded-2xl py-2.5"><b className="block">{faNum(stats.views)}</b><span className="text-[10px] opacity-60">بازدید پست‌ها</span></div>
        </div>
      )}

      {invite && (
        <div className="mb-4">
          <p className="text-xs opacity-70 mb-1.5">لینک دعوت {chat.type === 'channel' ? 'کانال' : 'گروه'} (استفاده‌شده: {faNum(invite.uses)})</p>
          <div className="flex gap-2 flex-wrap">
            <button className="btn-ghost text-sm flex-1 min-w-40 truncate" dir="ltr" onClick={() => { navigator.clipboard?.writeText(`${location.origin}${invite.link}`); notify('لینک دعوت کپی شد'); }}>{invite.link}</button>
            <button className="chip" onClick={async () => { try { setInvite(await api('GET', `/chats/${chat.id}/invite?reset=1`)); notify('لینک جدید ساخته شد'); } catch (e: any) { notify(e.message, 'err'); } }}>لینک جدید</button>
          </div>
        </div>
      )}

      {['group', 'channel'].includes(chat.type) && (
        <div className="mb-4">
          <h4 className="font-extrabold text-sm mb-2">اعضا ({faNum(members.length)})</h4>
          {isMgr && (
            <div className="flex gap-2 mb-2.5">
              <select className="field flex-1" value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">افزودن عضو…</option>
                {users.filter(u => !members.some(m => m.id === u.id)).map(u => <option key={u.id} value={u.id}>{u.display_name} (@{u.username})</option>)}
              </select>
              <button className="btn-primary flex-none text-sm" disabled={!addId} onClick={async () => { try { await api('POST', `/chats/${chat.id}/members`, { user_id: addId }); notify('عضو اضافه شد'); setAddId(''); reload(); } catch (e: any) { notify(e.message, 'err'); } }}>افزودن</button>
            </div>
          )}
          <div className="space-y-1.5 max-h-72 overflow-y-auto scroll-thin">
            {members.map((m: any) => (
              <div key={m.id} className="flex items-center gap-2.5 bg-white/5 rounded-2xl px-3 py-2 flex-wrap">
                <Avatar user={m} size={36} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate">{m.display_name} {m.id === me.id && <span className="opacity-50">(شما)</span>}</p>
                  <p className="text-[10px] opacity-55">{m.role === 'owner' ? 'مالک' : m.role === 'admin' ? 'مدیر' : 'عضو'} · {m.is_online ? 'آنلاین' : ''}</p>
                </div>
                {isMgr && m.role !== 'owner' && m.id !== me.id && (
                  <div className="flex gap-1.5 flex-wrap">
                    <button className="chip text-[10px]" onClick={async () => { await api('PATCH', `/chats/${chat.id}/members/${m.id}`, { role: m.role === 'admin' ? 'member' : 'admin' }); reload(); }}>{m.role === 'admin' ? 'عزل مدیر' : 'مدیر کردن'}</button>
                    <button className="chip text-[10px]" onClick={async () => { await api('PATCH', `/chats/${chat.id}/members/${m.id}`, { can_send: !m.can_send }); reload(); notify(m.can_send ? 'ارسال پیام محدود شد' : 'محدودیت ارسال برداشته شد'); }}>{m.can_send ? 'ساکت کردن' : 'آزاد کردن'}</button>
                    <button className="chip text-[10px] text-red-300" onClick={async () => { if (confirm('عضو حذف شود؟')) { await api('DELETE', `/chats/${chat.id}/members/${m.id}`); reload(); } }}>حذف</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-2 flex-wrap pt-2 border-t border-white/10">
        <button className="chip" onClick={async () => { await api('POST', `/chats/${chat.id}/prefs`, { muted: !chat.muted }); notify(chat.muted ? 'با صدا شد' : 'بی‌صدا شد'); onChanged(); }}> {chat.muted ? 'با صدا کردن' : 'بی‌صدا کردن'}</button>
        <button className="chip" onClick={async () => { await api('POST', `/chats/${chat.id}/prefs`, { archived: !chat.archived }); notify('انجام شد'); onChanged(); }}>{chat.archived ? 'خارج از آرشیو' : 'آرشیو'}</button>
        {chat.type === 'dm' && peer && <button className="chip text-red-300" onClick={async () => { const r = prompt('دلیل گزارش:'); if (r !== null) { await api('POST', '/reports', { target_type: 'user', target_id: peer.id, reason: r }); notify('گزارش ثبت شد؛ مدیر بررسی می‌کند'); } }}>گزارش کاربر</button>}
        {['group', 'channel'].includes(chat.type) && <button className="chip text-red-300" onClick={async () => { if (confirm('از این گفتگو خارج می‌شوید؟')) { await api('DELETE', `/chats/${chat.id}/members/${me.id}`); onLeft(); } }}>ترک {chat.type === 'channel' ? 'کانال' : 'گروه'}</button>}
      </div>
    </Modal>
  );
}

/* ---------------- Stories ---------------- */
function StoryViewer({ stories, state, setState, me, notify, onReply }: any) {
  const [reply, setReply] = useState('');
  const group = stories[state.g];
  const item = group?.items[state.i];
  useEffect(() => {
    if (item) api('POST', `/stories/${item.id}/view`, {}).catch(() => {});
  }, [item?.id]); // eslint-disable-line
  const next = () => {
    if (!group) return;
    if (state.i + 1 < group.items.length) setState({ g: state.g, i: state.i + 1 });
    else if (state.g + 1 < stories.length) setState({ g: state.g + 1, i: 0 });
    else setState(null);
  };
  const prev = () => {
    if (state.i > 0) setState({ g: state.g, i: state.i - 1 });
    else if (state.g > 0) setState({ g: state.g - 1, i: stories[state.g - 1].items.length - 1 });
  };
  if (!group || !item) return null;
  return (
    <div className="fixed inset-0 z-[75] bg-black/95 flex items-center justify-center p-2" dir="rtl">
      <div className="relative w-full max-w-md h-[92vh] rounded-[2rem] overflow-hidden anim-pop" style={{ background: item.bg || '#0b3d2e' }}>
        {item.file && (item.file.mime?.startsWith('video/') ? <video src={item.file.url} autoPlay controls className="absolute inset-0 w-full h-full object-cover" /> : <img src={item.file.url} alt="" className="absolute inset-0 w-full h-full object-cover" />)}
        {!item.file && <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-white text-2xl font-extrabold leading-relaxed" style={{ background: item.bg || 'linear-gradient(160deg,#0e7a52,#0b3d2e)' }}>{item.body}</div>}
        {item.file && item.body && <p className="absolute bottom-28 inset-x-4 text-white text-lg font-bold text-center drop-shadow-lg">{item.body}</p>}
        <div className="absolute top-0 inset-x-0 p-3 bg-gradient-to-b from-black/60 to-transparent">
          <div className="flex gap-1 mb-2.5">
            {group.items.map((_: any, i: number) => <span key={i} className={`h-1 flex-1 rounded-full ${i <= state.i ? 'bg-white' : 'bg-white/35'}`} />)}
          </div>
          <div className="flex items-center gap-2.5">
            <Avatar user={item.owner} size={38} />
            <div className="flex-1"><p className="text-white font-bold text-sm">{item.owner?.display_name}</p><p className="text-white/70 text-[11px]">{fmtTime(item.created_at)} · انقضا {fmtDate(item.expires_at)}</p></div>
            {item.owner?.id === me.id && <span className="text-white/85 text-[11px]">👁 {faNum(item.views_count)} بازدید</span>}
            <button className="icon-btn text-white" onClick={() => setState(null)}><Icon d={icons.x} /></button>
          </div>
        </div>
        <button className="absolute inset-y-0 right-0 w-1/3" onClick={prev} aria-label="قبلی" />
        <button className="absolute inset-y-0 left-0 w-1/3" onClick={next} aria-label="بعدی" />
        {item.owner?.id !== me.id && (
          <div className="absolute bottom-0 inset-x-0 p-3 bg-gradient-to-t from-black/70 to-transparent flex gap-2 items-center">
            <input className="flex-1 rounded-full bg-white/15 border border-white/30 px-4 py-2.5 text-sm text-white placeholder-white/60" placeholder={`پاسخ به ${item.owner?.display_name}…`} value={reply} onChange={(e) => setReply(e.target.value)}
              onKeyDown={async (e) => { if (e.key === 'Enter' && reply.trim()) { try { const r: any = await api('POST', `/stories/${item.id}/reply`, { body: reply }); notify('پاسخ ارسال شد 💬'); onReply(r.chat_id); } catch (err: any) { notify(err.message, 'err'); } } }} />
            <button className="text-2xl hover:scale-125 transition" onClick={async () => { await api('POST', `/stories/${item.id}/react`, { emoji: '❤️' }); notify('❤️'); }}>❤️</button>
          </div>
        )}
      </div>
    </div>
  );
}

function CreateStoryModal({ notify, onClose, onDone }: any) {
  const [mode, setMode] = useState<'text' | 'image'>('text');
  const [body, setBody] = useState(''); const [bg, setBg] = useState('#0e7a52');
  const [ttl, setTtl] = useState('24'); const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const publish = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('type', mode === 'image' ? 'image' : 'text');
      fd.append('body', body); fd.append('bg', bg); fd.append('ttl_hours', ttl);
      if (file) fd.append('file', file);
      await api('POST', '/stories', fd);
      notify('استوری منتشر شد ✨'); onDone();
    } catch (e: any) { notify(e.message, 'err'); }
    setBusy(false);
  };
  return (
    <Modal title="استوری جدید" onClose={onClose}>
      <div className="flex gap-1.5 mb-3">
        <button className={`chip ${mode === 'text' ? 'active' : ''}`} onClick={() => setMode('text')}>متنی</button>
        <button className={`chip ${mode === 'image' ? 'active' : ''}`} onClick={() => setMode('image')}>عکس/ویدئو</button>
      </div>
      {mode === 'text' ? (
        <div>
          <div className="rounded-3xl h-44 flex items-center justify-center p-6 text-center text-white text-xl font-extrabold mb-3 transition-all" style={{ background: bg }}>
            {body || 'متن استوری…'}
          </div>
          <textarea className="field" rows={2} placeholder="متن استوری" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex gap-2 mt-2">{['#0e7a52', '#7c3aed', '#db2777', '#2563eb', '#b45309', '#111827'].map(c => <button key={c} className={`w-9 h-9 rounded-full border-2 ${bg === c ? 'border-white scale-110' : 'border-transparent'}`} style={{ background: c }} onClick={() => setBg(c)} aria-label={c} />)}</div>
        </div>
      ) : (
        <div>
          {preview ? <img src={preview} alt="" className="rounded-3xl w-full h-52 object-cover mb-3" /> : (
            <label className="rounded-3xl border-2 border-dashed border-emerald-500/40 h-44 flex flex-col items-center justify-center gap-2 cursor-pointer text-emerald-300">
              <Icon d={icons.camera} size={34} /><span className="text-sm">انتخاب عکس یا ویدئو</span>
              <input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); setPreview(URL.createObjectURL(f)); } }} />
            </label>
          )}
          {file && <button className="chip mt-2" onClick={() => { setFile(null); setPreview(''); }}>حذف فایل</button>}
          <input className="field mt-3" placeholder="متن روی استوری (اختیاری)" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
      )}
      <label className="block text-sm mt-3">مدت نمایش
        <select className="field mt-1" value={ttl} onChange={(e) => setTtl(e.target.value)}>
          <option value="6">۶ ساعت</option><option value="24">۲۴ ساعت</option><option value="48">۴۸ ساعت</option><option value="168">۷ روز</option>
        </select></label>
      <p className="text-[11px] opacity-55 mt-2">مخاطبان: دنبال‌کنندگان و مخاطبانتان. آرشیو استوری‌ها در پروفایل قابل مشاهده است.</p>
      <button className="btn-primary w-full mt-3" disabled={busy || (mode === 'text' ? !body.trim() : !file)} onClick={publish}>{busy ? 'در حال انتشار…' : 'انتشار استوری'}</button>
    </Modal>
  );
}
