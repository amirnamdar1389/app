'use client';
import { ICON_PATHS } from '@/lib/iconPaths.js';

export function Logo({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={ICON_PATHS.plane.d} />
    </svg>
  );
}
export default function Icon({ name, size = 22, strokeWidth = 1.9, style }) {
  const p = ICON_PATHS[name];
  if (!p) return null;
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill={p.fill ? 'currentColor' : 'none'}
      stroke={p.fill ? 'none' : 'currentColor'} strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden="true"
    >
      <path d={p.d} />
    </svg>
  );
}
// Small verified badge (telegram style)
export function Verified({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="verified" style={{ flex: 'none' }}>
      <path fill="var(--accent)" d="M12 1.8 14.5 4l3.2-.3 1 3.1 2.9 1.5-1 3.1 1.6 2.8-2.3 2.3.3 3.2-3.1 1L15.6 23 12 21.5 8.4 23 6.9 20.8l-3.1-1 .3-3.2L1.8 14.3l1.6-2.8-1-3.1L5.3 6.9l1-3.1L9.5 4z" transform="scale(.92) translate(1,1)" />
      <path fill="#fff" d="m10.6 15.6-2.5-2.5 1.2-1.2 1.3 1.3 4-4 1.2 1.2z" />
    </svg>
  );
}
