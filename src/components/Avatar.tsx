import { Bookmark, Layers3, Megaphone, Users, Code2 } from 'lucide-react';
import type { Chat } from '@/lib/types';

export default function Avatar({ chat, src, name = '', size = 46, online = false, className = '' }: { chat?: Chat; src?: string; name?: string; size?: number; online?: boolean; className?: string }) {
  const value = src || chat?.avatar || '';
  const label = name || chat?.name || '';
  const isImage = value.startsWith('/') || value.startsWith('http') || value.startsWith('data:');
  const icon = value === 'saved' ? <Bookmark size={size*.48} fill="currentColor" /> : value === 'design' ? <Layers3 size={size*.53} strokeWidth={1.8} /> : value === 'friends' ? <Users size={size*.5} /> : value === 'product' ? <Code2 size={size*.5} /> : value === 'channel' ? <Megaphone size={size*.5} /> : <span>{label.slice(0,1)}</span>;
  return <span className={`avatar avatar-${value.replace(/[^a-z]/g,'') || 'custom'} ${className}`} style={{width:size,height:size,minWidth:size,background:chat?.color || undefined}} aria-label={label}>{isImage ? <img src={value} alt={label} width={size} height={size} /> : icon}{online && <i className="online-dot" />}</span>;
}
