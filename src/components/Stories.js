'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Icon from './icons.js';
import { Avatar, Modal } from './ui.js';
import { api, toast, uploadFile } from '@/lib/api.js';
import { timeAgo, faNum } from '@/lib/format.js';

export function StoriesRow({ me, groups, onOpen, onCreate, t }) {
  const myGroup = groups.find((g) => g.user.id === me.id);
  const others = groups.filter((g) => g.user.id !== me.id);
  return (
    <div className="stories-row">
      <div className="story-item">
        <button className={'story-ring' + (myGroup?.seenAll ? ' seen' : '')} style={myGroup ? undefined : { background: 'var(--border)' }} onClick={() => (myGroup ? onOpen(groups.indexOf(myGroup)) : onCreate())} aria-label={t('addStory')}>
          <Avatar user={me} size={54} />
          <span className="story-add"><Icon name="plus" size={12} strokeWidth={3} /></span>
        </button>
        <span>{t('myStory')}</span>
      </div>
      {others.map((g) => (
        <div className="story-item" key={g.user.id}>
          <button className={'story-ring' + (g.seenAll ? ' seen' : '')} onClick={() => onOpen(groups.indexOf(g))} aria-label={g.user.name}>
            <Avatar user={g.user} size={54} />
          </button>
          <span>{g.user.name.split(' ')[0]}</span>
        </div>
      ))}
    </div>
  );
}

export function StoryViewer({ groups, startIndex, me, t, lang, onClose, onReply, onChanged }) {
  const [gi, setGi] = useState(startIndex || 0);
  const [si, setSi] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [reply, setReply] = useState('');
  const [viewers, setViewers] = useState(null);
  const videoRef = useRef(null);
  const group = groups[gi];
  const story = group?.stories[si];
  const duration = story?.type === 'video' ? 30 : 5;

  const markViewed = useCallback(async (st) => {
    if (!st || st.userId === me.id) return;
    try { await api(`/stories/${st.id}/view`, { method: 'POST', body: {} }); } catch {}
  }, [me.id]);

  useEffect(() => { setElapsed(0); setViewers(null); if (story) markViewed(story); }, [gi, si, story?.id]); // eslint-disable-line
  useEffect(() => {
    const id = setInterval(() => setElapsed((e) => e + 0.05), 50);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (elapsed >= duration) next();
  }, [elapsed]); // eslint-disable-line

  function next() {
    if (!group) return;
    if (si < group.stories.length - 1) setSi(si + 1);
    else if (gi < groups.length - 1) { setGi(gi + 1); setSi(0); }
    else onClose();
  }
  function prev() {
    if (si > 0) setSi(si - 1);
    else if (gi > 0) { setGi(gi - 1); setSi(groups[gi - 1].stories.length - 1); }
    else setElapsed(0);
  }
  if (!group || !story) return null;
  const mine = story.userId === me.id;
  const progress = Math.min(1, elapsed / duration);

  async function sendReply() {
    if (!reply.trim()) return;
    await onReply(group.user, reply.trim());
    setReply('');
    toast(lang === 'fa' ? 'پاسخ ارسال شد 💬' : 'Reply sent 💬', 'chat');
  }
  async function showViewers() {
    try { const r = await api(`/stories/${story.id}/views`); setViewers(r.users); } catch { toast(t('errorGeneric'), 'x'); }
  }
  async function del() {
    try { await api(`/stories/${story.id}`, { method: 'DELETE' }); toast(lang === 'fa' ? 'استوری حذف شد' : 'Story deleted', 'trash'); onChanged?.(); onClose(); } catch {}
  }

  return (
    <div className="story-viewer" onMouseDown={(e) => { if (e.target.classList.contains('story-viewer')) onClose(); }}>
      <div className={'story-frame ' + (story.type === 'text' ? story.bg : '')} style={story.type !== 'text' ? { background: '#000' } : undefined}>
        {story.type === 'photo' && story.mediaUrl && <img src={story.mediaUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
        {story.type === 'video' && (
          <video ref={videoRef} src={story.mediaUrl} autoPlay muted playsInline
            onLoadedMetadata={(e) => { /* duration handled by timer cap */ }} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        )}
        {story.type === 'text' && <div className="story-body-txt">{story.body}</div>}
        {story.type !== 'text' && story.body && (
          <div style={{ position: 'absolute', bottom: 84, insetInline: 16, color: '#fff', fontWeight: 700, fontSize: 16, textShadow: '0 2px 12px rgba(0,0,0,.6)', zIndex: 4 }}>{story.body}</div>
        )}
        <div className="story-segs">
          {group.stories.map((s, i) => (
            <i key={s.id}><b style={{ transform: `scaleX(${i < si ? 1 : i === si ? progress : 0})` }} /></i>
          ))}
        </div>
        <div className="story-head">
          <Avatar user={group.user} size={38} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="nm">{group.user.name}</div>
            <div className="tm">{timeAgo(story.createdAt, lang)}</div>
          </div>
          {mine && (
            <>
              <button className="icon-btn" style={{ color: '#fff', background: 'rgba(255,255,255,.18)' }} onClick={showViewers} aria-label={t('seenBy')}><Icon name="eye" size={19} /></button>
              <button className="icon-btn" style={{ color: '#fff', background: 'rgba(255,255,255,.18)' }} onClick={del} aria-label={t('delete')}><Icon name="trash" size={18} /></button>
            </>
          )}
          <button className="icon-btn" style={{ color: '#fff', background: 'rgba(255,255,255,.18)' }} onClick={onClose} aria-label="close"><Icon name="x" size={20} /></button>
        </div>
        <button className="story-tap r" onClick={prev} aria-label="previous" />
        <button className="story-tap l" onClick={next} aria-label="next" />
        {!mine && (
          <div className="story-reply">
            <input value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t('replyStory')}
              onKeyDown={(e) => e.key === 'Enter' && sendReply()} />
            <button className="icon-btn" style={{ background: 'var(--accent)', color: '#fff', width: 46, height: 46 }} onClick={sendReply} aria-label={t('send')}><Icon name="plane" size={20} /></button>
          </div>
        )}
      </div>
      <Modal open={!!viewers} onClose={() => setViewers(null)} title={t('seenBy')} icon="eye">
        {viewers?.length === 0 && <p style={{ color: 'var(--text2)' }}>{lang === 'fa' ? 'هنوز کسی ندیده است.' : 'No one has seen it yet.'}</p>}
        {viewers?.map((u) => (
          <div key={u.id} className="member-row"><Avatar user={u} size={42} /><b>{u.name}</b></div>
        ))}
      </Modal>
    </div>
  );
}

export function StoryComposer({ open, onClose, t, lang, onPublished }) {
  const [mode, setMode] = useState('text');
  const [text, setText] = useState('');
  const [bg, setBg] = useState('grad1');
  const [mediaUrl, setMediaUrl] = useState(null);
  const [mediaName, setMediaName] = useState('');
  const [audience, setAudience] = useState('all');
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const fileRef = useRef(null);

  async function pickFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    try {
      const r = await uploadFile(f, setProg);
      setMediaUrl(r.url); setMediaName(f.name);
      setMode(r.kind === 'video' ? 'video' : 'photo');
    } catch { toast(lang === 'fa' ? 'آپلود ناموفق بود' : 'Upload failed', 'x'); }
    finally { setBusy(false); }
  }
  async function publish() {
    setBusy(true);
    try {
      await api('/stories', { method: 'POST', body: { type: mode === 'text' ? 'text' : mode, mediaUrl, body: text.slice(0, 700), bg, audience } });
      toast(lang === 'fa' ? 'استوری منتشر شد 🌟' : 'Story published 🌟', 'star');
      onClose();
      setText(''); setMediaUrl(null); setProg(0);
      onPublished?.();
    } catch (e) { toast(e.code || 'error', 'x'); }
    finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('addStory')} icon="play">
      <div className="seg" style={{ marginBottom: 14 }}>
        {[['text', t('textStory')], ['photo', t('photoStory')], ['video', t('videoMsg')]].map(([k, l]) => (
          <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>
        ))}
      </div>
      {mode === 'text' ? (
        <>
          <div className={'story-frame ' + bg} style={{ position: 'relative', width: '100%', height: 220, marginBottom: 12 }}>
            <div className="story-body-txt" style={{ position: 'absolute', padding: 24 }}>{text || t('storyYourText')}</div>
          </div>
          <div className="field"><textarea className="input" maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('storyYourText')} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 8, marginBottom: 14 }}>
            {['grad1', 'grad2', 'grad3', 'grad4', 'grad5', 'grad6'].map((g) => (
              <button key={g} className={'bg-pick ' + g + (bg === g ? ' on' : '')} onClick={() => setBg(g)} aria-label={g} />
            ))}
          </div>
        </>
      ) : (
        <>
          <input ref={fileRef} type="file" accept={mode === 'photo' ? 'image/*' : 'video/*'} hidden onChange={pickFile} />
          {mediaUrl ? (
            <div style={{ borderRadius: 16, overflow: 'hidden', marginBottom: 12, maxHeight: 240, background: '#000' }}>
              {mode === 'video' ? <video src={mediaUrl} controls style={{ width: '100%', maxHeight: 240 }} /> : <img src={mediaUrl} alt="" style={{ width: '100%', maxHeight: 240, objectFit: 'cover' }} />}
            </div>
          ) : (
            <button className="btn btn-ghost" style={{ width: '100%', padding: 22, marginBottom: 12 }} onClick={() => fileRef.current?.click()}>
              <Icon name={mode === 'photo' ? 'image' : 'video'} size={26} /> {lang === 'fa' ? 'انتخاب از گالری' : 'Choose from gallery'}
            </button>
          )}
          {busy && prog > 0 && <div style={{ height: 8, borderRadius: 6, background: 'var(--panel2)', marginBottom: 12, overflow: 'hidden' }}><div style={{ height: '100%', width: prog + '%', background: 'var(--accent-grad)', transition: 'width .2s' }} /></div>}
          <div className="field"><label>{lang === 'fa' ? 'زیرنویس (اختیاری)' : 'Caption (optional)'}</label>
            <input className="input" maxLength={120} value={text} onChange={(e) => setText(e.target.value)} placeholder="…" /></div>
        </>
      )}
      <div className="field">
        <label>{t('storyAudience')}</label>
        <div className="seg">
          <button className={audience === 'all' ? 'on' : ''} onClick={() => setAudience('all')}>{t('everyone')}</button>
          <button className={audience === 'contacts' ? 'on' : ''} onClick={() => setAudience('contacts')}>{t('contactsOnly')}</button>
        </div>
      </div>
      <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy || (mode === 'text' ? !text.trim() : !mediaUrl)} onClick={publish}>
        {t('publish')} <Icon name="plane" size={17} />
      </button>
    </Modal>
  );
}

export function StoriesPage({ me, groups, onOpen, onCreate, onRefresh, t, lang }) {
  return (
    <div className="page-scroll">
      <div className="page-inner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <h2 style={{ margin: 0, flex: 1 }}>🌟 {t('stories')}</h2>
          <button className="icon-btn" onClick={onRefresh} aria-label="refresh"><Icon name="refresh" size={20} /></button>
          <button className="btn btn-primary" onClick={onCreate}><Icon name="plus" size={17} /> {t('addStory')}</button>
        </div>
        {groups.length === 0 && (
          <div className="empty-state"><div className="big">📖</div><p>{t('noStories')}</p></div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(130px,1fr))', gap: 12 }}>
          {groups.map((g, i) => {
            const first = g.stories[0];
            return (
              <button key={g.user.id} onClick={() => onOpen(i)} style={{ textAlign: 'center' }}>
                <div className={'story-ring' + (g.seenAll ? ' seen' : '')} style={{ width: 86, height: 86, margin: '0 auto' }}>
                  <Avatar user={g.user} size={80} />
                </div>
                <div style={{ fontWeight: 800, marginTop: 6, fontSize: 14 }}>{g.user.name}</div>
                <div style={{ color: 'var(--text2)', fontSize: 12 }}>{faNum(g.stories.length, lang)} {lang === 'fa' ? 'استوری' : 'stories'} · {timeAgo(first.createdAt, lang)}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
