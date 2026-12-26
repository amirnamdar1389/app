'use client';
import { useEffect, useRef, useState } from 'react';
import Icon, { Logo } from './icons.js';
import { Avatar, Modal, Switch } from './ui.js';
import { FeaturesModal } from './Modals.js';
import { api, toast, uploadFile, copyText } from '@/lib/api.js';
import { faNum, timeAgo } from '@/lib/format.js';

const ACCENTS = [
  ['blue', '#2aabee', 'آبی'], ['violet', '#7b61ff', 'بنفش'], ['green', '#0ac853', 'سبز'],
  ['orange', '#ff8a3c', 'نارنجی'], ['pink', '#e64f9e', 'صورتی'], ['teal', '#0fbfae', 'فیروزه‌ای'],
];
const WALLS = [['telegram', 'کلاسیک'], ['blue', 'آبی'], ['green', 'سبز'], ['pink', 'صورتی'], ['orange', 'نارنجی'], ['dark', 'تیره']];

function parseUa(ua) {
  const s = ua || '';
  const os = /Android/i.test(s) ? 'Android' : /iPhone|iPad/i.test(s) ? 'iOS' : /Windows/i.test(s) ? 'Windows' : /Macintosh/i.test(s) ? 'macOS' : /Linux/i.test(s) ? 'Linux' : '؟';
  const br = /Edg\//i.test(s) ? 'Edge' : /Chrome\//i.test(s) ? 'Chrome' : /Firefox\//i.test(s) ? 'Firefox' : /Safari\//i.test(s) ? 'Safari' : 'Web';
  return `${br} · ${os}`;
}

export default function Settings({ me, t, lang, setup, onMeUpdated, onLogout, onOpenAdmin, onOpenSaved }) {
  const [page, setPage] = useState(null);
  const [featuresOpen, setFeaturesOpen] = useState(false);

  async function patch(body, okMsg) {
    try {
      const r = await api('/me', { method: 'PATCH', body });
      onMeUpdated(r.user);
      if (okMsg !== false) toast(okMsg || t('inserted'), 'check');
      return r.user;
    } catch (e) {
      const map = { username_taken: lang === 'fa' ? 'نام کاربری گرفته شده است' : 'Username taken', invalid_username: lang === 'fa' ? 'نام کاربری نامعتبر' : 'Invalid username' };
      toast(map[e.code] || t('errorGeneric'), 'x');
      throw e;
    }
  }
  async function patchTheme(partial) {
    const theme = { ...(me.theme || {}), ...partial };
    return patch({ theme }, false);
  }

  const rows = [
    { key: 'saved', icon: 'pin', bg: 'var(--accent-grad)', label: t('savedMessages'), action: onOpenSaved },
    { key: 'profile', icon: 'user', bg: 'linear-gradient(135deg,#7b6cf0,#4a3aff)', label: t('myProfile') },
    { key: 'notif', icon: 'bell', bg: 'linear-gradient(135deg,#f39c12,#e67e22)', label: t('notifications') },
    { key: 'privacy', icon: 'lock', bg: 'linear-gradient(135deg,#0fbfae,#078a7d)', label: t('privacy') },
    { key: 'security', icon: 'shield', bg: 'linear-gradient(135deg,#e64f9e,#c2187a)', label: t('security') },
    { key: 'appearance', icon: 'star', bg: 'linear-gradient(135deg,#e91e63,#9c27b0)', label: t('appearance') },
    { key: 'lang', icon: 'globe', bg: 'linear-gradient(135deg,#00bcd4,#3f51b5)', label: t('language'), value: lang === 'fa' ? 'فارسی' : 'English' },
    { key: 'data', icon: 'folder', bg: 'linear-gradient(135deg,#8bc34a,#009688)', label: t('dataSettings') },
    { key: 'blocked', icon: 'ban', bg: 'linear-gradient(135deg,#95a5a6,#7f8c8d)', label: t('blockedUsers') },
    ...(me.isAdmin ? [{ key: 'admin', icon: 'shield', bg: 'linear-gradient(135deg,#2c3e50,#1a252f)', label: t('admin'), action: onOpenAdmin }] : []),
    { key: 'about', icon: 'zap', bg: 'var(--accent-grad)', label: t('aboutApp') },
  ];

  function SubHeader({ title }) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <button className="icon-btn" onClick={() => setPage(null)} aria-label={t('back')}><Icon name="back" size={20} /></button>
        <h2 style={{ margin: 0, fontSize: 19 }}>{title}</h2>
      </div>
    );
  }

  return (
    <div className="page-scroll">
      <div className="page-inner">
        {!page ? (
          <>
            <div className="card pad" style={{ display: 'flex', alignItems: 'center', gap: 14, cursor: 'pointer' }} onClick={() => setPage('profile')}>
              <Avatar user={me} size={62} showOnline online />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b style={{ fontSize: 17 }}>{me.name}</b>
                <div style={{ color: 'var(--text2)', fontSize: 13 }}>
                  {me.online ? <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{t('online')}</span> : t('wasRecently')}
                  {me.username ? ` · @${me.username}` : ''}
                </div>
                <div style={{ color: 'var(--text2)', fontSize: 12 }}>{t('numericId')}: {faNum(me.numericId, lang)}</div>
              </div>
              <Icon name="forward" size={19} />
            </div>
            <div className="card">
              {rows.map((r) => (
                <button key={r.key} className="set-row" onClick={() => (r.action ? r.action() : setPage(r.key))}>
                  <span className="set-ic" style={{ background: r.bg }}><Icon name={r.icon} size={19} /></span>
                  <span style={{ flex: 1, fontWeight: 700, fontSize: 14.5 }}>{r.label}</span>
                  {r.value && <span style={{ color: 'var(--text2)', fontSize: 13 }}>{r.value}</span>}
                  <Icon name="forward" size={16} />
                </button>
              ))}
            </div>
            <button className="btn btn-danger" style={{ width: '100%' }} onClick={async () => { try { await api('/auth/logout', { method: 'POST', body: {} }); } catch {} onLogout(); }}>
              <Icon name="logout" size={18} /> {t('logout')}
            </button>
            <p style={{ textAlign: 'center', color: 'var(--text2)', fontSize: 12, marginTop: 14 }}>{t('appVersion')}</p>
          </>
        ) : (
          <>
            {page === 'profile' && <ProfilePage me={me} t={t} lang={lang} patch={patch} header={<SubHeader title={t('myProfile')} />} />}
            {page === 'notif' && (
              <>
                <SubHeader title={t('notifications')} />
                <NotifPage me={me} t={t} lang={lang} patchTheme={patchTheme} />
              </>
            )}
            {page === 'privacy' && (
              <>
                <SubHeader title={t('privacy')} />
                <PrivacyPage me={me} t={t} lang={lang} patchTheme={patchTheme} />
              </>
            )}
            {page === 'security' && (
              <>
                <SubHeader title={t('security')} />
                <SecurityPage me={me} t={t} lang={lang} onMeUpdated={onMeUpdated} />
              </>
            )}
            {page === 'appearance' && (
              <>
                <SubHeader title={t('appearance')} />
                <AppearancePage me={me} t={t} lang={lang} patchTheme={patchTheme} />
              </>
            )}
            {page === 'lang' && (
              <>
                <SubHeader title={t('language')} />
                <div className="card">
                  {[['fa', 'فارسی', 'راست‌چین (RTL)'], ['en', 'English', 'Left-to-right (LTR)']].map(([k, l, sub]) => (
                    <button key={k} className="set-row" onClick={() => patch({ lang: k })}>
                      <span className="set-ic" style={{ background: k === 'fa' ? 'linear-gradient(135deg,#2ecc71,#1abc9c)' : 'var(--accent-grad)' }}>{k === 'fa' ? 'ف' : 'E'}</span>
                      <span style={{ flex: 1 }}><b>{l}</b><br /><small style={{ color: 'var(--text2)' }}>{sub}</small></span>
                      {lang === k && <Icon name="check" size={19} />}
                    </button>
                  ))}
                </div>
              </>
            )}
            {page === 'data' && (
              <>
                <SubHeader title={t('dataSettings')} />
                <DataPage me={me} t={t} lang={lang} onLogout={onLogout} />
              </>
            )}
            {page === 'blocked' && (
              <>
                <SubHeader title={t('blockedUsers')} />
                <BlockedPage t={t} lang={lang} />
              </>
            )}
            {page === 'about' && (
              <>
                <SubHeader title={t('aboutApp')} />
                <div style={{ textAlign: 'center', paddingTop: 8 }}>
                  <div className="logo-big"><Logo size={46} /></div>
                  <h2 style={{ margin: '0 0 4px' }}>OneGram | وان‌گرام</h2>
                  <p style={{ color: 'var(--text2)', fontSize: 13.5 }}>{t('appVersion')}</p>
                  <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => setFeaturesOpen(true)}>
                    ✨ {t('allFeatures')}: 253
                  </button>
                  <div style={{ marginTop: 18, display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <a className="mini-btn" href="https://github.com/amirnamdar1389/app" target="_blank" rel="noopener"><Icon name="globe" size={14} /> GitHub</a>
                    {setup?.smsConfigured && <span className="chip green">SMS.ir ✓</span>}
                    {setup?.devCodes && <span className="chip amber">Dev codes</span>}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
      <FeaturesModal open={featuresOpen} onClose={() => setFeaturesOpen(false)} t={t} lang={lang} />
    </div>
  );
}

function ProfilePage({ me, t, lang, patch, header }) {
  const [name, setName] = useState(me.name);
  const [username, setUsername] = useState(me.username || '');
  const [bio, setBio] = useState(me.bio || '');
  const [email, setEmail] = useState(me.email || '');
  const [uState, setUState] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  async function checkUser() {
    const un = username.trim().replace(/^@/, '');
    if (!un) { setUState('free'); return; }
    try {
      const r = await api('/users/find', { method: 'POST', body: { query: un } });
      setUState(r.user.id === me.id ? 'mine' : 'taken');
    } catch { setUState('free'); }
  }
  async function pickAvatar(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const r = await uploadFile(f); await patch({ avatarUrl: r.url }); }
    catch { toast(t('errorGeneric'), 'x'); }
  }
  return (
    <>
      {header}
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <label style={{ cursor: 'pointer', display: 'inline-block', position: 'relative' }}>
          <Avatar user={me} size={104} />
          <span style={{ position: 'absolute', bottom: 2, insetInlineEnd: 2, width: 32, height: 32, borderRadius: '50%', background: 'var(--accent)', color: '#fff', display: 'grid', placeItems: 'center', border: '2px solid var(--panel)' }}>
            <Icon name="camera" size={16} />
          </span>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickAvatar} />
        </label>
        <div style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 6 }}>{lang === 'fa' ? 'برای تغییر عکس کلیک کنید' : 'Tap to change photo'}</div>
      </div>
      <div className="field"><label>{t('yourName') || t('profile')}</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label>{t('username')}</label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" dir="ltr" style={{ textAlign: 'left', flex: 1 }} value={username}
            onChange={(e) => { setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, '')); setUState(''); }} placeholder="username" />
          <button className="btn btn-ghost" onClick={checkUser}>{lang === 'fa' ? 'بررسی' : 'Check'}</button>
        </div>
        {uState === 'free' && <span style={{ color: 'var(--green)', fontSize: 12.5, fontWeight: 700 }}>✓ {lang === 'fa' ? 'آزاد است' : 'Available'}</span>}
        {uState === 'mine' && <span style={{ color: 'var(--accent)', fontSize: 12.5, fontWeight: 700 }}>✓ {lang === 'fa' ? 'نام کاربری فعلی شما' : 'Your current username'}</span>}
        {uState === 'taken' && <span style={{ color: 'var(--red)', fontSize: 12.5, fontWeight: 700 }}>✕ {lang === 'fa' ? 'گرفته شده است' : 'Taken'}</span>}
        {username && <small dir="ltr" style={{ color: 'var(--text2)' }}>t.me/onegram/{username}</small>}
      </div>
      <div className="field"><label>{t('bio')}</label>
        <textarea className="input" rows={2} maxLength={160} value={bio} onChange={(e) => setBio(e.target.value)} /></div>
      <div className="field"><label>{lang === 'fa' ? 'ایمیل (بازیابی رمز دومرحله‌ای)' : 'Email (2FA recovery)'}</label>
        <input className="input" dir="ltr" style={{ textAlign: 'left' }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@mail.com" /></div>
      <div className="card pad">
        <div className="kv"><span style={{ color: 'var(--text2)' }}>{t('phone')}</span><b dir="ltr">{me.phone}</b></div>
        <div className="kv" style={{ cursor: 'pointer' }} onClick={() => copyText(String(me.numericId), t('copied'))}>
          <span style={{ color: 'var(--text2)' }}>{t('numericId')}</span><b>{faNum(me.numericId, lang)} ⧉</b>
        </div>
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !name.trim() || uState === 'taken'} onClick={async () => {
        setBusy(true);
        try { await patch({ name: name.trim(), username, bio, email }); }
        catch {}
        finally { setBusy(false); }
      }}>{t('save')}</button>
    </>
  );
}

function NotifPage({ me, t, lang, patchTheme }) {
  const n = { inApp: true, preview: true, sound: false, ...(me.theme?.notif || {}) };
  async function set(k, v) {
    await patchTheme({ notif: { ...n, [k]: v } });
    toast(t('inserted'), 'check');
  }
  const item = (k, label, sub) => (
    <div className="set-row" style={{ cursor: 'default' }}>
      <span style={{ flex: 1 }}><b>{label}</b>{sub && <><br /><small style={{ color: 'var(--text2)' }}>{sub}</small></>}</span>
      <Switch on={!!n[k]} onChange={(v) => set(k, v)} />
    </div>
  );
  return (
    <div className="card">
      {item('inApp', t('notifications'))}
      {item('preview', lang === 'fa' ? 'پیش‌نمایش متن پیام در اعلان' : 'Message preview in notifications')}
      <div className="set-row" style={{ cursor: 'default', opacity: .65 }}>
        <span style={{ flex: 1 }}><b>{lang === 'fa' ? 'صدای اعلان' : 'Notification sound'}</b> <span className="chip amber">Beta</span></span>
        <Switch on={!!n.sound} onChange={(v) => set('sound', v)} />
      </div>
    </div>
  );
}

function PrivacyPage({ me, t, lang, patchTheme }) {
  const p = { lastSeen: 'everyone', phone: 'contacts', callWho: 'everyone', addGroup: 'everyone', ...(me.theme?.privacy || {}) };
  async function set(k, v) { await patchTheme({ privacy: { ...p, [k]: v } }); toast(t('inserted'), 'check'); }
  const seg = (key, label) => (
    <div className="field"><label>{label}</label>
      <div className="seg">
        {[['everyone', t('everyone')], ['contacts', t('contactsOnly')], ['nobody', t('nobody')]].map(([v, l]) => (
          <button key={v} className={p[key] === v ? 'on' : ''} onClick={() => set(key, v)}>{l}</button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="card pad">
      {seg('lastSeen', t('whoLastSeen'))}
      {seg('phone', lang === 'fa' ? 'نمایش شماره تماس من به دیگران' : 'Show my phone number')}
      {seg('callWho', t('whoCall'))}
      {seg('addGroup', t('whoAddGroup'))}
      <p style={{ color: 'var(--text2)', fontSize: 12.5, lineHeight: 1.8 }}>
        {lang === 'fa' ? 'این تنظیمات روی پروفایل شما برای دیگران اعمال می‌شود.' : 'These settings apply to how others see your profile.'}
      </p>
    </div>
  );
}

function SecurityPage({ me, t, lang, onMeUpdated }) {
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [err, setErr] = useState('');

  async function loadSessions() {
    try { const r = await api('/me/sessions'); setSessions(r.sessions); } catch {}
  }
  useEffect(() => { loadSessions(); }, []);
  const errText = (c) => ({
    wrong_current_password: lang === 'fa' ? 'رمز فعلی اشتباه است' : 'Wrong current password',
    password_too_short: lang === 'fa' ? 'رمز باید حداقل ۴ کاراکتر باشد' : 'Password too short',
  }[c] || t('errorGeneric'));

  async function setPass() {
    setBusy(true); setErr('');
    try {
      await api('/me/password', { method: 'POST', body: { currentPassword: cur || undefined, newPassword: nw } });
      toast(t('inserted'), 'shield'); setCur(''); setNw('');
      const r = await api('/me'); onMeUpdated(r.user);
    } catch (e) { setErr(errText(e.code)); }
    finally { setBusy(false); }
  }
  async function disable() {
    setBusy(true); setErr('');
    try {
      await api('/me/password', { method: 'DELETE', body: { currentPassword: cur } });
      toast(t('inserted'), 'shield'); setCur('');
      const r = await api('/me'); onMeUpdated(r.user);
    } catch (e) { setErr(errText(e.code)); }
    finally { setBusy(false); }
  }
  return (
    <>
      <div className="card pad">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
          <span className="set-ic" style={{ background: me.twofaEnabled ? 'linear-gradient(135deg,#2ecc71,#1abc9c)' : '#95a5a6', width: 48, height: 48 }}><Icon name="lock" size={22} /></span>
          <div style={{ flex: 1 }}>
            <b>{t('twoStep')}</b>
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('twoStepDesc')}</div>
          </div>
          <span className={'chip ' + (me.twofaEnabled ? 'green' : 'grey')}>{me.twofaEnabled ? (lang === 'fa' ? 'فعال' : 'On') : (lang === 'fa' ? 'خاموش' : 'Off')}</span>
        </div>
        {err && <div className="err-box">⚠️ {err}</div>}
        {me.twofaEnabled && (
          <div className="field"><label>{t('currentPassword')}</label>
            <input className="input" type="password" dir="ltr" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
        )}
        <div className="field"><label>{me.twofaEnabled ? t('newPassword') : t('setPassword')}</label>
          <input className="input" type="password" dir="ltr" value={nw} onChange={(e) => setNw(e.target.value)} placeholder="••••••" /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={busy || nw.length < 4 || (me.twofaEnabled && !cur)} onClick={setPass}>
            {me.twofaEnabled ? t('changePassword') : t('setPassword')}
          </button>
          {me.twofaEnabled && (
            <button className="btn btn-danger" disabled={busy || !cur} onClick={disable}>{t('disable2fa')}</button>
          )}
        </div>
      </div>

      <div className="card pad">
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
          <b style={{ flex: 1 }}>🖥 {t('activeSessions')}</b>
          <button className="mini-btn" onClick={async () => { try { await api('/me/logout-others', { method: 'POST', body: {} }); toast(t('inserted'), 'check'); loadSessions(); } catch {} }}>
            {t('logoutOthers')}
          </button>
        </div>
        {sessions.length === 0 && <p style={{ color: 'var(--text2)' }}>—</p>}
        {sessions.map((s) => (
          <div key={s.id} className="member-row">
            <span className="avatar" style={{ width: 44, height: 44, background: 'linear-gradient(135deg,#00bcd4,#3f51b5)', fontSize: 18 }}>🖥</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 13.5 }}>{parseUa(s.ua)} {s.current && <span className="chip blue">{t('deviceCurrent')}</span>}</b>
              <br /><small style={{ color: 'var(--text2)' }}>{t('ip')}: <span dir="ltr">{s.ip || '—'}</span> · {t('lastActivity')}: {timeAgo(s.lastSeenAt, lang)}</small>
            </span>
            {!s.current && (
              <button className="mini-btn red" onClick={async () => { try { await api(`/me/sessions/${s.id}`, { method: 'DELETE' }); loadSessions(); } catch {} }}>{t('revoke')}</button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

function AppearancePage({ me, t, lang, patchTheme }) {
  const th = me.theme || {};
  const mode = th.mode || 'light';
  const accent = th.accent || 'blue';
  const wall = th.wallpaper || 'telegram';
  const fs = th.fontSize || 'md';
  return (
    <>
      <div className="field"><label>{t('theme')}</label>
        <div className="seg">
          {[['light', t('light')], ['dark', t('dark')], ['auto', t('auto')]].map(([k, l]) => (
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => patchTheme({ mode: k })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="field"><label>{t('accent')}</label>
        <div style={{ display: 'flex', gap: 11, flexWrap: 'wrap' }}>
          {ACCENTS.map(([k, c, l]) => (
            <button key={k} title={l} className={'swatch' + (accent === k ? ' on' : '')}
              style={{ background: `linear-gradient(135deg, ${c}, ${c}cc)` }} onClick={() => patchTheme({ accent: k })} aria-label={l} />
          ))}
        </div>
      </div>
      <div className="field"><label>{t('wallpaper')}</label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 9 }}>
          {WALLS.map(([k, l]) => (
            <button key={k} className={'wp-thumb wp-' + k + (wall === k ? ' on' : '')} onClick={() => patchTheme({ wallpaper: k })}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#456', background: 'rgba(255,255,255,.55)', padding: '1px 8px', borderRadius: 8 }}>{l}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="field"><label>{t('fontSize')}</label>
        <div className="seg">
          {[['sm', 'کوچک'], ['md', 'متوسط'], ['lg', 'بزرگ']].map(([k, l]) => (
            <button key={k} className={fs === k ? 'on' : ''} onClick={() => patchTheme({ fontSize: k })}>{lang === 'fa' ? l : k}</button>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="set-row" style={{ cursor: 'default' }}>
          <span style={{ flex: 1, fontWeight: 700 }}>{t('enterToSend')}</span>
          <Switch on={th.enterToSend !== false} onChange={(v) => patchTheme({ enterToSend: v })} />
        </div>
      </div>
    </>
  );
}

function DataPage({ me, t, lang, onLogout }) {
  const [confirmDel, setConfirmDel] = useState(false);
  const [typed, setTyped] = useState('');
  const need = lang === 'fa' ? 'حذف' : 'DELETE';
  async function exportData() {
    try {
      const res = await fetch('/api/me/export', { credentials: 'same-origin' });
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'onegram-export.json';
      a.click();
      URL.revokeObjectURL(a.href);
      toast(t('inserted'), 'folder');
    } catch { toast(t('errorGeneric'), 'x'); }
  }
  return (
    <>
      <div className="card pad">
        <b>💾 {t('dataSettings')}</b>
        <p style={{ color: 'var(--text2)', fontSize: 13.5, lineHeight: 1.8 }}>
          {lang === 'fa' ? 'خروجی کامل داده‌های شما (پیام‌ها، گفتگوها، مخاطبین و استوری‌ها) به‌صورت JSON دانلود می‌شود.' : 'Download a full JSON export of your data (messages, chats, contacts, stories).'}
        </p>
        <button className="btn btn-primary" style={{ width: '100%' }} onClick={exportData}><Icon name="download" size={17} /> {t('exportData')}</button>
      </div>
      <div className="card pad" style={{ borderColor: 'var(--red)' }}>
        <b style={{ color: 'var(--red)' }}>⚠️ {t('deleteAccount')}</b>
        <p style={{ color: 'var(--text2)', fontSize: 13.5, lineHeight: 1.8 }}>
          {lang === 'fa' ? 'حساب و همه داده‌هایتان برای همیشه حذف می‌شود و قابل برگشت نیست.' : 'Your account and all data will be permanently deleted. This cannot be undone.'}
        </p>
        <button className="btn btn-danger" style={{ width: '100%' }} onClick={() => setConfirmDel(true)}><Icon name="trash" size={17} /> {t('deleteAccount')}</button>
      </div>
      <Modal open={confirmDel} onClose={() => setConfirmDel(false)} title={t('deleteAccount')} icon="trash">
        <p style={{ color: 'var(--text2)', lineHeight: 1.8 }}>
          {lang === 'fa' ? `برای تأیید، «${need}» را بنویسید:` : `Type "${need}" to confirm:`}
        </p>
        <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={need} />
        <button className="btn btn-danger" style={{ width: '100%', marginTop: 14 }} disabled={typed.trim() !== need}
          onClick={async () => { try { await api('/me', { method: 'DELETE' }); onLogout(); } catch {} }}>
          {t('deleteAccount')}
        </button>
      </Modal>
    </>
  );
}

function BlockedPage({ t, lang }) {
  const [users, setUsers] = useState(null);
  async function load() {
    try { const r = await api('/me/blocked'); setUsers(r.users); } catch { setUsers([]); }
  }
  useEffect(() => { load(); }, []);
  if (!users) return <div className="center-load"><div className="spinner" /></div>;
  return (
    <div className="card">
      {users.length === 0 && <p style={{ padding: 16, color: 'var(--text2)', textAlign: 'center' }}>{lang === 'fa' ? 'کاربر مسدودشده‌ای ندارید' : 'No blocked users'}</p>}
      {users.map((u) => (
        <div key={u.id} className="member-row">
          <Avatar user={u} size={46} />
          <span style={{ flex: 1 }}><b>{u.name}</b>{u.username && <span style={{ color: 'var(--text2)', fontSize: 12.5 }}> @{u.username}</span>}</span>
          <button className="mini-btn" onClick={async () => { try { await api(`/users/${u.id}/unblock`, { method: 'POST', body: {} }); load(); } catch {} }}>{t('unblock')}</button>
        </div>
      ))}
    </div>
  );
}
