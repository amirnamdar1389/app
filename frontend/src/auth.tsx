import React, { useEffect, useState } from 'react';
import { api, ApiError } from './api';
import { Logo, Icon, icons } from './ui';

const useErr = () => {
  const [err, setErr] = useState('');
  const wrap = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setErr('');
    try { return await fn(); } catch (e: any) { setErr(e instanceof ApiError ? e.message : 'خطایی رخ داد؛ دوباره تلاش کنید'); return null; }
  };
  return { err, setErr, wrap };
};

function Row({ k, v, ok }: any) {
  return <div className="flex items-center justify-between bg-white/5 rounded-xl px-3 py-2.5"><span className="opacity-70">{k}</span><span className={ok ? 'text-emerald-300 font-bold' : 'text-red-300 font-bold'}>{ok ? '✓ ' : '✗ '}{v}</span></div>;
}
export function Installer({ onDone }: { onDone: (token: string, user: any) => void }) {
  const [step, setStep] = useState(0);
  const [checks, setChecks] = useState<any>(null);
  const [site, setSite] = useState({ app_name: 'زیرا همه', domain: '', support_email: '' });
  const [owner, setOwner] = useState({ name: '', phone: '', username: '', password: '', email: '' });
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const [smsCfg, setSmsCfg] = useState({ sms_provider: 'console', sms_api_key: '', sms_line: '', sms_template_id: '' });
  const [busy, setBusy] = useState(false);
  const { err, setErr, wrap } = useErr();

  useEffect(() => { api('GET', '/install/status').then(setChecks).catch(() => {}); }, []);

  const next = async () => {
    setBusy(true);
    if (step === 1) {
      await wrap(() => api('POST', '/install/config', site));
    }
    if (step === 3) {
      await wrap(() => api('POST', '/install/config', smsCfg.sms_provider !== 'console' ? smsCfg : {}));
    }
    setBusy(false); setStep(step + 1);
  };
  const requestOtp = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/install/request-otp', { phone: owner.phone }));
    setBusy(false);
    if (r?.dev_code) setDevCode(r.dev_code);
  };
  const createOwner = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/install/create-owner', { ...owner, code }));
    setBusy(false);
    if (r?.token) onDone(r.token, r.user);
  };

  const steps = ['بررسی سرور', 'اطلاعات سایت', 'ساخت مالک اصلی', 'تنظیم پیامک', 'تکمیل نصب'];
  return (
    <div className="min-h-full overflow-y-auto scroll-thin" style={{ background: 'radial-gradient(900px 500px at 80% -10%, rgba(16,185,129,.35), transparent), radial-gradient(700px 500px at 10% 110%, rgba(13,148,136,.25), transparent), #071a13' }}>
      <div className="max-w-2xl mx-auto px-4 py-10 anim-fade-up">
        <div className="flex items-center gap-3 mb-2"><Logo size={52} /><div><h1 className="text-2xl font-extrabold">نصب زیرا همه</h1><p className="text-sm opacity-70">نصب‌کننده یک‌کلیکه ZIRAHAME</p></div></div>
        <div className="flex gap-1.5 my-6">{steps.map((s, i) => <div key={s} className="flex-1"><div className={`h-1.5 rounded-full ${i <= step ? 'bg-emerald-400' : 'bg-white/15'}`} /><p className="text-[11px] mt-1.5 opacity-70">{s}</p></div>)}</div>

        <div className="glass card p-6" style={{ background: 'rgba(8,32,22,.9)' }}>
          {err && <div className="mb-4 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 px-4 py-2.5 text-sm">{err}</div>}

          {step === 0 && (
            <div>
              <h2 className="font-extrabold text-lg mb-4">مرحله ۱ — بررسی سرور</h2>
              {checks ? (
                <div className="space-y-2 text-sm">
                  <Row k="نسخه Node.js" v={checks.checks.node} ok={!!checks.checks.node} />
                  <Row k="مصرف حافظه (MB)" v={String(checks.checks.memory_mb)} ok />
                  <Row k="دسترسی نوشتن در uploads" v={checks.checks.uploads_writable ? 'مجاز' : 'نامجاز'} ok={checks.checks.uploads_writable} />
                  <Row k="دیتابیس" v={checks.checks.database} ok />
                  <Row k="وضعیت نصب" v={checks.installed ? 'نصب شده' : 'نصب نشده'} ok={!checks.installed} />
                </div>
              ) : <p className="text-sm opacity-70">در حال بررسی…</p>}
              <button className="btn-primary w-full mt-6" disabled={checks?.installed} onClick={() => setStep(1)}>ادامه</button>
              {checks?.installed && <p className="text-sm text-amber-300 mt-3">این نمونه قبلاً نصب شده است؛ قفل نصب فعال است.</p>}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <h2 className="font-extrabold text-lg">مرحله ۲ — اطلاعات سایت</h2>
              <label className="block text-sm">نام سایت<input className="field mt-1" value={site.app_name} onChange={(e) => setSite({ ...site, app_name: e.target.value })} /></label>
              <label className="block text-sm">دامنه (مثل app.zirra.ir)<input className="field mt-1" dir="ltr" placeholder="app.zirra.ir" value={site.domain} onChange={(e) => setSite({ ...site, domain: e.target.value })} /></label>
              <label className="block text-sm">ایمیل پشتیبانی<input className="field mt-1" dir="ltr" value={site.support_email} onChange={(e) => setSite({ ...site, support_email: e.target.value })} /></label>
              <button className="btn-primary w-full" disabled={busy} onClick={next}>ادامه</button>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h2 className="font-extrabold text-lg">مرحله ۳ — ساخت مالک اصلی</h2>
              <p className="text-xs opacity-65 leading-6">شماره موبایل مدیر با پیامک (SMS.ir یا حالت کنسول در توسعه) تأیید می‌شود.</p>
              <input className="field" placeholder="نام مدیر" value={owner.name} onChange={(e) => setOwner({ ...owner, name: e.target.value })} />
              <div className="flex gap-2">
                <input className="field" dir="ltr" placeholder="۰۹۱۲…" value={owner.phone} onChange={(e) => setOwner({ ...owner, phone: e.target.value })} />
                <button className="btn-ghost flex-none" disabled={busy || !owner.phone} onClick={requestOtp}>دریافت کد</button>
              </div>
              {devCode && <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2 text-sm">کد توسعه (کنسول پیامک): <b dir="ltr">{devCode}</b></div>}
              <input className="field" dir="ltr" placeholder="کد تأیید ۶ رقمی" value={code} onChange={(e) => setCode(e.target.value)} />
              <input className="field" dir="ltr" placeholder="نام کاربری (انگلیسی)" value={owner.username} onChange={(e) => setOwner({ ...owner, username: e.target.value })} />
              <input className="field" placeholder="رمز عبور (حداقل ۸ کاراکتر)" type="password" value={owner.password} onChange={(e) => setOwner({ ...owner, password: e.target.value })} />
              <input className="field" dir="ltr" placeholder="ایمیل (اختیاری)" value={owner.email} onChange={(e) => setOwner({ ...owner, email: e.target.value })} />
              <div className="flex gap-2">
                <button className="btn-ghost flex-1" onClick={() => setStep(1)}>بازگشت</button>
                <button className="btn-primary flex-1" disabled={busy || !code} onClick={createOwner}>ساخت مالک و ورود</button>
              </div>
              <p className="text-[11px] opacity-55">پس از ساخت مالک، نصب‌کننده قفل می‌شود و نصب مجدد ممکن نیست.</p>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <h2 className="font-extrabold text-lg">مرحله ۴ — تنظیم SMS.ir</h2>
              <p className="text-xs opacity-65 leading-6">مقادیر به‌صورت رمزنگاری‌شده ذخیره می‌شوند و بعداً از پنل مدیریت قابل تغییرند. اگر فعلاً ندارید، «حالت کنسول (توسعه)» را انتخاب کنید.</p>
              <select className="field" value={smsCfg.sms_provider} onChange={(e) => setSmsCfg({ ...smsCfg, sms_provider: e.target.value })}>
                <option value="console">کنسول — توسعه</option>
                <option value="smsir">SMS.ir</option>
              </select>
              {smsCfg.sms_provider !== 'console' && <>
                <input className="field" dir="ltr" placeholder="API Key" value={smsCfg.sms_api_key} onChange={(e) => setSmsCfg({ ...smsCfg, sms_api_key: e.target.value })} />
                <input className="field" dir="ltr" placeholder="شماره خط (اختیاری)" value={smsCfg.sms_line} onChange={(e) => setSmsCfg({ ...smsCfg, sms_line: e.target.value })} />
                <input className="field" dir="ltr" placeholder="شناسه قالب OTP" value={smsCfg.sms_template_id} onChange={(e) => setSmsCfg({ ...smsCfg, sms_template_id: e.target.value })} />
              </>}
              <button className="btn-primary w-full" disabled={busy} onClick={next}>ادامه</button>
            </div>
          )}

          {step >= 4 && (
            <div className="text-center py-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center mb-3"><Icon d={icons.check} size={30} /></div>
              <h2 className="font-extrabold text-lg">نصب با موفقیت انجام شد 🎉</h2>
              <p className="text-sm opacity-70 mt-2">به پنل مدیریت بروید و سرویس‌های اختیاری (پرداخت، AI، SMTP) را پیکربندی کنید.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AuthScreen({ onDone }: { onDone: (token: string, user: any) => void }) {
  const [tab, setTab] = useState<'otp' | 'password' | 'register' | 'reset'>('otp');
  const [phone, setPhone] = useState(''); const [email, setEmail] = useState('');
  const [code, setCode] = useState(''); const [devCode, setDevCode] = useState('');
  const [sent, setSent] = useState(false);
  const [challenge, setChallenge] = useState(''); const [totp, setTotp] = useState('');
  const [loginId, setLoginId] = useState(''); const [password, setPassword] = useState('');
  const [reg, setReg] = useState({ name: '', username: '', password: '', otp: '', dev: '' });
  const [newPass, setNewPass] = useState('');
  const [busy, setBusy] = useState(false);
  const { err, setErr, wrap } = useErr();

  const handleAuthResult = (r: any) => {
    if (!r) return;
    if (r.twofa_required) { setChallenge(r.challenge_token); return; }
    if (r.token) onDone(r.token, r.user);
  };
  const reqOtp = async (target: 'phone' | 'email') => {
    setBusy(true);
    const path = target === 'phone' ? '/auth/request-otp' : '/auth/request-email-otp';
    const body = target === 'phone' ? { phone } : { email };
    const r: any = await wrap(() => api('POST', path, body));
    setBusy(false);
    if (r) { setSent(true); if (r.dev_code) setDevCode(r.dev_code); }
  };
  const verifyOtp = async () => {
    setBusy(true);
    const body: any = email && tab === 'otp' && !phone ? { email, code } : { phone, code };
    const r: any = await wrap(() => api('POST', '/auth/verify-otp', body));
    setBusy(false); handleAuthResult(r);
  };
  const doPasswordLogin = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/auth/login', { phone: loginId, email: loginId, password }));
    setBusy(false); handleAuthResult(r);
  };
  const doTwofa = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/auth/twofa/verify', { challenge_token: challenge, code: totp }));
    setBusy(false); handleAuthResult(r);
  };
  const doRegister = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/auth/register', {
      phone, otp_code: reg.otp, display_name: reg.name, username: reg.username, password: reg.password || undefined,
    }));
    setBusy(false); handleAuthResult(r);
  };
  const doReset = async () => {
    setBusy(true);
    const r: any = await wrap(() => api('POST', '/auth/reset-password', { phone, code, new_password: newPass }));
    setBusy(false);
    if (r?.ok) { setTab('password'); setErr(''); }
  };

  return (
    <div className="min-h-full overflow-y-auto scroll-thin flex items-center justify-center p-4" style={{ background: 'radial-gradient(900px 500px at 80% -10%, rgba(16,185,129,.35), transparent), radial-gradient(700px 500px at 10% 110%, rgba(13,148,136,.25), transparent), #071a13' }}>
      <div className="w-full max-w-md anim-fade-up">
        <div className="text-center mb-6">
          <Logo size={72} />
          <h1 className="text-3xl font-extrabold mt-3">زیرا همه</h1>
          <p className="opacity-70 text-sm mt-1">ارتباطی فراتر از پیام‌رسانی</p>
          <p dir="ltr" className="text-[11px] tracking-[.3em] opacity-40 mt-1 font-bold">Z I R A H A M E</p>
        </div>
        <div className="glass card p-6" style={{ background: 'rgba(8,32,22,.92)' }}>
          <div className="flex gap-1.5 mb-5 flex-wrap">
            {([['otp', 'ورود با پیامک'], ['password', 'رمز عبور'], ['register', 'ثبت‌نام'], ['reset', 'بازیابی رمز']] as const).map(([k, label]) => (
              <button key={k} onClick={() => { setTab(k); setErr(''); setChallenge(''); }} className={`chip ${tab === k ? 'active' : ''}`}>{label}</button>
            ))}
          </div>
          {err && <div className="mb-4 rounded-xl bg-red-500/15 border border-red-400/40 text-red-200 px-4 py-2.5 text-sm">{err}</div>}

          {challenge ? (
            <div className="space-y-3">
              <h2 className="font-extrabold">احراز دومرحله‌ای</h2>
              <p className="text-xs opacity-65">کد ۶ رقمی برنامه احراز هویت را وارد کنید.</p>
              <input className="field text-center tracking-[.4em]" dir="ltr" placeholder="123456" value={totp} onChange={(e) => setTotp(e.target.value)} />
              <button className="btn-primary w-full" disabled={busy || totp.length < 6} onClick={doTwofa}>تأیید و ورود</button>
            </div>
          ) : tab === 'otp' ? (
            <div className="space-y-3">
              {!sent ? <>
                <label className="block text-sm">شماره موبایل<input className="field mt-1" dir="ltr" placeholder="09xxxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
                <label className="block text-sm">یا ایمیل (اختیاری)<input className="field mt-1" dir="ltr" placeholder="you@mail.ir" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
                <button className="btn-primary w-full" disabled={busy || (!phone && !email)} onClick={() => reqOtp(phone ? 'phone' : 'email')}>ارسال کد تأیید</button>
              </> : <>
                <p className="text-sm opacity-75">کد ۶ رقمی ارسال شد{email && !phone ? ` به ${email}` : ` به ${phone}`}.</p>
                {devCode && <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2 text-sm">حالت توسعه — کد کنسولی: <b dir="ltr">{devCode}</b></div>}
                <input className="field text-center tracking-[.4em]" dir="ltr" placeholder="کد تأیید" value={code} onChange={(e) => setCode(e.target.value)} />
                <button className="btn-primary w-full" disabled={busy || code.length < 6} onClick={verifyOtp}>ورود / ثبت‌نام</button>
                <button className="btn-ghost w-full" onClick={() => setSent(false)}>تغییر شماره</button>
              </>}
              <p className="text-[11px] opacity-55 leading-5">با ورود، اگر حساب ندارید به‌صورت خودکار ثبت‌نام می‌شوید و بعداً نام و نام کاربری را تکمیل می‌کنید.</p>
            </div>
          ) : tab === 'password' ? (
            <div className="space-y-3">
              <label className="block text-sm">شماره موبایل / ایمیل / نام کاربری<input className="field mt-1" dir="ltr" value={loginId} onChange={(e) => setLoginId(e.target.value)} /></label>
              <label className="block text-sm">رمز عبور<input className="field mt-1" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && doPasswordLogin()} /></label>
              <button className="btn-primary w-full" disabled={busy || !loginId || !password} onClick={doPasswordLogin}>ورود</button>
            </div>
          ) : tab === 'register' ? (
            <div className="space-y-3">
              <input className="field" placeholder="نام و نام خانوادگی" value={reg.name} onChange={(e) => setReg({ ...reg, name: e.target.value })} />
              <input className="field" dir="ltr" placeholder="نام کاربری (انگلیسی)" value={reg.username} onChange={(e) => setReg({ ...reg, username: e.target.value })} />
              <div className="flex gap-2">
                <input className="field" dir="ltr" placeholder="شماره موبایل" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <button className="btn-ghost flex-none" disabled={busy || !phone} onClick={async () => { const r: any = await wrap(() => api('POST', '/auth/request-otp', { phone })); if (r?.dev_code) setReg({ ...reg, dev: r.dev_code }); }}>دریافت کد</button>
              </div>
              {reg.dev && <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2 text-sm">کد توسعه: <b dir="ltr">{reg.dev}</b></div>}
              <input className="field" dir="ltr" placeholder="کد تأیید" value={reg.otp} onChange={(e) => setReg({ ...reg, otp: e.target.value })} />
              <input className="field" placeholder="رمز عبور (اختیاری، حداقل ۸ کاراکتر)" type="password" value={reg.password} onChange={(e) => setReg({ ...reg, password: e.target.value })} />
              <button className="btn-primary w-full" disabled={busy || !reg.name || !reg.username || !reg.otp} onClick={doRegister}>ساخت حساب</button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input className="field" dir="ltr" placeholder="شماره موبایل" value={phone} onChange={(e) => setPhone(e.target.value)} />
                <button className="btn-ghost flex-none" disabled={busy || !phone} onClick={async () => { const r: any = await wrap(() => api('POST', '/auth/request-otp', { phone })); if (r?.dev_code) setDevCode(r.dev_code); }}>دریافت کد</button>
              </div>
              {devCode && <div className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-4 py-2 text-sm">کد توسعه: <b dir="ltr">{devCode}</b></div>}
              <input className="field" dir="ltr" placeholder="کد تأیید" value={code} onChange={(e) => setCode(e.target.value)} />
              <input className="field" placeholder="رمز عبور جدید" type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
              <button className="btn-primary w-full" disabled={busy || code.length < 6 || newPass.length < 8} onClick={doReset}>تغییر رمز عبور</button>
            </div>
          )}
        </div>
        <p className="text-center text-[11px] opacity-40 mt-4">ZIRAHAME v1.0 — app.zirra.ir</p>
      </div>
    </div>
  );
}
