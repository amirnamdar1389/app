'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './icons.js';
import { Avatar, ConfirmModal, Switch } from './ui.js';
import { FeaturesList } from './Modals.js';
import { api, toast, uploadFile } from '@/lib/api.js';
import { faNum, fmtSize, timeAgo } from '@/lib/format.js';

export default function Admin({ me, t, lang }) {
  const [tab, setTab] = useState('dashboard');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userQ, setUserQ] = useState('');
  const [page, setPage] = useState(1);
  const [reports, setReports] = useState([]);
  const [chats, setChats] = useState([]);
  const [chatType, setChatType] = useState('');
  const [delUser, setDelUser] = useState(null);
  const [delChat, setDelChat] = useState(null);

  const loadStats = useCallback(async () => {
    try { const r = await api('/admin/stats'); setStats(r.stats); } catch {}
  }, []);
  const loadUsers = useCallback(async (p = 1, qv = userQ) => {
    try {
      const r = await api(`/admin/users?q=${encodeURIComponent(qv)}&page=${p}`);
      setUsers(p === 1 ? r.users : (prev) => [...prev, ...r.users]);
      setUsersTotal(r.total); setPage(p);
    } catch {}
  }, [userQ]);
  const loadReports = useCallback(async () => {
    try { const r = await api('/admin/reports'); setReports(r.reports); } catch {}
  }, []);
  const loadChats = useCallback(async () => {
    try { const r = await api(`/admin/chats${chatType ? '?type=' + chatType : ''}`); setChats(r.chats); } catch {}
  }, [chatType]);
  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { if (tab === 'users') loadUsers(1); }, [tab]); // eslint-disable-line
  useEffect(() => { if (tab === 'reports') loadReports(); }, [tab, loadReports]);
  useEffect(() => { if (tab === 'chats') loadChats(); }, [tab, loadChats]);

  const tabs = [
    ['dashboard', 'grid'], ['users', 'users'], ['reports', 'flag'], ['chats', 'chat'],
    ['ads', 'megaphone'], ['broadcast', 'send'], ['settings', 'gear'], ['features', 'zap'],
  ];

  return (
    <div className="page-scroll">
      <div className="page-inner wide">
        <h2 style={{ margin: '2px 0 4px' }}>🛡 {t('admin')}</h2>
        <p style={{ color: 'var(--text2)', margin: '0 0 14px', fontSize: 13.5 }}>
          {lang === 'fa' ? 'مدیریت کاربران، گزارش‌ها، گروه‌ها، کانال‌ها، تبلیغات و تنظیمات سرور' : 'Manage users, reports, groups, channels, ads and server settings'}
        </p>
        <div className="admin-tabs">
          {tabs.map(([k, ic]) => (
            <button key={k} className={'admin-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
              <Icon name={ic === 'grid' ? 'layers' : ic} size={16} /> {t(k === 'features' ? 'featureList' : k === 'ads' ? 'advertisements' : k)}
            </button>
          ))}
        </div>

        {tab === 'dashboard' && (
          !stats ? <div className="center-load"><div className="spinner" /></div> : (
            <>
              <div className="stat-grid">
                {[
                  ['👥', stats.users, t('totalUsers')], ['🚫', stats.bannedUsers, lang === 'fa' ? 'بن‌شده' : 'Banned'],
                  ['💬', stats.dms, t('chats')], ['👨‍👩‍👧', stats.groups, t('groupsChannels')],
                  ['📣', stats.channels, lang === 'fa' ? 'کانال' : 'Channels'], ['✉️', stats.messagesToday, t('messagesToday')],
                  ['📨', stats.messages, lang === 'fa' ? 'کل پیام‌ها' : 'Total messages'], ['🌟', stats.stories, t('stories')],
                  ['🚩', stats.openReports, t('openReports')], ['📞', stats.callsToday, t('calls')],
                  ['🚀', stats.ads, t('advertisements')],
                ].map(([ic, v, l], i) => (
                  <div key={l} className="stat-card" style={{ animationDelay: `${i * 0.04}s` }}>
                    <div style={{ fontSize: 19 }}>{ic}</div>
                    <div className="v">{faNum(v, lang)}</div>
                    <div className="l">{l}</div>
                  </div>
                ))}
              </div>
              <div className="card pad">
                <b>🖥 {lang === 'fa' ? 'اطلاعات سرور' : 'Server info'}</b>
                <div className="kv"><span style={{ color: 'var(--text2)' }}>{lang === 'fa' ? 'نسخه' : 'Version'}</span><b>ZiraChat 2.0.0</b></div>
                <div className="kv"><span style={{ color: 'var(--text2)' }}>{lang === 'fa' ? 'حجم دیتابیس' : 'Database size'}</span><b>{fmtSize(stats.dbSize, lang)}</b></div>
                <div className="kv"><span style={{ color: 'var(--text2)' }}>{lang === 'fa' ? 'حجم فایل‌های آپلودشده' : 'Uploads size'}</span><b>{fmtSize(stats.uploadsSize, lang)}</b></div>
                <div className="kv"><span style={{ color: 'var(--text2)' }}>{lang === 'fa' ? 'مدت روشن‌بودن سرور' : 'Uptime'}</span><b>{fmtSize(stats.uptimeSec * 1000, lang).replace(/KB|MB/g, '')} {faNum(Math.floor(stats.uptimeSec / 3600), lang)}h</b></div>
              </div>
            </>
          )
        )}

        {tab === 'users' && (
          <>
            <div className="searchbox" style={{ marginBottom: 12 }}>
              <Icon name="search" size={17} />
              <input value={userQ} onChange={(e) => setUserQ(e.target.value)} placeholder={t('search')} onKeyDown={(e) => e.key === 'Enter' && loadUsers(1)} />
              <button className="mini-btn" onClick={() => loadUsers(1)}>{t('search')}</button>
            </div>
            <div className="card" style={{ overflowX: 'auto' }}>
              <table className="tbl">
                <thead><tr><th>{t('users')}</th><th>{t('phone')}</th><th>#</th><th>{lang === 'fa' ? 'وضعیت' : 'Status'}</th><th>{lang === 'fa' ? 'پیام/گفتگو' : 'Msgs/Chats'}</th><th>{lang === 'fa' ? 'عملیات' : 'Actions'}</th></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Avatar user={u} size={36} /><span><b>{u.name}</b>{u.username && <span style={{ color: 'var(--text2)', fontSize: 12 }}> @{u.username}</span>}{u.isAdmin && <span className="chip blue" style={{ marginInlineStart: 5 }}>{t('adminRole')}</span>}</span></span></td>
                      <td dir="ltr" style={{ textAlign: 'left' }}>{u.phoneRaw}</td>
                      <td>{faNum(u.numericId, lang)}</td>
                      <td>{u.banned ? <span className="chip red">{t('ban')}</span> : <span className="chip green">{t('active')}</span>}</td>
                      <td>{faNum(u.messagesCount, lang)} / {faNum(u.chatsCount, lang)}</td>
                      <td>
                        <span style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
                          <button className="mini-btn" onClick={async () => { try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { isBanned: !u.banned } }); loadUsers(page); } catch {} }}>{u.banned ? t('unban') : t('ban')}</button>
                          <button className="mini-btn" onClick={async () => { try { await api(`/admin/users/${u.id}`, { method: 'PATCH', body: { isAdmin: !u.isAdmin } }); loadUsers(page); } catch {} }}>{u.isAdmin ? t('demote') : t('promoteAdmin')}</button>
                          {u.id !== me.id && <button className="mini-btn red" onClick={() => setDelUser(u)}>{t('delete')}</button>}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {users.length < usersTotal && <button className="btn btn-ghost" style={{ width: '100%' }} onClick={() => loadUsers(page + 1)}>{lang === 'fa' ? 'نمایش بیشتر' : 'Load more'} ({faNum(users.length, lang)}/{faNum(usersTotal, lang)})</button>}
          </>
        )}

        {tab === 'reports' && (
          reports.length === 0 ? <div className="empty-state"><div className="big">✅</div><p>{lang === 'fa' ? 'گزارش بازی نیست' : 'No reports'}</p></div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {reports.map((r) => (
                <div key={r.id} className="card pad">
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span className="chip blue">{r.target_type}</span>
                    <b>#{faNum(r.target_id, lang)}</b>
                    <span style={{ color: 'var(--text2)', fontSize: 12.5 }}>{r.reason}</span>
                    <span className={'chip ' + (r.status === 'open' ? 'amber' : r.status === 'resolved' ? 'green' : 'grey')} style={{ marginInlineStart: 'auto' }}>{r.status}</span>
                  </div>
                  {r.details && <p style={{ margin: '8px 0 4px', color: 'var(--text2)', fontSize: 13.5 }}>{r.details}</p>}
                  <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                    {lang === 'fa' ? 'گزارش‌دهنده' : 'Reporter'}: {r.reporter?.name || '—'} · {timeAgo(r.created_at, lang)}
                  </div>
                  {r.status === 'open' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                      <button className="mini-btn" onClick={async () => { await api(`/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'resolved' } }); loadReports(); }}>{t('resolve')}</button>
                      <button className="mini-btn" onClick={async () => { await api(`/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'dismissed' } }); loadReports(); }}>{t('dismiss')}</button>
                      {r.target_type === 'user' && <button className="mini-btn red" onClick={async () => { await api(`/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'resolved', action: 'ban-user' } }); loadReports(); toast(t('ban'), 'ban'); }}>{t('ban')}</button>}
                      <button className="mini-btn red" onClick={async () => { await api(`/admin/reports/${r.id}`, { method: 'PATCH', body: { status: 'resolved', action: 'delete-target' } }); loadReports(); toast(t('delete'), 'trash'); }}>{lang === 'fa' ? 'حذف محتوا' : 'Delete content'}</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        )}

        {tab === 'chats' && (
          <>
            <div className="seg" style={{ maxWidth: 420, marginBottom: 12 }}>
              {[['', t('folderAll')], ['group', t('folderGroups')], ['channel', t('folderChannels')], ['dm', t('folderPersonal')]].map(([k, l]) => (
                <button key={k} className={chatType === k ? 'on' : ''} onClick={() => setChatType(k)}>{l}</button>
              ))}
            </div>
            <div className="card" style={{ overflowX: 'auto' }}>
              <table className="tbl">
                <thead><tr><th>{t('groupsChannels')}</th><th>{lang === 'fa' ? 'نوع' : 'Type'}</th><th>{t('members')}</th><th>{lang === 'fa' ? 'پیام‌ها' : 'Messages'}</th><th></th></tr></thead>
                <tbody>
                  {chats.map((c) => (
                    <tr key={c.id}>
                      <td><b>{c.title}</b>{c.username && <span style={{ color: 'var(--text2)', fontSize: 12 }}> @{c.username}</span>}</td>
                      <td><span className="chip blue">{c.type}</span></td>
                      <td>{faNum(c.members, lang)}</td><td>{faNum(c.messages, lang)}</td>
                      <td><button className="mini-btn red" onClick={() => setDelChat(c)}>{t('delete')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === 'ads' && <AdsAdmin t={t} lang={lang} />}
        {tab === 'broadcast' && <BroadcastAdmin t={t} lang={lang} />}
        {tab === 'settings' && <ServerSettings t={t} lang={lang} onChanged={loadStats} />}
        {tab === 'features' && <FeaturesList t={t} lang={lang} />}
      </div>

      <ConfirmModal open={!!delUser} onClose={() => setDelUser(null)} title={t('delete')} text={`${delUser?.name}؟`} confirmLabel={t('delete')} danger lang={lang}
        onConfirm={async () => { try { await api(`/admin/users/${delUser.id}`, { method: 'DELETE' }); loadUsers(page); } catch {} }} />
      <ConfirmModal open={!!delChat} onClose={() => setDelChat(null)} title={t('delete')} text={`${delChat?.title}؟`} confirmLabel={t('delete')} danger lang={lang}
        onConfirm={async () => { try { await api(`/admin/chats/${delChat.id}`, { method: 'DELETE' }); loadChats(); } catch {} }} />
    </div>
  );
}

function AdsAdmin({ t, lang }) {
  const [ads, setAds] = useState([]);
  const [form, setForm] = useState({ title: '', body: '', linkUrl: '', imageUrl: null });
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  async function load() { try { const r = await api('/admin/ads'); setAds(r.ads); } catch {} }
  useEffect(() => { load(); }, []);
  async function pickImg(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    try { const r = await uploadFile(f); setForm({ ...form, imageUrl: r.url }); } catch { toast(t('errorGeneric'), 'x'); }
  }
  return (
    <>
      <div className="card pad" style={{ marginBottom: 14 }}>
        <b>➕ {t('addAd')}</b>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          <div className="field" style={{ margin: 0 }}><label>{t('adTitle')}</label><input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
          <div className="field" style={{ margin: 0 }}><label>{t('adLink')}</label><input className="input" dir="ltr" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="https://…" /></div>
        </div>
        <div className="field" style={{ marginTop: 10 }}><label>{t('adBody')}</label><textarea className="input" rows={2} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}><Icon name="image" size={17} /> {lang === 'fa' ? 'تصویر تبلیغ' : 'Ad image'}</button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickImg} />
          {form.imageUrl && <img src={form.imageUrl} alt="" style={{ width: 54, height: 54, borderRadius: 12, objectFit: 'cover' }} />}
          <button className="btn btn-primary" style={{ marginInlineStart: 'auto' }} disabled={busy || !form.title.trim()} onClick={async () => {
            setBusy(true);
            try { await api('/admin/ads', { method: 'POST', body: form }); setForm({ title: '', body: '', linkUrl: '', imageUrl: null }); load(); toast(t('inserted'), 'megaphone'); }
            catch { toast(t('errorGeneric'), 'x'); }
            finally { setBusy(false); }
          }}>{t('addAd')}</button>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {ads.map((a) => (
          <div key={a.id} className="card pad" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
            {a.imageUrl ? <img src={a.imageUrl} alt="" style={{ width: 52, height: 52, borderRadius: 13, objectFit: 'cover' }} /> : <span style={{ fontSize: 30 }}>🚀</span>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{a.title}</b>
              <div style={{ color: 'var(--text2)', fontSize: 13 }}>{a.body}</div>
              <div style={{ fontSize: 12, color: 'var(--text2)' }}>👁 {faNum(a.impressions, lang)} {t('impressions')} · 🖱 {faNum(a.clicks, lang)} {t('clicks')}</div>
            </div>
            <Switch on={a.active} onChange={async (v) => { try { await api(`/admin/ads/${a.id}`, { method: 'PATCH', body: { active: v } }); load(); } catch {} }} />
            <button className="icon-btn danger" onClick={async () => { try { await api(`/admin/ads/${a.id}`, { method: 'DELETE' }); load(); } catch {} }} aria-label={t('delete')}><Icon name="trash" size={18} /></button>
          </div>
        ))}
        {ads.length === 0 && <div className="empty-state"><div className="big">🚀</div><p>{lang === 'fa' ? 'تبلیغی نیست' : 'No ads yet'}</p></div>}
      </div>
    </>
  );
}

function BroadcastAdmin({ t, lang }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="card pad">
      <b>📢 {t('broadcast')}</b>
      <p style={{ color: 'var(--text2)', fontSize: 13.5, lineHeight: 1.8 }}>
        {lang === 'fa' ? 'پیام به کانال رسمی «زیرا چت | اطلاعیه‌ها» ارسال می‌شود و همه کاربران آن را در لیست گفتگو می‌بینند.' : 'The message is posted to the official ZiraChat announcements channel visible to everyone.'}
      </p>
      <div className="field"><label>{t('broadcastText')}</label>
        <textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="🎉 …" /></div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || !text.trim()} onClick={async () => {
        setBusy(true);
        try { await api('/admin/broadcast', { method: 'POST', body: { text } }); setText(''); toast(t('inserted'), 'megaphone'); }
        catch { toast(t('errorGeneric'), 'x'); }
        finally { setBusy(false); }
      }}><Icon name="plane" size={17} /> {t('broadcastSend')}</button>
    </div>
  );
}

function ServerSettings({ t, lang, onChanged }) {
  const [s, setS] = useState(null);
  const [maxUp, setMaxUp] = useState('100');
  useEffect(() => {
    api('/admin/settings').then((r) => { setS(r.settings); setMaxUp(r.settings.max_upload_mb || '100'); }).catch(() => {});
  }, []);
  if (!s) return <div className="center-load"><div className="spinner" /></div>;
  async function patch(body) {
    try { const r = await api('/admin/settings', { method: 'PATCH', body }); setS(r.settings); toast(t('inserted'), 'check'); onChanged?.(); }
    catch { toast(t('errorGeneric'), 'x'); }
  }
  return (
    <>
      <div className="card">
        <div className="set-row" style={{ cursor: 'default' }}>
          <span className="set-ic" style={{ background: 'var(--accent-grad)' }}><Icon name="userPlus" size={19} /></span>
          <span style={{ flex: 1, fontWeight: 700 }}>{t('registrationOpen')}</span>
          <Switch on={s.registration_open === '1'} onChange={(v) => patch({ registration_open: v })} />
        </div>
        <div className="set-row" style={{ cursor: 'default' }}>
          <span className="set-ic" style={{ background: 'linear-gradient(135deg,#f39c12,#e67e22)' }}><Icon name="refresh" size={19} /></span>
          <span style={{ flex: 1, fontWeight: 700 }}>{t('maintenance')}</span>
          <Switch on={s.maintenance === '1'} onChange={(v) => patch({ maintenance: v })} />
        </div>
      </div>
      <div className="card pad">
        <div className="field"><label>{t('maxUpload')}</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input className="input" type="number" min="1" max="2000" value={maxUp} onChange={(e) => setMaxUp(e.target.value)} style={{ flex: 1 }} />
            <button className="btn btn-primary" onClick={() => patch({ max_upload_mb: Number(maxUp) })}>{t('save')}</button>
          </div>
        </div>
        <div className="kv"><span style={{ color: 'var(--text2)' }}>SMS.ir</span><b>{s ? '' : ''}{/* env below */}</b></div>
      </div>
      <EnvInfo />
    </>
  );
}
function EnvInfo() {
  const [env, setEnv] = useState(null);
  useEffect(() => { api('/admin/settings').then((r) => setEnv(r.env)).catch(() => {}); }, []);
  if (!env) return null;
  return (
    <div className="card pad">
      <b>🔧 {env.version}</b>
      <div className="kv"><span style={{ color: 'var(--text2)' }}>SMS.ir</span>{env.smsConfigured ? <span className="chip green">متصل</span> : <span className="chip amber">تنظیم نشده (حالت توسعه)</span>}</div>
      <div className="kv"><span style={{ color: 'var(--text2)' }}>Dev codes</span>{env.devCodes ? <span className="chip amber">فعال</span> : <span className="chip green">خاموش</span>}</div>
    </div>
  );
}
