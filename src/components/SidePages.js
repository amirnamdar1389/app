'use client';
import { useEffect, useState } from 'react';
import Icon from './icons.js';
import { Avatar } from './ui.js';
import { api, toast } from '@/lib/api.js';
import { faNum, fmtClock, fmtDay, fmtDuration } from '@/lib/format.js';
import { normalizePhoneClient } from '@/lib/phone.js';

export function ContactsPage({ me, t, lang, onOpenChat, onCall, onOpenUser, refreshKey }) {
  const [contacts, setContacts] = useState([]);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [findQ, setFindQ] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try { const r = await api('/contacts'); setContacts(r.contacts); } catch {}
  }
  useEffect(() => { load(); }, [refreshKey]); // eslint-disable-line
  useEffect(() => {
    if (!q.trim()) { setResults([]); return; }
    const id = setTimeout(() => {
      api(`/users/search?q=${encodeURIComponent(q.trim())}`).then((r) => setResults(r.users)).catch(() => {});
    }, 280);
    return () => clearTimeout(id);
  }, [q]);

  async function openDm(u) {
    try { const r = await api('/chats/dm', { method: 'POST', body: { userId: u.id } }); onOpenChat(r.chat); }
    catch (e) { toast(e.code === 'blocked' ? (lang === 'fa' ? 'مسدود شده' : 'Blocked') : t('errorGeneric'), 'x'); }
  }
  async function addContact(u) {
    try { await api(`/users/${u.id}/contact`, { method: 'POST', body: {} }); toast(t('inserted'), 'userPlus'); load(); }
    catch { toast(t('errorGeneric'), 'x'); }
  }
  async function findUser() {
    if (!findQ.trim()) return;
    setBusy(true);
    try {
      const query = normalizePhoneClient(findQ) || findQ.trim();
      const r = await api('/users/find', { method: 'POST', body: { query } });
      setFound(r.user);
    } catch { setFound(null); toast(t('noResult'), 'x'); }
    finally { setBusy(false); }
  }
  const contactIds = new Set(contacts.map((c) => c.user.id));

  return (
    <div className="page-scroll">
      <div className="page-inner">
        <h2 style={{ margin: '2px 0 12px' }}>👥 {t('contacts')}</h2>
        <div className="searchbox" style={{ marginBottom: 12 }}>
          <Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchContacts')} />
        </div>

        <div className="card pad" style={{ marginBottom: 14 }}>
          <b style={{ fontSize: 14.5 }}>🔎 {lang === 'fa' ? 'یافتن کاربر جدید' : 'Find a new user'}</b>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <input className="input" style={{ flex: 1 }} dir="ltr" value={findQ}
              onChange={(e) => setFindQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && findUser()}
              placeholder={lang === 'fa' ? 'شماره، @یوزرنیم یا آیدی عددی…' : 'Phone, @username or numeric ID…'} />
            <button className="btn btn-primary" disabled={busy} onClick={findUser}>{t('search')}</button>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 9, flexWrap: 'wrap' }}>
            {[t('byPhone'), t('byUsername'), t('byId')].map((x) => <span key={x} className="chip blue">{x}</span>)}
          </div>
          {found && (
            <div className="member-row" style={{ marginTop: 10, background: 'var(--panel2)', borderRadius: 14 }}>
              <Avatar user={found} size={46} showOnline online={found.online} />
              <span style={{ flex: 1 }}><b>{found.name}</b><br /><small style={{ color: 'var(--text2)' }}>@{found.username || '—'}</small></span>
              <button className="mini-btn" onClick={() => openDm(found)}><Icon name="chat" size={15} /> {t('newMessage')}</button>
              {!contactIds.has(found.id) && found.id !== me.id && (
                <button className="mini-btn" onClick={() => addContact(found)}><Icon name="userPlus" size={15} /> {t('addContact')}</button>
              )}
            </div>
          )}
        </div>

        {q.trim() && results.length > 0 && (
          <>
            <h4 style={{ margin: '4px 0 8px' }}>{t('search')}:</h4>
            {results.map((u) => (
              <div key={u.id} className="member-row" onClick={() => onOpenUser(u)} style={{ cursor: 'pointer' }}>
                <Avatar user={u} size={48} showOnline online={u.online} />
                <span style={{ flex: 1 }}><b>{u.name}</b><br /><small style={{ color: 'var(--text2)' }}>@{u.username || ''}</small></span>
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); openDm(u); }} aria-label={t('newMessage')}><Icon name="chat" size={20} /></button>
                {!contactIds.has(u.id) && u.id !== me.id && <button className="icon-btn" onClick={(e) => { e.stopPropagation(); addContact(u); }} aria-label={t('addContact')}><Icon name="userPlus" size={20} /></button>}
              </div>
            ))}
          </>
        )}

        <h4 style={{ margin: '10px 0 6px' }}>{t('contacts')} ({faNum(contacts.length, lang)})</h4>
        {contacts.length === 0 && <div className="empty-state"><div className="big">👥</div><p>{t('noContacts')}</p></div>}
        {contacts.map((c) => (
          <div key={c.user.id} className="member-row" onClick={() => onOpenUser(c.user)} style={{ cursor: 'pointer' }}>
            <Avatar user={c.user} size={50} showOnline online={c.user.online} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.alias || c.user.name}</b>
              <small style={{ color: 'var(--text2)' }}>{c.user.online ? t('online') : '@' + (c.user.username || '')}</small>
            </span>
            <button className="icon-btn" onClick={(e) => { e.stopPropagation(); openDm(c.user); }} aria-label={t('newMessage')}><Icon name="chat" size={20} /></button>
            <button className="icon-btn" onClick={(e) => { e.stopPropagation(); onCall(c.user, 'voice'); }} aria-label={t('voiceCall')}><Icon name="phone" size={19} /></button>
            <button className="icon-btn" onClick={(e) => { e.stopPropagation(); onCall(c.user, 'video'); }} aria-label={t('videoCall')}><Icon name="video" size={21} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CallsPage({ me, t, lang, onCall, refreshKey }) {
  const [calls, setCalls] = useState([]);
  const [loading, setLoading] = useState(true);
  async function load() {
    try { const r = await api('/calls'); setCalls(r.calls); } catch {}
    setLoading(false);
  }
  useEffect(() => { load(); }, [refreshKey]); // eslint-disable-line
  const statusLabel = (c) => {
    if (c.status === 'missed') return <span style={{ color: 'var(--red)', fontWeight: 700 }}>{t('missedCall')}</span>;
    if (c.status === 'rejected') return <span style={{ color: 'var(--red)' }}>{t('rejected')}</span>;
    if (c.duration > 0) return fmtDuration(c.duration, lang);
    return c.status;
  };
  return (
    <div className="page-scroll">
      <div className="page-inner">
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0, flex: 1 }}>📞 {t('calls')}</h2>
          <button className="icon-btn" onClick={load} aria-label="refresh"><Icon name="refresh" size={20} /></button>
        </div>
        {loading && <div className="center-load"><div className="spinner" /></div>}
        {!loading && calls.length === 0 && <div className="empty-state"><div className="big">📞</div><p>{t('noCalls')}</p></div>}
        {calls.map((c) => {
          const missed = c.status === 'missed' || c.status === 'rejected';
          return (
            <div key={c.id} className="member-row">
              <span className="avatar" style={{ width: 48, height: 48, background: missed ? 'linear-gradient(135deg,#e53935,#b71c1c)' : 'var(--accent-grad)', transform: c.direction === 'in' ? 'scaleX(-1)' : 'none' }}>
                <Icon name={c.type === 'video' ? 'video' : 'phone'} size={21} />
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: 'block', color: missed ? 'var(--red)' : 'inherit' }}>{c.other?.name || '—'}</b>
                <small style={{ color: 'var(--text2)' }}>{c.direction === 'out' ? t('outgoingCall') : t('incomingCall')} · {fmtDay(c.createdAt, lang)} {fmtClock(c.createdAt, lang)} · {statusLabel(c)}</small>
              </span>
              <button className="icon-btn" onClick={() => onCall(c.other, 'voice')} aria-label={t('voiceCall')}><Icon name="phone" size={19} /></button>
              <button className="icon-btn" onClick={() => onCall(c.other, 'video')} aria-label={t('videoCall')}><Icon name="video" size={21} /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
