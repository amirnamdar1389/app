"use client";

import React, { useState } from "react";

/**
 * Safe zero-dangerouslySetInnerHTML formatter supporting:
 * - **bold**
 * - _italic_
 * - `inline code`
 * - ||interactive spoiler||
 * - https:// safe links
 */
function SpoilerSpan({ text }: { text: string }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((r) => !r);
      }}
      title={revealed ? "" : "کلیک برای نمایش"}
      className={`cursor-pointer rounded px-1 transition ${
        revealed ? "bg-black/10" : "select-none bg-slate-800/80 text-transparent blur-[3px]"
      }`}
    >
      {text}
    </span>
  );
}

const TOKEN_RE = /(\*\*[^*]+\*\*|\|\|[^|]+\|\||`[^`]+`|_[^_]+_|https?:\/\/[^\s]+)/g;

export function RichText({ text }: { text: string }) {
  if (!text) return null;
  const parts = text.split(TOKEN_RE);

  return (
    <span className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
      {parts.map((part, idx) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          return <strong key={idx} className="font-bold">{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith("||") && part.endsWith("||") && part.length > 4) {
          return <SpoilerSpan key={idx} text={part.slice(2, -2)} />;
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return (
            <code
              key={idx}
              dir="ltr"
              className="rounded bg-black/10 px-1.5 py-0.5 font-mono text-[12px]"
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("_") && part.endsWith("_") && part.length > 2) {
          return <em key={idx} className="italic">{part.slice(1, -1)}</em>;
        }
        if (/^https?:\/\//.test(part)) {
          return (
            <a
              key={idx}
              href={part}
              target="_blank"
              rel="noopener noreferrer nofollow"
              onClick={(e) => e.stopPropagation()}
              className="underline decoration-current/60 underline-offset-2 hover:opacity-80"
            >
              {part}
            </a>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
}
