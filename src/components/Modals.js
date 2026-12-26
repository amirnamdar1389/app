'use client';
import { useEffect, useMemo, useState } from 'react';
import Icon, { Verified } from './icons.js';
import { Avatar, ConfirmModal, Modal, Switch } from './ui.js';
import { api, toast, uploadFile, copyText } from '@/lib/api.js';
import { faNum, fmtSize, initials } from '@/lib/format.js';

/* ─── Compose: new DM / group / channel ─── */
export function ComposeModal({ mode, me, t, lang, onClose, onDone }) {
  const [step, setStep] = useState(mode === 'dm' ? 'pick' : 'pick');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [selected, setSelected] = useState(new Set());
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/contacts').then((r) => setContacts(r.contacts.map((c) => c.user))).catch(() => {});
  }, []);
  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const id = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(query.trim())}`).then((r) => setResults(r.users.filter((u) => u.id !== me.id))).catch(() => {});
    }, 280);
    return () => clearTimeout(id);
  }, [query, me.id]);

  const list = query.trim() ? results : contacts.filter((u) => u.id !== me.id);
  function toggle(u) {
    setSelected((s) => { const n = new Set(s); n.has(u.id) ? n.delete(u.id) : n.add(u.id); return n; });
  }
  async function createDm(u) {
    setBusy(true);
    try {
      const r = await api('/chats/dm', { method: 'POST', body: { userId: u.id } });
      onDone(r.chat);
    } catch (e) { setErr(e.code === 'blocked' ? (lang === 'fa' ? 'این کاربر شما را مسدود کرده است' : 'Blocked') : t('errorGeneric')); }
    finally { setBusy(false); }
  }
  async function createGroup() {
    setBusy(true); setErr('');
    try {
      const r = await api('/chats/group', {
        method: 'POST',
        body: {
          type: mode, title: title.trim(), description: desc, username: username || undefined,
          avatarUrl, memberIds: [...selected],
        },
      });
      onDone(r.chat);
    } catch (e) {
      const map = { username_taken: lang === 'fa' ? 'این نام کاربری گرفته شده' : 'Username taken', invalid_username: lang === 'fa' ? 'نام کاربری نامعتبر است' : 'Invalid username' };
      setErr(map[e.code] || t('errorGeneric'));
    } finally { setBusy(false); }
  }
  async function pickAvatar(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const r = await uploadFile(f); setAvatarUrl(r.url); } catch { toast(t('errorGeneric'), 'x'); }
  }

  const titleTxt = mode === 'dm' ? t('newMessage') : mode === 'group' ? t('newGroup') : t('newChannel');
  const icon = mode === 'dm' ? 'userPlus' : mode === 'group' ? 'users' : 'megaphone';
  return (
    <Modal open onClose={onClose} title={titleTxt} icon={icon}>
      {err && <div className="err-box">⚠️ {err}</div>}
      {step === 'pick' && (
        <>
          <div className="searchbox" style={{ marginBottom: 10 }}>
            <Icon name="search" size={17} />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchContacts')} />
          </div>
          <div style={{ maxHeight: 380, overflowY: 'auto' }}>
            {list.map((u) => {
              const sel = selected.has(u.id);
              return (
                <button key={u.id} className={'pick-row' + (sel ? ' sel' : '')}
                  onClick={() => (mode === 'dm' ? createDm(u) : toggle(u))}>
                  <Avatar user={u} size={46} showOnline online={u.online} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ display: 'block' }}>{u.name}</b>
                    <small style={{ color: 'var(--text2)' }}>@{u.username || '—'} · {u.online ? t('online') : ''}</small>
                  </span>
                  {mode !== 'dm' && <span className="check-c">{sel && <Icon name="check" size={14} />}</span>}
                </button>
              );
            })}
            {list.length === 0 && (
              <p style={{ color: 'var(--text2)', textAlign: 'center', padding: 16 }}>
                {query ? t('noResult') : lang === 'fa' ? 'با جستجو کاربر پیدا کنید (نام، @یوزرنیم، شماره یا آیدی عددی)' : 'Search users by name, @username, phone or numeric ID'}
              </p>
            )}
          </div>
          {mode !== 'dm' && (
            <button className="btn btn-primary" style={{ width: '100%', marginTop: 12 }} disabled={selected.size === 0 && mode === 'group'} onClick={() => setStep('form')}>
              {t('continueBtn')} {selected.size > 0 && `(${faNum(selected.size, lang)})`}
            </button>
          )}
        </>
      )}
      {step === 'form' && (
        <>
          <div style={{ textAlign: 'center', marginBottom: 14 }}>
            <label style={{ cursor: 'pointer', display: 'inline-block' }}>
              <Avatar name={title || '?'} avatarUrl={avatarUrl} size={84} />
              <input type="file" accept="image/*" hidden onChange={pickAvatar} />
              <div style={{ fontSize: 12.5, color: 'var(--accent)', fontWeight: 800, marginTop: 6 }}>📷 {lang === 'fa' ? 'آواتار' : 'Avatar'}</div>
            </label>
          </div>
          <div className="field"><label>{mode === 'channel' ? t('channelName') : t('groupName')} *</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="field"><label>{t('description')}</label>
            <textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <div className="field"><label>{t('username')} ({lang === 'fa' ? 'اختیاری، لینک عمومی' : 'optional, public link'})</label>
            <input className="input" dir="ltr" style={{ textAlign: 'left' }} value={username}
              onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} placeholder="my_channel" />
            {username && <small dir="ltr" style={{ color: 'var(--text2)' }}>t.me/onegram/{username}</small>}
          </div>
          <div style={{ display: 'flex', gap: 9 }}>
            <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setStep('pick')}>{t('back')}</button>
            <button className="btn btn-primary" style={{ flex: 2 }} disabled={busy || !title.trim()} onClick={createGroup}>
              {busy ? '…' : t('create')}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ─── User profile ─── */
export function UserProfileModal({ userId, me, t, lang, chats, onClose, onOpenDm, onCall, onChanged }) {
  const [u, setU] = useState(null);
  const [meta, setMeta] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [media, setMedia] = useState([]);
  useEffect(() => {
    api(`/users/${userId}`).then((r) => { setU(r.user); setMeta(r); }).catch(() => onClose());
  }, [userId]); // eslint-disable-line
  useEffect(() => {
    if (!u || !chats) return;
    const dm = chats.find((c) => c.type === 'dm' && c.otherUser?.id === u.id);
    if (dm) api(`/chats/${dm.id}/media?type=image`).then((r) => setMedia(r.messages.filter((m) => m.type === 'photo').slice(0, 12))).catch(() => {});
  }, [u, chats]);

  if (!u) return <Modal open onClose={onClose} title={t('profile')} icon="user"><div className="center-load"><div className="spinner" /></div></Modal>;
  const self = u.id === me.id;
  async function toggleContact() {
    try {
      if (meta?.isContact) { await api(`/contacts/${u.id}`, { method: 'DELETE' }); setMeta({ ...meta, isContact: false }); }
      else { await api(`/contacts/${u.id}/contact`, { method: 'POST', body: {} }); setMeta({ ...meta, isContact: true }); }
      toast(t('inserted'), 'check'); onChanged?.();
    } catch { toast(t('errorGeneric'), 'x'); }
  }
  async function toggleBlock() {
    try {
      if (meta?.blockedByMe) { await api(`/users/${u.id}/unblock`, { method: 'POST', body: {} }); setMeta({ ...meta, blockedByMe: false }); toast(t('unblock'), 'check'); }
      else { await api(`/users/${u.id}/block`, { method: 'POST', body: {} }); setMeta({ ...meta, blockedByMe: true }); toast(t('block'), 'ban'); }
      onChanged?.();
    } catch { toast(t('errorGeneric'), 'x'); }
  }
  return (
    <>
      <Modal open onClose={onClose} title={u.name} icon="user">
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          <Avatar user={u} size={104} showOnline online={u.online} style={{ margin: '0 auto' }} />
          <h3 style={{ margin: '10px 0 2px', fontSize: 20 }}>{u.name} {u.isAdmin && <Verified size={17} />}</h3>
          <div style={{ color: 'var(--text2)', fontSize: 13.5 }}>
            {u.online ? <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{t('online')}</span> : u.lastSeen ? `${t('lastSeen')} ${faNum(new Date(u.lastSeen).toLocaleTimeString(lang === 'fa' ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' }), lang)}` : t('wasRecently')}
          </div>
        </div>
        <div className="card" style={{ marginTop: 12 }}>
          {u.username && (
            <div className="kv" style={{ cursor: 'pointer' }} onClick={() => copyText('https://t.me/onegram/' + u.username, t('linkCopied'))}>
              <span style={{ color: 'var(--text2)' }}>@{t('username')}</span><b dir="ltr">@{u.username}</b>
            </div>
          )}
          <div className="kv" style={{ cursor: 'pointer' }} onClick={() => copyText(String(u.numericId), t('copied'))}>
            <span style={{ color: 'var(--text2)' }}># {t('numericId')}</span><b>{faNum(u.numericId, lang)}</b>
          </div>
          {u.phone && <div className="kv"><span style={{ color: 'var(--text2)' }}>{t('phone')}</span><b dir="ltr">{u.phone}</b></div>}
          {u.bio && <div className="kv"><span style={{ color: 'var(--text2)' }}>{t('bio')}</span><b style={{ fontWeight: 600, textAlign: 'end', maxWidth: '65%' }}>{u.bio}</b></div>}
        </div>
        {!self && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9, marginBottom: 10 }}>
              <button className="btn btn-primary" onClick={async () => { const c = await onOpenDm(u); if (c) onClose(); }}><Icon name="chat" size={18} /> {t('newMessage')}</button>
              <button className="btn btn-ghost" onClick={() => onCall(u, 'voice')}><Icon name="phone" size={18} /> {t('voiceCall')}</button>
              <button className="btn btn-ghost" onClick={() => onCall(u, 'video')}><Icon name="video" size={18} /> {t('videoCall')}</button>
              <button className="btn btn-ghost" onClick={toggleContact}><Icon name="userPlus" size={18} /> {meta?.isContact ? (lang === 'fa' ? 'حذف از مخاطبین' : 'Remove contact') : t('addContact')}</button>
            </div>
            <div style={{ display: 'flex', gap: 9 }}>
              <button className={'btn ' + (meta?.blockedByMe ? 'btn-primary' : 'btn-danger')} style={{ flex: 1 }} onClick={toggleBlock}>
                <Icon name="ban" size={17} /> {meta?.blockedByMe ? t('unblock') : t('block')}
              </button>
              <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setReportOpen(true)}><Icon name="flag" size={17} /> {t('report')}</button>
            </div>
          </>
        )}
        {media.length > 0 && (
          <>
            <h4 style={{ margin: '16px 0 8px' }}>🖼️ {t('sharedMedia')}</h4>
            <div className="media-grid">{media.map((m) => (
              <div key={m.id} className="cell grad1">{m.fileUrl ? <img src={m.fileUrl} alt="" /> : <span style={{ display: 'grid', placeItems: 'center', height: '100%', fontSize: 26 }}>🖼️</span>}</div>
            ))}</div>
          </>
        )}
      </Modal>
      <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} targetType="user" targetId={u.id} targetLabel={u.name} t={t} lang={lang} />
    </>
  );
}

/* ─── Chat info panel ─── */
export function ChatInfoPanel({ chat, detail, me, t, lang, onClose, onOpenUser, onCall, onChanged, onOpenMediaChat }) {
  const members = detail?.members || [];
  const myMember = members.find((m) => m.user.id === me.id);
  const canManage = myMember?.role === 'owner' || myMember?.role === 'admin' || me.isAdmin;
  const isOwner = myMember?.role === 'owner' || me.isAdmin;
  const [tab, setTab] = useState('members');
  const [media, setMedia] = useState([]);
  const [files, setFiles] = useState([]);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(chat.title || '');
  const [desc, setDesc] = useState(chat.description || '');
  const [uname, setUname] = useState(chat.username || '');
  const [slow, setSlow] = useState(chat.slowModeSec || 0);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [pickedUser, setPickedUser] = useState(null);

  useEffect(() => {
    if (tab === 'media') api(`/chats/${chat.id}/media?type=image`).then((r) => setMedia(r.messages)).catch(() => {});
    if (tab === 'files') api(`/chats/${chat.id}/media?type=file`).then((r) => setFiles(r.messages)).catch(() => {});
  }, [tab, chat.id]);

  const displayTitle = chat.type === 'saved' ? t('savedMessages') : (chat.titleOverride || chat.title);
  async function patch(body, msg) {
    try { await api(`/chats/${chat.id}`, { method: 'PATCH', body }); onChanged?.(); if (msg) toast(msg, 'check'); }
    catch (e) { toast(e.code === 'username_taken' ? (lang === 'fa' ? 'نام کاربری گرفته شده' : 'Username taken') : t('errorGeneric'), 'x'); }
  }
  async function memberAct(uid, act, value) {
    try {
      if (act === 'role') await api(`/chats/${chat.id}/members/${uid}`, { method: 'PATCH', body: { role: value } });
      if (act === 'ban') await api(`/chats/${chat.id}/members/${uid}`, { method: 'PATCH', body: { banned: value } });
      if (act === 'kick') await api(`/chats/${chat.id}/members/${uid}`, { method: 'DELETE' });
      onChanged?.();
    } catch { toast(t('errorGeneric'), 'x'); }
  }
  const memberRoleLabel = (r) => r === 'owner' ? t('owner') : r === 'admin' ? t('adminRole') : r === 'subscriber' ? t('subscriber') : t('member');

  return (
    <div className="info-panel">
      <div style={{ display: 'flex', alignItems: 'center', padding: '10px 12px', gap: 6 }}>
        <b style={{ flex: 1, fontSize: 16 }}>{t('chatInfo')}</b>
        <button className="icon-btn" onClick={onClose} aria-label="close"><Icon name="x" size={19} /></button>
      </div>
      <div style={{ textAlign: 'center', padding: '4px 16px 12px' }}>
        <Avatar user={chat.type === 'dm' ? chat.otherUser : { name: displayTitle, avatarUrl: chat.avatarUrl, id: chat.id }} size={92} showOnline={chat.type === 'dm'} online={chat.otherUser?.online} style={{ margin: '0 auto' }} />
        <h3 style={{ margin: '9px 0 2px', fontSize: 18 }}>{displayTitle} {chat.type === 'channel' && chat.username === 'onegram' && <Verified size={16} />}</h3>
        <div style={{ color: 'var(--text2)', fontSize: 13 }}>
          {chat.type === 'dm' ? (chat.otherUser?.online ? t('online') : '') : `${faNum(chat.memberCount, lang)} ${chat.type === 'channel' ? t('subscriber') : t('groupInfoMembers')}`}
        </div>
        {chat.username && (
          <button className="mini-btn" style={{ marginTop: 8 }} onClick={() => copyText(`https://t.me/onegram/${chat.username}`, t('linkCopied'))}>
            <Icon name="share" size={14} /> <span dir="ltr">t.me/onegram/{chat.username}</span>
          </button>
        )}
      </div>

      {canManage && chat.type !== 'dm' && chat.type !== 'saved' && (
        <div className="card" style={{ margin: '0 12px 12px' }}>
          <div style={{ padding: '8px 10px', fontWeight: 800, display: 'flex', alignItems: 'center' }}>
            {lang === 'fa' ? 'تنظیمات گفتگو' : 'Chat settings'}
            <button className="mini-btn" style={{ marginInlineStart: 'auto' }} onClick={async () => {
              if (editing) { await patch({ title, description: desc, username: uname || undefined, slowModeSec: Number(slow) }, t('inserted')); setEditing(false); }
              else setEditing(true);
            }}>{editing ? t('save') : t('edit')}</button>
          </div>
          {editing ? (
            <div style={{ padding: '0 10px 10px' }}>
              <div className="field"><label>{t('groupName')}</label><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
              <div className="field"><label>{t('description')}</label><textarea className="input" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
              <div className="field"><label>{t('username')}</label><input className="input" dir="ltr" value={uname} onChange={(e) => setUname(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))} placeholder="—" /></div>
              {chat.type === 'group' && (
                <div className="field"><label>{t('slowMode')}</label>
                  <div className="seg">{[0, 5, 10, 30, 60].map((s) => (
                    <button key={s} className={Number(slow) === s ? 'on' : ''} onClick={() => setSlow(s)}>{s === 0 ? t('slowModeOff') : faNum(s, lang) + 's'}</button>
                  ))}</div>
                </div>
              )}
            </div>
          ) : chat.description ? <p style={{ padding: '0 12px 10px', margin: 0, color: 'var(--text2)', fontSize: 13.5, lineHeight: 1.7 }}>{chat.description}</p> : null}
        </div>
      )}

      {chat.type !== 'saved' && (
        <div className="card" style={{ margin: '0 12px 12px' }}>
          <div className="set-row" onClick={() => patch({ muted: !chat.muted })}>
            <span className="set-ic" style={{ background: chat.muted ? '#95a5a6' : 'var(--accent-grad)' }}><Icon name={chat.muted ? 'bellOff' : 'bell'} size={19} /></span>
            <span style={{ flex: 1, fontWeight: 700 }}>{t('muteNotifications')}</span>
            <Switch on={chat.muted} onChange={() => patch({ muted: !chat.muted })} />
          </div>
          <div style={{ padding: '8px 12px 4px', fontSize: 12.5, fontWeight: 800, color: 'var(--text2)' }}>{t('wallpaper')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 7, padding: '4px 12px 12px' }}>
            {[null, 'telegram', 'blue', 'green', 'pink', 'orange', 'dark'].slice(0, 6).concat(['dark']).map((w) => (
              <button key={w || 'none'} className={'wp-thumb wp-' + (w || 'telegram') + (chat.wallpaper === w ? ' on' : '')}
                onClick={() => patch({ wallpaper: w }, t('inserted'))} aria-label={w || 'default'} />
            ))}
          </div>
        </div>
      )}

      {chat.type !== 'saved' && (
        <>
          <div className="seg" style={{ margin: '0 12px 12px' }}>
            <button className={tab === 'members' ? 'on' : ''} onClick={() => setTab('members')}>{t('members')}</button>
            <button className={tab === 'media' ? 'on' : ''} onClick={() => setTab('media')}>{t('photosVideos')}</button>
            <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>{t('filesTab')}</button>
          </div>
          <div style={{ padding: '0 8px 10px' }}>
            {tab === 'members' && members.map((mm) => (
              <div key={mm.user.id}>
                <div className="member-row" onClick={() => onOpenUser(mm.user)}>
                  <Avatar user={mm.user} size={44} showOnline online={mm.user.online} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ display: 'block', fontSize: 14 }}>{mm.user.name} {mm.user.id === me.id && <small style={{ color: 'var(--text2)' }}>({t('you')})</small>}</b>
                    <small style={{ color: mm.banned ? 'var(--red)' : 'var(--text2)' }}>{mm.banned ? '🚫' : ''}{memberRoleLabel(mm.role)}{mm.user.online ? ' · ' + t('online') : ''}</small>
                  </span>
                  {canManage && mm.user.id !== me.id && mm.role !== 'owner' && (
                    <button className="icon-btn" style={{ width: 32, height: 32 }} onClick={(e) => { e.stopPropagation(); setPickedUser(pickedUser === mm.user.id ? null : mm.user.id); }} aria-label="actions"><Icon name="dots" size={18} /></button>
                  )}
                </div>
                {pickedUser === mm.user.id && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '2px 12px 10px' }}>
                    {isOwner && (mm.role === 'admin'
                      ? <button className="mini-btn" onClick={() => memberAct(mm.user.id, 'role', 'member')}>{t('demoteMember')}</button>
                      : <button className="mini-btn" onClick={() => memberAct(mm.user.id, 'role', 'admin')}>{t('promote')}</button>)}
                    <button className="mini-btn" onClick={() => memberAct(mm.user.id, 'ban', !mm.banned)}>{mm.banned ? (lang === 'fa' ? 'رفع مسدودی عضو' : 'Unban member') : (lang === 'fa' ? 'مسدودکردن عضو' : 'Ban member')}</button>
                    <button className="mini-btn red" onClick={() => memberAct(mm.user.id, 'kick')}>{t('kick')}</button>
                    <button className="mini-btn" onClick={() => { onCall(mm.user, 'voice', chat.id); }}>{t('voiceCall')}</button>
                    <button className="mini-btn" onClick={() => { onCall(mm.user, 'video', chat.id); }}>{t('videoCall')}</button>
                  </div>
                )}
              </div>
            ))}
            {tab === 'media' && (
              media.length === 0 ? <p style={{ textAlign: 'center', color: 'var(--text2)' }}>{t('noResult')}</p> : (
                <div className="media-grid">{media.map((m) => (
                  <div key={m.id} className="cell grad1">{m.fileUrl ? (m.type === 'video' ? <video src={m.fileUrl} muted preload="metadata" /> : <img src={m.fileUrl} alt="" loading="lazy" />) : <span style={{ display: 'grid', placeItems: 'center', height: '100%', fontSize: 26 }}>{m.type === 'video' ? '🎬' : '🖼️'}</span>}</div>
                ))}</div>
              )
            )}
            {tab === 'files' && (
              files.length === 0 ? <p style={{ textAlign: 'center', color: 'var(--text2)' }}>{t('noResult')}</p> : files.map((m) => (
                <a key={m.id} href={m.fileUrl || '#'} target="_blank" rel="noopener" className="member-row" style={{ color: 'inherit' }}>
                  <span className="file-ic" style={{ width: 40, height: 40 }}><Icon name="file" size={19} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.fileName || m.type}</b><small style={{ color: 'var(--text2)' }}>{fmtSize(m.fileSize, lang)}</small></span>
                  <Icon name="download" size={18} />
                </a>
              ))
            )}
          </div>
        </>
      )}

      <div style={{ padding: '4px 12px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {chat.type === 'dm' && chat.otherUser && (
          <button className="btn btn-ghost" onClick={() => onOpenUser(chat.otherUser)}><Icon name="user" size={17} /> {t('profile')}</button>
        )}
        <button className="btn btn-danger" onClick={() => setConfirmClear(true)}><Icon name="trash" size={17} /> {t('clearHistory')}</button>
        {chat.type !== 'saved' && chat.type !== 'dm' && <button className="btn btn-danger" onClick={() => setConfirmLeave(true)}><Icon name="logout" size={17} /> {t('leave')}</button>}
        {isOwner && chat.type !== 'dm' && chat.type !== 'saved' && (
          <button className="btn btn-danger" onClick={async () => { try { await api(`/chats/${chat.id}`, { method: 'DELETE' }); onChanged?.(); onClose(); } catch { toast(t('errorGeneric'), 'x'); } }}>
            <Icon name="trash" size={17} /> {lang === 'fa' ? 'حذف گفتگو' : 'Delete chat'}
          </button>
        )}
      </div>
      <ConfirmModal open={confirmClear} onClose={() => setConfirmClear(false)} title={t('clearHistory')} text={t('deleteChatConfirm')} confirmLabel={t('delete')} danger lang={lang}
        onConfirm={async () => { try { await api(`/chats/${chat.id}/clear`, { method: 'POST', body: {} }); onChanged?.(); } catch {} }} />
      <ConfirmModal open={confirmLeave} onClose={() => setConfirmLeave(false)} title={t('leave')} text={t('leaveConfirm')} confirmLabel={t('leave')} danger lang={lang}
        onConfirm={async () => {
          try {
            if (isOwner) await api(`/chats/${chat.id}`, { method: 'DELETE' });
            else await api(`/chats/${chat.id}/members/${me.id}`, { method: 'DELETE' });
            onChanged?.(); onClose();
          } catch {}
        }} />
    </div>
  );
}

/* ─── Forward picker ─── */
export function ForwardModal({ msg, chats, t, lang, onClose, onForward }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState(new Set());
  const [busy, setBusy] = useState(false);
  const list = chats.filter((c) => !q || c.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open onClose={onClose} title={t('forwardTo')} icon="share">
      <div className="searchbox" style={{ marginBottom: 10 }}>
        <Icon name="search" size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} />
      </div>
      <div style={{ maxHeight: 320, overflowY: 'auto' }}>
        {list.map((c) => {
          const sel = picked.has(c.id);
          return (
            <button key={c.id} className={'pick-row' + (sel ? ' sel' : '')} onClick={() => setPicked((s) => { const n = new Set(s); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })}>
              <Avatar user={c.type === 'dm' ? c.otherUser : { name: c.title, avatarUrl: c.avatarUrl, id: c.id }} size={42} />
              <span style={{ flex: 1 }}><b>{c.type === 'saved' ? t('savedMessages') : c.title}</b></span>
              <span className="check-c">{sel && <Icon name="check" size={14} />}</span>
            </button>
          );
        })}
      </div>
      <button className="btn btn-primary" style={{ width: '100%', marginTop: 12 }} disabled={busy || !picked.size}
        onClick={async () => { setBusy(true); try { await onForward([...picked]); onClose(); } finally { setBusy(false); } }}>
        <Icon name="plane" size={17} /> {t('forward')} ({faNum(picked.size, lang)})
      </button>
    </Modal>
  );
}

/* ─── Report ─── */
export function ReportModal({ open, onClose, targetType, targetId, targetLabel, t, lang }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const reasons = lang === 'fa'
    ? ['هرزنامه و تبلیغ', 'توهین و فحاشی', 'کلاهبرداری', 'محتوای نامناسب', 'سایر']
    : ['Spam', 'Harassment', 'Scam', 'Inappropriate content', 'Other'];
  useEffect(() => { if (open) { setReason(''); setDetails(''); } }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={`${t('report')} · ${targetLabel || ''}`} icon="flag">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 13 }}>
        {reasons.map((r) => (
          <button key={r} className={'folder-chip' + (reason === r ? ' on' : '')} onClick={() => setReason(r)}>{r}</button>
        ))}
      </div>
      <div className="field"><label>{lang === 'fa' ? 'توضیحات (اختیاری)' : 'Details (optional)'}</label>
        <textarea className="input" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} /></div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !reason} onClick={async () => {
        setBusy(true);
        try { await api('/reports', { method: 'POST', body: { targetType, targetId, reason, details } }); toast(t('reportSent'), 'flag'); onClose(); }
        catch { toast(t('errorGeneric'), 'x'); }
        finally { setBusy(false); }
      }}><Icon name="flag" size={17} /> {t('report')}</button>
    </Modal>
  );
}

/* ─── Features list (253) ─── */
export function FeaturesList({ t, lang }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  useEffect(() => { api('/features').then(setData).catch(() => {}); }, []);
  const groups = useMemo(() => {
    if (!data) return [];
    return data.categories.map((c) => ({
      ...c,
      items: c.items.filter((f) => (!q || f.name.includes(q)) && (status === 'all' || f.status === status)),
    })).filter((c) => c.items.length);
  }, [data, q, status]);
  const chip = (s) => s === 'active'
    ? <span className="chip green">{lang === 'fa' ? 'فعال' : 'Active'}</span>
    : s === 'beta' ? <span className="chip amber">{lang === 'fa' ? 'بتا' : 'Beta'}</span>
      : <span className="chip grey">{lang === 'fa' ? 'به‌زودی' : 'Soon'}</span>;
  if (!data) return <div className="center-load"><div className="spinner" /></div>;
  return (
    <div>
      <div className="searchbox" style={{ marginBottom: 10 }}>
        <Icon name="search" size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchFeatures')} />
      </div>
      <div style={{ display: 'flex', gap: 7, marginBottom: 14, flexWrap: 'wrap' }}>
        {[['all', lang === 'fa' ? `همه (${faNum(data.total, lang)})` : `All (${data.total})`], ['active', lang === 'fa' ? 'فعال' : 'Active'], ['beta', lang === 'fa' ? 'بتا' : 'Beta'], ['soon', lang === 'fa' ? 'به‌زودی' : 'Soon']].map(([k, l]) => (
          <button key={k} className={'folder-chip' + (status === k ? ' on' : '')} onClick={() => setStatus(k)}>{l}</button>
        ))}
      </div>
      {groups.map((c) => (
        <div key={c.key} style={{ marginBottom: 16 }}>
          <h4 style={{ margin: '0 0 8px', display: 'flex', gap: 8, alignItems: 'center' }}>
            {lang === 'fa' ? c.fa : c.en}
            <span className="chip blue">{faNum(c.items.length, lang)}</span>
          </h4>
          <div className="card" style={{ padding: '4px 6px' }}>
            {c.items.map((f) => (
              <div key={f.id} style={{ display: 'flex', gap: 9, alignItems: 'center', padding: '7px 8px', borderBottom: '1px solid var(--border)', fontSize: 13.5 }}>
                <span className="chip grey" style={{ minWidth: 34, justifyContent: 'center' }}>{faNum(f.id, lang)}</span>
                <span style={{ flex: 1 }}>{f.name}</span>
                {chip(f.status)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
export function FeaturesModal({ open, onClose, t, lang }) {
  return (
    <Modal open={open} onClose={onClose} title={`✨ ${t('allFeatures')} (253)`} icon="zap" wide>
      <FeaturesList t={t} lang={lang} />
    </Modal>
  );
}
