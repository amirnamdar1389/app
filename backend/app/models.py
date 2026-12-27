from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Index,
)
from .database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    phone = Column(String(32), unique=True, index=True, nullable=False)
    username = Column(String(48), unique=True, index=True, nullable=True)
    first_name = Column(String(80), nullable=False, default="کاربر")
    last_name = Column(String(80), nullable=False, default="")
    bio = Column(String(280), nullable=False, default="")
    avatar_url = Column(String(500), nullable=True)
    avatar_color = Column(String(32), nullable=False, default="#0284c7")

    is_verified = Column(Boolean, default=False, nullable=False)
    is_admin = Column(Boolean, default=False, nullable=False)
    is_bot = Column(Boolean, default=False, nullable=False)
    is_banned = Column(Boolean, default=False, nullable=False)
    role = Column(String(24), default="user", nullable=False)  # user, moderator, admin, super_admin

    two_fa_enabled = Column(Boolean, default=False, nullable=False)
    two_fa_hash = Column(String(256), nullable=True)
    two_fa_hint = Column(String(120), nullable=True)

    is_online = Column(Boolean, default=False, nullable=False)
    last_seen = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    # Privacy controls: everybody | contacts | nobody
    privacy_phone = Column(String(16), default="contacts", nullable=False)
    privacy_last_seen = Column(String(16), default="everybody", nullable=False)
    privacy_calls = Column(String(16), default="everybody", nullable=False)
    privacy_forwards = Column(String(16), default="everybody", nullable=False)
    privacy_stories = Column(String(16), default="everybody", nullable=False)

    language = Column(String(8), default="fa", nullable=False)
    theme = Column(String(16), default="light", nullable=False)
    accent_color = Column(String(24), default="ocean", nullable=False)
    auto_download_media = Column(Boolean, default=True, nullable=False)
    notifications_enabled = Column(Boolean, default=True, nullable=False)
    secret_chat_pubkey = Column(Text, nullable=True)

    # v12 additions: email, premium tier, DND hours
    email = Column(String(160), unique=True, index=True, nullable=True)
    is_premium = Column(Boolean, default=False, nullable=False)
    premium_until = Column(DateTime(timezone=True), nullable=True)
    dnd_start = Column(String(8), default="", nullable=False)
    dnd_end = Column(String(8), default="", nullable=False)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class UserSession(Base):
    __tablename__ = "user_sessions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    jti = Column(String(64), unique=True, index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    device_name = Column(String(120), default="Web Browser", nullable=False)
    ip_address = Column(String(64), default="", nullable=False)
    user_agent = Column(String(300), default="", nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_active = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class OtpCode(Base):
    __tablename__ = "otp_codes"

    id = Column(Integer, primary_key=True, autoincrement=True)
    phone = Column(String(32), index=True, nullable=False)
    code_hash = Column(String(256), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    attempts = Column(Integer, default=0, nullable=False)
    is_used = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Contact(Base):
    __tablename__ = "contacts"
    __table_args__ = (UniqueConstraint("owner_id", "contact_user_id", name="uq_contact_pair"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    contact_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    alias = Column(String(80), nullable=True)
    is_blocked = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Chat(Base):
    __tablename__ = "chats"

    id = Column(Integer, primary_key=True, autoincrement=True)
    type = Column(String(20), nullable=False, index=True)  # private, group, channel, secret, bot, saved
    title = Column(String(120), nullable=False, default="")
    username = Column(String(48), unique=True, index=True, nullable=True)
    description = Column(String(500), nullable=False, default="")
    avatar_url = Column(String(500), nullable=True)
    avatar_color = Column(String(32), nullable=False, default="#0284c7")
    is_verified = Column(Boolean, default=False, nullable=False)
    is_public = Column(Boolean, default=False, nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    pinned_message_id = Column(Integer, nullable=True)
    slow_mode_sec = Column(Integer, default=0, nullable=False)
    auto_delete_sec = Column(Integer, default=0, nullable=False)  # 0=off, 3600=1h, 86400=1d, 604800=7d
    members_count = Column(Integer, default=0, nullable=False)
    invite_link = Column(String(120), nullable=True)
    invite_expires_at = Column(DateTime(timezone=True), nullable=True)
    rules = Column(Text, default="", nullable=False)
    welcome_message = Column(Text, default="", nullable=False)
    auto_approve = Column(Boolean, default=True, nullable=False)
    anti_spam_enabled = Column(Boolean, default=False, nullable=False)
    max_members = Column(Integer, default=200000, nullable=False)
    linked_chat_id = Column(Integer, nullable=True)
    active_call_title = Column(String(120), nullable=True)
    active_call_started = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class ChatMember(Base):
    __tablename__ = "chat_members"
    __table_args__ = (UniqueConstraint("chat_id", "user_id", name="uq_chat_member"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    chat_id = Column(Integer, ForeignKey("chats.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    role = Column(String(16), default="member", nullable=False)  # owner, admin, member
    is_pinned = Column(Boolean, default=False, nullable=False)
    is_muted = Column(Boolean, default=False, nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    folder = Column(String(32), default="all", nullable=False)
    unread_count = Column(Integer, default=0, nullable=False)
    last_read_message_id = Column(Integer, default=0, nullable=False)
    joined_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (Index("ix_messages_chat_created", "chat_id", "created_at"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    chat_id = Column(Integer, ForeignKey("chats.id", ondelete="CASCADE"), index=True, nullable=False)
    sender_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True)
    type = Column(String(24), default="text", nullable=False)  # text, image, file, voice, video, sticker, poll, verification, system
    text = Column(Text, default="", nullable=False)
    media_url = Column(String(500), nullable=True)
    media_name = Column(String(255), nullable=True)
    media_size = Column(Integer, nullable=True)
    media_mime = Column(String(120), nullable=True)
    duration_sec = Column(Integer, nullable=True)
    waveform_json = Column(Text, nullable=True)
    sticker_id = Column(String(64), nullable=True)
    verification_code = Column(String(32), nullable=True)
    verification_brand = Column(String(80), nullable=True)

    reply_to_id = Column(Integer, nullable=True)
    forwarded_from_id = Column(Integer, nullable=True)
    forwarded_from_name = Column(String(120), nullable=True)

    is_edited = Column(Boolean, default=False, nullable=False)
    is_deleted = Column(Boolean, default=False, nullable=False)
    is_pinned = Column(Boolean, default=False, nullable=False)
    is_silent = Column(Boolean, default=False, nullable=False)
    views_count = Column(Integer, default=1, nullable=False)
    encryption_meta = Column(Text, nullable=True)  # ZirraShield envelope metadata
    expires_at = Column(DateTime(timezone=True), nullable=True)
    scheduled_for = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    edited_at = Column(DateTime(timezone=True), nullable=True)


class ChatFolder(Base):
    __tablename__ = "chat_folders"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name = Column(String(40), nullable=False)
    slug = Column(String(40), nullable=False)
    sort_order = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class MessageReaction(Base):
    __tablename__ = "message_reactions"
    __table_args__ = (UniqueConstraint("message_id", "user_id", "emoji", name="uq_reaction"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    emoji = Column(String(16), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Poll(Base):
    __tablename__ = "polls"

    id = Column(Integer, primary_key=True, autoincrement=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), unique=True, nullable=False)
    question = Column(String(300), nullable=False)
    is_anonymous = Column(Boolean, default=True, nullable=False)
    is_multiple = Column(Boolean, default=False, nullable=False)
    total_votes = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class PollOption(Base):
    __tablename__ = "poll_options"

    id = Column(Integer, primary_key=True, autoincrement=True)
    poll_id = Column(Integer, ForeignKey("polls.id", ondelete="CASCADE"), index=True, nullable=False)
    text = Column(String(160), nullable=False)
    votes_count = Column(Integer, default=0, nullable=False)


class PollVote(Base):
    __tablename__ = "poll_votes"
    __table_args__ = (UniqueConstraint("poll_id", "option_id", "user_id", name="uq_poll_vote"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    poll_id = Column(Integer, ForeignKey("polls.id", ondelete="CASCADE"), index=True, nullable=False)
    option_id = Column(Integer, ForeignKey("poll_options.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


class Story(Base):
    __tablename__ = "stories"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    media_type = Column(String(16), default="text", nullable=False)  # text, image
    media_url = Column(String(500), nullable=True)
    bg_gradient = Column(String(120), default="linear-gradient(135deg,#0284c7,#4f46e5)", nullable=False)
    caption = Column(String(400), default="", nullable=False)
    views_count = Column(Integer, default=0, nullable=False)
    is_highlight = Column(Boolean, default=False, nullable=False)
    audience = Column(String(24), default="everybody", nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class StoryView(Base):
    __tablename__ = "story_views"
    __table_args__ = (UniqueConstraint("story_id", "user_id", name="uq_story_view"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    story_id = Column(Integer, ForeignKey("stories.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    reaction = Column(String(16), nullable=True)
    viewed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Bot(Base):
    __tablename__ = "bots"

    id = Column(Integer, primary_key=True, autoincrement=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    bot_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    name = Column(String(80), nullable=False)
    username = Column(String(48), unique=True, index=True, nullable=False)
    description = Column(String(400), default="", nullable=False)
    token = Column(String(120), unique=True, index=True, nullable=False)
    webhook_url = Column(String(400), nullable=True)
    is_inline = Column(Boolean, default=False, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    commands_json = Column(Text, default="[]", nullable=False)
    updates_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class BotUpdate(Base):
    __tablename__ = "bot_updates"

    id = Column(Integer, primary_key=True, autoincrement=True)
    bot_id = Column(Integer, ForeignKey("bots.id", ondelete="CASCADE"), index=True, nullable=False)
    update_type = Column(String(32), default="message", nullable=False)
    payload_json = Column(Text, default="{}", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Ad(Base):
    __tablename__ = "ads"

    id = Column(Integer, primary_key=True, autoincrement=True)
    title = Column(String(120), nullable=False)
    body = Column(String(400), nullable=False)
    cta_text = Column(String(60), default="مشاهده", nullable=False)
    cta_url = Column(String(400), default="/", nullable=False)
    badge_text = Column(String(32), default="تبلیغ", nullable=False)
    bg_color = Column(String(32), default="#eff6ff", nullable=False)
    target_scope = Column(String(32), default="all", nullable=False)  # all, channels, chat_list
    impressions = Column(Integer, default=0, nullable=False)
    clicks = Column(Integer, default=0, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Report(Base):
    __tablename__ = "reports"

    id = Column(Integer, primary_key=True, autoincrement=True)
    reporter_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    target_type = Column(String(24), nullable=False)  # user, chat, message, story, bot
    target_id = Column(Integer, nullable=False)
    reason = Column(String(100), nullable=False)
    details = Column(String(500), default="", nullable=False)
    status = Column(String(20), default="open", nullable=False)  # open, reviewing, resolved, dismissed
    admin_note = Column(String(500), default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class CallLog(Base):
    __tablename__ = "call_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    chat_id = Column(Integer, ForeignKey("chats.id", ondelete="CASCADE"), index=True, nullable=False)
    caller_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    callee_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    call_type = Column(String(16), default="voice", nullable=False)  # voice, video, group
    status = Column(String(16), default="ringing", nullable=False)  # ringing, active, ended, missed
    duration_sec = Column(Integer, default=0, nullable=False)
    room_token = Column(String(80), unique=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    actor_id = Column(Integer, nullable=True)
    action = Column(String(80), index=True, nullable=False)
    target = Column(String(120), default="", nullable=False)
    ip_address = Column(String(64), default="", nullable=False)
    meta_json = Column(Text, default="{}", nullable=False)
    prev_hash = Column(String(64), default="", nullable=False)
    entry_hash = Column(String(64), default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key = Column(String(80), primary_key=True)
    value = Column(Text, default="", nullable=False)
    is_secret = Column(Boolean, default=False, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class FeatureFlag(Base):
    __tablename__ = "feature_flags"

    key = Column(String(80), primary_key=True)
    category = Column(String(40), index=True, nullable=False)
    title_fa = Column(String(140), nullable=False)
    title_en = Column(String(140), nullable=False)
    description_fa = Column(String(300), default="", nullable=False)
    is_enabled = Column(Boolean, default=True, nullable=False)
    is_core = Column(Boolean, default=False, nullable=False)
    sort_order = Column(Integer, default=0, nullable=False)


class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    subject = Column(String(140), nullable=False)
    message = Column(Text, nullable=False)
    status = Column(String(20), default="open", nullable=False)  # open, replied, closed
    admin_reply = Column(Text, default="", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class JoinRequest(Base):
    __tablename__ = "join_requests"
    __table_args__ = (UniqueConstraint("chat_id", "user_id", name="uq_join_request"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    chat_id = Column(Integer, ForeignKey("chats.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    status = Column(String(20), default="pending", nullable=False)  # pending, approved, rejected
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
