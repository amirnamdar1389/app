import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, faNum, fmtSize, fmtDate } from './api';
import { Avatar, Icon, icons, Modal, Spinner, EmptyState } from './ui';

type Notify = (msg: string, kind?: 'ok' | 'err') => void;
const useLoad = <T,>(fn: () => Promise<T>, deps: any[] = []) => {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => { setLoading(true); try { setData(await fn()); } catch { setData(null); } setLoading(false); }, deps); // eslint-disable-line
  useEffect(() => { load(); }, [load]);
  return { data, loading, load, setData };
};

/* ================= CLOUD ================= */
export function CloudPanel({ notify }: { notify: Notify }) {
  const [folder, setFolder] = useState('');
  const { data, loading, load } = useLoad<any>(() => api('GET', '/cloud' + (folder ? `?folder=${encodeURIComponent(folder)}` : '')), [folder]);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData(); Array.from(files).forEach(f => fd.append('files', f)); fd.append('folder', folder); fd.append('kind', 'cloud');
    try { await api('POST', '/files/upload', fd); notify('آپلود انجام شد ☁️'); load(); } catch (e: any) { notify(e.message, 'err'); }
  };
  if (loading && !data) return <Spinner label="در حال خواندن فضای ابری…" />;
  const pct = data ? Math.min(100, Math.round((data.used_bytes / Math.max(1, data.quota_bytes)) * 100)) : 0;
  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up max-w-5xl mx-auto w-full">
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.cloud} /></div>
        <div className="flex-1"><h2 className="text-xl font-extrabold">ZIRA CLOUD</h2><p className="text-xs opacity-60">{fmtSize(data?.used_bytes)} از {fmtSize(data?.quota_bytes)} مصرف شده ({faNum(pct)}٪)</p></div>
        <label className="btn-primary cursor-pointer text-sm">آپلود فایل<input type="file" multiple className="hidden" onChange={(e) => upload(e.target.files)} /></label>
      </div>
      <div className="h-2.5 rounded-full bg-white/10 mb-4 overflow-hidden"><div className="h-full bg-gradient-to-l from-emerald-400 to-teal-500 transition-all" style={{ width: pct + '%' }} /></div>
      <div className="flex gap-1.5 flex-wrap mb-4">
        <button className={`chip ${folder === '' ? 'active' : ''}`} onClick={() => setFolder('')}>همه</button>
        {(data?.folders || []).filter((f: string) => f).map((f: string) => <button key={f} className={`chip ${folder === f ? 'active' : ''}`} onClick={() => setFolder(f)}>{f}</button>)}
        <button className="chip" onClick={() => { const n = prompt('نام پوشه:'); if (n) setFolder(n); }}>+ پوشه جدید</button>
      </div>
      {data?.files?.length ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {data.files.map((f: any) => (
            <div key={f.id} className="glass card p-3 anim-pop">
              {f.mime?.startsWith('image/') ? <img src={f.url} alt="" className="w-full h-28 object-cover rounded-xl mb-2" loading="lazy" />
                : <div className="w-full h-28 rounded-xl bg-emerald-500/10 text-emerald-300 flex items-center justify-center mb-2"><Icon d={f.mime?.startsWith('video/') ? icons.video : icons.paperclip} size={30} /></div>}
              <p className="text-sm font-bold truncate" title={f.name}>{f.name}</p>
              <p className="text-[11px] opacity-55">{fmtSize(f.size)} · {fmtDate(f.created_at)}</p>
              <div className="flex gap-1 mt-2 flex-wrap">
                <a className="chip text-[11px]" href={f.url + '?download=1'} target="_blank" rel="noreferrer">دانلود</a>
                <button className="chip text-[11px]" onClick={async () => {
                  try {
                    if (f.has_share) { await api('DELETE', `/cloud/${f.id}/share`); notify('اشتراک لغو شد'); }
                    else { const r: any = await api('POST', `/cloud/${f.id}/share`, {}); await navigator.clipboard?.writeText(location.origin + r.link); notify('لینک اشتراک کپی شد 🔗', 'ok'); }
                    load();
                  } catch (e: any) { notify(e.message, 'err'); }
                }}>{f.has_share ? 'لغو اشتراک' : 'اشتراک'}</button>
                <button className="chip text-[11px] text-red-300" onClick={async () => { if (confirm('فایل حذف شود؟')) { await api('DELETE', `/files/${f.id}`); load(); } }}>حذف</button>
              </div>
            </div>
          ))}
        </div>
      ) : <EmptyState icon={icons.cloud} title="فایلی اینجا نیست" subtitle="برای شروع، فایلی آپلود کنید. فایل‌های چت‌ها هم در فضای ابری شما ذخیره می‌شوند." />}
    </div>
  );
}

/* ================= MARKET ================= */
export function MarketPanel({ notify, refreshMe }: { notify: Notify; refreshMe: () => void }) {
  const { data, loading, load } = useLoad<any>(() => api('GET', '/plans'), []);
  const wallet = useLoad<any>(() => api('GET', '/wallet'), []);
  const [provider, setProvider] = useState('zibal');
  const [discount, setDiscount] = useState('');
  const [busy, setBusy] = useState('');
  const buy = async (planId: string) => {
    setBusy(planId);
    try {
      const r: any = await api('POST', '/orders', { plan_id: planId, provider, discount_code: discount || undefined });
      notify('سفارش ساخته شد؛ در حال انتقال به درگاه…');
      if (r.payment_url) window.open(r.payment_url, '_blank');
      wallet.load(); refreshMe();
    } catch (e: any) { notify(e.message, 'err'); }
    setBusy('');
  };
  if (loading && !data) return <Spinner />;
  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up max-w-5xl mx-auto w-full">
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.wallet} /></div>
        <div className="flex-1"><h2 className="text-xl font-extrabold">ZIRA MARKET</h2><p className="text-xs opacity-60">اشتراک و کیف پول</p></div>
        <div className="glass card px-4 py-2 text-sm">موجودی: <b className="text-emerald-300">{faNum(wallet.data?.balance || 0)} تومان</b></div>
      </div>
      <div className="flex gap-2 items-center flex-wrap mb-4">
        <span className="text-sm opacity-70">درگاه:</span>
        <select className="field !w-auto" value={provider} onChange={(e) => setProvider(e.target.value)}><option value="zibal">زیبال</option><option value="zarinpal">زرین‌پال</option></select>
        <input className="field !w-52" dir="ltr" placeholder="کد تخفیف (اختیاری)" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        <span className="text-[11px] opacity-50">اگر درگاه در پنل مدیریت پیکربندی نشده باشد، خرید با خطای صریح رد می‌شود.</span>
      </div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-6">
        {(data?.plans || []).map((p: any) => (
          <div key={p.id} className={`card p-5 glass relative ${data?.current?.plan === p.id ? 'ring-2 ring-emerald-400' : ''}`}>
            {data?.current?.plan === p.id && <span className="absolute -top-2.5 right-4 bg-emerald-500 text-white text-[10px] font-bold px-2.5 py-1 rounded-full">پلن فعلی</span>}
            <h3 className="font-extrabold text-lg">{p.name}</h3>
            <p className="text-2xl font-extrabold mt-2">{p.price_toman ? `${faNum(p.price_toman)} تومان` : 'رایگان'}<span className="text-xs opacity-55 font-normal"> / ماه</span></p>
            <p className="text-xs opacity-65 mt-1">{fmtSize(p.quota_mb * 1048576)} فضای ابری</p>
            <ul className="text-xs opacity-75 space-y-1.5 mt-3 leading-5">{p.features.map((f: string) => <li key={f}>✓ {f}</li>)}</ul>
            <button className="btn-primary w-full mt-4 text-sm" disabled={busy === p.id || !p.price_toman} onClick={() => buy(p.id)}>{p.price_toman ? (busy === p.id ? 'در حال ساخت سفارش…' : 'خرید اشتراک') : 'پلن رایگان فعال است'}</button>
          </div>
        ))}
      </div>
      <h3 className="font-extrabold mb-2">تراکنش‌های اخیر</h3>
      <div className="space-y-2">
        {(wallet.data?.transactions || []).map((t: any) => (
          <div key={t.id} className="glass card px-4 py-2.5 flex items-center gap-3 text-sm flex-wrap">
            <span className={t.type === 'credit' ? 'text-emerald-400' : 'text-amber-300'}>{t.type === 'credit' ? 'شارژ/خرید موفق' : t.type}</span>
            <b>{faNum(t.amount)} تومان</b><span className="opacity-60 flex-1 truncate">{t.description}</span>
            <span className="text-[11px] opacity-55">{t.status} · {fmtDate(t.created_at)}</span>
          </div>
        ))}
        {!wallet.data?.transactions?.length && <p className="text-sm opacity-55">تراکنشی ثبت نشده است.</p>}
      </div>
    </div>
  );
}

/* ================= SOCIAL ================= */
export function SocialPanel({ me, notify }: { me: any; notify: Notify }) {
  const [tab, setTab] = useState<'feed' | 'explore'>('feed');
  const [posts, setPosts] = useState<any[]>([]);
  const [body, setBody] = useState('');
  const [commentText, setCommentText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const r: any = await api('GET', tab === 'feed' ? '/posts/feed' : '/posts/explore'); setPosts(r.posts); } catch {}
  }, [tab]);
  useEffect(() => { load(); }, [load]);
  const publish = async (file?: File) => {
    setBusy(true);
    try {
      if (file) { const fd = new FormData(); fd.append('file', file); fd.append('body', body); await api('POST', '/posts', fd); }
      else await api('POST', '/posts', { body });
      setBody(''); notify('پست منتشر شد 🌐'); load();
    } catch (e: any) { notify(e.message, 'err'); }
    setBusy(false);
  };
  const act = async (fn: () => Promise<any>) => { try { const r = await fn(); if (r?.post) setPosts(posts.map(p => p.id === r.post.id ? r.post : p)); } catch (e: any) { notify(e.message, 'err'); } };
  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up max-w-2xl mx-auto w-full">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.compass} /></div>
        <div><h2 className="text-xl font-extrabold">صفحه اجتماعی زیرا</h2><p className="text-xs opacity-60">پست عمومی، دنبال‌کردن و اکتشاف</p></div>
      </div>
      <div className="glass card p-4 mb-4">
        <div className="flex gap-3">
          <Avatar user={me} size={42} />
          <textarea className="field flex-1" rows={2} placeholder="چه خبر؟ # هشتگ بزنید…" value={body} onChange={(e) => setBody(e.target.value)} />
        </div>
        <div className="flex gap-2 mt-3 justify-end">
          <label className="btn-ghost text-sm cursor-pointer">افزودن عکس<input type="file" accept="image/*,video/*" className="hidden" onChange={(e) => e.target.files?.[0] && publish(e.target.files[0])} /></label>
          <button className="btn-primary text-sm" disabled={busy || !body.trim()} onClick={() => publish()}>انتشار</button>
        </div>
      </div>
      <div className="flex gap-1.5 mb-4">
        <button className={`chip ${tab === 'feed' ? 'active' : ''}`} onClick={() => setTab('feed')}>دنبال‌شونده‌ها</button>
        <button className={`chip ${tab === 'explore' ? 'active' : ''}`} onClick={() => setTab('explore')}>اکتشاف</button>
      </div>
      <div className="space-y-3">
        {posts.map(p => (
          <article key={p.id} className="glass card p-4 anim-pop">
            <div className="flex items-center gap-2.5 mb-2">
              <Avatar user={p.author} size={40} />
              <div className="flex-1 min-w-0"><p className="font-bold text-sm truncate">{p.author?.display_name} {p.author?.is_verified && <span className="text-emerald-400">✓</span>}</p><p className="text-[11px] opacity-55">{fmtDate(p.created_at)} {p.author?.username && `· @${p.author.username}`}</p></div>
              {p.author?.id !== me.id && (
                <button className="chip text-[11px]" onClick={() => act(async () => { await api('POST', `/users/${p.author.id}/follow`, {}); notify(`@${p.author.username} دنبال شد`); return {}; })}>دنبال کردن</button>
              )}
            </div>
            <p className="text-sm leading-7 whitespace-pre-wrap">{p.body}</p>
            {p.media_url && (p.media_url.match(/\.(mp4|webm)($|\?)/i) ? <video src={p.media_url} controls className="w-full rounded-2xl mt-2 max-h-80" /> : <img src={p.media_url} alt="" className="w-full rounded-2xl mt-2 max-h-80 object-cover" loading="lazy" />)}
            <div className="flex items-center gap-2 mt-3">
              <button className={`chip text-xs ${p.liked_by_me ? 'active' : ''}`} onClick={() => act(() => api('POST', `/posts/${p.id}/like`, {}))}>❤️ {faNum(p.likes_count)}</button>
              <span className="text-xs opacity-60">💬 {faNum(p.comments_count)}</span>
            </div>
            {p.comments?.map((c: any) => (
              <div key={c.id} className="flex gap-2 mt-2.5 text-sm bg-white/5 rounded-xl px-3 py-2"><Avatar user={c.user} size={28} /><p><b>{c.user?.display_name}</b> <span className="opacity-80">{c.body}</span></p></div>
            ))}
            <div className="flex gap-2 mt-2.5">
              <input className="field !py-2 flex-1" placeholder="نوشتن کامنت…" value={commentText[p.id] || ''} onChange={(e) => setCommentText({ ...commentText, [p.id]: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && commentText[p.id] && act(() => api('POST', `/posts/${p.id}/comments`, { body: commentText[p.id] })).then(() => setCommentText({ ...commentText, [p.id]: '' }))} />
              <button className="btn-ghost text-sm flex-none" onClick={() => commentText[p.id] && act(() => api('POST', `/posts/${p.id}/comments`, { body: commentText[p.id] })).then(() => setCommentText({ ...commentText, [p.id]: '' }))}>ارسال</button>
            </div>
          </article>
        ))}
        {!posts.length && <EmptyState icon={icons.compass} title={tab === 'feed' ? 'فیدی ندارید' : 'پستی برای نمایش نیست'} subtitle="کاربران را از اکتشاف دنبال کنید تا پست‌هایشان اینجا بیاید." />}
      </div>
    </div>
  );
}

/* ================= BOTS ================= */
export function BotsPanel({ notify, openChat }: { notify: Notify; openChat: (chat: any) => void }) {
  const { data, load } = useLoad<any>(() => api('GET', '/bots/mine'), []);
  const [form, setForm] = useState({ name: '', username: '', webhook_url: '' });
  const [token, setToken] = useState('');
  const [updatesFor, setUpdatesFor] = useState<any>(null);
  const [updates, setUpdates] = useState<any[]>([]);
  const create = async () => {
    try {
      const r: any = await api('POST', '/bots', form);
      setToken(r.token); notify('ربات ساخته شد 🤖 توکن را امن نگه دارید'); setForm({ name: '', username: '', webhook_url: '' }); load();
    } catch (e: any) { notify(e.message, 'err'); }
  };
  const viewUpdates = async (bot: any) => {
    setUpdatesFor(bot);
    try { const r: any = await api('GET', `/bots/${bot.id}/updates`); setUpdates(r.updates); } catch (e: any) { notify(e.message, 'err'); }
  };
  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up max-w-3xl mx-auto w-full">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.bot} /></div>
        <div><h2 className="text-xl font-extrabold">ZIRA BOT — ربات‌ساز</h2><p className="text-xs opacity-60">Bot API + Webhook (امضای HMAC-SHA256)</p></div>
      </div>
      <div className="glass card p-4 mb-4 space-y-2.5">
        <h3 className="font-extrabold text-sm">ساخت ربات جدید</h3>
        <input className="field" placeholder="نام ربات" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className="field" dir="ltr" placeholder="نام کاربری ربات (مثل zira_shop_bot)" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <input className="field" dir="ltr" placeholder="Webhook URL (اختیاری) — https://…" value={form.webhook_url} onChange={(e) => setForm({ ...form, webhook_url: e.target.value })} />
        <button className="btn-primary text-sm" disabled={!form.name || !form.username} onClick={create}>ساخت ربات</button>
        {token && (
          <div className="rounded-xl bg-emerald-500/12 border border-emerald-400/40 p-3 text-xs break-all">
            <p className="font-bold mb-1">🔑 توکن ربات (فقط یک‌بار نمایش داده می‌شود):</p>
            <code dir="ltr" className="block select-all">{token}</code>
            <button className="chip mt-2" onClick={() => { navigator.clipboard?.writeText(token); notify('کپی شد'); }}>کپی توکن</button>
          </div>
        )}
      </div>
      <div className="space-y-2.5 mb-4">
        {(data?.bots || []).map((b: any) => (
          <div key={b.id} className="glass card p-4 flex items-center gap-3 flex-wrap">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white flex items-center justify-center flex-none"><Icon d={icons.bot} /></div>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm truncate">{b.name} <span className={`text-[10px] ${b.is_active ? 'text-emerald-400' : 'text-red-400'}`}>● {b.is_active ? 'فعال' : 'غیرفعال'}</span></p>
              <p className="text-[11px] opacity-60" dir="ltr">@{b.username} · {faNum(b.updates)} آپدیت {b.webhook_url ? `· webhook: ${b.webhook_url}` : '· بدون وبهوک (polling)'}</p>
            </div>
            <div className="flex gap-1.5 flex-wrap">
              <button className="chip text-[11px]" onClick={async () => { try { const r: any = await api('POST', `/bots/${b.id}/open`, {}); openChat(r.chat); } catch (e: any) { notify(e.message, 'err'); } }}>باز کردن چت ربات</button>
              <button className="chip text-[11px]" onClick={() => viewUpdates(b)}>آپدیت‌ها</button>
              <button className="chip text-[11px]" onClick={async () => { try { const r: any = await api('POST', `/bots/${b.id}/rotate-token`, {}); setToken(r.token); notify('توکن جدید صادر شد'); } catch (e: any) { notify(e.message, 'err'); } }}>توکن جدید</button>
              <button className="chip text-[11px]" onClick={async () => { try { await api('PATCH', `/bots/${b.id}`, { is_active: !b.is_active }); load(); } catch (e: any) { notify(e.message, 'err'); } }}>{b.is_active ? 'غیرفعال' : 'فعال'}</button>
            </div>
          </div>
        ))}
        {data && !data.bots.length && <EmptyState icon={icons.bot} title="رباتی ندارید" subtitle="اولین ربات‌تان را بسازید؛ با API زیر پیام بفرستید و آپدیت بگیرید." />}
      </div>
      <div className="glass card p-4 text-xs leading-6" dir="ltr" style={{ textAlign: 'left' }}>
        <b>Bot API quickstart</b>
        <pre className="mt-2 overflow-x-auto scroll-thin whitespace-pre">{`# send message (Bearer = bot token)
curl -X POST ${location.origin}/api/bot/send \\
  -H "Authorization: Bearer <BOT_TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{"text":"سلام از ربات 👋"}'

# poll updates
curl ${location.origin}/api/bot/updates -H "Authorization: Bearer <BOT_TOKEN>"

# webhook events are POSTed with header:
#   X-Zira-Signature: HMAC_SHA256(body, sha256(token))`}</pre>
      </div>
      {updatesFor && (
        <Modal title={`آپدیت‌های ${updatesFor.name}`} onClose={() => setUpdatesFor(null)} wide>
          <div className="space-y-2">
            {updates.map((u: any, i: number) => (
              <div key={u.id || i} className="bg-white/5 rounded-xl p-3 text-xs">
                <span className="opacity-55" dir="ltr">{u.direction} · {fmtDate(u.created_at)}</span>
                <pre className="mt-1 overflow-x-auto scroll-thin" dir="ltr" style={{ textAlign: 'left' }}>{JSON.stringify(u.payload, null, 1).slice(0, 900)}</pre>
              </div>
            ))}
            {!updates.length && <p className="text-sm opacity-60 text-center py-4">هنوز آپدیتی نیست. در چت ربات پیامی بفرستید.</p>}
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ================= AI ================= */
export function AiPanel({ notify, currentChatId }: { notify: Notify; currentChatId?: string }) {
  const [msgs, setMsgs] = useState<{ role: string; content: string }[]>([{ role: 'assistant', content: 'سلام! من دستیار ZIRA AI هستم. پس از پیکربندی کلید API در پنل مدیریت پاسخ می‌دهم.' }]);
  const [input, setInput] = useState(''); const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState('');
  const [trText, setTrText] = useState(''); const [trOut, setTrOut] = useState('');
  const send = async () => {
    const content = input.trim(); if (!content || busy) return;
    const next = [...msgs, { role: 'user', content }];
    setMsgs(next); setInput(''); setBusy(true);
    try { const r: any = await api('POST', '/ai/chat', { messages: next }); setMsgs([...next, { role: 'assistant', content: r.reply }]); }
    catch (e: any) { setMsgs([...next, { role: 'assistant', content: '⚠️ ' + e.message }]); }
    setBusy(false);
  };
  return (
    <div className="p-4 sm:p-6 h-full flex flex-col anim-fade-up max-w-3xl mx-auto w-full overflow-y-auto scroll-thin">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-500/30 to-emerald-500/30 text-emerald-300 flex items-center justify-center"><Icon d={icons.sparkles} /></div>
        <div><h2 className="text-xl font-extrabold">ZIRA AI</h2><p className="text-xs opacity-60">دستیار هوشمند (ارائه‌دهنده از پنل مدیریت)</p></div>
      </div>
      <div className="glass card p-4 flex-1 flex flex-col min-h-[260px]">
        <div className="flex-1 space-y-2.5 overflow-y-auto scroll-thin mb-3">
          {msgs.map((m, i) => (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm leading-7 whitespace-pre-wrap ${m.role === 'user' ? 'bg-emerald-600 text-white rounded-bl-md' : 'bg-white/8 rounded-br-md'}`}>{m.content}</div>
            </div>
          ))}
          {busy && <div className="flex gap-1 items-center px-2"><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot inline-block" /><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot inline-block" /><span className="w-2 h-2 rounded-full bg-emerald-400 typing-dot inline-block" /></div>}
        </div>
        <div className="flex gap-2">
          <input className="field flex-1" placeholder="پیام شما به AI…" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
          <button className="btn-primary flex-none" disabled={busy || !input.trim()} onClick={send}>ارسال</button>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <div className="glass card p-4">
          <h3 className="font-bold text-sm mb-2">خلاصه‌سازی گفتگوی جاری</h3>
          <button className="btn-ghost text-sm w-full" disabled={!currentChatId || busy} onClick={async () => {
            if (!currentChatId) return notify('ابتدا یک گفتگو را باز کنید', 'err');
            setBusy(true);
            try { const r: any = await api('POST', `/ai/summarize-chat/${currentChatId}`, {}); setSummary(r.summary); }
            catch (e: any) { setSummary('⚠️ ' + e.message); }
            setBusy(false);
          }}>خلاصه کن</button>
          {summary && <p className="text-xs leading-6 mt-2 whitespace-pre-wrap bg-white/5 rounded-xl p-2.5">{summary}</p>}
        </div>
        <div className="glass card p-4">
          <h3 className="font-bold text-sm mb-2">ترجمه متن</h3>
          <textarea className="field" rows={2} placeholder="متن برای ترجمه…" value={trText} onChange={(e) => setTrText(e.target.value)} />
          <button className="btn-ghost text-sm w-full mt-2" disabled={!trText.trim() || busy} onClick={async () => {
            setBusy(true);
            try { const r: any = await api('POST', '/ai/translate', { text: trText, target: 'فارسی' }); setTrOut(r.translation); }
            catch (e: any) { setTrOut('⚠️ ' + e.message); }
            setBusy(false);
          }}>ترجمه به فارسی</button>
          {trOut && <p className="text-xs leading-6 mt-2 whitespace-pre-wrap bg-white/5 rounded-xl p-2.5">{trOut}</p>}
        </div>
      </div>
    </div>
  );
}

/* ================= ORG ================= */
export function OrgPanel({ notify }: { notify: Notify }) {
  const { data, load } = useLoad<any>(() => api('GET', '/workspaces'), []);
  const [name, setName] = useState('');
  const [active, setActive] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [newTask, setNewTask] = useState('');
  const [users, setUsers] = useState<any[]>([]);
  const [assignee, setAssignee] = useState('');
  const loadTasks = async (ws: any) => {
    setActive(ws);
    try { const r: any = await api('GET', `/workspaces/${ws.id}/tasks`); setTasks(r.tasks); } catch (e: any) { notify(e.message, 'err'); }
  };
  useEffect(() => { api('GET', '/users').then((r: any) => setUsers(r.users)).catch(() => {}); }, []);
  return (
    <div className="p-4 sm:p-6 overflow-y-auto scroll-thin h-full anim-fade-up max-w-3xl mx-auto w-full">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon d={icons.briefcase} /></div>
        <div><h2 className="text-xl font-extrabold">فضای کاری سازمانی</h2><p className="text-xs opacity-60">تیم، وظایف و پیشرفت</p></div>
      </div>
      <div className="flex gap-2 mb-4">
        <input className="field flex-1" placeholder="نام فضای کاری جدید" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn-primary flex-none" disabled={!name.trim()} onClick={async () => { try { await api('POST', '/workspaces', { name }); setName(''); notify('فضای کاری ساخته شد'); load(); } catch (e: any) { notify(e.message, 'err'); } }}>ساخت</button>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 mb-4">
        {(data?.workspaces || []).map((w: any) => (
          <button key={w.id} onClick={() => loadTasks(w)} className={`glass card p-4 text-right transition hover:ring-1 hover:ring-emerald-400 ${active?.id === w.id ? 'ring-2 ring-emerald-500' : ''}`}>
            <p className="font-extrabold">{w.name}</p>
            <p className="text-xs opacity-60 mt-1">{faNum(w.member_count)} عضو · {faNum(w.tasks_done)}/{faNum(w.tasks_total)} وظیفه انجام‌شده</p>
            <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden"><div className="h-full bg-emerald-400" style={{ width: (w.tasks_total ? Math.round(w.tasks_done / w.tasks_total * 100) : 0) + '%' }} /></div>
          </button>
        ))}
      </div>
      {active && (
        <div className="glass card p-4 anim-pop">
          <h3 className="font-extrabold mb-3">وظایف «{active.name}»</h3>
          <div className="flex gap-2 flex-wrap mb-3">
            <input className="field flex-1 min-w-44" placeholder="عنوان وظیفه جدید" value={newTask} onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={async (e) => { if (e.key === 'Enter' && newTask.trim()) { await api('POST', `/workspaces/${active.id}/tasks`, { title: newTask, assignee_id: assignee || undefined }); setNewTask(''); loadTasks(active); load(); } }} />
            <select className="field !w-44" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">بدون متولی</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.display_name}</option>)}
            </select>
            <button className="btn-primary flex-none" disabled={!newTask.trim()} onClick={async () => { try { await api('POST', `/workspaces/${active.id}/tasks`, { title: newTask, assignee_id: assignee || undefined }); setNewTask(''); loadTasks(active); load(); } catch (e: any) { notify(e.message, 'err'); } }}>افزودن</button>
          </div>
          <div className="space-y-2">
            {tasks.map((t: any) => (
              <div key={t.id} className="flex items-center gap-2.5 bg-white/5 rounded-xl px-3 py-2.5 text-sm">
                <input type="checkbox" checked={!!t.done} onChange={async () => { await api('PATCH', `/tasks/${t.id}`, { done: !t.done }); loadTasks(active); load(); }} className="w-4 h-4 accent-emerald-500" />
                <span className={`flex-1 ${t.done ? 'line-through opacity-55' : ''}`}>{t.title}</span>
                <span className="text-[11px] opacity-55">{t.assignee_id ? (users.find(u => u.id === t.assignee_id)?.display_name || '') : ''}</span>
              </div>
            ))}
            {!tasks.length && <p className="text-sm opacity-55 text-center py-3">وظیفه‌ای ثبت نشده است.</p>}
          </div>
          <div className="mt-3 pt-3 border-t border-white/10 flex gap-2">
            <select id="org-add-member" className="field flex-1" defaultValue="">
              <option value="">افزودن عضو تیم…</option>
              {users.map(u => <option key={u.id} value={u.id}>{u.display_name} (@{u.username})</option>)}
            </select>
            <button className="btn-ghost text-sm flex-none" onClick={async () => {
              const sel = document.getElementById('org-add-member') as HTMLSelectElement;
              if (!sel?.value) return notify('کاربری انتخاب کنید', 'err');
              try { await api('POST', `/workspaces/${active.id}/members`, { user_id: sel.value }); notify('عضو اضافه شد'); load(); } catch (e: any) { notify(e.message, 'err'); }
            }}>افزودن عضو</button>
          </div>
        </div>
      )}
      {!data?.workspaces?.length && !active && <EmptyState icon={icons.briefcase} title="فضای کاری ندارید" subtitle="برای مدیریت تیم و وظایف، اولین فضای کاری را بسازید." />}
    </div>
  );
}
