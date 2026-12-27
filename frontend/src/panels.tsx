import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api, faNum, fmtSize, fmtDate, fmtTime } from './api';
import { Avatar, Icon, icons, Logo, Modal, Spinner } from './ui';

type Notify = (msg: string, kind?: 'ok' | 'err') => void;

/* ================= ADMIN ================= */
export function AdminPanel({ notify }: { notify: Notify }) {
  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [chats, setChats] = useState<any[]>([]);
  const [chatType, setChatType] = useState('group');
  const [reports, setReports] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [bots, setBots] = useState<any[]>([]);
  const [features, setFeatures] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>({});
  const [secrets, setSecrets] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [credit, setCredit] = useState<any>(null);
  const [disc, setDisc] = useState({ code: '', percent: 10, max_uses: 0 });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, u, r, t, a, b, f, set] = await Promise.all([
        api('GET', '/admin/stats'), api('GET', '/admin/users?q=' + encodeURIComponent(q)),
        api('GET', '/admin/reports'), api('GET', '/admin/transactions'),
        api('GET', '/admin/audit'), api('GET', '/admin/bots'),
        api('GET', '/admin/features'), api('GET', '/admin/settings'),
      ]);
      setStats(s); setUsers(u.users); setReports(r.reports); setTxs(t.transactions);
      setAudit(a.audit); setBots(b.bots); setFeatures(f.features); setSettings(set.settings);
    } catch (e: any) { notify(e.message, 'err'); }
    setLoading(false);
  }, [q]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('GET', `/admin/chats?type=${chatType}`).then((r: any) => setChats(r.chats)).catch(() => {}); }, [chatType]);

  const patchUser = async (id: string, body: any) => {
    try { await api('PATCH', `/admin/users/${id}`, body); notify('به‌روزرسانی شد'); load(); } catch (e: any) { notify(e.message, 'err'); }
  };
  const saveSettings = async () => {
    try { await api('PUT', '/admin/settings', { ...settings, ...Object.fromEntries(Object.entries(secrets).filter(([, v]) => v)) }); notify('تنظیمات ذخیره شد 🔒'); load(); }
    catch (e: any) { notify(e.message, 'err'); }
  };
  const toggleFeature = async (key: string, enabled: boolean) => {
    try { await api('PUT', '/admin/features', { key, enabled }); setFeatures(features.map(f => f.key === key ? { ...f, enabled } : f)); notify(enabled ? 'قابلیت فعال شد' : 'قابلیت غیرفعال شد'); }
    catch (e: any) { notify(e.message, 'err'); }
  };
  const downloadBackup = async () => {
    try {
      const token = localStorage.getItem('zira_token');
      const res = await fetch('/api/admin/backup', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
      const blob = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'zirahame-backup.json'; a.click();
      notify('بکاپ دانلود شد');
    } catch { notify('خطا در بکاپ', 'err'); }
  };

  if (loading && !stats) return <Spinner label="در حال بارگذاری پنل مدیریت…" />;
  const maxDay = Math.max(1, ...(stats?.messages_by_day || []).map((d: any) => d.c));

  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up">
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.shield} /></div>
        <div><h2 className="text-xl font-extrabold">پنل مدیریت مرکزی</h2><p className="text-xs opacity-60">ZIRAHAME Admin — فقط مالک/مدیر</p></div>
        <button className="btn-ghost mr-auto text-sm" onClick={downloadBackup}><span className="inline-flex items-center gap-1.5"><Icon d={icons.download} size={16} /> بکاپ داده‌ها</span></button>
      </div>
      <div className="flex gap-1.5 flex-wrap mb-5">
        {[['overview', 'داشبورد'], ['users', 'کاربران'], ['chats', 'گروه‌ها و کانال‌ها'], ['reports', `گزارش‌ها (${faNum(reports.filter(r => r.status === 'open').length)})`], ['finance', 'مالی'], ['bots', 'ربات‌ها'], ['features', 'قابلیت‌ها'], ['settings', 'تنظیمات سرویس‌ها'], ['audit', 'رخدادها']].map(([k, l]) => (
          <button key={k} className={`chip ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'overview' && stats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              ['کاربران کل', stats.users_total, icons.users], ['کاربران امروز', stats.users_today, icons.user],
              ['آنلاین الآن', stats.users_online, icons.check], ['پیام‌ها', stats.messages_total, icons.chat],
              ['گروه‌ها', stats.groups_total, icons.users], ['کانال‌ها', stats.channels_total, icons.megaphone],
              ['ربات‌ها', stats.bots_total, icons.bot], ['تماس‌ها', stats.calls_total, icons.phone],
              ['درآمد (تومان)', faNum(stats.revenue_toman), icons.wallet], ['تراکنش‌ها', stats.transactions_total, icons.chart],
              ['استوری‌ها', stats.stories_total, icons.camera], ['فضای مصرفی', fmtSize(stats.storage_bytes), icons.cloud],
            ].map(([label, val, ic]: any) => (
              <div key={label} className="glass card p-4">
                <div className="flex items-center gap-2 text-emerald-400 mb-1"><Icon d={ic} size={17} /><span className="text-xs opacity-75">{label}</span></div>
                <div className="text-xl font-extrabold">{typeof val === 'number' ? faNum(val) : val}</div>
              </div>
            ))}
          </div>
          <div className="glass card p-5">
            <h3 className="font-bold mb-3">پیام‌های ۱۴ روز اخیر</h3>
            <div className="flex items-end gap-1.5 h-36" dir="ltr">
              {(stats.messages_by_day || []).map((d: any) => (
                <div key={d.d} className="flex-1 flex flex-col items-center gap-1 group relative">
                  <div className="w-full rounded-t-lg bg-gradient-to-t from-emerald-800 to-emerald-400 transition-all hover:brightness-125" style={{ height: `${Math.max(4, (d.c / maxDay) * 120)}px` }} title={`${d.d}: ${d.c}`} />
                  <span className="text-[9px] opacity-50 rotate-0">{d.d.slice(5)}</span>
                </div>
              ))}
              {!(stats.messages_by_day || []).length && <p className="text-sm opacity-60">هنوز پیامی ثبت نشده است.</p>}
            </div>
          </div>
          <div className="glass card p-4 flex flex-wrap gap-4 text-sm">
            <span>وضعیت سرویس‌ها:</span>
            <span className="text-emerald-400">● دیتابیس</span><span className="text-emerald-400">● WebSocket</span><span className="text-emerald-400">● آپلود</span>
            <span className="opacity-60">({fmtSize(stats.storage_bytes)} مصرف ذخیره‌سازی)</span>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div>
          <div className="flex gap-2 mb-3">
            <input className="field" placeholder="جستجو: نام، نام کاربری، موبایل، ایمیل…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="btn-primary flex-none" onClick={load}>جستجو</button>
          </div>
          <div className="space-y-2">
            {users.map(u => (
              <div key={u.id} className="glass card p-3 flex items-center gap-3 flex-wrap">
                <Avatar user={u} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-sm truncate">{u.display_name} {u.is_verified && <span className="text-emerald-400" title="تأییدشده">✓</span>}</p>
                  <p className="text-[11px] opacity-60 truncate" dir="ltr">@{u.username} · {u.phone || u.email || ''} · {u.role} · {fmtSize(u.storage_bytes)} · کیف‌پول {faNum(u.balance)} ت</p>
                </div>
                <div className="flex gap-1.5 flex-wrap">
                  <button className="chip" onClick={() => patchUser(u.id, { is_verified: !u.is_verified })}>{u.is_verified ? 'حذف ✓' : 'تأیید هویت'}</button>
                  {u.role !== 'owner' && <button className="chip" onClick={() => patchUser(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}>{u.role === 'admin' ? 'حذف مدیر' : 'مدیر کردن'}</button>}
                  <button className="chip" onClick={() => setCredit(u)}>شارژ کیف‌پول</button>
                  {u.role !== 'owner' && <button className={`chip ${u.status === 'banned' ? '' : 'text-red-300'}`} onClick={() => patchUser(u.id, { status: u.status === 'banned' ? 'active' : 'banned' })}>{u.status === 'banned' ? 'رفع مسدودی' : 'مسدود'}</button>}
                </div>
              </div>
            ))}
            {!users.length && <p className="text-sm opacity-60 py-6 text-center">کاربری یافت نشد.</p>}
          </div>
        </div>
      )}

      {tab === 'chats' && (
        <div>
          <div className="flex gap-1.5 mb-3">
            <button className={`chip ${chatType === 'group' ? 'active' : ''}`} onClick={() => setChatType('group')}>گروه‌ها</button>
            <button className={`chip ${chatType === 'channel' ? 'active' : ''}`} onClick={() => setChatType('channel')}>کانال‌ها</button>
          </div>
          <div className="space-y-2">
            {chats.map(c => (
              <div key={c.id} className="glass card p-3 flex items-center gap-3">
                <Avatar chat={c} size={40} />
                <div className="flex-1 min-w-0"><p className="font-bold text-sm truncate">{c.title}</p><p className="text-[11px] opacity-60">{faNum(c.members)} عضو · {faNum(c.messages)} پیام {c.username && `· @${c.username}`}</p></div>
                <span className="text-[11px] opacity-50">{fmtDate(c.created_at)}</span>
              </div>
            ))}
            {!chats.length && <p className="text-sm opacity-60 py-6 text-center">موردی نیست.</p>}
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-2">
          {reports.map(r => (
            <div key={r.id} className="glass card p-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-0"><p className="text-sm font-bold">{r.target_type}: <span dir="ltr">{String(r.target_id).slice(0, 24)}</span></p><p className="text-xs opacity-65">{r.reason || 'بدون توضیح'} · {fmtDate(r.created_at)}</p></div>
              {r.status === 'open'
                ? <button className="chip" onClick={async () => { await api('POST', `/admin/reports/${r.id}/resolve`, {}); notify('رسیدگی شد'); load(); }}>رسیدگی ✓</button>
                : <span className="text-xs text-emerald-400">رسیدگی‌شده</span>}
            </div>
          ))}
          {!reports.length && <p className="text-sm opacity-60 py-6 text-center">گزارش بازی وجود ندارد 🎉</p>}
        </div>
      )}

      {tab === 'finance' && (
        <div className="space-y-4">
          <div className="glass card p-4">
            <h3 className="font-bold mb-2">ساخت کد تخفیف</h3>
            <div className="flex gap-2 flex-wrap">
              <input className="field flex-1 min-w-32" dir="ltr" placeholder="CODE" value={disc.code} onChange={(e) => setDisc({ ...disc, code: e.target.value })} />
              <input className="field w-24" type="number" placeholder="درصد" value={disc.percent} onChange={(e) => setDisc({ ...disc, percent: Number(e.target.value) })} />
              <input className="field w-28" type="number" placeholder="سقف استفاده" value={disc.max_uses} onChange={(e) => setDisc({ ...disc, max_uses: Number(e.target.value) })} />
              <button className="btn-primary" onClick={async () => { try { await api('POST', '/admin/discount-codes', disc); notify('کد تخفیف ساخته شد'); } catch (e: any) { notify(e.message, 'err'); } }}>ساخت</button>
            </div>
          </div>
          <div className="space-y-2">
            {txs.map(t => (
              <div key={t.id} className="glass card p-3 flex items-center gap-3 text-sm flex-wrap">
                <span className={t.type === 'credit' ? 'text-emerald-400' : 'text-amber-300'}>{t.type === 'credit' ? '▼' : '▲'} {t.type}</span>
                <span className="font-bold">{faNum(t.amount)} تومان</span>
                <span className="opacity-65 flex-1 truncate">{t.description}</span>
                <span className="text-[11px] opacity-55">{t.status} · {fmtDate(t.created_at)}</span>
              </div>
            ))}
            {!txs.length && <p className="text-sm opacity-60 py-6 text-center">تراکنشی نیست.</p>}
          </div>
        </div>
      )}

      {tab === 'bots' && (
        <div className="space-y-2">
          {bots.map(b => (
            <div key={b.id} className="glass card p-3 flex items-center gap-3 flex-wrap">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.bot} /></div>
              <div className="flex-1"><p className="font-bold text-sm">{b.name}</p><p className="text-[11px] opacity-60" dir="ltr">@{b.username} · {b.is_active ? 'active' : 'inactive'} · {b.webhook_url || 'no webhook'}</p></div>
            </div>
          ))}
          {!bots.length && <p className="text-sm opacity-60 py-6 text-center">رباتی ثبت نشده.</p>}
        </div>
      )}

      {tab === 'features' && (
        <div>
          <p className="text-xs opacity-60 mb-3 leading-6">Feature Registry مرکزی — هر قابلیت با کلید مستقل، دسته‌بندی و نسخه عرضه ثبت شده و بدون استقرار مجدد قابل فعال/غیرفعال‌سازی است. ({faNum(features.length)} قابلیت ثبت‌شده)</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {features.map(f => (
              <div key={f.key} className="glass card px-3 py-2.5 flex items-center gap-2">
                <div className="flex-1 min-w-0"><p className="text-sm font-bold truncate">{f.title}</p><p className="text-[10px] opacity-55" dir="ltr">{f.key} · {f.module} · v{f.since}</p></div>
                <button onClick={() => toggleFeature(f.key, !f.enabled)} className={`w-11 h-6 rounded-full relative transition flex-none ${f.enabled ? 'bg-emerald-500' : 'bg-white/20'}`} aria-label="تغییر وضعیت">
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${f.enabled ? 'left-0.5' : 'right-0.5'}`} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'settings' && (
        <div className="grid md:grid-cols-2 gap-4">
          <SettingGroup title="عمومی">
            <F label="نام برنامه" v={settings.app_name} onChange={(v: any) => setSettings({ ...settings, app_name: v })} />
            <F label="آدرس سایت" v={settings.app_url} dir="ltr" onChange={(v: any) => setSettings({ ...settings, app_url: v })} />
            <F label="ایمیل پشتیبانی" v={settings.support_email} dir="ltr" onChange={(v: any) => setSettings({ ...settings, support_email: v })} />
            <F label="فضای پیش‌فرض (MB، ۰=پلن)" v={settings.default_storage_quota_mb} dir="ltr" onChange={(v: any) => setSettings({ ...settings, default_storage_quota_mb: v })} />
            <label className="flex items-center gap-2 text-sm mt-1"><input type="checkbox" checked={settings.registration_open !== '0'} onChange={(e) => setSettings({ ...settings, registration_open: e.target.checked ? '1' : '0' })} /> ثبت‌نام باز باشد</label>
          </SettingGroup>
          <SettingGroup title="SMS.ir">
            <div><span className="text-xs opacity-70">ارائه‌دهنده</span>
              <select className="field mt-1" value={settings.sms_provider || 'console'} onChange={(e) => setSettings({ ...settings, sms_provider: e.target.value })}>
                <option value="console">کنسول (توسعه)</option><option value="smsir">SMS.ir</option>
              </select></div>
            <F label={settings.sms_api_key?.configured ? 'API Key (تنظیم شده — برای تغییر وارد کنید)' : 'API Key'} v={secrets.sms_api_key || ''} dir="ltr" type="password" onChange={(v: any) => setSecrets({ ...secrets, sms_api_key: v })} />
            <F label="شماره خط" v={settings.sms_line} dir="ltr" onChange={(v: any) => setSettings({ ...settings, sms_line: v })} />
            <F label="شناسه قالب OTP" v={settings.sms_template_id} dir="ltr" onChange={(v: any) => setSettings({ ...settings, sms_template_id: v })} />
          </SettingGroup>
          <SettingGroup title="هوش مصنوعی (OpenAI-compatible)">
            <F label="Base URL" v={settings.ai_base_url} dir="ltr" onChange={(v: any) => setSettings({ ...settings, ai_base_url: v })} />
            <F label="مدل" v={settings.ai_model} dir="ltr" placeholder="gpt-4o-mini" onChange={(v: any) => setSettings({ ...settings, ai_model: v })} />
            <F label={settings.ai_api_key?.configured ? 'API Key (تنظیم شده — برای تغییر وارد کنید)' : 'API Key'} v={secrets.ai_api_key || ''} dir="ltr" type="password" onChange={(v: any) => setSecrets({ ...secrets, ai_api_key: v })} />
            <p className="text-[11px] opacity-55">بدون کلید، قابلیت‌های AI با پیام «پیکربندی نشده» پاسخ می‌دهند (ادعای جعلی نمایش داده نمی‌شود).</p>
          </SettingGroup>
          <SettingGroup title="درگاه پرداخت">
            <div><span className="text-xs opacity-70">ارائه‌دهنده فعال</span>
              <select className="field mt-1" value={settings.payment_provider || ''} onChange={(e) => setSettings({ ...settings, payment_provider: e.target.value })}>
                <option value="">هیچ‌کدام</option><option value="zibal">زیبال</option><option value="zarinpal">زرین‌پال</option>
              </select></div>
            <F label="مرچنت زیبال" v={settings.zibal_merchant} dir="ltr" onChange={(v: any) => setSettings({ ...settings, zibal_merchant: v })} />
            <F label="مرچنت زرین‌پال" v={settings.zarinpal_merchant} dir="ltr" onChange={(v: any) => setSettings({ ...settings, zarinpal_merchant: v })} />
          </SettingGroup>
          <div className="md:col-span-2"><button className="btn-primary" onClick={saveSettings}>ذخیره تنظیمات</button></div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-1.5">
          {audit.map(a => (
            <div key={a.id} className="glass card px-3 py-2 flex items-center gap-3 text-xs flex-wrap">
              <span className="font-bold text-emerald-300" dir="ltr">{a.action}</span><span className="opacity-60">{a.entity}</span>
              <span className="opacity-50 mr-auto">{fmtDate(a.created_at)} {fmtTime(a.created_at)}</span>
            </div>
          ))}
          {!audit.length && <p className="text-sm opacity-60 py-6 text-center">رخدادی ثبت نشده.</p>}
        </div>
      )}

      {credit && <CreditModal user={credit} onClose={() => setCredit(null)} notify={notify} done={() => { setCredit(null); load(); }} />}
    </div>
  );
}

function SettingGroup({ title, children }: any) {
  return <div className="glass card p-4 space-y-2.5"><h3 className="font-extrabold mb-1">{title}</h3>{children}</div>;
}
function F({ label, v, onChange, dir, type = 'text', placeholder }: any) {
  return <label className="block"><span className="text-xs opacity-70">{label}</span><input className="field mt-1" dir={dir} type={type} placeholder={placeholder} value={v || ''} onChange={(e) => onChange(e.target.value)} /></label>;
}
function CreditModal({ user, onClose, notify, done }: any) {
  const [amount, setAmount] = useState('10000');
  return (
    <Modal title={`شارژ کیف‌پول ${user.display_name}`} onClose={onClose}>
      <input className="field" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="مبلغ (تومان)" />
      <button className="btn-primary w-full mt-3" onClick={async () => { try { await api('POST', '/admin/wallet/credit', { user_id: user.id, amount: Number(amount) }); notify('شارژ انجام شد'); done(); } catch (e: any) { notify(e.message, 'err'); } }}>شارژ</button>
    </Modal>
  );
}

/* ================= PROFILE ================= */
export function ProfilePanel({ me, notify, refreshMe, socketSend }: { me: any; notify: Notify; refreshMe: () => void; socketSend: (e: string, d: any) => void }) {
  const [form, setForm] = useState({ display_name: me.display_name || '', bio: me.bio || '', username: me.username || '', email: me.email || '' });
  const [qr, setQr] = useState('');
  const [sessions, setSessions] = useState<any[]>([]);
  const [privacy, setPrivacy] = useState<any>({ last_seen: 'everyone', profile_photo: 'everyone', phone: 'contacts' });
  const [presence, setPresence] = useState('online');
  const [hideSeen, setHideSeen] = useState(false);
  const [calls, setCalls] = useState<any[]>([]);
  const [tfa, setTfa] = useState<any>(null);
  const [tfaCode, setTfaCode] = useState('');
  const [tfaPass, setTfaPass] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [delPass, setDelPass] = useState('');

  const load = useCallback(async () => {
    try { setSessions((await api('GET', '/me/sessions')).sessions); } catch {}
    try { setCalls((await api('GET', '/calls/history')).calls); } catch {}
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const link = `${location.origin}/u/${me.username}`;
    QRCode.toDataURL(link, { width: 220, margin: 1 }).then(setQr).catch(() => {});
  }, [me.username]);

  const save = async () => {
    try { await api('PATCH', '/me', form); notify('پروفایل ذخیره شد ✓'); refreshMe(); }
    catch (e: any) { notify(e.message, 'err'); }
  };
  const uploadAvatar = async (file: File) => {
    const fd = new FormData(); fd.append('file', file);
    try { await api('POST', '/me/avatar', fd); notify('تصویر پروفایل به‌روز شد'); refreshMe(); } catch (e: any) { notify(e.message, 'err'); }
  };
  const downloadExport = async () => {
    try {
      const token = localStorage.getItem('zira_token');
      const res = await fetch('/api/me/export', { headers: { Authorization: `Bearer ${token}` } });
      const blob = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'zirahame-export.json'; a.click();
      notify('فایل خروجی دانلود شد');
    } catch { notify('خطا در خروجی گرفتن', 'err'); }
  };

  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up space-y-4 max-w-3xl mx-auto w-full">
      {/* digital card */}
      <div className="rounded-3xl p-6 text-white relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#0b5e3f,#0e7a52 45%,#14b8a6)' }}>
        <div className="flex items-center gap-4">
          <Avatar user={me} size={72} />
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-extrabold flex items-center gap-2">{me.display_name} {me.is_verified && <span className="bg-white text-emerald-700 text-[10px] px-2 py-0.5 rounded-full font-bold">✓ تأییدشده</span>}</h2>
            <p className="text-sm opacity-80" dir="ltr">@{me.username}</p>
            <p className="text-xs opacity-70 mt-1 line-clamp-2">{me.bio || 'بدون بیوگرافی'}</p>
          </div>
          {qr && <img src={qr} alt="QR پروفایل" className="w-20 h-20 rounded-xl bg-white p-1 flex-none" />}
        </div>
        <div className="flex gap-2 mt-4 flex-wrap">
          <button className="text-xs bg-white/20 hover:bg-white/30 rounded-full px-3 py-1.5 transition" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/u/${me.username}`); notify('لینک پروفایل کپی شد'); }}>کپی لینک پروفایل</button>
          <label className="text-xs bg-white/20 hover:bg-white/30 rounded-full px-3 py-1.5 transition cursor-pointer">تغییر عکس پروفایل<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && uploadAvatar(e.target.files[0])} /></label>
        </div>
      </div>

      <div className="glass card p-5 space-y-3">
        <h3 className="font-extrabold">ویرایش پروفایل</h3>
        <input className="field" placeholder="نام نمایشی" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
        <input className="field" dir="ltr" placeholder="نام کاربری" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <textarea className="field" rows={2} placeholder="بیوگرافی" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
        <input className="field" dir="ltr" placeholder="ایمیل" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <button className="btn-primary" onClick={save}>ذخیره تغییرات</button>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="glass card p-5 space-y-2.5">
          <h3 className="font-extrabold">حریم خصوصی و حضور</h3>
          <label className="block text-sm">آخرین بازدید
            <select className="field mt-1" value={privacy.last_seen} onChange={(e) => setPrivacy({ ...privacy, last_seen: e.target.value })}>
              <option value="everyone">همه</option><option value="contacts">مخاطبان</option><option value="nobody">هیچ‌کس</option>
            </select></label>
          <label className="block text-sm">عکس پروفایل
            <select className="field mt-1" value={privacy.profile_photo} onChange={(e) => setPrivacy({ ...privacy, profile_photo: e.target.value })}>
              <option value="everyone">همه</option><option value="contacts">مخاطبان</option><option value="nobody">هیچ‌کس</option>
            </select></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideSeen} onChange={(e) => setHideSeen(e.target.checked)} /> پنهان‌کردن آخرین بازدید</label>
          <label className="block text-sm">وضعیت حضور
            <select className="field mt-1" value={presence} onChange={(e) => setPresence(e.target.value)}>
              <option value="online">آنلاین</option><option value="busy">مشغول</option><option value="dnd">مزاحم نشوید</option>
            </select></label>
          <button className="btn-ghost text-sm" onClick={async () => { try { await api('PATCH', '/me/privacy', privacy); await api('PATCH', '/me/presence', { status: presence, hide_last_seen: hideSeen }); notify('تنظیمات ذخیره شد'); } catch (e: any) { notify(e.message, 'err'); } }}>ذخیره</button>
        </div>

        <div className="glass card p-5 space-y-2.5">
          <h3 className="font-extrabold">احراز دومرحله‌ای (TOTP)</h3>
          {me.twofa_enabled ? <p className="text-sm text-emerald-400">فعال است ✓</p> : <p className="text-xs opacity-65 leading-6">با اپلیکیشن احراز هویت (Google Authenticator و…) اسکن کنید.</p>}
          {!tfa ? (
            <div className="flex gap-2 flex-wrap">
              {!me.twofa_enabled && <button className="btn-ghost text-sm" onClick={async () => { try { setTfa(await api('POST', '/me/2fa/setup', {})); } catch (e: any) { notify(e.message, 'err'); } }}>راه‌اندازی</button>}
              {me.twofa_enabled && <button className="btn-ghost text-sm text-red-300" onClick={async () => { try { await api('POST', '/me/2fa/disable', { password: tfaPass }); notify('غیرفعال شد'); refreshMe(); } catch (e: any) { notify(e.message, 'err'); } }}>غیرفعال‌سازی</button>}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs break-all" dir="ltr">{tfa.otpauth}</p>
              <p className="text-xs">کلید دستی: <b dir="ltr">{tfa.secret}</b></p>
              <div className="flex gap-2">
                <input className="field" dir="ltr" placeholder="کد ۶ رقمی" value={tfaCode} onChange={(e) => setTfaCode(e.target.value)} />
                <button className="btn-primary flex-none" onClick={async () => { try { await api('POST', '/me/2fa/enable', { code: tfaCode }); notify('دومرحله‌ای فعال شد 🔒'); setTfa(null); refreshMe(); } catch (e: any) { notify(e.message, 'err'); } }}>فعال‌سازی</button>
              </div>
            </div>
          )}
          {me.twofa_enabled && <input className="field" type="password" placeholder="برای غیرفعال‌سازی: رمز عبور" value={tfaPass} onChange={(e) => setTfaPass(e.target.value)} />}
        </div>
      </div>

      <div className="glass card p-5">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="font-extrabold">نشست‌ها و دستگاه‌های متصل</h3>
          <button className="chip text-red-300" onClick={async () => { await api('POST', '/me/sessions/revoke-others', {}); notify('همه نشست‌های دیگر لغو شد'); load(); }}>خروج از بقیه دستگاه‌ها</button>
        </div>
        <div className="space-y-2">
          {sessions.map((s: any) => (
            <div key={s.id} className="flex items-center gap-3 text-sm bg-white/5 rounded-xl px-3 py-2 flex-wrap">
              <Icon d={icons.phone} size={16} />
              <span className="flex-1 truncate">{s.device_name || 'دستگاه'} {s.current && <b className="text-emerald-400">(این دستگاه)</b>}</span>
              <span className="text-[11px] opacity-55">{fmtDate(s.created_at)} · {s.ip}</span>
              {!s.current && <button className="text-red-300 text-xs" onClick={async () => { await api('DELETE', `/me/sessions/${s.id}`); load(); }}>لغو</button>}
            </div>
          ))}
          {!sessions.length && <p className="text-xs opacity-55">نشستی نیست.</p>}
        </div>
      </div>

      <div className="glass card p-5">
        <h3 className="font-extrabold mb-3">تاریخچه تماس‌ها</h3>
        <div className="space-y-2">
          {calls.map((c: any) => (
            <div key={c.id} className="flex items-center gap-3 text-sm bg-white/5 rounded-xl px-3 py-2">
              <span className={c.status === 'missed' || c.status === 'rejected' ? 'text-red-400' : 'text-emerald-400'}><Icon d={c.type === 'video' ? icons.video : icons.phone} size={16} /></span>
              <span className="flex-1">{c.peer?.display_name} <span className="opacity-55 text-xs">({c.direction === 'outgoing' ? 'خروجی' : 'ورودی'} · {c.status})</span></span>
              <span className="text-[11px] opacity-55">{fmtDate(c.created_at)} {fmtTime(c.created_at)}</span>
            </div>
          ))}
          {!calls.length && <p className="text-xs opacity-55">تماسی ثبت نشده است.</p>}
        </div>
      </div>

      <div className="glass card p-5 flex flex-wrap gap-2">
        <button className="btn-ghost text-sm" onClick={downloadExport}><span className="inline-flex items-center gap-1.5"><Icon d={icons.download} size={16} /> خروجی گرفتن از اطلاعات حساب (JSON)</span></button>
        {!confirmDelete ? (
          <button className="btn-ghost text-sm text-red-300" onClick={() => setConfirmDelete(true)}>حذف حساب</button>
        ) : (
          <div className="flex gap-2 items-center flex-wrap w-full">
            <input className="field flex-1 min-w-40" type="password" placeholder="رمز عبور (اگر دارید)" value={delPass} onChange={(e) => setDelPass(e.target.value)} />
            <button className="btn-primary !bg-none bg-red-600 text-sm" onClick={async () => { try { await api('DELETE', '/me', { password: delPass || undefined }); localStorage.removeItem('zira_token'); location.reload(); } catch (e: any) { notify(e.message, 'err'); } }}>بله، حساب حذف شود</button>
            <button className="btn-ghost text-sm" onClick={() => setConfirmDelete(false)}>انصراف</button>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 text-xs opacity-45 justify-center pb-4"><Logo size={18} /> ZIRAHAME v1.0.0</div>
    </div>
  );
}
