"use client";

import React from "react";
import { Bot, MessageCircle, Phone, Settings, Users } from "lucide-react";

export type NavTab = "chats" | "contacts" | "calls" | "bots" | "settings";

export function BottomNav({
  active,
  onChange,
  unreadTotal = 0,
}: {
  active: NavTab;
  onChange: (tab: NavTab) => void;
  unreadTotal?: number;
}) {
  const items: { id: NavTab; label: string; icon: React.ComponentType<any>; badge?: number }[] = [
    { id: "chats", label: "چت‌ها", icon: MessageCircle, badge: unreadTotal },
    { id: "contacts", label: "مخاطبین", icon: Users },
    { id: "calls", label: "تماس‌ها", icon: Phone },
    { id: "bots", label: "ربات‌ساز", icon: Bot },
    { id: "settings", label: "تنظیمات", icon: Settings },
  ];

  return (
    <div className="zirra-glass border-t border-[var(--zirra-border)] px-2 py-1.5">
      <div className="mx-auto flex max-w-md items-center justify-between gap-1">
        {items.map((it) => {
          const Icon = it.icon;
          const isActive = active === it.id;
          return (
            <button
              key={it.id}
              onClick={() => onChange(it.id)}
              className={`relative flex flex-1 flex-col items-center justify-center rounded-2xl py-1.5 transition-all duration-300 ${
                isActive
                  ? "bg-gradient-to-l from-sky-500/15 to-indigo-500/15 text-sky-600 dark:text-sky-400"
                  : "text-[var(--zirra-muted)] hover:text-[var(--zirra-text)]"
              }`}
            >
              <div className={`relative transition-transform duration-300 ${isActive ? "-translate-y-0.5 scale-110" : ""}`}>
                <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 1.9} />
                {Boolean(it.badge && it.badge > 0) && (
                  <span className="absolute -top-1.5 -right-2.5 flex min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-white shadow">
                    {it.badge! > 99 ? "99+" : it.badge}
                  </span>
                )}
              </div>
              <span className={`mt-0.5 text-[10px] font-medium transition-all ${isActive ? "font-bold" : "opacity-80"}`}>
                {it.label}
              </span>
              {isActive && (
                <span className="absolute bottom-0 h-0.5 w-6 rounded-full bg-gradient-to-l from-sky-500 to-indigo-500 transition-all duration-300" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
