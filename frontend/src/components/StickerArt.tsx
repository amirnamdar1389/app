"use client";

import React from "react";

export const STICKER_IDS = [
  "zirra-wave",
  "zirra-rocket",
  "zirra-shield",
  "zirra-spark",
  "zirra-coffee",
  "zirra-party",
] as const;

export function StickerArt({ id, size = 140 }: { id?: string | null; size?: number }) {
  switch (id) {
    case "zirra-wave":
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <circle cx="90" cy="90" r="78" fill="url(#sw-bg)" />
          <defs>
            <linearGradient id="sw-bg" x1="12" y1="12" x2="168" y2="168" gradientUnits="userSpaceOnUse">
              <stop stopColor="#38BDF8" />
              <stop offset="1" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <path d="M14 118C42 100 66 130 92 114C118 98 142 126 168 110V150C150 164 122 170 90 170C56 170 28 152 14 128V118Z" fill="#0EA5E9" />
          <circle cx="136" cy="52" r="20" fill="#FDE047" />
          <rect x="64" y="64" width="46" height="62" rx="23" transform="rotate(-18 64 64)" fill="#FACC15" stroke="#fff" strokeWidth="4" />
          <rect x="74" y="76" width="14" height="8" rx="3" fill="#0F172A" />
          <rect x="92" y="72" width="14" height="8" rx="3" fill="#0F172A" />
          <path d="M88 80L92 78" stroke="#0F172A" strokeWidth="3" />
          <path d="M82 96C88 104 100 102 104 92" stroke="#78350F" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M40 124L130 108" stroke="#EF4444" strokeWidth="10" strokeLinecap="round" />
          <path d="M42 128L128 112" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case "zirra-rocket":
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <circle cx="90" cy="90" r="76" fill="#0F172A" />
          <circle cx="42" cy="48" r="3" fill="#fff" />
          <circle cx="138" cy="44" r="2.5" fill="#7DD3FC" />
          <circle cx="146" cy="112" r="3" fill="#FDE047" />
          <path d="M90 28C116 52 122 86 116 118H64C58 86 64 52 90 28Z" fill="#F8FAFC" />
          <circle cx="90" cy="76" r="14" fill="#0284C7" stroke="#BAE6FD" strokeWidth="4" />
          <path d="M64 98L42 124L68 122Z" fill="#EF4444" />
          <path d="M116 98L138 124L112 122Z" fill="#EF4444" />
          <path d="M74 118C74 142 90 154 90 154C90 154 106 142 106 118H74Z" fill="#F59E0B" />
          <path d="M82 118C82 134 90 142 90 142C90 142 98 134 98 118H82Z" fill="#FEF08A" />
        </svg>
      );
    case "zirra-shield":
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <circle cx="90" cy="90" r="76" fill="#ECFDF5" />
          <path d="M90 26L144 48V90C144 126 120 148 90 160C60 148 36 126 36 90V48L90 26Z" fill="#10B981" stroke="#fff" strokeWidth="5" />
          <path d="M66 94L84 112L118 72" stroke="#fff" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "zirra-spark":
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <rect x="18" y="18" width="144" height="144" rx="40" fill="url(#sp-g)" />
          <defs>
            <linearGradient id="sp-g" x1="18" y1="18" x2="162" y2="162" gradientUnits="userSpaceOnUse">
              <stop stopColor="#6366F1" />
              <stop offset="1" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
          <path d="M52 58H128L66 122H128" stroke="#fff" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="136" cy="46" r="9" fill="#FDE047" />
        </svg>
      );
    case "zirra-coffee":
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <circle cx="90" cy="90" r="74" fill="#FEF3C7" />
          <path d="M46 82H124V116C124 134 110 146 92 146H78C60 146 46 134 46 116V82Z" fill="#78350F" />
          <path d="M124 90H136C146 90 152 96 152 106C152 116 146 122 136 122H124" stroke="#78350F" strokeWidth="10" />
          <path d="M70 64C64 54 76 46 70 36" stroke="#B45309" strokeWidth="6" strokeLinecap="round" />
          <path d="M98 64C92 54 104 46 98 36" stroke="#B45309" strokeWidth="6" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 180 180" fill="none" className="drop-shadow-md">
          <circle cx="90" cy="90" r="74" fill="#FDF2F8" />
          <path d="M44 138L72 52L130 110L44 138Z" fill="#F59E0B" stroke="#fff" strokeWidth="4" />
          <circle cx="118" cy="48" r="10" fill="#EC4899" />
          <circle cx="142" cy="76" r="8" fill="#06B6D4" />
          <rect x="78" y="30" width="12" height="12" rx="3" transform="rotate(20 78 30)" fill="#8B5CF6" />
          <circle cx="106" cy="144" r="9" fill="#10B981" />
        </svg>
      );
  }
}
