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
    { key: 'bots', icon: 'bot', bg: 'linear-gradient(135deg,#6d5cff,#00c2e8)', label: t('bots') },
    { key: 'premium', icon: 'crown', bg: 'linear-gradient(135deg,#f5b301,#e67e22)', label: t('premium') },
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
            {page === 'bots' && (
              <>
                <SubHeader title={t('bots')} />
                <BotsPage me={me} t={t} lang={lang} />
              </>
            )}
            {page === 'premium' && (
              <>
                <SubHeader title={t('premium')} />
                <PremiumPage me={me} t={t} lang={lang} onMeUpdated={onMeUpdated} />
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
                  <h2 style={{ margin: '0 0 4px' }}>ZiraChat | زیرا چت</h2>
                  <p style={{ color: 'var(--text2)', fontSize: 13.5 }}>{t('appVersion')}</p>
                  {me.isAdmin && (
                    <button className="btn btn-primary" style={{ marginTop: 12 }} onClick={() => setFeaturesOpen(true)}>
                      ✨ {t('allFeatures')}: {setup?.features ?? 403}
                    </button>
                  )}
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
  const [pinNew, setPinNew] = useState('');
  const [pinCur, setPinCur] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinErr, setPinErr] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [qrMsg, setQrMsg] = useState('');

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
  async function setPinHandler() {
    setPinBusy(true); setPinErr('');
    try {
      await api('/me/pin', { method: 'POST', body: { pin: pinNew } });
      setPinNew(''); toast(t('inserted'), 'lock');
      const r = await api('/me'); onMeUpdated(r.user);
    } catch { setPinErr(lang === 'fa' ? 'PIN باید ۴ تا ۸ رقم باشد' : 'PIN must be 4-8 digits'); }
    finally { setPinBusy(false); }
  }
  async function removePinHandler() {
    setPinBusy(true); setPinErr('');
    try {
      await api('/me/pin', { method: 'DELETE', body: { pin: pinCur } });
      setPinCur(''); toast(t('inserted'), 'lock');
      const r = await api('/me'); onMeUpdated(r.user);
    } catch { setPinErr(lang === 'fa' ? 'PIN فعلی اشتباه است' : 'Wrong current PIN'); }
    finally { setPinBusy(false); }
  }
  async function qrConfirm(action) {
    setQrMsg('');
    try {
      await api('/qrlogin/confirm', { method: 'POST', body: { qrId: qrCode.trim(), action } });
      setQrMsg(action === 'confirm' ? (lang === 'fa' ? 'ورود تأیید شد ✓ دستگاه دیگر وارد شد' : 'Confirmed ✓ other device signed in') : (lang === 'fa' ? 'ورود رد شد' : 'Login rejected'));
      setQrCode('');
    } catch (e) {
      setQrMsg(e.code === 'expired' ? (lang === 'fa' ? 'کد منقضی شده است' : 'Code expired') : (lang === 'fa' ? 'کد یافت نشد' : 'Code not found'));
    }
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
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
          <span className="set-ic" style={{ background: me.pinEnabled ? 'linear-gradient(135deg,#6d5cff,#00c2e8)' : '#95a5a6', width: 48, height: 48 }}><Icon name="lock" size={22} /></span>
          <div style={{ flex: 1 }}>
            <b>{t('pinLock')}</b>
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{lang === 'fa' ? 'با بازکردن برنامه، PIN از شما خواسته می‌شود' : 'Unlock with PIN when the app opens'}</div>
          </div>
          <span className={'chip ' + (me.pinEnabled ? 'green' : 'grey')}>{me.pinEnabled ? (lang === 'fa' ? 'فعال' : 'On') : (lang === 'fa' ? 'خاموش' : 'Off')}</span>
        </div>
        {pinErr && <div className="err-box">⚠️ {pinErr}</div>}
        <div className="field"><label>{lang === 'fa' ? 'PIN جدید (۴ تا ۸ رقم)' : 'New PIN (4-8 digits)'}</label>
          <input className="input" dir="ltr" inputMode="numeric" maxLength={8} value={pinNew} onChange={(e) => setPinNew(e.target.value.replace(/[^0-9]/g, ''))} placeholder="••••" /></div>
        {me.pinEnabled && (
          <div className="field"><label>{lang === 'fa' ? 'PIN فعلی (برای حذف)' : 'Current PIN (to remove)'}</label>
            <input className="input" dir="ltr" inputMode="numeric" maxLength={8} value={pinCur} onChange={(e) => setPinCur(e.target.value.replace(/[^0-9]/g, ''))} placeholder="••••" /></div>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={pinBusy || !/^\d{4,8}$/.test(pinNew)} onClick={setPinHandler}>{t('setPin')}</button>
          {me.pinEnabled && (
            <button className="btn btn-danger" disabled={pinBusy || !pinCur} onClick={removePinHandler}>{lang === 'fa' ? 'حذف PIN' : 'Remove PIN'}</button>
          )}
        </div>
      </div>

      <div className="card pad">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
          <span className="set-ic" style={{ background: 'linear-gradient(135deg,#00bcd4,#3f51b5)', width: 48, height: 48 }}><Icon name="qr" size={24} /></span>
          <div style={{ flex: 1 }}>
            <b>{t('qrConfirmTitle')}</b>
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('qrConfirmText')}</div>
          </div>
        </div>
        {qrMsg && <div className="err-box" style={{ background: 'rgba(46,204,113,.15)' }}>{qrMsg}</div>}
        <div className="field"><label>{lang === 'fa' ? 'کد ورود از دستگاه دیگر' : 'Login code from the other device'}</label>
          <input className="input" dir="ltr" value={qrCode} onChange={(e) => setQrCode(e.target.value)} placeholder="…" /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" style={{ flex: 1 }} disabled={!qrCode.trim()} onClick={() => qrConfirm('confirm')}>{t('confirmLogin')}</button>
          <button className="btn btn-danger" disabled={!qrCode.trim()} onClick={() => qrConfirm('reject')}>{lang === 'fa' ? 'رد ورود' : 'Reject'}</button>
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


// ─── BotsPage: user bot maker + Bot API ──────────────────────────────────────
function BotsPage({ me, t, lang }) {
  const fa = lang === 'fa';
  const [bots, setBots] = useState([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  async function load() {
    try { const r = await api('/bots'); setBots(r.bots || []); } catch {} finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function create() {
    setBusy(true);
    try {
      const r = await api('/bots', { method: 'POST', body: { name, username, description: desc } });
      setBots((b) => [r.bot, ...b]);
      setName(''); setUsername(''); setDesc('');
      toast(fa ? 'بات ساخته شد 🤖 توکن را ذخیره کنید' : 'Bot created 🤖 Save the token now', 'check');
    } catch (e) {
      const msg = e.code === 'bot_limit' ? (fa ? 'حداکثر ۱۰ بات می‌توانید بسازید' : 'Max 10 bots')
        : e.code === 'username_taken' ? (fa ? 'این نام کاربری گرفته شده است' : 'Username taken')
        : (fa ? 'نام کاربری باید با bot تمام شود (حداقل ۵ حرف)' : 'Username must end with bot (min 5 chars)');
      toast(msg, 'x');
    } finally { setBusy(false); }
  }

  return (
    <>
      <div className="card pad" dir="ltr" style={{ textAlign: 'left', fontSize: 12.5 }}>
        <b>🤖 Bot API</b>
        <div style={{ color: 'var(--text2)', marginTop: 6, wordBreak: 'break-all' }}>
          POST {origin}/api/botapi/&lt;TOKEN&gt;/sendMessage<br />
          POST {origin}/api/botapi/&lt;TOKEN&gt;/getMe · getUpdates · sendPhoto · sendDocument · setWebhook · getWebhookInfo
        </div>
        <div style={{ color: 'var(--text2)', marginTop: 4 }}>{fa ? 'مستندات کامل: docs/BOTS.md در مخزن پروژه' : 'Full docs: docs/BOTS.md in the project repo'}</div>
      </div>

      <div className="card pad">
        <b style={{ display: 'block', marginBottom: 10 }}>{t('createBot')}</b>
        <div className="field"><label>{t('botName')}</label>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={fa ? 'مثلاً دستیار خرید' : 'e.g. Shop assistant'} /></div>
        <div className="field"><label>{t('botUsername')}</label>
          <input className="input" dir="ltr" value={username} maxLength={32} onChange={(e) => setUsername(e.target.value.toLowerCase())} placeholder="mybot_bot" /></div>
        <div className="field"><label>{t('botDesc')}</label>
          <input className="input" value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} /></div>
        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !name || !username} onClick={create}>
          <Icon name="bot" size={18} /> {t('createBot')}
        </button>
      </div>

      {loading && <div className="center-load"><div className="spinner" /></div>}
      {!loading && bots.length === 0 && (
        <div className="card pad" style={{ textAlign: 'center', color: 'var(--text2)' }}>
          {fa ? 'هنوز باتی نساخته‌اید. اولین بات خود را با فرم بالا بسازید 🤖' : 'No bots yet. Create your first bot above 🤖'}
        </div>
      )}
      {bots.map((b) => (
        <BotCard key={b.id} bot={b} t={t} lang={lang}
          onUpdated={(nb) => setBots((x) => x.map((y) => (y.id === nb.id ? nb : y)))}
          onRemoved={() => setBots((x) => x.filter((y) => y.id !== b.id))} />
      ))}
    </>
  );
}

function BotCard({ bot, t, lang, onUpdated, onRemoved }) {
  const fa = lang === 'fa';
  const [wu, setWu] = useState(bot.webhook_url || '');
  const [ws, setWs] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [busy, setBusy] = useState(false);

  async function patch(body, okMsg) {
    setBusy(true);
    try {
      const r = await api(`/bots/${bot.id}`, { method: 'PATCH', body });
      onUpdated(r.bot);
      if (okMsg) toast(okMsg, 'check');
      return r.bot;
    } catch (e) {
      toast(e.code === 'webhook_must_be_https' ? (fa ? 'آدرس وب‌هوک باید https باشد' : 'Webhook must be https') : t('errorGeneric'), 'x');
      return null;
    } finally { setBusy(false); }
  }
  async function testHook() {
    try {
      await api(`/bots/${bot.id}/test-webhook`, { method: 'POST', body: {} });
      toast(fa ? 'رویداد تست ارسال شد ✓' : 'Test event sent ✓', 'check');
    } catch (e) { toast(e.code === 'no_webhook' ? (fa ? 'ابتدا وب‌هوک را ذخیره کنید' : 'Save a webhook first') : t('errorGeneric'), 'x'); }
  }
  async function remove() {
    try { await api(`/bots/${bot.id}`, { method: 'DELETE' }); onRemoved(); toast(t('inserted'), 'check'); }
    catch { toast(t('errorGeneric'), 'x'); }
  }

  return (
    <div className="card pad">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span className="set-ic" style={{ background: 'linear-gradient(135deg,#6d5cff,#00c2e8)', width: 44, height: 44 }}><Icon name="bot" size={22} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: 'block' }}>{bot.name}</b>
          <small style={{ color: 'var(--text2)' }} dir="ltr">@{bot.username}</small>
        </div>
      </div>

      <div className="field"><label>{t('botToken')}</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="input mono" dir="ltr" readOnly value={bot.token} style={{ flex: 1, fontSize: 12 }} />
          <button className="mini-btn" onClick={() => copyText(bot.token, t('copied'))}>{t('copyToken')}</button>
          <button className="mini-btn" disabled={busy} onClick={() => patch({ resetToken: true }, fa ? 'توکن جدید صادر شد' : 'New token issued')}>{t('resetToken')}</button>
        </div>
      </div>

      <div className="field"><label>{t('webhookUrl')}</label>
        <input className="input mono" dir="ltr" value={wu} onChange={(e) => setWu(e.target.value)} placeholder="https://your-server.example/hook" style={{ fontSize: 12.5 }} /></div>
      <div className="field"><label>{fa ? 'رمز امضای وب‌هوک (HMAC-SHA256)' : 'Webhook signing secret (HMAC-SHA256)'}</label>
        <input className="input mono" dir="ltr" value={ws} onChange={(e) => setWs(e.target.value)} placeholder={bot.webhook_secret === '(set)' ? '•••••• (تنظیم شده)' : fa ? 'اختیاری' : 'optional'} style={{ fontSize: 12.5 }} /></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" disabled={busy} onClick={() => patch({ webhookUrl: wu, webhookSecret: ws }, fa ? 'وب‌هوک ذخیره شد' : 'Webhook saved')}><Icon name="check" size={16} /> {t('setWebhook')}</button>
        <button className="btn btn-ghost" disabled={busy} onClick={testHook}>{t('testWebhook')}</button>
        {confirmDel ? (
          <button className="btn btn-danger" onClick={remove}>{fa ? 'مطمئنید؟ حذف شود' : 'Sure? Delete'}</button>
        ) : (
          <button className="btn btn-ghost danger-text" onClick={() => setConfirmDel(true)}><Icon name="trash" size={16} /> {t('deleteBot')}</button>
        )}
      </div>
    </div>
  );
}

// ─── PremiumPage: ZiraChat Plus (sandbox) ────────────────────────────────────
function PremiumPage({ me, t, lang, onMeUpdated }) {
  const fa = lang === 'fa';
  const [busy, setBusy] = useState('');
  const active = !!me.premium;

  async function activate(plan) {
    setBusy(plan);
    try {
      await api('/me/premium', { method: 'POST', body: { plan } });
      const r = await api('/me'); onMeUpdated(r.user);
      toast(fa ? 'اشتراک ویژه فعال شد 👑' : 'Premium activated 👑', 'check');
    } catch { toast(t('errorGeneric'), 'x'); }
    finally { setBusy(''); }
  }

  const plans = [
    { key: 'monthly', title: t('monthly'), price: fa ? '۴۹٬۰۰۰ تومان' : '49,000 Toman', per: fa ? '/ ماه' : '/month' },
    { key: 'yearly', title: t('yearly'), price: fa ? '۴۵۹٬۰۰۰ تومان' : '459,000 Toman', per: fa ? '/ سال' : '/year', hot: true },
  ];

  return (
    <>
      <div className="premium-hero">
        <div className="premium-hero-ic"><Icon name="crown" size={40} /></div>
        <h2 style={{ margin: '10px 0 4px' }}>زیرا چت پلاس {fa ? '' : '· ZiraChat Plus'}</h2>
        <p style={{ color: 'var(--text2)', margin: 0, fontSize: 13.5 }}>{fa ? 'حلقه طلایی آواتار، نشان ویژه کنار نام و امکانات انحصاری' : 'Golden avatar ring, premium badge and exclusive perks'}</p>
        {active && (
          <div className="chip gold" style={{ marginTop: 10 }}>
            👑 {t('premiumActive')}{me.premiumUntil ? ` · ${t('until')} ${faNum(new Date(me.premiumUntil).toLocaleDateString(fa ? 'fa-IR' : 'en-US'), lang)}` : ''}
          </div>
        )}
        <p style={{ color: 'var(--text2)', fontSize: 12, marginTop: 10 }}>{t('sandboxNote')}</p>
      </div>

      {plans.map((pl) => (
        <div key={pl.key} className={'card pad premium-plan' + (pl.hot ? ' hot' : '')}>
          {pl.hot && <span className="chip gold" style={{ float: 'inline-end' }}>{fa ? 'پیشنهاد ویژه' : 'Best value'}</span>}
          <b style={{ fontSize: 16 }}>{t('premium')} · {pl.title}</b>
          <div style={{ fontSize: 22, fontWeight: 900, margin: '8px 0 2px' }}>{pl.price}<span style={{ fontSize: 13, color: 'var(--text2)', fontWeight: 600 }}> {pl.per}</span></div>
          <ul className="premium-feats">
            <li>👑 {fa ? 'نشان و حلقه طلایی اشتراک ویژه' : 'Premium badge & golden ring'}</li>
            <li>🎨 {fa ? 'پس‌زمینه‌ها و تم‌های انحصاری پلاس' : 'Plus-exclusive wallpapers & themes'}</li>
            <li>🚀 {fa ? 'اولویت در سرعت و پشتیبانی' : 'Priority speed & support'}</li>
          </ul>
          <button className="btn btn-primary" style={{ width: '100%' }} disabled={!!busy} onClick={() => activate(pl.key)}>
            {busy === pl.key ? '…' : t('activatePremium')}
          </button>
        </div>
      ))}
    </>
  );
}
