'use client';
import { useEffect } from 'react';
import { X } from 'lucide-react';

export default function Modal({ title, children, onClose, wide = false, className = '' }: { title: string; children: React.ReactNode; onClose: () => void; wide?: boolean; className?: string }) {
  useEffect(() => { const key=(e:KeyboardEvent)=>{if(e.key==='Escape') onClose();}; window.addEventListener('keydown',key); return ()=>window.removeEventListener('keydown',key); },[onClose]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><section className={`modal ${wide?'modal-wide':''} ${className}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="بستن"><X size={21}/></button></header>{children}</section></div>;
}
