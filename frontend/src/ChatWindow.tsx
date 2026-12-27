import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, uploadFiles, fmtTime, fmtDate, faNum } from './api';
import { Avatar, Icon, icons, Modal, Spinner, EMOJIS } from './ui';

export type Notify = (msg: string, kind?: 'ok' | 'err') => void;

interface Props {
  chat: any; me: any; socketSend: (e: string, d: any) => void;
  notify: Notify; onOpenChat: (chatId: string) => void;
  onCall: (peerId: string, type: 'audio' | 'video', chatId: string) => void;
  onChatChanged: () => void; incomingMsg: any; // last ws message event payload {chat_id,msg}
  featureOn: (k: string) => boolean;
}

export default function ChatWindow({ chat, me, socketSend, notify, onOpenChat, onCall, onChatChanged, incomingMsg, featureOn }: Props) {
  const [messages, setMessages] = useState<any[]>([]);
  const [pinned, setPinned] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState(chat.draft || '');
  const [replyTo, setReplyTo] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [actionMsg, setActionMsg] = useState<any>(null);
  const [forwardFor, setForwardFor] = useState<any>(null);
  const [myChats, setMyChats] = useState<any[]>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [users, setUsers] = useState<any[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [lightbox, setLightbox] = useState<any>(null);
  const [translateOut, setTranslateOut] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [unlocked, setUnlocked] = useState(!chat.locked);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mediaRef = useRef<any>(null);
  const recorderRef = useRef<any>(null);
  const chunksRef = useRef<any[]>([]);
  const typingTimer = useRef<any>(null);
  const draftTimer = useRef<any>(null);

  const pin = unlocked ? (sessionStorage.getItem('zira_pin_' + chat.id) || undefined) : undefined;
  const opts = pin ? { chatPin: pin } : undefined;

  const load = useCallback(async (q = '') => {
    if (chat.locked && !unlocked) { setLoading(false); return; }
    setLoading(true);
    try {
      const r: any = await api('GET', `/chats/${chat.id}/messages?limit=100` + (q ? `&q=${encodeURIComponent(q)}` : ''), undefined, opts);
      setMessages(r.messages); setPinned(r.pinned);
      await api('POST', `/chats/${chat.id}/read`, {}).catch(() => {});
    } catch (e: any) { if (e.code !== 'chat_locked') notify(e.message, 'err'); }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id, unlocked]);
  useEffect(() => { setText(chat.draft || ''); setUnlocked(!chat.locked); if (!chat.locked) load(); else setLoading(false); }, [chat.id]); // eslint-disable-line
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [messages.length, chat.id]);

  // realtime inserts handled via prop
  const lastHandledRef = useRef('');
  useEffect(() => {
    if (!incomingMsg || incomingMsg.chat_id !== chat.id) return;
    if (incomingMsg.kind === 'new') {
      const m = incomingMsg.message;
      if (m.id === lastHandledRef.current) return; lastHandledRef.current = m.id;
      setMessages(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);
      if (m.sender?.id !== me.id) api('POST', `/chats/${chat.id}/read`, {}).catch(() => {});
    } else if (incomingMsg.kind === 'edited') {
      setMessages(prev => prev.map(x => x.id === incomingMsg.message.id ? incomingMsg.message : x));
    } else if (incomingMsg.kind === 'deleted') {
      setMessages(prev => prev.filter(x => x.id !== incomingMsg.data.id));
    } else if (incomingMsg.kind === 'reaction') {
      setMessages(prev => prev.map(x => x.id === incomingMsg.data.message_id ? { ...x, reactions: incomingMsg.data.reactions } : x));
    } else if (incomingMsg.kind === 'typing') {
      if (incomingMsg.data.user_id !== me.id) {
        setTypingUsers(t => ({ ...t, [incomingMsg.data.user_id]: incomingMsg.data.typing !== false }));
        setTimeout(() => setTypingUsers(t => ({ ...t, [incomingMsg.data.user_id]: false })), 3000);
      }
    } else if (incomingMsg.kind === 'read') {
      setMessages(prev => prev.map(x => x.sender_id === me.id ? { ...x, receipts: { ...x.receipts, read: (x.receipts?.total || 0) } } : x));
    }
  }, [incomingMsg, chat.id, me.id]);

  const sendText = async () => {
    const body = text.trim();
    if (recording) return stopRecording(true);
    if (!body && !editing) return;
    try {
      if (editing) {
        await api('PATCH', `/messages/${editing.id}`, { body }, opts);
        setMessages(messages.map(m => m.id === editing.id ? { ...m, body } : m));
        setEditing(null); setText('');
      } else {
        const r: any = await api('POST', `/chats/${chat.id}/messages`, {
          body, type: 'text', reply_to_id: replyTo?.id || undefined,
          scheduled_at: scheduledOpen && scheduleAt ? new Date(scheduleAt).toISOString() : undefined,
        }, opts);
        if (!r.message.scheduled_at || new Date(r.message.scheduled_at) <= new Date()) setMessages([...messages, r.message]);
        else notify('پیام زمان‌بندی شد ⏰');
        setText(''); setReplyTo(null); setScheduledOpen(false);
        onChatChanged();
      }
      socketSend('typing', { chat_id: chat.id, typing: false });
    } catch (e: any) { notify(e.message, 'err'); }
  };

  const sendWithFile = async (files: File[], caption = '') => {
    try {
      const up: any = await uploadFiles(files, chat.id);
      for (let i = 0; i < up.files.length; i++) {
        const f = up.files[i];
        const type = f.mime?.startsWith('image/') ? 'image' : f.mime?.startsWith('video/') ? 'video' : f.mime?.startsWith('audio/') ? 'audio' : 'file';
        const r: any = await api('POST', `/chats/${chat.id}/messages`, { body: i === 0 ? caption : '', type, file_id: f.id, reply_to_id: i === 0 ? replyTo?.id : undefined }, opts);
        setMessages(prev => [...prev, r.message]);
      }
      setReplyTo(null); onChatChanged();
    } catch (e: any) { notify(e.message, 'err'); }
  };

  const onType = (v: string) => {
    setText(v);
    socketSend('typing', { chat_id: chat.id, typing: !!v });
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => socketSend('typing', { chat_id: chat.id, typing: false }), 2500);
    clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => api('POST', `/chats/${chat.id}/prefs`, { draft: v }, opts).catch(() => {}), 800);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRef.current = stream;
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e: any) => chunksRef.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
          try {
            const up: any = await uploadFiles([file], chat.id, 'voice');
            const r: any = await api('POST', `/chats/${chat.id}/messages`, { body: '', type: 'voice', file_id: up.files[0].id }, opts);
            setMessages(prev => [...prev, r.message]); onChatChanged();
          } catch (e: any) { notify(e.message, 'err'); }
        }
        setRecSec(0);
      };
      recorderRef.current = rec; rec.start();
      setRecording(true);
      const t0 = Date.now();
      const iv = setInterval(() => { setRecSec(Math.round((Date.now() - t0) / 1000)); if (!recorderRef.current || recorderRef.current.state === 'inactive') clearInterval(iv); }, 500);
    } catch { notify('دسترسی به میکروفون داده نشد', 'err'); }
  };
  const stopRecording = (send: boolean) => {
    setRecording(false);
    if (recorderRef.current) {
      if (!send) { chunksRef.current = []; recorderRef.current.onstop = () => { mediaRef.current?.getTracks().forEach((t: any) => t.stop()); }; }
      try { recorderRef.current.stop(); } catch {}
      recorderRef.current = null;
    }
  };

  const shareLocation = () => {
    if (!navigator.geolocation) return notify('موقعیت‌یابی پشتیبانی نمی‌شود', 'err');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        const r: any = await api('POST', `/chats/${chat.id}/messages`, { type: 'location', body: 'موقعیت مکانی', payload: { lat: pos.coords.latitude, lng: pos.coords.longitude } }, opts);
        setMessages([...messages, r.message]); onChatChanged();
      } catch (e: any) { notify(e.message, 'err'); }
    }, () => notify('اجازه موقعیت مکانی داده نشد', 'err'));
  };

  const react = async (m: any, emoji: string) => {
    try {
      const r: any = await api('POST', `/messages/${m.id}/reactions`, { emoji }, opts);
      setMessages(messages.map(x => x.id === m.id ? { ...x, reactions: r.reactions } : x));
    } catch (e: any) { notify(e.message, 'err'); }
  };

  const doAction = async (kind: string, m: any) => {
    setActionMsg(null);
    try {
      if (kind === 'reply') setReplyTo(m);
      else if (kind === 'edit') { setEditing(m); setText(m.body || ''); }
      else if (kind === 'copy') { await navigator.clipboard?.writeText(m.body || ''); notify('کپی شد'); }
      else if (kind === 'save') { await api('POST', `/messages/${m.id}/save`, {}); notify('در پیام‌های ذخیره‌شده ذخیره شد 🔖'); }
      else if (kind === 'forward') { const r: any = await api('GET', '/chats'); setMyChats(r.chats); setForwardFor(m); }
      else if (kind === 'pin') { await api('POST', `/messages/${m.id}/pin`, {}); notify('سنجاق شد 📌'); load(); onChatChanged(); }
      else if (kind === 'unpin') { await api('DELETE', `/messages/${m.id}/pin`); notify('سنجاق برداشته شد'); load(); }
      else if (kind === 'delete') {
        if (m.sender_id === me.id && confirm('حذف دوطرفه (برای همه)؟\nOK = برای همه، Cancel = فقط برای من')) {
          await api('DELETE', `/messages/${m.id}`, { for_all: true }, opts);
        } else await api('DELETE', `/messages/${m.id}`, {}, opts);
        setMessages(messages.filter(x => x.id !== m.id)); onChatChanged();
      } else if (kind === 'translate') {
        const r: any = await api('POST', '/ai/translate', { text: m.body, target: 'فارسی' });
        setTranslateOut(r.translation);
      }
    } catch (e: any) { notify(e.message, 'err'); }
  };

  const isTyping = Object.values(typingUsers).some(Boolean);
  const typingName = chat.type === 'dm' ? '' : '';

  if (chat.locked && !unlocked) {
    return (
      <div className="flex-1 flex items-center justify-center wallpaper p-6">
        <div className="glass card p-6 w-full max-w-xs text-center anim-pop">
          <div className="text-emerald-400 flex justify-center mb-2"><Icon d={icons.lock} size={36} /></div>
          <h3 className="font-extrabold mb-1">گفتگوی قفل‌شده</h3>
          <p className="text-xs opacity-65 mb-3">برای مشاهده پیام‌ها PIN را وارد کنید.</p>
          <input className="field text-center tracking-widest" dir="ltr" type="password" inputMode="numeric" value={pinInput} onChange={(e) => setPinInput(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter') unlock(); }} />
          <button className="btn-primary w-full mt-3" onClick={unlock}>باز کردن</button>
        </div>
      </div>
    );
  }
  async function unlock() {
    try {
      await api('POST', `/chats/${chat.id}/unlock`, { pin: pinInput });
      sessionStorage.setItem('zira_pin_' + chat.id, pinInput);
      setUnlocked(true); load();
    } catch (e: any) { notify(e.message, 'err'); }
  }

  const peer = chat.other_user;
  const subtitle = isTyping ? 'در حال تایپ…' : chat.type === 'dm' ? (peer?.is_online ? (peer?.presence_status === 'busy' ? 'مشغول' : peer?.presence_status === 'dnd' ? 'مزاحم نشوید' : 'آنلاین') : `آخرین بازدید ${peer?.last_seen_at ? fmtDate(peer.last_seen_at) : ''}`) : `${faNum(chat.member_count)} عضو`;

  let lastDay = '';
  return (
    <div className="flex-1 flex flex-col min-w-0 wallpaper relative">
      {/* header */}
      <header className="glass flex items-center gap-2 px-3 sm:px-4 py-2.5 z-10" style={{ borderRadius: 0 }}>
        <button className="icon-btn sm:hidden" onClick={() => onOpenChat('')} aria-label="بازگشت"><Icon d="M9 18l6-6-6-6" /></button>
        <Avatar user={peer} chat={chat.type !== 'dm' ? chat : undefined} size={42} />
        <div className="flex-1 min-w-0">
          <p className="font-extrabold truncate flex items-center gap-1">{chat.title} {peer?.is_verified && <span className="text-emerald-400 text-sm">✓</span>}</p>
          <p className={`text-[11px] truncate ${isTyping ? 'text-emerald-400' : 'opacity-60'}`}>{subtitle}</p>
        </div>
        {peer && chat.type === 'dm' && <>
          <button className="icon-btn" title="تماس صوتی" onClick={() => onCall(peer.id, 'audio', chat.id)}><Icon d={icons.phone} /></button>
          <button className="icon-btn" title="تماس تصویری" onClick={() => onCall(peer.id, 'video', chat.id)}><Icon d={icons.video} /></button>
        </>}
        <button className="icon-btn" title="جستجو در گفتگو" onClick={() => setSearchOpen(!searchOpen)}><Icon d={icons.search} /></button>
      </header>

      {searchOpen && (
        <div className="glass px-3 py-2 flex gap-2 items-center z-10" style={{ borderRadius: 0 }} dir="rtl">
          <input className="field flex-1 !py-2" placeholder="جستجو در پیام‌های این گفتگو…" value={searchQ} onChange={(e) => setSearchQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load(searchQ)} />
          <button className="btn-ghost text-sm flex-none" onClick={() => load(searchQ)}>جستجو</button>
          <button className="btn-ghost text-sm flex-none" onClick={() => { setSearchOpen(false); setSearchQ(''); load(); }}>همه</button>
        </div>
      )}

      {pinned && (
        <button className="mx-3 mt-2 glass rounded-2xl px-3 py-2 text-right text-xs flex items-center gap-2 z-10" onClick={() => { const el = document.getElementById('msg-' + pinned.id); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
          <span className="text-emerald-400 flex-none"><Icon d={icons.pin} size={15} /></span>
          <span className="flex-1 truncate"><b>سنجاق‌شده:</b> {pinned.body || pinned.file?.name || 'رسانه'}</span>
        </button>
      )}

      {/* messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto scroll-thin px-3 sm:px-6 py-4 space-y-1.5">
        {loading ? <div className="space-y-3 max-w-2xl mx-auto"><div className="skeleton h-16 w-2/3" /><div className="skeleton h-12 w-1/2 mr-auto" /><div className="skeleton h-20 w-3/5" /></div>
          : !messages.length ? (
            <div className="h-full flex flex-col items-center justify-center text-center opacity-75">
              <div className="text-emerald-400/70 mb-2"><Icon d={icons.chat} size={44} /></div>
              <p className="font-bold">هنوز پیامی نیست</p>
              <p className="text-xs mt-1">اولین پیام را بنویسید 👋</p>
            </div>
          ) : messages.map((m) => {
            const day = fmtDate(m.created_at);
            const showDay = day !== lastDay ? (lastDay = day, true) : false;
            const mine = m.sender_id === me.id;
            if (m.type === 'system') return (
              <div key={m.id}>
                {showDay && <DayDivider label={day} />}
                <div className="flex justify-center my-2"><span className="glass rounded-full px-3 py-1 text-[11px] opacity-80">{m.body}</span></div>
              </div>
            );
            return (
              <div key={m.id}>
                {showDay && <DayDivider label={day} />}
                <div id={'msg-' + m.id} className={`flex ${mine ? 'justify-end flex-row-reverse' : ''}`}>
                  <div className={`group max-w-[82%] sm:max-w-[68%]`} style={{ marginInlineStart: mine ? 'auto' : undefined }}>
                    <div className={`relative rounded-2xl px-3 py-2 shadow-md ${mine ? 'bg-gradient-to-bl from-emerald-600 to-emerald-700 text-white rounded-bl-md' : 'glass rounded-br-md'}`} style={!mine ? { background: 'rgba(255,255,255,.08)' } : undefined}>
                      {!mine && chat.type !== 'dm' && m.sender && <p className="text-[11px] font-bold text-emerald-300 mb-0.5">{m.sender.display_name}</p>}
                      {m.reply_preview && (
                        <button className="block w-full text-right rounded-lg bg-black/15 border-r-2 border-emerald-300/70 px-2 py-1 mb-1.5 text-[11px] truncate" onClick={() => document.getElementById('msg-' + m.reply_preview.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
                          <b>{m.reply_preview.sender?.display_name || ''}</b> · {m.reply_preview.body || m.reply_preview.type}
                        </button>
                      )}
                      {m.forwarded_from_id && <p className="text-[10px] opacity-60 mb-0.5">↪ فوروارد شده</p>}
                      <MessageBody m={m} onLightbox={setLightbox} onVote={async (idx: number) => { try { const r: any = await api('POST', `/messages/${m.id}/vote`, { option_index: idx }, opts); setMessages(messages.map(x => x.id === m.id ? { ...x, poll: r.poll } : x)); } catch (e: any) { notify(e.message, 'err'); } }} onOpenChat={onOpenChat} />
                      <div className="flex items-center gap-1 justify-end mt-1 text-[10px] opacity-70">
                        {m.scheduled_at && new Date(m.scheduled_at) > new Date() && <span className="inline-flex items-center gap-0.5"><Icon d={icons.clock} size={11} /> زمان‌بندی‌شده</span>}
                        {m.edited_at && <span>ویرایش شده</span>}
                        <span>{fmtTime(m.created_at)}</span>
                        {mine && (m.scheduled_at && new Date(m.scheduled_at) > new Date() ? <Icon d={icons.clock} size={12} /> : m.receipts?.read > 0 ? <span className="text-teal-200"><Icon d={icons.checks} size={13} /></span> : m.receipts?.delivered > 0 ? <Icon d={icons.check} size={12} /> : <Icon d={icons.clock} size={12} />)}
                      </div>
                      <button className="absolute -top-2 opacity-0 group-hover:opacity-100 transition icon-btn !w-7 !h-7 bg-black/40 text-white" style={{ insetInlineEnd: -6 }} onClick={() => setActionMsg(m)} aria-label="اقدامات پیام"><Icon d="M6 12h.01M12 12h.01M18 12h.01" size={16} /></button>
                    </div>
                    {m.reactions?.length > 0 && (
                      <div className="flex gap-1 mt-1 flex-wrap" style={{ justifyContent: mine ? 'flex-start' : 'flex-end' }}>
                        {m.reactions.map((r: any) => (
                          <button key={r.emoji} onClick={() => react(m, r.emoji)} className={`text-xs rounded-full px-2 py-0.5 border transition ${r.mine ? 'bg-emerald-500/35 border-emerald-400' : 'bg-black/25 border-white/15'}`}>{r.emoji} {faNum(r.count)}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        {isTyping && (
          <div className="flex"><div className="glass rounded-2xl rounded-br-md px-3.5 py-2.5 flex gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot" /><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot" /><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot" /></div></div>
        )}
      </div>

      {/* reply / edit bar */}
      {(replyTo || editing) && (
        <div className="px-3 pt-2">
          <div className="glass rounded-2xl px-3 py-2 flex items-center gap-2 text-xs">
            <span className="text-emerald-400"><Icon d={editing ? icons.edit : icons.reply} size={15} /></span>
            <span className="flex-1 truncate">{editing ? 'ویرایش پیام: ' : 'پاسخ به: '}<b>{(editing?.body || replyTo?.body || '').slice(0, 80)}</b></span>
            <button className="icon-btn !w-7 !h-7" onClick={() => { setReplyTo(null); setEditing(null); }}><Icon d={icons.x} size={14} /></button>
          </div>
        </div>
      )}

      {/* composer */}
      <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-2 relative">
        {attachOpen && (
          <div className="absolute bottom-full mb-2 glass rounded-2xl p-2 flex flex-col gap-1 z-20 anim-pop" style={{ insetInlineStart: 16, background: 'rgba(8,32,22,.95)' }}>
            <AttachBtn icon={icons.image} label="عکس / ویدئو / فایل" onClick={() => fileRef.current?.click()} />
            <AttachBtn icon={icons.mapPin} label="ارسال موقعیت" onClick={() => { setAttachOpen(false); shareLocation(); }} />
            {featureOn('msg.contact') && <AttachBtn icon={icons.user} label="ارسال مخاطب" onClick={async () => { setAttachOpen(false); setContactOpen(true); try { setUsers((await api('GET', '/users')).users); } catch {} }} />}
            {featureOn('msg.poll') && <AttachBtn icon={icons.chart} label="نظرسنجی" onClick={() => { setAttachOpen(false); setPollOpen(true); }} />}
            {featureOn('msg.schedule') && <AttachBtn icon={icons.clock} label="زمان‌بندی ارسال" onClick={() => { setScheduledOpen(!scheduledOpen); setAttachOpen(false); }} />}
          </div>
        )}
        {emojiOpen && (
          <div className="absolute bottom-full mb-2 glass rounded-2xl p-3 z-20 anim-pop grid grid-cols-8 gap-1" style={{ insetInlineStart: 16, background: 'rgba(8,32,22,.97)' }}>
            {EMOJIS.map(e => <button key={e} className="text-2xl p-1 hover:scale-125 transition" onClick={() => onType(text + e)}>{e}</button>)}
          </div>
        )}
        {scheduledOpen && (
          <div className="mb-2 glass rounded-2xl px-3 py-2 flex items-center gap-2 text-sm">
            <Icon d={icons.clock} size={16} />
            <span className="text-xs">ارسال در:</span>
            <input type="datetime-local" className="field !w-auto !py-1.5 flex-1" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
            <button className="chip" onClick={() => setScheduledOpen(false)}>حذف</button>
          </div>
        )}
        <input ref={fileRef} type="file" multiple className="hidden" accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.zip,.txt" onChange={(e) => { if (e.target.files?.length) sendWithFile(Array.from(e.target.files), text.trim()); setAttachOpen(false); e.target.value = ''; }} />
        <div className="glass rounded-3xl flex items-end gap-1 p-1.5" style={{ background: 'rgba(10,38,26,.9)' }}>
          <button className="icon-btn text-emerald-300" onClick={() => { setAttachOpen(!attachOpen); setEmojiOpen(false); }} aria-label="پیوست"><Icon d={icons.paperclip} /></button>
          <button className="icon-btn text-amber-300" onClick={() => { setEmojiOpen(!emojiOpen); setAttachOpen(false); }} aria-label="ایموجی"><Icon d={icons.smile} /></button>
          {recording ? (
            <div className="flex-1 flex items-center gap-2 px-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <b className="text-sm" dir="ltr">{Math.floor(recSec / 60)}:{String(recSec % 60).padStart(2, '0')}</b>
              <span className="text-xs opacity-60 flex-1">در حال ضبط صدا…</span>
              <button className="icon-btn text-red-400" onClick={() => stopRecording(false)} aria-label="لغو"><Icon d={icons.trash} /></button>
              <button className="icon-btn text-emerald-400" onClick={() => stopRecording(true)} aria-label="ارسال صوت"><Icon d={icons.send} /></button>
            </div>
          ) : (
            <>
              <textarea className="flex-1 bg-transparent resize-none px-1 py-2 text-sm max-h-32 scroll-thin" rows={1} placeholder={editing ? 'ویرایش پیام…' : 'پیام بنویسید…'} value={text}
                onChange={(e) => onType(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } }}
                onBlur={() => socketSend('typing', { chat_id: chat.id, typing: false })} />
              {text.trim() ? (
                <button className="icon-btn !bg-emerald-500 text-white hover:!bg-emerald-400 pulse-ring" onClick={sendText} aria-label="ارسال"><Icon d={icons.send} /></button>
              ) : featureOn('msg.voice') ? (
                <button className="icon-btn text-emerald-300" onClick={startRecording} aria-label="ضبط صدا"><Icon d={icons.mic} /></button>
              ) : null}
            </>
          )}
        </div>
      </div>

      {actionMsg && (
        <Modal title="اقدامات پیام" onClose={() => setActionMsg(null)}>
          <div className="flex gap-1.5 justify-center mb-4 flex-wrap">
            {['❤️', '👍', '😂', '😮', '😢', '🔥'].map(e => <button key={e} className="text-3xl p-1.5 hover:scale-125 transition" onClick={() => { react(actionMsg, e); setActionMsg(null); }}>{e}</button>)}
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <ActBtn icon={icons.reply} label="پاسخ" onClick={() => doAction('reply', actionMsg)} />
            <ActBtn icon={icons.forward} label="فوروارد" onClick={() => doAction('forward', actionMsg)} />
            <ActBtn icon={icons.bookmark} label="ذخیره" onClick={() => doAction('save', actionMsg)} />
            <ActBtn icon={icons.share} label="کپی متن" onClick={() => doAction('copy', actionMsg)} />
            {actionMsg.pinned ? <ActBtn icon={icons.pin} label="برداشتن سنجاق" onClick={() => doAction('unpin', actionMsg)} /> : <ActBtn icon={icons.pin} label="سنجاق کردن" onClick={() => doAction('pin', actionMsg)} />}
            {actionMsg.sender_id === me.id && <ActBtn icon={icons.edit} label="ویرایش" onClick={() => doAction('edit', actionMsg)} />}
            {featureOn('ai.translate') && actionMsg.body && <ActBtn icon={icons.sparkles} label="ترجمه (AI)" onClick={() => doAction('translate', actionMsg)} />}
            <ActBtn icon={icons.trash} label="حذف" danger onClick={() => doAction('delete', actionMsg)} />
          </div>
        </Modal>
      )}

      {forwardFor && (
        <Modal title="فوروارد به…" onClose={() => setForwardFor(null)}>
          <div className="space-y-1.5 max-h-80 overflow-y-auto scroll-thin">
            {myChats.filter(c => c.id !== chat.id).map(c => (
              <button key={c.id} className="w-full flex items-center gap-2.5 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2.5 text-right transition" onClick={async () => {
                try { await api('POST', `/messages/${forwardFor.id}/forward`, { chat_id: c.id }, opts); notify('فوروارد شد ↪'); }
                catch (e: any) { notify(e.message, 'err'); }
                setForwardFor(null);
              }}>
                <Avatar chat={c} user={c.other_user} size={36} /><span className="font-bold text-sm">{c.title}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {pollOpen && <PollModal onClose={() => setPollOpen(false)} onSend={async (payload: any) => {
        setPollOpen(false);
        try { const r: any = await api('POST', `/chats/${chat.id}/messages`, { type: 'poll', payload }, opts); setMessages([...messages, r.message]); onChatChanged(); }
        catch (e: any) { notify(e.message, 'err'); }
      }} />}
      {contactOpen && (
        <Modal title="ارسال مخاطب" onClose={() => setContactOpen(false)}>
          <div className="space-y-1.5 max-h-80 overflow-y-auto scroll-thin">
            {users.map(u => (
              <button key={u.id} className="w-full flex items-center gap-2.5 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2.5 text-right transition" onClick={async () => {
                setContactOpen(false);
                try { const r: any = await api('POST', `/chats/${chat.id}/messages`, { type: 'contact', body: u.display_name, payload: { user_id: u.id, name: u.display_name, username: u.username } }, opts); setMessages([...messages, r.message]); }
                catch (e: any) { notify(e.message, 'err'); }
              }}>
                <Avatar user={u} size={36} /><span className="font-bold text-sm">{u.display_name}</span><span className="text-xs opacity-55" dir="ltr">@{u.username}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {lightbox && (
        <div className="fixed inset-0 z-[70] bg-black/92 flex items-center justify-center p-4" onClick={() => setLightbox(null)}>
          {lightbox.mime?.startsWith('video/') ? <video src={lightbox.url} controls autoPlay className="max-h-full max-w-full rounded-2xl" /> : <img src={lightbox.url} alt="" className="max-h-full max-w-full rounded-2xl object-contain" />}
          <button className="absolute top-4 left-4 icon-btn bg-white/15 text-white"><Icon d={icons.x} /></button>
        </div>
      )}
      {translateOut && (
        <Modal title="ترجمه پیام" onClose={() => setTranslateOut('')}>
          <p className="text-sm leading-8 whitespace-pre-wrap bg-white/5 rounded-2xl p-3">{translateOut}</p>
        </Modal>
      )}
    </div>
  );
}

function DayDivider({ label }: { label: string }) {
  return <div className="flex justify-center my-3"><span className="glass rounded-full px-3 py-1 text-[11px] opacity-85">{label}</span></div>;
}
function AttachBtn({ icon, label, onClick }: any) {
  return <button className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-emerald-500/15 text-sm text-right transition w-full" onClick={onClick}><span className="text-emerald-400"><Icon d={icon} size={18} /></span>{label}</button>;
}
function ActBtn({ icon, label, onClick, danger }: any) {
  return <button className={`flex items-center gap-2 bg-white/5 hover:bg-white/10 rounded-2xl px-3 py-2.5 transition ${danger ? 'text-red-300' : ''}`} onClick={onClick}><Icon d={icon} size={17} />{label}</button>;
}

function MessageBody({ m, onLightbox, onVote, onOpenChat }: any) {
  if (m.type === 'poll' && m.poll) {
    const total = Math.max(1, m.poll.total);
    return (
      <div className="min-w-[220px]">
        <p className="font-bold text-sm mb-2">📊 {m.poll.question}</p>
        <div className="space-y-1.5">
          {m.poll.options.map((opt: string, i: number) => (
            <button key={i} onClick={() => onVote(i)} className={`w-full relative overflow-hidden rounded-xl text-right px-2.5 py-1.5 text-sm border transition ${m.poll.my_vote === i ? 'border-emerald-300 bg-emerald-400/25' : 'border-white/15 bg-black/15 hover:bg-black/25'}`}>
              <span className="absolute inset-y-0 right-0 bg-emerald-300/20" style={{ width: `${(m.poll.counts[i] / total) * 100}%` }} />
              <span className="relative flex justify-between gap-2"><span>{m.poll.my_vote === i ? '✓ ' : ''}{opt}</span><b>{faNum(m.poll.counts[i])}</b></span>
            </button>
          ))}
        </div>
        <p className="text-[10px] opacity-60 mt-1">{faNum(m.poll.total)} رأی</p>
      </div>
    );
  }
  if (m.type === 'location' && m.payload?.lat) {
    return (
      <div>
        <a href={`https://www.google.com/maps?q=${m.payload.lat},${m.payload.lng}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 font-bold text-sm">
          <span className="text-red-400"><Icon d={icons.mapPin} /></span> موقعیت مکانی — مشاهده روی نقشه
        </a>
        <p className="text-[10px] opacity-60 mt-1" dir="ltr">{m.payload.lat.toFixed(4)}, {m.payload.lng.toFixed(4)}</p>
      </div>
    );
  }
  if (m.type === 'contact') {
    return (
      <button className="flex items-center gap-2.5" onClick={() => m.payload?.user_id && onOpenChat('dm:' + m.payload.user_id)}>
        <div className="w-10 h-10 rounded-full bg-emerald-400/25 flex items-center justify-center text-emerald-300"><Icon d={icons.user} /></div>
        <span className="text-right"><b className="block text-sm">{m.payload?.name || m.body}</b><span className="text-[11px] opacity-65" dir="ltr">@{m.payload?.username}</span></span>
      </button>
    );
  }
  const file = m.file;
  return (
    <div>
      {file && file.mime?.startsWith('image/') && <img src={file.url} alt="" className="rounded-xl mb-1.5 max-w-full max-h-72 object-cover cursor-pointer" loading="lazy" onClick={() => onLightbox(file)} />}
      {file && file.mime?.startsWith('video/') && <video src={file.url} controls className="rounded-xl mb-1.5 max-w-full max-h-72 w-full" preload="metadata" />}
      {file && (file.mime?.startsWith('audio/') || m.type === 'voice') && <audio src={file.url} controls className="max-w-full mb-1" preload="metadata" />}
      {file && !file.mime?.startsWith('image/') && !file.mime?.startsWith('video/') && !file.mime?.startsWith('audio/') && (
        <a href={file.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 bg-black/20 rounded-xl px-3 py-2 mb-1.5 text-sm">
          <span className="text-emerald-300 flex-none"><Icon d={icons.paperclip} /></span>
          <span className="min-w-0"><b className="block truncate max-w-[220px]">{file.name}</b><span className="text-[11px] opacity-65">{faNum(file.size)} بایت</span></span>
          <span className="mr-auto flex-none"><Icon d={icons.download} size={17} /></span>
        </a>
      )}
      {m.body && <p className="text-sm leading-7 whitespace-pre-wrap break-words">{m.body}</p>}
    </div>
  );
}

function PollModal({ onClose, onSend }: any) {
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState(['', '']);
  return (
    <Modal title="نظرسنجی جدید" onClose={onClose}>
      <div className="space-y-2.5">
        <input className="field" placeholder="سؤال نظرسنجی" value={q} onChange={(e) => setQ(e.target.value)} />
        {opts.map((o, i) => (
          <div key={i} className="flex gap-2">
            <input className="field flex-1" placeholder={`گزینه ${i + 1}`} value={o} onChange={(e) => setOpts(opts.map((x, j) => j === i ? e.target.value : x))} />
            {opts.length > 2 && <button className="icon-btn text-red-300" onClick={() => setOpts(opts.filter((_, j) => j !== i))}><Icon d={icons.x} size={16} /></button>}
          </div>
        ))}
        {opts.length < 10 && <button className="chip" onClick={() => setOpts([...opts, ''])}>+ افزودن گزینه</button>}
        <button className="btn-primary w-full" disabled={!q.trim() || opts.some(o => !o.trim())} onClick={() => onSend({ question: q, options: opts })}>ایجاد نظرسنجی</button>
      </div>
    </Modal>
  );
}
