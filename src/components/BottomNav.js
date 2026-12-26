'use client';
import Icon from './icons.js';
import { faNum } from '@/lib/format.js';

const TABS = [
  { key: 'chats', icon: 'chat' },
  { key: 'calls', icon: 'phone' },
  { key: 'contacts', icon: 'users' },
  { key: 'stories', icon: 'play' },
  { key: 'settings', icon: 'gear' },
];

export default function BottomNav({ tab, onChange, t, lang, unreadTotal }) {
  const idx = Math.max(0, TABS.findIndex((x) => x.key === tab));
  return (
    <nav className="bottom-nav" style={{ '--idx': idx }} aria-label="main navigation">
      <span className="bn-indicator" />
      {TABS.map((x) => (
        <button
          key={x.key}
          className={'bn-item' + (x.key === tab ? ' on' : '')}
          onClick={() => onChange(x.key)}
          aria-label={t(x.key)}
        >
          <Icon name={x.icon} size={23} />
          <span>{t(x.key)}</span>
          {x.key === 'chats' && unreadTotal > 0 && (
            <span className="bn-badge">{faNum(unreadTotal > 99 ? '99+' : unreadTotal, lang)}</span>
          )}
        </button>
      ))}
    </nav>
  );
}
