"use client";

import React from "react";
import { MessageCircle, Newspaper, Settings, User as UserIcon } from "lucide-react";
import { User } from "@/lib/types";
import { Avatar } from "./ZirraLogo";

export type NavTab = "news" | "chats" | "settings" | "profile" | "contacts" | "calls" | "bots";

export function BottomNav({
  active,
  onChange,
  unreadTotal = 0,
  me,
}: {
  active: NavTab;
  onChange: (tab: NavTab) => void;
  unreadTotal?: number;
  me?: User | null;
}) {
  const items: { id: NavTab; label: string; icon?: React.ComponentType<any>; badge?: number; isProfile?: boolean }[] = [
    { id: "news", label: "اخبار", icon: Newspaper },
    { id: "chats", label: "گفتگوها", icon: MessageCircle, badge: unreadTotal },
    { id: "settings", label: "تنظیمات", icon: Settings },
    { id: "profile", label: "پروفایل", icon: UserIcon, isProfile: true },
  ];

  // Map secondary tabs back to their primary highlight
  const visualActive =
    active === "contacts" || active === "calls" || active === "bots" ? "chats" : active;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 md:static md:px-2 md:pb-3 md:pt-1">
      <nav
        aria-label="منوی اصلی"
        className="zirra-glass-pill pointer-events-auto flex w-full max-w-[360px] items-center justify-between gap-1 rounded-full p-1.5 transition-all duration-300"
      >
        {items.map((it) => {
          const Icon = it.icon || MessageCircle;
          const isActive = visualActive === it.id;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() => onChange(it.id)}
              className={`relative flex flex-1 flex-col items-center justify-center rounded-full py-1.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
                isActive
                  ? "bg-[var(--zirra-accent-soft)] text-[#2AABEE]"
                  : "text-[var(--zirra-text)]/75 hover:bg-black/5 dark:hover:bg-white/5"
              }`}
            >
              <div
                className={`relative flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isActive ? "-translate-y-0.5 scale-105" : ""
                }`}
              >
                {it.isProfile && me ? (
                  <div
                    className={`rounded-full p-[1.5px] transition ${
                      isActive ? "ring-2 ring-[#2AABEE]" : ""
                    }`}
                  >
                    <Avatar name={me.full_name} url={me.avatar_url} color={me.avatar_color} size={22} />
                  </div>
                ) : (
                  <Icon className="h-[21px] w-[21px]" strokeWidth={isActive ? 2.4 : 1.85} />
                )}

                {Boolean(it.badge && it.badge > 0) && (
                  <span className="absolute -top-1.5 -right-3 flex min-w-[18px] items-center justify-center rounded-full bg-[#2AABEE] px-1 text-[9.5px] font-bold leading-[15px] text-white shadow-md shadow-[#2AABEE]/40">
                    {it.badge! > 99 ? "99+" : it.badge}
                  </span>
                )}
              </div>
              <span
                className={`mt-0.5 text-[10px] leading-tight transition-all ${
                  isActive ? "font-bold text-[#2AABEE]" : "font-medium opacity-80"
                }`}
              >
                {it.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
