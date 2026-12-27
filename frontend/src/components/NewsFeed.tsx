"use client";

import React, { useEffect, useState } from "react";
import { ArrowUpRight, Eye, Heart, Newspaper, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { apiFetch, formatTimeFa } from "@/lib/api";
import { RichText } from "./RichText";
import { Avatar, VerifiedBadge } from "./ZirraLogo";

interface FeedPost {
  id: number;
  chat_id: number;
  channel_title: string;
  channel_username?: string | null;
  channel_avatar_color: string;
  channel_avatar_url?: string | null;
  channel_verified: boolean;
  is_subscribed: boolean;
  type: string;
  text: string;
  media_url?: string | null;
  media_mime?: string | null;
  views_count: number;
  created_at?: string | null;
}

export function NewsFeed({ onOpenChannel }: { onOpenChannel: (chatId: number) => void }) {
  const [scope, setScope] = useState<"for_you" | "subscribed">("for_you");
  const [query, setQuery] = useState("");
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [liked, setLiked] = useState<Record<number, boolean>>({});

  async function loadFeed(activeScope = scope, activeQuery = query) {
    setLoading(true);
    try {
      const res = await apiFetch<{ posts: FeedPost[] }>(
        `/api/v1/chats/news/feed?scope=${encodeURIComponent(activeScope)}&q=${encodeURIComponent(activeQuery)}`
      );
      setPosts(res.posts || []);
    } catch {
      setPosts([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadFeed(scope, query);
  }, [scope]);

  return (
    <div className="flex h-full flex-col bg-[var(--zirra-bg)]">
      {/* Floating Header inspired by modern Telegram News Feed */}
      <div className="sticky top-0 z-10 px-3 pt-3 pb-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => loadFeed(scope, query)}
            title="تازه‌سازی"
            className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>

          {/* Segmented Pill Switcher */}
          <div className="zirra-glass-pill flex items-center rounded-full p-1">
            <button
              type="button"
              onClick={() => setScope("for_you")}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-300 ${
                scope === "for_you"
                  ? "bg-[var(--zirra-accent-soft)] text-[#2AABEE]"
                  : "text-[var(--zirra-muted)] hover:text-[var(--zirra-text)]"
              }`}
            >
              برای شما
            </button>
            <button
              type="button"
              onClick={() => setScope("subscribed")}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all duration-300 ${
                scope === "subscribed"
                  ? "bg-[var(--zirra-accent-soft)] text-[#2AABEE]"
                  : "text-[var(--zirra-muted)] hover:text-[var(--zirra-text)]"
              }`}
            >
              اضافه شده
            </button>
          </div>

          <button
            type="button"
            onClick={() => setScope((s) => (s === "for_you" ? "subscribed" : "for_you"))}
            title="تغییر فیلتر"
            className="zirra-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--zirra-text)] transition active:scale-95"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>

        {/* Search pill */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadFeed(scope, query);
          }}
          className="mt-2.5 flex items-center gap-2 rounded-full border border-[var(--zirra-border)] bg-[var(--zirra-surface)] px-3.5 py-2 shadow-sm"
        >
          <Search className="h-4 w-4 text-[var(--zirra-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در خبرها و پست‌های کانال‌ها..."
            className="flex-1 bg-transparent text-xs outline-none placeholder:text-[var(--zirra-muted)]"
          />
        </form>
      </div>

      {/* Feed Stream */}
      <div className="flex-1 overflow-y-auto px-3 pb-24 md:pb-6">
        {loading && posts.length === 0 ? (
          <div className="flex flex-col gap-3 pt-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="zirra-card animate-pulse rounded-3xl p-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-[var(--zirra-surface-2)]" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-28 rounded bg-[var(--zirra-surface-2)]" />
                    <div className="h-2.5 w-16 rounded bg-[var(--zirra-surface-2)]" />
                  </div>
                </div>
                <div className="mt-3 space-y-2">
                  <div className="h-3 w-full rounded bg-[var(--zirra-surface-2)]" />
                  <div className="h-3 w-3/4 rounded bg-[var(--zirra-surface-2)]" />
                </div>
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="zirra-card mt-8 flex flex-col items-center rounded-3xl p-8 text-center">
            <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--zirra-accent-soft)] text-[#2AABEE]">
              <Newspaper className="h-7 w-7" />
            </div>
            <div className="text-sm font-bold">پستی برای نمایش وجود ندارد</div>
            <p className="mt-1 text-xs text-[var(--zirra-muted)]">
              با عضویت در کانال‌ها یا انتشار پست جدید، تازه‌ترین خبرها اینجا نمایش داده می‌شوند.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pt-1">
            {posts.map((p) => {
              const isLiked = !!liked[p.id];
              return (
                <article
                  key={p.id}
                  className="zirra-card animate-float-in overflow-hidden rounded-3xl p-4 transition hover:shadow-md"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenChannel(p.chat_id)}
                      className="flex min-w-0 items-center gap-2.5 text-right"
                    >
                      <Avatar
                        name={p.channel_title}
                        url={p.channel_avatar_url}
                        color={p.channel_avatar_color}
                        size={40}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 truncate text-sm font-bold text-[#2AABEE]">
                          <span className="truncate">{p.channel_title}</span>
                          {p.channel_verified && <VerifiedBadge size={14} />}
                        </div>
                        <div className="flex items-center gap-2 text-[10.5px] text-[var(--zirra-muted)]">
                          <span>{formatTimeFa(p.created_at)}</span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-0.5">
                            <Eye className="h-3 w-3" /> {p.views_count}
                          </span>
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenChannel(p.chat_id)}
                      className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--zirra-accent-soft)] px-3 py-1.5 text-[11px] font-bold text-[#2AABEE] transition active:scale-95"
                    >
                      ورود
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {p.media_url && p.type === "image" && (
                    <img
                      src={p.media_url}
                      alt=""
                      className="mt-3 max-h-64 w-full rounded-2xl object-cover"
                    />
                  )}

                  {p.text && (
                    <div className="mt-3 text-[13.5px] leading-relaxed text-[var(--zirra-text)]">
                      <RichText text={p.text} />
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-[var(--zirra-border)] pt-2.5">
                    <button
                      type="button"
                      onClick={() => setLiked((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                        isLiked
                          ? "bg-rose-500/12 text-rose-500"
                          : "text-[var(--zirra-muted)] hover:bg-[var(--zirra-surface-2)]"
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-rose-500" : ""}`} />
                      {isLiked ? "پسندیدید" : "پسندیدن"}
                    </button>
                    {p.channel_username && (
                      <span dir="ltr" className="text-[11px] font-medium text-[var(--zirra-muted)]">
                        @{p.channel_username}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
