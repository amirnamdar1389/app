'use client';
import { useEffect, useState } from 'react';
import Icon from './icons.js';
import { avatarGrad, initials } from '@/lib/format.js';

export { default as Icon } from './icons.js';
export { Logo, Verified } from './icons.js';

export function Avatar({ user, name, avatarUrl, size = 48, online = false, showOnline = false, style }) {
  const n = name || user?.name || user?.display_name || '?';
  const src = avatarUrl || user?.avatarUrl || user?.avatar_url || null;
  const seed = user?.numericId || user?.id || n;
  const premium = !!(user && user.premium);
  return (
    <span className="avatar-wrap" style={{ width: size, height: size, ...style }}>
      <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.36, background: avatarGrad(seed), boxShadow: premium ? '0 0 0 2px var(--panel), 0 0 0 4px #f5b301, 0 0 12px rgba(245,179,1,.45)' : undefined }}>
        {src ? <img src={src} alt="" /> : initials(n)}
      </span>
      {showOnline && online && <span className="online-dot" />}
    </span>
  );
}

export function Switch({ on, onChange, disabled }) {
  return <button type="button" className={'switch' + (on ? ' on' : '')} disabled={disabled} onClick={() => onChange(!on)} aria-pressed={on} />;
}

export function Spinner({ label }) {
  return (
    <div className="center-load">
      <div className="spinner" />
      {label && <div style={{ marginTop: 12, color: 'var(--text2)', fontWeight: 700 }}>{label}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, icon, children, wide, footer }) {
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="modal-head">
          {icon && <span style={{ color: 'var(--accent)', display: 'grid' }}><Icon name={icon} size={24} /></span>}
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="close"><Icon name="x" size={20} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div style={{ padding: '0 18px 18px' }}>{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, onClose, title, text, confirmLabel, danger, onConfirm, lang }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} icon={danger ? 'trash' : 'shield'}>
      <p style={{ color: 'var(--text2)', lineHeight: 1.8, marginTop: 2 }}>{text}</p>
      <div style={{ display: 'flex', gap: 9, marginTop: 14 }}>
        <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>{lang === 'fa' ? 'انصراف' : 'Cancel'}</button>
        <button
          className={'btn ' + (danger ? 'btn-danger' : 'btn-primary')} style={{ flex: 1 }}
          disabled={busy}
          onClick={async () => { setBusy(true); try { await onConfirm(); onClose?.(); } finally { setBusy(false); } }}
        >{confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    const h = (e) => {
      const id = Math.random().toString(36).slice(2);
      setItems((v) => [...v.slice(-2), { id, ...e.detail }]);
      setTimeout(() => setItems((v) => v.filter((x) => x.id !== id)), 2800);
    };
    window.addEventListener('onegram-toast', h);
    return () => window.removeEventListener('onegram-toast', h);
  }, []);
  return (
    <div className="toasts">
      {items.map((x) => (
        <div key={x.id} className="toast"><Icon name={x.icon || 'check'} size={17} />{x.msg}</div>
      ))}
    </div>
  );
}

const EMOJI_CATS = [
  { key: 'face', icon: '😀', em: '😀 😃 😄 😁 😆 😅 🤣 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 😐 😑 😶 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐'.split(' ') },
  { key: 'gest', icon: '👋', em: '👋 🤚 🖐️ ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 💪 🦾'.split(' ') },
  { key: 'heart', icon: '❤️', em: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💟 ☮️ ⭐ 🔥 ✨ ⚡ 💥 🎉 🎊 🎈 🎁 🏆 🥇 👑 💎'.split(' ') },
  { key: 'animal', icon: '🐱', em: '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🙉 🙊 🐔 🐧 🐦 🦆 🦉 🦄 🐝 🦋 🐢 🐙 🦑 🐳 🐬 🐟 🦈'.split(' ') },
  { key: 'food', icon: '🍕', em: '🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥕 🌽 🌶️ 🍕 🍔 🍟 🌭 🍿 🍩 🍪 🎂 🍰 🍫 🍬 ☕ 🍷 🍺'.split(' ') },
  { key: 'act', icon: '⚽', em: '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏉 🎱 🏓 🏸 🥊 🥋 ⛳ 🚴 🏄 🏊 🤽 🧗 🚣 🎿 🎮 🎲 🎯 🎳 🎨 🎭 🎤 🎧 🎸 ⚽ 🏆 🥇 🥈 🥉'.split(' ') },
  { key: 'obj', icon: '🚗', em: '🚗 🚕 🚙 🚌 🚎 🏎️ 🚓 🚑 🚒 🚐 🛻 🚚 🚲 🛴 🏍️ 🚀 ✈️ 🚁 ⛵ 🚢 ⌚ 📱 💻 ⌨️ 📷 🎥 📺 ☎️ 🔑 💡 📚 ✏️ 📌 ✂️ 🔒'.split(' ') },
  { key: 'sym', icon: '🏳️', em: '🏳️ 🚩 🎌 🏴 ☠️ ☢️ ☣️ ⬆️ ⬇️ ➡️ ⬅️ ↗️ ↘️ ↙️ ↖️ ↕️ ↔️ ↩️ ↪️ ⤴️ ⤵️ 🔀 🔁 🔂 ▶️ ⏸️ ⏹️ ⏺️ ⏭️ ⏮️ ⏩ ⏪ ⏫ ⏬'.split(' ') },
];
export function EmojiPicker({ onPick }) {
  const [cat, setCat] = useState(0);
  return (
    <div>
      <div className="emoji-cats">
        {EMOJI_CATS.map((c, i) => (
          <button key={c.key} className={i === cat ? 'on' : ''} onClick={() => setCat(i)} aria-label={c.key}>{c.icon}</button>
        ))}
      </div>
      <div className="emoji-grid">
        {EMOJI_CATS[cat].em.map((e, i) => (
          <button key={i} onClick={() => onPick(e)}>{e}</button>
        ))}
      </div>
    </div>
  );
}
export const QUICK_REACTIONS = ['❤️', '👍', '🔥', '😂', '😮', '👏', '🙏', '😍'];
