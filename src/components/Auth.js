'use client';
import { useEffect, useRef, useState } from 'react';
import Icon, { Logo } from './icons.js';
import { Avatar } from './ui.js';
import { api, toast } from '@/lib/api.js';
import { normalizePhoneClient } from '@/lib/phone.js';

const ERR = {
  fa: {
    invalid_phone: 'شماره موبایل معتبر نیست (مثلاً 09123456789)',
    wrong_code: 'کد تأیید اشتباه است', code_expired: 'کد منقضی شده است؛ کد جدید بگیرید',
    code_locked: 'تلاش بیش‌ازحد؛ کمی بعد دوباره کد بگیرید', no_code: 'کدی یافت نشد؛ ابتدا کد بگیرید',
    resend_too_soon: 'برای ارسال مجدد کمی صبر کنید', too_many_codes: 'تعداد کد امروز بیش‌ازحد است',
    registration_closed: 'ثبت‌نام در حال حاضر بسته است', banned: 'این حساب مسدود شده است',
    username_taken: 'این نام کاربری گرفته شده است', invalid_username: 'نام کاربری باید حداقل ۵ حرف و با حرف شروع شود',
    wrong_password: 'رمز دو مرحله‌ای اشتباه است', session_expired: 'نشست منقضی شد؛ از اول وارد شوید',
    password_too_short: 'رمز باید حداقل ۴ کاراکتر باشد',
    generic: 'خطایی رخ داد؛ دوباره تلاش کنید',
  },
  en: {
    invalid_phone: 'Invalid mobile number (e.g. 09123456789)',
    wrong_code: 'Wrong verification code', code_expired: 'Code expired; request a new one',
    code_locked: 'Too many attempts; wait and request a new code', no_code: 'No code found; request one first',
    resend_too_soon: 'Please wait before resending', too_many_codes: 'Too many codes requested today',
    registration_closed: 'Registration is currently closed', banned: 'This account is banned',
    username_taken: 'This username is taken', invalid_username: 'Username must be 5+ chars starting with a letter',
    wrong_password: 'Wrong two-step password', session_expired: 'Session expired; start again',
    password_too_short: 'Password must be at least 4 characters',
    generic: 'Something went wrong; try again',
  },
};

export default function Auth({ t, lang, setup, onLoggedIn }) {
  const [step, setStep] = useState('phone'); // phone | code | profile | password
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState(null);
  const [pendingToken, setPendingToken] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [demoUsers, setDemoUsers] = useState([]);
  const codeRef = useRef(null);
  const tr = (c) => (ERR[lang] && ERR[lang][c]) || ERR.fa[c] || ERR.fa.generic;

  useEffect(() => {
    if (setup?.devCodes) {
      api('/users/demo').catch(() => null).then((r) => { if (r?.users) setDemoUsers(r.users); });
    }
  }, [setup]);
  useEffect(() => {
    if (countdown <= 0) return;
    const id = setTimeout(() => setCountdown((v) => v - 1), 1000);
    return () => clearTimeout(id);
  }, [countdown]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  async function act(fn) {
    setBusy(true); setErr('');
    try { await fn(); }
    catch (e) { setErr(tr(e.code)); }
    finally { setBusy(false); }
  }
  async function requestCode() {
    const p = normalizePhoneClient(phone);
    if (!p) { setErr(tr('invalid_phone')); return; }
    await act(async () => {
      const r = await api('/auth/request-code', { method: 'POST', body: { phone: p } });
      setPhone(p);
      setDevCode(r.devCode || null);
      setStep('code');
      setCountdown(60);
      if (r.sentViaSms) toast(lang === 'fa' ? 'کد پیامک شد 📩' : 'Code sent by SMS 📩', 'chat');
    });
  }
  async function verifyCode(withProfile = false) {
    await act(async () => {
      const r = await api('/auth/verify-code', {
        method: 'POST',
        body: { phone, code: code.trim(), ...(withProfile ? { name: name.trim(), username: username.trim() || undefined } : {}) },
      });
      if (r.needProfile) { setStep('profile'); return; }
      if (r.needPassword) { setPendingToken(r.pendingToken); setStep('password'); return; }
      onLoggedIn(r.user);
    });
  }
  async function verifyPassword() {
    await act(async () => {
      const r = await api('/auth/verify-password', { method: 'POST', body: { phone, password, pendingToken } });
      onLoggedIn(r.user);
    });
  }
  async function quickDemo(u) {
    await act(async () => {
      const r = await api('/auth/quick-demo', { method: 'POST', body: { phone: u.phone } });
      onLoggedIn(r.user);
    });
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="logo-big"><Logo size={46} /></div>
        <h1 style={{ textAlign: 'center', margin: '0 0 4px', fontSize: 26, fontWeight: 900 }}>{t('appName')}</h1>
        <p style={{ textAlign: 'center', color: 'var(--text2)', margin: '0 0 20px', fontSize: 14 }}>{t('tagline')}</p>

        {err && <div className="err-box">⚠️ {err}</div>}

        {step === 'phone' && (
          <>
            <h2 style={{ fontSize: 18, margin: '0 0 4px' }}>{t('welcome')}</h2>
            <p style={{ color: 'var(--text2)', fontSize: 13.5, margin: '0 0 16px' }}>{t('welcomeSub')}</p>
            <div className="field">
              <label>{t('phoneLabel')}</label>
              <input
                className="input" dir="ltr" style={{ textAlign: 'center', fontSize: 18, fontWeight: 800, letterSpacing: 1 }}
                inputMode="tel" placeholder="0912 345 6789" value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && requestCode()}
              />
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={requestCode}>
              {busy ? '…' : t('sendCode')} <Icon name="plane" size={18} />
            </button>
            <p style={{ textAlign: 'center', color: 'var(--text2)', fontSize: 12, marginTop: 12 }}>
              {setup?.smsConfigured ? t('smsNote') : t('devModeNote')}
            </p>
          </>
        )}

        {step === 'code' && (
          <>
            <button className="icon-btn" onClick={() => { setStep('phone'); setErr(''); }} aria-label={t('back')}><Icon name="back" size={20} /></button>
            <h2 style={{ fontSize: 18, margin: '8px 0 4px' }}>{t('enterCode')}</h2>
            <p style={{ color: 'var(--text2)', fontSize: 13.5, margin: '0 0 16px' }}>
              {t('codeSentTo')} <b dir="ltr">{phone}</b>
            </p>
            {devCode && (
              <div className="dev-code-box">
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)' }}>{t('devModeNote')}</div>
                <div className="code" dir="ltr">{devCode}</div>
              </div>
            )}
            <div className="field">
              <input
                ref={codeRef} className="input code-input" dir="ltr" inputMode="numeric" maxLength={5}
                placeholder="• • • • •" value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && code.length === 5 && verifyCode(false)}
              />
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || code.length < 5} onClick={() => verifyCode(false)}>
              {busy ? '…' : t('verify')}
            </button>
            <div style={{ textAlign: 'center', marginTop: 12, fontSize: 13.5 }}>
              {countdown > 0
                ? <span style={{ color: 'var(--text2)' }}>{t('resendIn')} {countdown} {lang === 'fa' ? 'ثانیه' : 's'}</span>
                : <button style={{ color: 'var(--accent)', fontWeight: 800 }} onClick={requestCode}>{t('resend')}</button>}
            </div>
          </>
        )}

        {step === 'profile' && (
          <>
            <button className="icon-btn" onClick={() => { setStep('code'); setErr(''); }} aria-label={t('back')}><Icon name="back" size={20} /></button>
            <h2 style={{ fontSize: 18, margin: '8px 0 16px' }}>🎉 {lang === 'fa' ? 'حساب جدید' : 'New account'}</h2>
            <div className="field">
              <label>{t('yourName')} *</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={lang === 'fa' ? 'مثلاً سارا محمدی' : 'e.g. Sara'} />
            </div>
            <div className="field">
              <label>{t('chooseUsername')}</label>
              <input className="input" dir="ltr" style={{ textAlign: 'left' }} value={username}
                onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                placeholder="username" />
              <span style={{ fontSize: 12, color: 'var(--text2)' }} dir="ltr">@onegram/{username || '…'}</span>
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !name.trim()} onClick={() => verifyCode(true)}>
              {t('continueBtn')}
            </button>
          </>
        )}

        {step === 'password' && (
          <>
            <div style={{ textAlign: 'center', marginBottom: 8 }}><Icon name="lock" size={40} /></div>
            <h2 style={{ fontSize: 18, margin: '0 0 4px', textAlign: 'center' }}>{t('enter2fa')}</h2>
            <p style={{ color: 'var(--text2)', fontSize: 13.5, margin: '0 0 16px', textAlign: 'center' }}>{t('enter2faSub')}</p>
            <div className="field">
              <input className="input" type="password" dir="ltr" style={{ textAlign: 'center' }} value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && password && verifyPassword()} placeholder="••••••" />
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !password} onClick={verifyPassword}>
              {t('verify')}
            </button>
          </>
        )}

        {step === 'phone' && setup?.devCodes && demoUsers.length > 0 && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '20px 0 8px' }}>
              <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
              <span style={{ fontSize: 12.5, color: 'var(--text2)', fontWeight: 700 }}>{t('demoLogin')}</span>
              <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            </div>
            <div style={{ maxHeight: 240, overflowY: 'auto' }}>
              {demoUsers.map((u) => (
                <button key={u.id} className="demo-btn" onClick={() => quickDemo(u)}>
                  <Avatar user={u} size={40} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 800, fontSize: 14 }}>{u.name} {u.isAdmin && <span className="chip blue" style={{ fontSize: 10 }}>مدیر</span>}</span>
                    <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }} dir="ltr">@{u.username || '—'} · {u.phone}</span>
                  </span>
                  <Icon name="forward" size={18} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div style={{ position: 'absolute', bottom: 14, insetInline: 0, textAlign: 'center', color: 'rgba(255,255,255,.75)', fontSize: 12.5, fontWeight: 600 }}>
        OneGram v1.0 · 253 {lang === 'fa' ? 'قابلیت اختصاصی' : 'proprietary features'}
      </div>
    </div>
  );
}
