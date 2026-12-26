'use client';
import { useEffect, useState } from 'react';
import Icon, { Verified } from './icons.js';
import { Avatar, Modal, toast } from './ui.js';
import { api, copyText } from '@/lib/api.js';
import { faNum, fmtSize } from '@/lib/format.js';

// Full-page user profile (tap a profile → this page, with a back button).
export default function ProfilePage({ userId, me, t, lang, chats, onClose, onOpenDm, onCall, onChanged, onOpenSettings }) {
  const [u, setU] = useState(null);
  const [meta, setMeta] = useState(null);
  const [media, setMedia] = useState([]);
  const [files, setFiles] = useState([]);
  const [tab, setTab] = useState('media');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');

  useEffect(() => {
    let alive = true;
    api(`/users/${userId}`).then((r) => { if (alive) { setU(r.user); setMeta(r); } }).catch(() => onClose());
    return () => { alive = false; };
  }, [userId]); // eslint-disable-line

  useEffect(() => {
    if (!u || !chats) return;
    const dm = chats.find((c) => c.type === 'dm' && c.otherUser?.id === u.id);
    if (!dm) { setMedia([]); setFiles([]); return; }
    api(`/chats/${dm.id}/media?type=image`).then((r) => setMedia((r.messages || []).filter((m) => m.type === 'photo').slice(0, 24))).catch(() => {});
    api(`/chats/${dm.id}/media?type=file`).then((r) => setFiles((r.messages || []).slice(0, 20))).catch(() => {});
  }, [u, chats]);

  if (!u) {
    return (
      <div className="profile-page">
        <div className="profile-topbar">
          <button className="icon-btn" onClick={onClose} aria-label={t('back')}><Icon name="back" size={22} /></button>
        </div>
        <div className="center-load"><div className="spinner" /></div>
      </div>
    );
  }

  const self = u.id === me.id;
  const fa = lang === 'fa';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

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
  async function sendReport() {
    try {
      await api('/reports', { method: 'POST', body: { targetType: 'user', targetId: u.id, reason: reportText || (fa ? 'گزارش پروفایل' : 'Profile report') } });
      toast(fa ? 'گزارش ثبت شد' : 'Report submitted', 'check'); setReportOpen(false); setReportText('');
    } catch { toast(t('errorGeneric'), 'x'); }
  }

  return (
    <div className="profile-page">
      <div className="profile-topbar">
        <button className="icon-btn" onClick={onClose} aria-label={t('back')}><Icon name="back" size={22} /></button>
        <b style={{ flex: 1 }}>{t('profile')}</b>
        {!self && (
          <button className="icon-btn" onClick={() => setReportOpen(true)} aria-label={fa ? 'گزارش' : 'Report'}><Icon name="flag" size={20} /></button>
        )}
      </div>

      <div className="profile-scroll">
        <div className="profile-cover">
          <Avatar user={u} size={120} showOnline online={u.online} style={{ margin: '0 auto', position: 'relative', zIndex: 1 }} />
        </div>

        <div className="profile-head">
          <h2>
            {u.name} {u.isAdmin && <Verified size={19} />}
            {u.premium && <span className="premium-chip"><Icon name="crown" size={13} /> {fa ? 'پلاس' : 'Plus'}</span>}
            {u.isBot && <span className="chip blue" style={{ verticalAlign: 'middle' }}><Icon name="bot" size={12} /> {fa ? 'بات' : 'Bot'}</span>}
          </h2>
          <div style={{ color: 'var(--text2)', fontSize: 13.5 }}>
            {u.online ? <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{t('online')}</span>
              : u.lastSeen ? `${t('lastSeen')} ${faNum(new Date(u.lastSeen).toLocaleTimeString(fa ? 'fa-IR' : 'en-US', { hour: '2-digit', minute: '2-digit' }), lang)}`
              : t('wasRecently')}
          </div>
          {u.username && <div style={{ color: 'var(--accent)', fontWeight: 700, marginTop: 2 }} dir="ltr">@{u.username}</div>}
        </div>

        {!self && (
          <div className="profile-actions">
            <button className="btn btn-primary" onClick={async () => { await onOpenDm?.(u); onClose(); }}><Icon name="chat" size={18} /> {t('newMessage')}</button>
            <button className="btn btn-ghost" onClick={() => { onCall?.(u, 'voice'); onClose(); }}><Icon name="phone" size={18} /> {fa ? 'صوتی' : 'Voice'}</button>
            <button className="btn btn-ghost" onClick={() => { onCall?.(u, 'video'); onClose(); }}><Icon name="video" size={18} /> {fa ? 'تصویری' : 'Video'}</button>
            <button className="btn btn-ghost" onClick={toggleContact}><Icon name="userPlus" size={18} /> {meta?.isContact ? (fa ? 'حذف مخاطب' : 'Remove') : t('addContact')}</button>
          </div>
        )}
        {self && onOpenSettings && (
          <div className="profile-actions">
            <button className="btn btn-primary" onClick={() => { onClose(); onOpenSettings(); }}><Icon name="gear" size={18} /> {fa ? 'ویرایش پروفایل من' : 'Edit my profile'}</button>
          </div>
        )}

        <div className="card" style={{ margin: '14px 12px 0' }}>
          {u.username && (
            <div className="kv" style={{ cursor: 'pointer' }} onClick={() => copyText(`${origin}/@${u.username}`, t('linkCopied'))}>
              <span style={{ color: 'var(--text2)' }}><Icon name="share" size={15} /> @{t('username')}</span><b dir="ltr">@{u.username}</b>
            </div>
          )}
          <div className="kv" style={{ cursor: 'pointer' }} onClick={() => copyText(String(u.numericId), t('copied'))}>
            <span style={{ color: 'var(--text2)' }}># {t('numericId')}</span><b>{faNum(u.numericId, lang)}</b>
          </div>
          {u.phone && <div className="kv"><span style={{ color: 'var(--text2)' }}>{t('phone')}</span><b dir="ltr">{u.phone}</b></div>}
          {u.bio && <div className="kv"><span style={{ color: 'var(--text2)' }}>{t('bio')}</span><b style={{ fontWeight: 600, textAlign: 'end', maxWidth: '65%' }}>{u.bio}</b></div>}
          {u.premium && u.premiumUntil && (
            <div className="kv"><span style={{ color: '#b8860b' }}><Icon name="crown" size={15} /> {fa ? 'اشتراک ویژه' : 'Premium'}</span><b>{fa ? `تا ${new Date(u.premiumUntil).toLocaleDateString('fa-IR')}` : `until ${new Date(u.premiumUntil).toLocaleDateString()}`}</b></div>
          )}
          {!self && (
            <button className="set-row danger-row" onClick={toggleBlock}>
              <span className="set-ic" style={{ background: '#e74c3c' }}><Icon name="ban" size={18} /></span>
              <span style={{ flex: 1 }}><b>{meta?.blockedByMe ? t('unblock') : t('block')}</b></span>
            </button>
          )}
        </div>

        {!self && (
          <div className="card" style={{ margin: '12px 12px 0' }}>
            <button className="set-row" onClick={() => setReportOpen(true)}>
              <span className="set-ic" style={{ background: '#f39c12' }}><Icon name="flag" size={18} /></span>
              <span style={{ flex: 1 }}><b>{fa ? 'گزارش کاربر' : 'Report user'}</b><br /><small style={{ color: 'var(--text2)' }}>{fa ? 'ارسال برای مدیران' : 'Sent to admins'}</small></span>
            </button>
          </div>
        )}

        <div className="card" style={{ margin: '14px 12px 22px' }}>
          <div className="profile-tabs">
            <button className={tab === 'media' ? 'on' : ''} onClick={() => setTab('media')}>{fa ? `رسانه‌ها (${media.length})` : `Media (${media.length})`}</button>
            <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>{fa ? `فایل‌ها (${files.length})` : `Files (${files.length})`}</button>
          </div>
          {tab === 'media' && (
            media.length === 0
              ? <p style={{ color: 'var(--text2)', textAlign: 'center', padding: 18 }}>{fa ? 'رسانه مشترکی نیست — در گفتگو عکس بفرستید' : 'No shared media yet'}</p>
              : (
                <div className="profile-media-grid">
                  {media.map((m) => (
                    <a key={m.id} href={m.fileUrl} target="_blank" rel="noopener"><img src={m.fileUrl} alt="" loading="lazy" /></a>
                  ))}
                </div>
              )
          )}
          {tab === 'files' && (
            files.length === 0
              ? <p style={{ color: 'var(--text2)', textAlign: 'center', padding: 18 }}>{fa ? 'فایلی نیست' : 'No files'}</p>
              : files.map((m) => (
                <a key={m.id} className="set-row" href={m.fileUrl || '#'} target="_blank" rel="noopener" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <span className="set-ic" style={{ background: 'var(--accent-grad)' }}><Icon name={m.type === 'voice' ? 'mic' : 'file'} size={18} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.fileName || m.body || (fa ? 'فایل' : 'File')}</b><small style={{ color: 'var(--text2)' }}>{m.fileSize ? fmtSize(m.fileSize) : ''} · {faNum(new Date(m.createdAt).toLocaleDateString(fa ? 'fa-IR' : 'en-US'), lang)}</small></span>
                  <Icon name="download" size={18} />
                </a>
              ))
          )}
        </div>
        <div style={{ height: 24 }} />
      </div>

      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title={fa ? 'گزارش کاربر' : 'Report user'} icon="flag"
        footer={<><button className="btn btn-ghost" onClick={() => setReportOpen(false)}>{t('cancel')}</button><button className="btn btn-primary" onClick={sendReport}>{fa ? 'ارسال گزارش' : 'Send report'}</button></>}>
        <p style={{ color: 'var(--text2)', fontSize: 13.5, marginTop: 0 }}>{fa ? `دلیل گزارش ${u.name} را بنویسید؛ برای مدیران ارسال می‌شود.` : `Write why you are reporting ${u.name}.`}</p>
        <textarea className="input" rows={4} value={reportText} onChange={(e) => setReportText(e.target.value)} placeholder={fa ? 'دلیل گزارش…' : 'Reason…'} />
      </Modal>
    </div>
  );
}
