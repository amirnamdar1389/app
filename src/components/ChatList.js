'use client';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Icon, { Logo, Verified } from './icons.js';
import { Avatar, ConfirmModal } from './ui.js';
import { StoriesRow } from './Stories.js';
import { api, toast } from '@/lib/api.js';
import { faNum, fmtChatTime } from '@/lib/format.js';

function useDebounced(v, ms = 300) {
  const [x, setX] = useState(v);
  useEffect(() => { const id = setTimeout(() => setX(v), ms); return () => clearTimeout(id); }, [v, ms]);
  return x;
}

function serviceText(m, t, lang) {
  const name = m.meta?.userName || '';
  const map = {
    fa: { created: 'گفتگو ساخته شد', joined: `${name} پیوست`, left: `${name} ترک کرد`, kicked: `${name} اخراج شد` },
    en: { created: 'Chat created', joined: `${name} joined`, left: `${name} left`, kicked: `${name} was removed` },
  };
  return (map[lang] || map.fa)[m.meta?.kind] || m.body || '';
}
export function msgPreview(m, t, lang) {
  if (!m) return '';
  if (m.deleted) return '🚫 ' + t('deletedMsg');
  if (m.type === 'service') return serviceText(m, t, lang);
  if (m.type === 'photo') return '📷 ' + (m.body || t('photoMsg'));
  if (m.type === 'video') return '🎬 ' + (m.body || t('videoMsg'));
  if (m.type === 'voice') return '🎙 ' + t('voiceMsg') + ' (' + faNum(Math.round(m.duration), lang) + ')';
  if (m.type === 'file') return '📎 ' + (m.fileName || t('fileMsg'));
  if (m.type === 'sticker') return m.body || '🌟';
  if (m.type === 'poll') return '📊 ' + (m.poll?.question || t('pollMsg'));
  if (m.type === 'location') return '📍 ' + t('locationMsg');
  if (m.type === 'contact') return '👤 ' + (m.meta?.name || t('contactMsg'));
  if (m.type === 'call') return (m.meta?.status === 'missed' || m.meta?.status === 'rejected' ? '📵 ' : '📞 ') + t('endedCall');
  return m.body || '';
}

const Row = memo(function Row({ chat, sel, t, lang, typingHere, onOpen, onMenu }) {
  const lm = chat.lastMessage;
  const otherTyping = typingHere && typingHere.length > 0;
  const isMuted = chat.muted;
  const senderPrefix = lm && chat.type === 'group' && !lm.mine && lm.sender ? lm.sender.name.split(' ')[0] + ': ' : '';
  const minePrefix = lm?.mine ? t('you') + ': ' : '';
  const preview = otherTyping
    ? <span className="preview typing">{t('typing')}</span>
    : chat.draft
      ? <span className="preview"><span style={{ color: 'var(--accent)', fontWeight: 700 }}>✏️ {lang === 'fa' ? 'پیش‌نویس: ' : 'Draft: '}</span>{chat.draft}</span>
      : <span className="preview">{senderPrefix}{minePrefix}{msgPreview(lm, t, lang)}</span>;
  const displayTitle = chat.type === 'saved' ? t('savedMessages') : (chat.titleOverride || chat.title);
  const verified = chat.type === 'channel' && (chat.username === 'onegram' || chat.ownerId === 1 && chat.username === 'onegram');
  return (
    <div
      className={'chat-row' + (sel ? ' sel' : '')}
      onClick={() => onOpen(chat)}
      onContextMenu={(e) => { e.preventDefault(); onMenu(chat, e.clientX, e.clientY); }}
      role="button" tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(chat)}
    >
      <Avatar
        user={chat.type === 'saved' ? { name: '🔖' } : chat.type === 'dm' ? chat.otherUser : { name: displayTitle, avatarUrl: chat.avatarUrl, id: chat.id }}
        size={52} showOnline={chat.type === 'dm'} online={chat.otherUser?.online}
        style={chat.type === 'saved' ? { background: 'var(--accent-grad)' } : undefined}
      />
      <div className="row-main">
        <div className="row-top">
          <span className="row-title">{displayTitle}</span>
          {verified && <Verified size={16} />}
          {chat.pinnedAt > 0 && <span style={{ color: 'var(--text2)', display: 'grid' }}><Icon name="pin" size={14} /></span>}
          <span className={'row-time' + (chat.unread > 0 ? ' unread-time' : '')}>
            {lm ? fmtChatTime(lm.createdAt, lang) : ''}
          </span>
        </div>
        <div className="row-sub">
          {preview}
          {lm?.mine && !otherTyping && (
            <span style={{ color: chat.unread === 0 ? 'var(--accent)' : 'var(--text2)' }}>
              <Icon name={chat.unread === 0 ? 'checkDouble' : 'check'} size={16} />
            </span>
          )}
          {isMuted && <Icon name="bellOff" size={15} />}
          {chat.unread > 0 && <span className={'unread-badge' + (isMuted ? ' muted' : '')}>{faNum(chat.unread, lang)}</span>}
        </div>
      </div>
    </div>
  );
});

export default function ChatList({
  me, chats, ads, t, lang, selectedChatId, typingMap,
  onOpenChat, onOpenDm, onChanged,
  storyGroups, onOpenStory, onCreateStory,
  onNewDm, onNewGroup, onNewChannel, onOpenSettings, onOpenAdmin, onOpenSaved,
}) {
  const [query, setQuery] = useState('');
  const dq = useDebounced(query);
  const [results, setResults] = useState(null);
  const [folder, setFolder] = useState('all');
  const [showArchived, setShowArchived] = useState(false);
  const [menu, setMenu] = useState(null); // {chat,x,y}
  const [confirmClear, setConfirmClear] = useState(null);
  const [fabOpen, setFabOpen] = useState(false);
  const adImpressions = useRef(new Set());

  useEffect(() => {
    if (!dq.trim()) { setResults(null); return; }
    let alive = true;
    api(`/search/global?q=${encodeURIComponent(dq.trim())}`)
      .then((r) => { if (alive) setResults(r); })
      .catch(() => {});
    return () => { alive = false; };
  }, [dq]);

  useEffect(() => {
    for (const ad of ads || []) {
      if (!adImpressions.current.has(ad.id)) {
        adImpressions.current.add(ad.id);
        api(`/ads/${ad.id}/impression`, { method: 'POST', body: {} }).catch(() => {});
      }
    }
  }, [ads]);

  const sorted = useMemo(() => {
    const arr = [...chats];
    return arr.sort((a, b) => ((b.pinnedAt || 0) - (a.pinnedAt || 0)) || ((b.lastActivityAt || 0) - (a.lastActivityAt || 0)));
  }, [chats]);

  const archived = sorted.filter((c) => c.archived);
  const folders = [
    ['all', t('folderAll')], ['personal', t('folderPersonal')], ['groups', t('folderGroups')],
    ['channels', t('folderChannels')], ['unread', t('folderUnread')], ['saved', t('folderSaved')],
  ];
  const filtered = sorted.filter((c) => {
    if (showArchived) return c.archived;
    if (c.archived) return false;
    switch (folder) {
      case 'personal': return c.type === 'dm';
      case 'groups': return c.type === 'group';
      case 'channels': return c.type === 'channel';
      case 'unread': return c.unread > 0;
      case 'saved': return c.type === 'saved';
      default: return true;
    }
  });

  async function patchChat(chat, patch) {
    try {
      await api(`/chats/${chat.id}`, { method: 'PATCH', body: patch });
      onChanged?.();
    } catch { toast(t('errorGeneric'), 'x'); }
  }
  async function menuAction(act) {
    const chat = menu?.chat;
    setMenu(null);
    if (!chat) return;
    if (act === 'pin') patchChat(chat, { pinned: !chat.pinnedAt });
    else if (act === 'mute') patchChat(chat, { muted: !chat.muted });
    else if (act === 'archive') patchChat(chat, { archived: !chat.archived });
    else if (act === 'read') { try { await api(`/chats/${chat.id}/read`, { method: 'POST', body: {} }); onChanged?.(); } catch {} }
    else if (act === 'clear') setConfirmClear(chat);
    else if (act === 'leave') {
      try {
        if (chat.myRole === 'owner' && chat.type !== 'dm') await api(`/chats/${chat.id}`, { method: 'DELETE' });
        else await api(`/chats/${chat.id}/members/${me.id}`, { method: 'DELETE' });
        onChanged?.(); toast(t('leftGroup'), 'check');
      } catch { toast(t('errorGeneric'), 'x'); }
    }
  }
  async function openAd(ad) {
    try { const r = await api(`/ads/${ad.id}/click`, { method: 'POST', body: {} }); if (r.linkUrl) window.open(r.linkUrl, '_blank', 'noopener'); }
    catch { if (ad.linkUrl) window.open(ad.linkUrl, '_blank', 'noopener'); }
  }

  const searchOpen = results && dq.trim().length >= 1;
  return (
    <>
      <div className="side-head">
        <div className="logo-mini"><span className="logo-badge"><Logo size={19} /></span><span className="desktop-only">{t('appName')}</span></div>
        <div className="searchbox" style={{ position: 'relative' }}>
          <Icon name="search" size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchPlaceholder')} aria-label={t('search')} />
          {query && <button onClick={() => setQuery('')} aria-label="clear"><Icon name="x" size={16} /></button>}
          {searchOpen && (
            <div className="pop-menu" style={{ top: 'calc(100% + 6px)', insetInline: 0, maxHeight: '55dvh', overflowY: 'auto' }}>
              {!results.users.length && !results.chats.length && !results.messages.length && (
                <div style={{ padding: 12, color: 'var(--text2)', fontSize: 13 }}>{t('noResult')}</div>
              )}
              {results.users.map((u) => (
                <button key={'u' + u.id} onClick={() => { setResults(null); setQuery(''); onOpenDm(u); }}>
                  <Avatar user={u} size={34} /> <span><b>{u.name}</b><br /><small style={{ color: 'var(--text2)' }}>@{u.username || '—'}</small></span>
                </button>
              ))}
              {results.chats.map((ch) => (
                <button key={'c' + ch.id} onClick={() => { setResults(null); setQuery(''); onOpenChat(ch); }}>
                  <Avatar user={{ name: ch.title, avatarUrl: ch.avatarUrl, id: ch.id }} size={34} /> <span><b>{ch.title}</b><br /><small style={{ color: 'var(--text2)' }}>{ch.type}</small></span>
                </button>
              ))}
              {results.messages.slice(0, 8).map((m) => (
                <button key={'m' + m.id} onClick={() => { setResults(null); setQuery(''); const ch = chats.find((x) => x.id === m.chatId); if (ch) onOpenChat(ch, m.id); }}>
                  <span style={{ fontSize: 18 }}>💬</span>
                  <span style={{ minWidth: 0 }}><b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.body}</b><small style={{ color: 'var(--text2)' }}>{m.sender?.name || ''}</small></span>
                </button>
              ))}
            </div>
          )}
        </div>
        {me?.isAdmin && (
          <button className="icon-btn" onClick={onOpenAdmin} aria-label={t('admin')} title={t('admin')}><Icon name="shield" size={21} /></button>
        )}
      </div>

      <StoriesRow me={me} groups={storyGroups || []} onOpen={onOpenStory} onCreate={onCreateStory} t={t} />

      <div className="folder-tabs">
        {folders.map(([k, l]) => (
          <button key={k} className={'folder-chip' + (folder === k && !showArchived ? ' on' : '')}
            onClick={() => { setFolder(k); setShowArchived(false); }}>{l}</button>
        ))}
      </div>

      <div className="chat-list">
        {archived.length > 0 && !showArchived && (
          <div className="archive-row" onClick={() => setShowArchived(true)}>
            <span className="archive-ic"><Icon name="archive" size={22} /></span>
            <span style={{ flex: 1 }}>{t('archived')}</span>
            {archived.some((c) => c.unread > 0) && <span className="unread-badge">{faNum(archived.reduce((s, c) => s + c.unread, 0), lang)}</span>}
          </div>
        )}
        {showArchived && (
          <div className="archive-row" onClick={() => setShowArchived(false)}>
            <span className="archive-ic"><Icon name="back" size={20} /></span>
            <span>{lang === 'fa' ? 'بازگشت به گفتگوها' : 'Back to chats'}</span>
          </div>
        )}

        {!showArchived && folder === 'all' && ads?.[0] && (
          <div className="sponsored" onClick={() => openAd(ads[0])}>
            {ads[0].imageUrl ? <img src={ads[0].imageUrl} alt="" /> : (
              <span className="avatar" style={{ width: 46, height: 46, background: 'var(--accent-grad)', fontSize: 20 }}>🚀</span>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: 14 }}>{ads[0].title}</b>
              <div style={{ fontSize: 12.5, color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ads[0].body}</div>
            </div>
            <span className="sp-badge">{t('sponsored')}</span>
          </div>
        )}

        {filtered.length === 0 && (
          <div className="empty-state" style={{ paddingTop: 30 }}>
            <div className="big">💬</div>
            <p>{lang === 'fa' ? 'گفتگویی اینجا نیست' : 'No chats here'}</p>
            <button className="btn btn-primary" onClick={onNewDm}><Icon name="plus" size={16} /> {t('newMessage')}</button>
          </div>
        )}
        {filtered.map((chat) => (
          <Row
            key={chat.id} chat={chat} sel={chat.id === selectedChatId} t={t} lang={lang}
            typingHere={typingMap?.[chat.id]}
            onOpen={(ch) => onOpenChat(ch)}
            onMenu={(ch, x, y) => setMenu({ chat: ch, x, y })}
          />
        ))}
      </div>

      {/* compose FAB */}
      <div className={'fab-wrap' + (fabOpen ? ' open' : '')}>
        <button className="fab-opt" style={{ transitionDelay: fabOpen ? '.12s' : '0s' }} onClick={() => { setFabOpen(false); onNewChannel(); }}>
          <span className="avatar" style={{ background: 'linear-gradient(135deg,#f39c12,#e74c3c)' }}><Icon name="megaphone" size={16} /></span> {t('newChannel')}
        </button>
        <button className="fab-opt" style={{ transitionDelay: fabOpen ? '.06s' : '0s' }} onClick={() => { setFabOpen(false); onNewGroup(); }}>
          <span className="avatar" style={{ background: 'linear-gradient(135deg,#7b6cf0,#4a3aff)' }}><Icon name="users" size={16} /></span> {t('newGroup')}
        </button>
        <button className="fab-opt" onClick={() => { setFabOpen(false); onNewDm(); }}>
          <span className="avatar" style={{ background: 'var(--accent-grad)' }}><Icon name="userPlus" size={16} /></span> {t('newMessage')}
        </button>
        <button className="fab" onClick={() => setFabOpen(!fabOpen)} aria-label={t('newMessage')}>
          <Icon name={fabOpen ? 'x' : 'edit'} size={24} />
        </button>
      </div>

      {menu && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 79 }} onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="pop-menu" style={{ position: 'fixed', top: menu.y, insetInlineStart: Math.min(menu.x, window.innerWidth - 220), zIndex: 80 }}>
            <button onClick={() => menuAction('pin')}><Icon name="pin" size={18} /> {menu.chat.pinnedAt ? t('unpin') : t('pin')}</button>
            <button onClick={() => menuAction('mute')}><Icon name={menu.chat.muted ? 'bell' : 'bellOff'} size={18} /> {menu.chat.muted ? t('unmute') : t('mute')}</button>
            <button onClick={() => menuAction('archive')}><Icon name="archive" size={18} /> {menu.chat.archived ? (lang === 'fa' ? 'خروج از آرشیو' : 'Unarchive') : t('archived')}</button>
            <button onClick={() => menuAction('read')}><Icon name="checkDouble" size={18} /> {lang === 'fa' ? 'خوانده‌شده' : 'Mark as read'}</button>
            <button className="danger" onClick={() => menuAction('clear')}><Icon name="trash" size={18} /> {t('clearHistory')}</button>
            {menu.chat.type !== 'saved' && <button className="danger" onClick={() => menuAction('leave')}><Icon name="logout" size={18} /> {t('leave')}</button>}
          </div>
        </>
      )}

      <ConfirmModal
        open={!!confirmClear} onClose={() => setConfirmClear(null)} title={t('clearHistory')}
        text={t('deleteChatConfirm')} confirmLabel={t('delete')} danger lang={lang}
        onConfirm={async () => { try { await api(`/chats/${confirmClear.id}/clear`, { method: 'POST', body: {} }); onChanged?.(); } catch {} }}
      />
    </>
  );
}
