'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon, { Verified } from './icons.js';
import { Avatar, ConfirmModal, EmojiPicker, Modal, QUICK_REACTIONS, Switch } from './ui.js';
import { ChatInfoPanel } from './Modals.js';
import GroupCall from './GroupCall.js';
import { api, toast, uploadFile, copyText } from '@/lib/api.js';
import {
  faNum, fmtClock, fmtDay, fmtDuration, fmtSize, timeAgo,
} from '@/lib/format.js';

function linkify(text) {
  const parts = String(text).split(/(https?:\/\/[^\s]+|www\.[^\s]+)/g);
  return parts.map((p, i) => (/^(https?:\/\/|www\.)/.test(p)
    ? <a key={i} href={p.startsWith('www.') ? 'https://' + p : p} target="_blank" rel="noopener noreferrer">{p}</a>
    : <span key={i}>{p}</span>));
}
function waveHeights(seed, n = 26) {
  const out = [];
  let x = (seed * 9301 + 49297) % 233280;
  for (let i = 0; i < n; i++) { x = (x * 9301 + 49297) % 233280; out.push(30 + ((x / 233280) * 70)); }
  return out;
}
function VoiceBubble({ m, lang }) {
  const [playing, setPlaying] = useState(false);
  const [prog, setProg] = useState(0);
  const audioRef = useRef(null);
  const heights = useMemo(() => waveHeights(m.id || 1), [m.id]);
  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) a.pause(); else a.play().catch(() => {});
  };
  return (
    <div className="voice-card">
      <button className="voice-play" onClick={toggle} aria-label="play voice">
        <Icon name={playing ? 'pause' : 'play'} size={20} />
      </button>
      <div className="waveform">
        {heights.map((h, i) => (
          <i key={i} className={(i / heights.length) <= prog ? 'played' : ''} style={{ height: `${h}%` }} />
        ))}
      </div>
      <span style={{ fontSize: 12.5, color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{fmtDuration(m.duration, lang)}</span>
      {m.fileUrl && (
        <audio ref={audioRef} src={m.fileUrl} preload="metadata"
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setProg(0); }}
          onTimeUpdate={(e) => { const a = e.currentTarget; if (a.duration) setProg(a.currentTime / a.duration); }} />
      )}
    </div>
  );
}

export default function ChatWindow(props) {
  const {
    chat, detail, messages, me, t, lang, typingIds,
    onBack, onSend, onEditMsg, onDeleteMsg, onReact, onVote, onForward,
    onCall, onOpenUser, onOpenContact, onLoadOlder, onChannelView,
    onChanged, focusMsgId,
  } = props;
  const members = detail?.members || [];
  const myMember = members.find((m) => m.user.id === me.id);
  const isMineChat = chat.type === 'saved';
  const readOnly = chat.type === 'channel' && !(myMember?.role === 'owner' || myMember?.role === 'admin' || me.isAdmin);
  const displayTitle = chat.type === 'saved' ? t('savedMessages') : (chat.titleOverride || chat.title);
  const otherUser = chat.type === 'dm' ? chat.otherUser : null;
  const onlineCount = members.filter((m) => m.user.online).length;

  const [text, setText] = useState(chat.draft || '');
  const [replyTo, setReplyTo] = useState(null);
  const [editMsg, setEditMsg] = useState(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [activeRoom, setActiveRoom] = useState(null);
  const [groupCallOpen, setGroupCallOpen] = useState(false);
  const [groupCallType, setGroupCallType] = useState('voice');
  useEffect(() => {
    if (chat.type !== 'group' && chat.type !== 'channel') return;
    let alive = true;
    const load = async () => { try { const r = await api(`/rooms?chatId=${chat.id}`); if (alive) setActiveRoom((r.rooms && r.rooms[0]) || null); } catch {} };
    load();
    const iv = setInterval(load, 10000);
    return () => { alive = false; clearInterval(iv); };
  }, [chat.id, chat.type]);
  function openGroupCall(type) { setGroupCallType(type); setGroupCallOpen(true); }
  const [menuFor, setMenuFor] = useState(null);
  const [lightbox, setLightbox] = useState(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [callPickOpen, setCallPickOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [matches, setMatches] = useState([]);
  const [matchIdx, setMatchIdx] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [uploadProg, setUploadProg] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [nearBottom, setNearBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(0);
  const [hasOlder, setHasOlder] = useState(true);

  const scrollRef = useRef(null);
  const taRef = useRef(null);
  const fileRef = useRef(null);
  const docFileRef = useRef(null);
  const mediaRecRef = useRef(null);
  const recChunksRef = useRef([]);
  const recTimerRef = useRef(null);
  const recStreamRef = useRef(null);
  const lastMsgCountRef = useRef(messages.length);
  const viewedRef = useRef(new Set());
  const draftInitRef = useRef(chat.draft || '');

  const typingNames = useMemo(() => (typingIds || [])
    .map((id) => members.find((m) => m.user.id === id)?.user?.name?.split(' ')[0])
    .filter(Boolean), [typingIds, members]);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }, []);
  const scrollToMsg = useCallback((id) => {
    const el = document.querySelector(`[data-mid="${id}"]`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.style.transition = 'box-shadow .3s';
      el.style.boxShadow = '0 0 0 3px var(--accent)';
      setTimeout(() => { el.style.boxShadow = ''; }, 1400);
    }
  }, []);

  // initial scroll + focus target
  useEffect(() => {
    scrollToBottom(false);
    if (focusMsgId) setTimeout(() => scrollToMsg(focusMsgId), 350);
  }, [chat.id]); // eslint-disable-line
  useEffect(() => {
    if (focusMsgId) scrollToMsg(focusMsgId);
  }, [focusMsgId]); // eslint-disable-line

  // new messages arrival
  useEffect(() => {
    if (messages.length > lastMsgCountRef.current) {
      const added = messages.slice(lastMsgCountRef.current);
      const mineNew = added.some((m) => m.mine);
      if (nearBottom || mineNew) { scrollToBottom(true); setNewBelow(0); }
      else if (added.some((m) => !m.mine)) setNewBelow((v) => v + added.filter((m) => !m.mine).length);
    }
    lastMsgCountRef.current = messages.length;
  }, [messages, nearBottom, scrollToBottom]);

  // channel views via intersection
  useEffect(() => {
    if (chat.type !== 'channel') return;
    const root = scrollRef.current;
    if (!root) return;
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          const id = Number(e.target.dataset.mid);
          if (!viewedRef.current.has(id)) { viewedRef.current.add(id); onChannelView?.(id); }
        }
      }
    }, { root, threshold: 0.55 });
    root.querySelectorAll('[data-mid]').forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [messages, chat.type, chat.id]); // eslint-disable-line

  // draft autosave
  useEffect(() => {
    if (text === draftInitRef.current && !replyTo) return;
    const id = setTimeout(() => {
      api(`/chats/${chat.id}/draft`, { method: 'PUT', body: { text, replyTo: replyTo?.id || 0 } }).catch(() => {});
      draftInitRef.current = text;
    }, 700);
    return () => clearTimeout(id);
  }, [text, replyTo, chat.id]);

  // typing heartbeat while composer has text
  useEffect(() => {
    if (!text.trim()) return;
    api(`/chats/${chat.id}/typing`, { method: 'POST', body: {} }).catch(() => {});
    const id = setInterval(() => api(`/chats/${chat.id}/typing`, { method: 'POST', body: {} }).catch(() => {}), 2200);
    return () => clearInterval(id);
  }, [text, chat.id]);

  async function doSearch() {
    if (!searchQ.trim()) { setMatches([]); return; }
    try {
      const r = await api(`/chats/${chat.id}/search?q=${encodeURIComponent(searchQ.trim())}`);
      setMatches(r.messages.map((m) => m.id));
      setMatchIdx(0);
      if (r.messages[0]) setTimeout(() => scrollToMsg(r.messages[r.messages.length - 1].id), 60);
    } catch {}
  }

  async function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const nb = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    setNearBottom(nb);
    if (nb) setNewBelow(0);
    if (el.scrollTop < 90 && hasOlder) {
      setHasOlder(false);
      const prevH = el.scrollHeight;
      const count = await onLoadOlder?.(chat.id);
      requestAnimationFrame(() => {
        if (scrollRef.current) scrollRef.current.scrollTop += scrollRef.current.scrollHeight - prevH;
        if (count > 0) setHasOlder(true);
      });
    }
  }

  function insertEmoji(e) {
    if (editMsg) { setText((v) => v + e); return; }
    const ta = taRef.current;
    if (ta) {
      const s = ta.selectionStart || text.length, en = ta.selectionEnd || text.length;
      const nt = text.slice(0, s) + e + text.slice(en);
      setText(nt);
      requestAnimationFrame(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = s + e.length; });
    } else setText((v) => v + e);
  }

  async function submit() {
    const v = text.trim();
    if (editMsg) {
      if (!v) return;
      try { await onEditMsg(editMsg, v); } catch { toast(t('errorGeneric'), 'x'); }
      setEditMsg(null); setText(''); setReplyTo(null);
      return;
    }
    if (!v) return;
    const payload = { type: 'text', body: v, replyTo: replyTo?.id };
    setText(''); setReplyTo(null);
    try { await onSend(payload); }
    catch (e) {
      setText(v);
      toast(e.code === 'slowmode' ? `⏳ ${t('slowMode')}: ${faNum(e.data?.waitSec || 0, lang)}${t('seconds')}` : t('errorGeneric'), 'x');
    }
  }

  async function pickFiles(files, docMode = false) {
    if (!files?.length) return;
    setShowAttach(false);
    for (const f of Array.from(files)) {
      try {
        const r = await uploadFile(f, setUploadProg);
        await onSend({
          type: docMode ? 'file' : r.kind, fileUrl: r.url, fileName: f.name, fileMime: r.mime, fileSize: f.size,
          body: '', duration: 0,
        });
      } catch (e) { toast(e.code || t('errorGeneric'), 'x'); }
      setUploadProg(null);
    }
  }

  function shareLocation() {
    setShowAttach(false);
    if (!navigator.geolocation) { toast(t('errorGeneric'), 'x'); return; }
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        await onSend({ type: 'location', meta: { lat: pos.coords.latitude, lng: pos.coords.longitude } });
      } catch { toast(t('errorGeneric'), 'x'); }
    }, () => toast(t('cameraDenied'), 'x'));
  }

  // voice recording
  async function toggleRecord() {
    if (recording) { stopRecord(true); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = stream;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'].find((m) => window.MediaRecorder?.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recChunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) recChunksRef.current.push(e.data); };
      rec.onstop = async () => {
        stream.getTracks().forEach((x) => x.stop());
        const blob = new Blob(recChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size > 1000) {
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: blob.type });
          try {
            setUploadProg(0);
            const r = await uploadFile(file, setUploadProg);
            await onSend({ type: 'voice', fileUrl: r.url, fileName: file.name, fileMime: r.mime, fileSize: file.size, duration: recSec });
          } catch { toast(t('errorGeneric'), 'x'); }
          setUploadProg(null);
        }
        setRecSec(0);
      };
      mediaRecRef.current = rec;
      rec.start(200);
      setRecording(true); setRecSec(0);
      recTimerRef.current = setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch { toast(t('cameraDenied'), 'x'); }
  }
  function stopRecord(send) {
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    setRecording(false);
    const rec = mediaRecRef.current;
    if (rec && send) rec.start === undefined || rec.state !== 'inactive' ? rec.stop() : null;
    else if (rec) { recChunksRef.current = []; rec.state !== 'inactive' && rec.stop(); recStreamRef.current?.getTracks().forEach((x) => x.stop()); }
  }

  const statusText = () => {
    if (typingNames.length) return <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{typingNames.join(lang === 'fa' ? '، ' : ', ')} {t('typing')}</span>;
    if (chat.type === 'dm' && otherUser) {
      if (otherUser.online) return <span className="online-t">{t('online')}</span>;
      return otherUser.lastSeen ? `${t('lastSeen')} ${timeAgo(otherUser.lastSeen, lang)}` : t('wasRecently');
    }
    if (chat.type === 'group') return `${faNum(chat.memberCount, lang)} ${t('groupInfoMembers')} · ${faNum(onlineCount, lang)} ${t('onlineCount')}`;
    if (chat.type === 'channel') return `${faNum(chat.memberCount, lang)} ${t('subscriber')}`;
    if (isMineChat) return t('savedMessages');
    return '';
  };

  const myLastRead = myMember?.lastReadMsgId || 0;
  let unreadMarked = false;
  const grouped = [];
  let lastDay = '';
  for (const m of messages) {
    const day = fmtDay(m.createdAt, lang);
    if (day !== lastDay) { grouped.push({ kind: 'day', key: 'd' + m.createdAt, label: day }); lastDay = day; }
    if (!unreadMarked && m.id > myLastRead && !m.mine && messages.length > 0 && myLastRead > 0) {
      grouped.push({ kind: 'unread', key: 'u' + m.id });
      unreadMarked = true;
    }
    grouped.push({ kind: 'msg', key: m.id, msg: m });
  }

  const enterToSend = me.theme?.enterToSend ?? (typeof window !== 'undefined' && window.innerWidth > 900);

  const isRead = (m) => {
    if (!m.mine) return false;
    const readers = members.filter((x) => x.user.id !== me.id && x.lastReadMsgId >= m.id);
    if (chat.type === 'dm') return readers.length > 0;
    return members.length > 1 && readers.length >= members.length - 1;
  };
  const senderColor = (uid) => ['#e64f9e', '#2aabee', '#7b61ff', '#0ac853', '#f39c12', '#0fbfae'][(uid || 0) % 6];

  return (
    <>
      <div className="chat-head">
        <button className="icon-btn" onClick={onBack} style={{ display: 'contents' }} aria-label={t('back')}>
          <span className="who" style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, textAlign: 'start' }} onClick={(e) => { e.preventDefault(); setShowInfo(true); }}>
            <Avatar
              user={chat.type === 'saved' ? { name: '🔖' } : chat.type === 'dm' ? otherUser : { name: displayTitle, avatarUrl: chat.avatarUrl, id: chat.id }}
              size={44} showOnline={chat.type === 'dm'} online={otherUser?.online}
            />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span className="nm">{displayTitle}{chat.type === 'channel' && ['zirra', 'onegram'].includes(chat.username) && <Verified size={16} />}</span>
              <span className="st" style={{ display: 'block' }}>{statusText()}</span>
            </span>
          </span>
        </button>
        {!readOnly && !isMineChat && chat.type === 'dm' && otherUser && (
          <>
            <button className="icon-btn" onClick={() => onCall(otherUser, 'voice', chat.id)} aria-label={t('voiceCall')}><Icon name="phone" size={21} /></button>
            <button className="icon-btn" onClick={() => onCall(otherUser, 'video', chat.id)} aria-label={t('videoCall')}><Icon name="video" size={23} /></button>
          </>
        )}
        {!isMineChat && chat.type === 'group' && (
          <button className="icon-btn" onClick={() => setCallPickOpen(true)} aria-label={t('voiceCall')}><Icon name="phone" size={21} /></button>
        )}
        {!isMineChat && chat.type === 'group' && (
          <button className={'icon-btn' + (activeRoom ? ' gcall-head-live' : '')} onClick={() => openGroupCall(activeRoom?.type === 'video' ? 'video' : 'voice')} aria-label={t('groupCall')}><Icon name="video" size={22} /></button>
        )}
        <button className="icon-btn" onClick={() => setSearchOpen(!searchOpen)} aria-label={t('searchInConversation')}><Icon name="search" size={20} /></button>
        <button className="icon-btn" onClick={() => setShowInfo(true)} aria-label={t('chatInfo')}><Icon name="dots" size={21} /></button>
      </div>

      {chat.type === 'group' && activeRoom && !groupCallOpen && (
        <div className="gcall-banner">
          <span className="gcall-dot" />
          <b>{t('groupCall')} {activeRoom.type === 'video' ? '🎥' : '🎙'}</b>
          <span style={{ color: 'var(--text2)', fontSize: 12.5 }}>{activeRoom.members?.length || 0} {lang === 'fa' ? 'نفر در تماس' : 'in call'}</span>
          <span style={{ flex: 1 }} />
          <button className="btn btn-primary gcall-join" onClick={() => openGroupCall(activeRoom.type)}>{t('joinCall')}</button>
        </div>
      )}

      {searchOpen && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', background: 'var(--panel)', borderBottom: '1px solid var(--border)' }}>
          <div className="searchbox" style={{ flex: 1 }}>
            <Icon name="search" size={17} />
            <input autoFocus value={searchQ} onChange={(e) => setSearchQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doSearch()} placeholder={t('searchInConversation')} />
          </div>
          {matches.length > 0 && <span style={{ fontSize: 13, color: 'var(--text2)' }}>{faNum(matchIdx + 1, lang)} / {faNum(matches.length, lang)}</span>}
          <button className="mini-btn" onClick={doSearch}>{t('search')}</button>
          <button className="mini-btn" onClick={() => { if (matches.length) { const ni = (matchIdx - 1 + matches.length) % matches.length; setMatchIdx(ni); scrollToMsg(matches[ni]); } }}>↑</button>
          <button className="mini-btn" onClick={() => { if (matches.length) { const ni = (matchIdx + 1) % matches.length; setMatchIdx(ni); scrollToMsg(matches[ni]); } }}>↓</button>
        </div>
      )}

      {chat.pinnedMessage && (
        <div className="pinned-bar" onClick={() => scrollToMsg(chat.pinnedMessage.id)}>
          <span className="bar" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="pt">{t('pinnedMsg')}</div>
            <div className="pb">{chat.pinnedMessage.body || chat.pinnedMessage.fileName || chat.pinnedMessage.type}</div>
          </div>
          <Icon name="pin" size={16} />
        </div>
      )}

      <input ref={fileRef} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => { pickFiles(e.target.files); e.target.value = ''; }} />
      <input ref={docFileRef} type="file" multiple hidden onChange={(e) => { pickFiles(e.target.files, true); e.target.value = ''; }} />

      <div className="chat-msgs-wrap">
        <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll}>
          <div className="chat-scroll-inner">
            {messages.length === 0 && (
              <div className="empty-state">
                <div className="big">{chat.type === 'channel' ? '📣' : '💬'}</div>
                <p style={{ fontWeight: 700 }}>{readOnly ? t('channelPosts') : t('noMessages')}</p>
                {!readOnly && <p>{t('startTalk')}</p>}
              </div>
            )}
            {grouped.map((g) => {
              if (g.kind === 'day') return <div key={g.key} className="date-pill">{g.label}</div>;
              if (g.kind === 'unread') return <div key={g.key} className="unread-line">{t('unread')}</div>;
              const m = g.msg;
              return (
                <Bubble
                  key={m.id} m={m} chat={chat} me={me} t={t} lang={lang}
                  showSender={chat.type === 'group' && !m.mine}
                  senderColor={senderColor(m.senderId)}
                  read={isRead(m)}
                  onOpenMenu={(x, y) => setMenuFor({ msg: m, x, y })}
                  onLightbox={setLightbox}
                  onVote={(idx) => onVote(m, idx)}
                  onReplyQuote={(id) => scrollToMsg(id)}
                />
              );
            })}
          </div>
        </div>
        {!nearBottom && (
          <button className="scroll-fab" onClick={() => { scrollToBottom(true); setNewBelow(0); }} aria-label="scroll down">
            <Icon name="download" size={20} style={{ transform: 'rotate(180deg)' }} />
            {newBelow > 0 && <span className="cnt">{faNum(newBelow, lang)}</span>}
          </button>
        )}
        {groupCallOpen && (
          <GroupCall chat={chat} me={me} t={t} lang={lang} callType={groupCallType} initialRoom={activeRoom} onClose={() => setGroupCallOpen(false)} />
        )}
        {showInfo && <ChatInfoPanel chat={chat} detail={detail} me={me} t={t} lang={lang} onClose={() => setShowInfo(false)} onOpenUser={onOpenUser} onCall={onCall} onChanged={onChanged} />}
      </div>

      {/* composer area */}
      <div className="composer-wrap">
        {uploadProg !== null && (
          <div style={{ maxWidth: 760, margin: '0 auto 8px', height: 7, borderRadius: 5, background: 'var(--panel2)', overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${uploadProg}%`, background: 'var(--accent-grad)', transition: 'width .25s' }} />
          </div>
        )}
        {replyTo && !editMsg && (
          <div className="reply-bar">
            <span className="bar" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ color: 'var(--accent)', fontSize: 12.5 }}>{t('replyingTo')} {replyTo.sender?.name}</b>
              <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text2)' }}>{replyTo.body || replyTo.fileName || replyTo.type}</div>
            </div>
            <button className="icon-btn" onClick={() => setReplyTo(null)} aria-label="x"><Icon name="x" size={17} /></button>
          </div>
        )}
        {editMsg && (
          <div className="reply-bar">
            <span className="bar" />
            <div style={{ flex: 1 }}><b style={{ color: 'var(--accent)', fontSize: 12.5 }}>{t('editingMsg')}</b></div>
            <button className="icon-btn" onClick={() => { setEditMsg(null); setText(''); }} aria-label="x"><Icon name="x" size={17} /></button>
          </div>
        )}
        {recording ? (
          <div className="rec-bar">
            <span className="rec-dot" />
            <b style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtDuration(recSec, lang)}</b>
            <span style={{ flex: 1, color: 'var(--text2)', fontSize: 13 }}>{t('recording')}</span>
            <button className="icon-btn danger" onClick={() => stopRecord(false)} aria-label="cancel"><Icon name="trash" size={20} /></button>
            <button className="send-btn go" onClick={() => stopRecord(true)} aria-label={t('send')}><Icon name="plane" size={20} /></button>
          </div>
        ) : readOnly ? (
          <div className="join-bar">
            <button className="b-mute" onClick={async () => { try { await api(`/chats/${chat.id}`, { method: 'PATCH', body: { muted: !chat.muted } }); onChanged?.(); } catch {} }}>
              {chat.muted ? t('unmute') : t('mute')}
            </button>
            <button className="b-join" onClick={() => setShowInfo(true)}>{t('chatInfo')}</button>
          </div>
        ) : chat.type === 'channel' && myMember?.role === 'subscriber' ? (
          <div className="join-bar"><button className="b-join" onClick={() => setShowInfo(true)}>{t('members')} · {faNum(chat.memberCount, lang)}</button></div>
        ) : (
          <div className="composer" style={{ position: 'relative' }}>
            <button className="send-btn" onClick={() => { setShowEmoji(!showEmoji); setShowAttach(false); }} aria-label="emoji"><Icon name="smile" size={24} /></button>
            <textarea
              ref={taRef} rows={1} value={text} placeholder={editMsg ? t('editingMsg') : t('writeMessage')}
              onChange={(e) => setText(e.target.value)}
              onInput={(e) => { e.target.style.height = 'auto'; e.target.style.height = Math.min(130, e.target.scrollHeight) + 'px'; }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && enterToSend) { e.preventDefault(); submit(); }
              }}
            />
            <button className="send-btn" onClick={() => { setShowAttach(!showAttach); setShowEmoji(false); }} aria-label="attach"><Icon name="clip" size={23} /></button>
            {text.trim() || editMsg
              ? <button className="send-btn go" onClick={submit} aria-label={t('send')}><Icon name="plane" size={20} /></button>
              : <button className={'send-btn' + (recording ? ' go' : '')} onClick={toggleRecord} aria-label="voice"><Icon name="mic" size={23} /></button>}
            {showEmoji && (
              <div className="emoji-panel">
                <EmojiPicker onPick={(e) => { insertEmoji(e); }} />
                <button className="mini-btn" style={{ marginTop: 8 }} onClick={async () => {
                  const e = QUICK_REACTIONS[Math.floor(Math.random() * QUICK_REACTIONS.length)];
                  try { await onSend({ type: 'sticker', body: e }); setShowEmoji(false); } catch {}
                }}>🌟 {lang === 'fa' ? 'ارسال استیکر' : 'Send sticker'}</button>
              </div>
            )}
            {showAttach && (
              <div className="attach-menu">
                <button onClick={() => fileRef.current?.click()}><Icon name="image" size={20} /> {t('attachPhoto')}</button>
                <button onClick={() => docFileRef.current?.click()}><Icon name="file" size={20} /> {t('attachFile')}</button>
                <button onClick={() => { setShowAttach(false); setPollOpen(true); }}><Icon name="layers" size={20} /> {t('attachPoll')}</button>
                <button onClick={shareLocation}><Icon name="mapPin" size={20} /> {t('attachLocation')}</button>
                <button onClick={() => { setShowAttach(false); setContactOpen(true); }}><Icon name="user" size={20} /> {t('attachContact')}</button>
              </div>
            )}
          </div>
        )}
        {(showEmoji || showAttach) && <div style={{ position: 'fixed', inset: 0, zIndex: 5 }} onClick={() => { setShowEmoji(false); setShowAttach(false); }} />}
      </div>

      {menuFor && (
        <MsgMenu
          m={menuFor.msg} x={menuFor.x} y={menuFor.y} me={me} chat={chat} t={t} lang={lang}
          onClose={() => setMenuFor(null)}
          onReply={() => { setReplyTo(menuFor.msg); taRef.current?.focus(); }}
          onReact={async (e) => { try { await onReact(menuFor.msg, e); } catch {} }}
          onForward={() => onForward(menuFor.msg)}
          onEdit={() => { setEditMsg(menuFor.msg); setText(menuFor.msg.body || ''); taRef.current?.focus(); }}
          onDelete={(everyone) => setConfirmDel({ msg: menuFor.msg, everyone })}
          onPin={async () => { try { await api(`/chats/${chat.id}/pin`, { method: 'POST', body: { messageId: menuFor.msg.id } }); onChanged?.(); } catch {} }}
        />
      )}
      <ConfirmModal
        open={!!confirmDel} onClose={() => setConfirmDel(null)} title={t('delete')} icon="trash"
        text={confirmDel?.everyone ? t('deleteForEveryone') + '؟' : t('deleteForMe') + '؟'}
        confirmLabel={t('delete')} danger lang={lang}
        onConfirm={async () => { await onDeleteMsg(confirmDel.msg, confirmDel.everyone); }}
      />
      {lightbox && (
        <div className="lightbox" onClick={() => setLightbox(null)}>
          {lightbox.kind === 'video'
            ? <video src={lightbox.src} controls autoPlay />
            : <img src={lightbox.src} alt="" />}
          <button className="icon-btn" style={{ position: 'absolute', top: 14, insetInlineEnd: 14, color: '#fff', background: 'rgba(255,255,255,.15)' }} aria-label="x"><Icon name="x" size={22} /></button>
        </div>
      )}

      <PollModal open={pollOpen} onClose={() => setPollOpen(false)} t={t} lang={lang}
        onCreate={async (meta) => { await onSend({ type: 'poll', meta }); setPollOpen(false); }} />
      <ContactPickModal open={contactOpen} onClose={() => setContactOpen(false)} t={t} lang={lang} me={me}
        onPick={async (u) => { setContactOpen(false); await onSend({ type: 'contact', meta: { userId: u.id, name: u.name, phone: u.phone || '' } }); }} />
      <Modal open={callPickOpen} onClose={() => setCallPickOpen(false)} title={t('voiceCall')} icon="phone">
        {members.map((mm) => (
          <button key={mm.user.id} className="pick-row" onClick={() => { setCallPickOpen(false); onCall(mm.user, 'voice', chat.id); }}>
            <Avatar user={mm.user} size={44} showOnline online={mm.user.online} />
            <span style={{ flex: 1 }}><b>{mm.user.name}</b><br /><small style={{ color: 'var(--text2)' }}>{mm.role}</small></span>
            <Icon name="phone" size={19} />
          </button>
        ))}
      </Modal>
    </>
  );
}

function MsgMenu({ m, x, y, me, chat, t, lang, onClose, onReply, onReact, onForward, onEdit, onDelete, onPin }) {
  const canPin = ['owner', 'admin'].includes(chat.myRole) || me.isAdmin;
  const canEdit = m.mine && ['text', 'photo', 'video'].includes(m.type) && !m.deleted;
  const canDeleteEveryone = (m.mine || me.isAdmin || ['owner', 'admin'].includes(chat.myRole));
  const left = Math.max(8, Math.min(x, (typeof window !== 'undefined' ? window.innerWidth : 400) - 240));
  const top = Math.max(8, Math.min(y, (typeof window !== 'undefined' ? window.innerHeight : 600) - 340));
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 84 }} onClick={onClose} />
      <div className="pop-menu" style={{ position: 'fixed', top, insetInlineStart: left, zIndex: 85, minWidth: 225 }}>
        {!m.deleted && (
          <div style={{ display: 'flex', gap: 2, padding: '4px 6px 8px', borderBottom: '1px solid var(--border)', marginBottom: 6 }}>
            {QUICK_REACTIONS.map((e) => (
              <button key={e} style={{ flex: 1, padding: '4px 0', fontSize: 19, justifyContent: 'center' }} onClick={async () => { await onReact(e); onClose(); }}>{e}</button>
            ))}
          </div>
        )}
        {!m.deleted && <button onClick={() => { onReply(); onClose(); }}><Icon name="reply" size={18} /> {t('replyTo')}</button>}
        {!m.deleted && canPin && <button onClick={async () => { await onPin(); onClose(); }}><Icon name="pin" size={18} /> {t('pin')}</button>}
        {!m.deleted && <button onClick={() => { onForward(); onClose(); }}><Icon name="share" size={18} /> {t('forward')}</button>}
        {m.body && <button onClick={() => { copyText(m.body, t('copied')); onClose(); }}><Icon name="file" size={18} /> {t('copy')}</button>}
        {canEdit && <button onClick={() => { onEdit(); onClose(); }}><Icon name="edit" size={18} /> {t('edit')}</button>}
        {canDeleteEveryone && !m.deleted && <button className="danger" onClick={() => { onDelete(true); }}><Icon name="trash" size={18} /> {t('deleteForEveryone')}</button>}
        {!m.deleted && <button className="danger" onClick={() => { onDelete(false); }}><Icon name="trash" size={18} /> {t('deleteForMe')}</button>}
      </div>
    </>
  );
}

function Bubble({ m, chat, me, t, lang, showSender, senderColor, read, onOpenMenu, onLightbox, onVote, onReplyQuote }) {
  if (m.type === 'service') {
    const name = m.meta?.userName || '';
    const txt = {
      fa: { created: 'گفتگو ساخته شد', joined: `${name} پیوست`, left: `${name} گفتگو را ترک کرد`, kicked: `${name} اخراج شد` },
      en: { created: 'Chat created', joined: `${name} joined`, left: `${name} left`, kicked: `${name} was removed` },
    }[lang]?.[m.meta?.kind] || m.body;
    return <div className="msg-row" style={{ justifyContent: 'center' }}><span className="service-pill">{txt}</span></div>;
  }
  const mine = m.mine;
  const gradIdx = typeof m.meta?.grad === 'number' ? m.meta.grad : (m.id % 6) + 1;
  const isMedia = ['photo', 'video'].includes(m.type);
  const tick = mine ? (
    <span className={'ticks' + (read ? ' read' : '')}><Icon name={read ? 'checkDouble' : 'check'} size={15} /></span>
  ) : null;
  const metaRow = (
    <>
      {m.editedAt && <span className="edited-tag">{t('edited')}</span>}
      {chat.type === 'channel' && !mine && <span style={{ display: 'inline-flex', gap: 3, alignItems: 'center' }}><Icon name="eye" size={13} />{faNum(m.views || 0, lang)}</span>}
      <span>{fmtClock(m.createdAt, lang)}</span>
      {tick}
    </>
  );
  let inner = null;
  if (m.deleted) {
    inner = <span className="deleted-msg">🚫 {t('deletedMsg')}</span>;
  } else if (m.type === 'sticker') {
    return (
      <div className={'msg-row' + (mine ? ' mine' : '')} data-mid={m.id}>
        <div className="sticker-big">{m.body || '🌟'}</div>
        <button className="msg-actions-btn icon-btn" onClick={(e) => onOpenMenu(e.clientX, e.clientY)} aria-label="menu"><Icon name="dotsH" size={17} /></button>
      </div>
    );
  } else if (m.type === 'voice') {
    inner = <VoiceBubble m={m} lang={lang} />;
  } else if (m.type === 'poll' && m.poll) {
    inner = (
      <div className="poll-box">
        <div className="poll-q">{m.poll.question}</div>
        {m.poll.options.map((o, i) => {
          const pct = m.poll.total ? Math.round((m.poll.counts[i] / m.poll.total) * 100) : 0;
          const voted = m.poll.myVotes.includes(i);
          return (
            <button key={i} className={'poll-opt' + (voted ? ' mine' : '')} onClick={() => onVote(i)}>
              <span className="fill" style={{ width: pct + '%' }} />
              <span style={{ position: 'relative', display: 'inline-flex', gap: 6, alignItems: 'center' }}>{voted && <Icon name="check" size={15} />}{o}</span>
              <span style={{ position: 'relative', fontSize: 12.5, color: 'var(--text2)' }}>{faNum(pct, lang)}%</span>
            </button>
          );
        })}
        <div className="poll-total">{faNum(m.poll.total, lang)} {t('votes')}{m.poll.multiple ? ' · ' + (lang === 'fa' ? 'چندگزینه‌ای' : 'multiple') : ''}</div>
      </div>
    );
  } else if (m.type === 'location') {
    inner = (
      <a className="loc-card" href={`https://www.google.com/maps?q=${m.meta.lat},${m.meta.lng}`} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>
        <span style={{ textAlign: 'center' }}>
          <span className="loc-map"><Icon name="mapPin" size={34} /></span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{faNum(Number(m.meta.lat).toFixed(4), lang)}, {faNum(Number(m.meta.lng).toFixed(4), lang)}</span>
        </span>
      </a>
    );
  } else if (m.type === 'contact') {
    inner = (
      <div className="contact-card">
        <Avatar name={m.meta?.name || '?'} size={46} />
        <div style={{ flex: 1 }}>
          <b>{m.meta?.name || t('contactMsg')}</b>
          {m.meta?.phone && <div dir="ltr" style={{ color: 'var(--text2)', fontSize: 13, textAlign: 'left' }}>{m.meta.phone}</div>}
        </div>
      </div>
    );
  } else if (m.type === 'call') {
    const missed = ['missed', 'rejected', 'busy'].includes(m.meta?.status);
    inner = (
      <div className="call-rec" style={{ color: missed ? 'var(--red)' : 'inherit' }}>
        <Icon name={m.meta?.callType === 'video' ? 'video' : 'phone'} size={20} />
        <span>
          <b>{m.meta?.callType === 'video' ? t('videoCall') : t('voiceCall')}</b>
          <span style={{ display: 'block', fontSize: 12.5, color: 'var(--text2)' }}>
            {missed ? t('missedCall') : `${t('endedCall')} · ${fmtDuration(m.meta?.duration || 0, lang)}`}
          </span>
        </span>
      </div>
    );
  } else if (m.type === 'file') {
    inner = (
      <a className="file-card" href={m.fileUrl || '#'} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }} download={m.fileName}>
        <span className="file-ic"><Icon name="file" size={22} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 190 }}>{m.fileName || t('fileMsg')}</b>
          <small style={{ color: 'var(--text2)' }}>{fmtSize(m.fileSize, lang)}</small>
        </span>
        <Icon name="download" size={19} />
      </a>
    );
  }

  const mediaBlock = isMedia && !m.deleted ? (
    m.fileUrl ? (
      m.type === 'photo'
        ? <img className="msg-photo" src={m.fileUrl} alt="" loading="lazy" onClick={() => onLightbox({ kind: 'photo', src: m.fileUrl })} />
        : <video className="msg-video" src={m.fileUrl} controls preload="metadata" onClick={() => onLightbox?.({ kind: 'video', src: m.fileUrl })} />
    ) : (
      <div className={`media-ph grad${gradIdx}`} onClick={() => m.type === 'photo' && onLightbox({ kind: 'photo', src: '' })} style={{ cursor: m.type === 'photo' ? 'pointer' : 'default' }}>
        <span style={{ fontSize: 54 }}>{m.type === 'photo' ? '🖼️' : '🎬'}</span>
        {m.duration > 0 && <span style={{ position: 'absolute', bottom: 8, insetInlineEnd: 10, background: 'rgba(0,0,0,.55)', color: '#fff', padding: '1px 8px', borderRadius: 10, fontSize: 12 }}>{fmtDuration(m.duration, lang)}</span>}
      </div>
    )
  ) : null;

  const textBody = m.body ? <span>{linkify(m.body)}</span> : null;
  const metaName = showSender && m.sender ? (
    <div className="sender-nm" style={{ color: senderColor }}>{m.sender.name}</div>
  ) : null;

  return (
    <div className={'msg-row' + (mine ? ' mine' : '')} data-mid={m.id}>
      {!mine && <button className="msg-actions-btn icon-btn" style={{ order: -1 }} onClick={(e) => onOpenMenu(e.clientX, e.clientY)} aria-label="menu"><Icon name="dotsH" size={17} /></button>}
      <div className={'bubble' + (isMedia && !m.body ? ' no-pad' : '')} style={m.type === 'sticker' ? { background: 'transparent', boxShadow: 'none' } : undefined}>
        {m.forwardFromName && <div className="fwd-label">↪ {t('forward')}: <b>{m.forwardFromName}</b></div>}
        {m.replyTo && (
          <div className="reply-quote" onClick={() => onReplyQuote(m.replyTo.id)}>
            <div className="rq-nm">{m.replyTo.senderName}</div>
            <div className="rq-body">{m.replyTo.body || m.replyTo.type}</div>
          </div>
        )}
        {metaName}
        {mediaBlock}
        {inner}
        {textBody && (isMedia ? <div style={{ marginTop: 5 }}>{textBody}</div> : textBody)}
        <span className="meta">{metaRow}</span>
        {m.reactions?.length > 0 && (
          <div className="reactions-row" style={{ clear: 'both' }}>
            {m.reactions.map((r) => (
              <button key={r.emoji} className={'reaction-chip' + (r.mine ? ' mine' : '')} onClick={() => onVote && onOpenMenu(window.innerWidth / 2, window.innerHeight / 2)}>
                {r.emoji} <b style={{ fontSize: 12 }}>{faNum(r.count, lang)}</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {mine && <button className="msg-actions-btn icon-btn" onClick={(e) => onOpenMenu(e.clientX, e.clientY)} aria-label="menu"><Icon name="dotsH" size={17} /></button>}
    </div>
  );
}

function PollModal({ open, onClose, t, lang, onCreate }) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState((lang === 'fa' ? 'گزینه اول\nگزینه دوم\n' : 'Option 1\nOption 2\n'));
  const [multiple, setMultiple] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={t('attachPoll')} icon="layers">
      <div className="field"><label>{t('pollQuestion')}</label>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="…" /></div>
      <div className="field"><label>{t('pollOptions')}</label>
        <textarea className="input" rows={4} value={opts} onChange={(e) => setOpts(e.target.value)} /></div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Switch on={multiple} onChange={setMultiple} />
        <span style={{ fontWeight: 700, fontSize: 14 }}>{lang === 'fa' ? 'رأی چندگزینه‌ای' : 'Multiple choice'}</span>
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !q.trim()} onClick={async () => {
        setBusy(true);
        try { await onCreate({ question: q.trim(), options: opts.split('\n').map((s) => s.trim()).filter(Boolean), multiple }); }
        finally { setBusy(false); }
      }}>{t('createPoll')}</button>
    </Modal>
  );
}

function ContactPickModal({ open, onClose, t, lang, me, onPick }) {
  const [list, setList] = useState([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!open) return;
    api('/contacts').then((r) => setList(r.contacts.map((c) => c.user))).catch(() => {});
  }, [open]);
  async function find() {
    try { const r = await api('/users/find', { method: 'POST', body: { query: q } }); setFound(r.user); }
    catch { setFound(null); toast(t('noResult'), 'x'); }
  }
  const shown = list.filter((u) => u.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={open} onClose={onClose} title={t('attachContact')} icon="user">
      <div className="searchbox" style={{ marginBottom: 12 }}>
        <Icon name="search" size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchContacts')} onKeyDown={(e) => e.key === 'Enter' && find()} />
        <button className="mini-btn" onClick={find}>{t('search')}</button>
      </div>
      {found && (
        <button className="pick-row" onClick={() => onPick(found)}>
          <Avatar user={found} size={44} /><span style={{ flex: 1 }}><b>{found.name}</b><br /><small style={{ color: 'var(--text2)' }}>@{found.username || ''}</small></span><Icon name="forward" size={18} />
        </button>
      )}
      {shown.map((u) => (
        <button key={u.id} className="pick-row" onClick={() => onPick(u)}>
          <Avatar user={u} size={44} showOnline online={u.online} /><span style={{ flex: 1 }}><b>{u.name}</b>{u.username && <span style={{ color: 'var(--text2)', fontSize: 12.5 }}> @{u.username}</span>}</span>
        </button>
      ))}
      {shown.length === 0 && !found && <p style={{ color: 'var(--text2)', textAlign: 'center' }}>{t('noContacts')}</p>}
    </Modal>
  );
}
