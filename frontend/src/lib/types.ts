export interface UserPrivacy {
  phone: "everybody" | "contacts" | "nobody";
  last_seen: "everybody" | "contacts" | "nobody";
  calls: "everybody" | "contacts" | "nobody";
  forwards: "everybody" | "contacts" | "nobody";
  stories: "everybody" | "contacts" | "nobody";
}

export interface User {
  id: number;
  numeric_id: string;
  phone?: string | null;
  username?: string | null;
  first_name: string;
  last_name: string;
  full_name: string;
  bio: string;
  avatar_url?: string | null;
  avatar_color: string;
  is_verified: boolean;
  is_bot: boolean;
  is_online: boolean;
  last_seen?: string | null;
  role: string;
  is_admin: boolean;
  is_banned?: boolean;
  two_fa_enabled?: boolean | null;
  two_fa_hint?: string | null;
  privacy?: UserPrivacy | null;
  language?: "fa" | "en" | "ar" | "tr" | "ru" | null;
  theme?: "light" | "dark" | "mono-light" | "mono-dark" | null;
  accent_color?: "mono" | "ocean" | "emerald" | "violet" | "rose" | "amber" | null;
  notifications_enabled?: boolean | null;
  auto_download_media?: boolean | null;
  is_blocked?: boolean;
  is_contact?: boolean;
  member_role?: string;
  created_at?: string | null;
}

export interface PollOption {
  id: number;
  text: string;
  votes_count: number;
  percent: number;
  voted: boolean;
}

export interface PollData {
  id: number;
  question: string;
  is_anonymous: boolean;
  is_multiple: boolean;
  total_votes: number;
  options: PollOption[];
  has_voted: boolean;
}

export interface Reaction {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface MessageSender {
  id: number;
  full_name: string;
  username?: string | null;
  avatar_url?: string | null;
  avatar_color: string;
  is_verified: boolean;
  is_bot: boolean;
}

export interface Message {
  id: number;
  chat_id: number;
  sender_id?: number | null;
  sender?: MessageSender | null;
  type: "text" | "image" | "file" | "voice" | "video" | "sticker" | "poll" | "verification" | "system";
  text: string;
  media_url?: string | null;
  media_name?: string | null;
  media_size?: number | null;
  media_mime?: string | null;
  duration_sec?: number | null;
  waveform?: number[];
  sticker_id?: string | null;
  verification_code?: string | null;
  verification_brand?: string | null;
  reply_to_id?: number | null;
  reply_preview?: { id: number; sender_name: string; text: string; type: string } | null;
  forwarded_from_id?: number | null;
  forwarded_from_name?: string | null;
  poll?: PollData | null;
  reactions: Reaction[];
  is_edited: boolean;
  is_deleted: boolean;
  is_pinned: boolean;
  is_silent: boolean;
  views_count: number;
  encryption_meta?: { protocol: string; cipher: string; nonce: string; mac: string } | null;
  expires_at?: string | null;
  scheduled_for?: string | null;
  created_at: string;
  edited_at?: string | null;
}

export interface Chat {
  id: number;
  type: "private" | "group" | "channel" | "secret" | "bot" | "saved";
  title: string;
  username?: string | null;
  description: string;
  avatar_url?: string | null;
  avatar_color: string;
  is_verified: boolean;
  is_public: boolean;
  owner_id?: number | null;
  peer_id?: number | null;
  peer_online: boolean;
  peer?: User | null;
  members_count: number;
  slow_mode_sec: number;
  auto_delete_sec?: number;
  invite_link?: string | null;
  is_pinned: boolean;
  is_muted: boolean;
  is_archived: boolean;
  folder: string;
  member_role: string;
  unread_count: number;
  last_read_message_id: number;
  pinned_message?: { id: number; text: string; type: string } | null;
  active_call?: { title: string; started_at: string } | null;
  last_message?: {
    id: number;
    text: string;
    type: string;
    sender_id?: number | null;
    is_mine: boolean;
    created_at: string;
    is_read: boolean;
  } | null;
  updated_at: string;
}

export interface Story {
  id: number;
  user_id: number;
  user: {
    id: number;
    full_name: string;
    username?: string | null;
    avatar_url?: string | null;
    avatar_color: string;
    is_verified: boolean;
  };
  media_type: "text" | "image";
  media_url?: string | null;
  bg_gradient: string;
  caption: string;
  views_count: number;
  viewed: boolean;
  my_reaction?: string | null;
  expires_at: string;
  created_at: string;
}

export interface BotInfo {
  id: number;
  owner_id: number;
  bot_user_id: number;
  name: string;
  username: string;
  description: string;
  token: string;
  webhook_url?: string | null;
  is_inline: boolean;
  is_active: boolean;
  commands: { command: string; description: string }[];
  updates_count: number;
  created_at: string;
}

export interface SponsoredAd {
  id: number;
  title: string;
  body: string;
  cta_text: string;
  cta_url: string;
  badge_text: string;
  bg_color: string;
  impressions?: number;
  clicks?: number;
  is_active?: boolean;
}

export interface CallItem {
  id: number;
  chat_id: number;
  chat_title: string;
  call_type: "voice" | "video" | "group";
  status: string;
  direction: "incoming" | "outgoing";
  duration_sec: number;
  room_token: string;
  peer_name: string;
  peer_color: string;
  created_at: string;
}

export interface ProtocolInfo {
  id: string;
  name: string;
  transport: string;
  endpoint: string;
  status: string;
  encryption: string;
  description_fa: string;
}
