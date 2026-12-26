"use client";

import React from "react";

export function ZirraLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <picture className={`inline-flex shrink-0 ${className}`}>
      <source srcSet="/icons/zirra-128.webp" type="image/webp" />
      <source srcSet="/icons/zirra-128.png" type="image/png" />
      <img
        src="/icons/zirra-logo.svg"
        alt="Zirra Chat"
        width={size}
        height={size}
        className="rounded-2xl object-cover shadow-sm"
        style={{ width: size, height: size }}
      />
    </picture>
  );
}

export function VerifiedBadge({ size = 15, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`inline-block shrink-0 ${className}`}
      aria-label="verified"
    >
      <path
        d="M12 2L14.8 4.4L18.4 4.1L19.6 7.5L22.5 9.8L21.3 13.3L22.5 16.8L19.6 19.1L18.4 22.5L14.8 22.2L12 24.6L9.2 22.2L5.6 22.5L4.4 19.1L1.5 16.8L2.7 13.3L1.5 9.8L4.4 7.5L5.6 4.1L9.2 4.4L12 2Z"
        transform="translate(0 -1.3) scale(0.95) translate(0.6 0.6)"
        fill="#0284c7"
      />
      <path d="M8.5 12.2L11 14.7L15.8 9.6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Avatar({
  name,
  url,
  color = "#0284c7",
  size = 44,
  online = false,
  secret = false,
  isBot = false,
}: {
  name: string;
  url?: string | null;
  color?: string;
  size?: number;
  online?: boolean;
  secret?: boolean;
  isBot?: boolean;
}) {
  const parts = (name || "Z").trim().split(/\s+/);
  const initials = parts.length >= 2 ? parts[0][0] + parts[1][0] : (parts[0]?.slice(0, 2) || "Z");
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {url ? (
        <img
          src={url}
          alt={name}
          className="h-full w-full rounded-full object-cover shadow-sm"
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center rounded-full font-bold text-white shadow-sm select-none"
          style={{
            background: `linear-gradient(135deg, ${color}, ${secret ? "#059669" : "#4f46e5"})`,
            fontSize: Math.max(12, Math.round(size * 0.36)),
          }}
        >
          {initials.toUpperCase()}
        </div>
      )}
      {online && (
        <span
          className="absolute bottom-0 left-0 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900"
          style={{ width: Math.max(10, size * 0.25), height: Math.max(10, size * 0.25) }}
        />
      )}
      {isBot && !online && (
        <span className="absolute -bottom-0.5 -left-0.5 rounded-full bg-indigo-600 px-1 text-[9px] font-bold text-white">
          BOT
        </span>
      )}
    </div>
  );
}
