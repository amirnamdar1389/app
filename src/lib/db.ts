import { createClient } from '@libsql/client';
import { Pool } from 'pg';
import { mkdir } from 'node:fs/promises';
import { initialChats, initialMessages, defaultProfile } from './demo';
import type { Chat, Message } from './types';

const postgres = process.env.DATABASE_URL?.startsWith('postgres');
const pool = postgres ? new Pool({ connectionString: process.env.DATABASE_URL, max: 10 }) : null;
let sqlite: ReturnType<typeof createClient> | null = null;
let ready: Promise<void> | null = null;

async function connection() {
  if (pool) return pool;
  if (!sqlite) {
    await mkdir(process.env.DATA_DIR || 'data', { recursive: true });
    sqlite = createClient({ url: process.env.SQLITE_URL || `file:${process.env.DATA_DIR || 'data'}/zirra.db` });
  }
  return sqlite;
}

export async function query<T = Record<string, unknown>>(sql: string, args: unknown[] = []): Promise<T[]> {
  const conn = await connection();
  if (pool) {
    let index = 0;
    const result = await pool.query(sql.replace(/\?/g, () => `$${++index}`), args);
    return result.rows as T[];
  }
  const result = await (conn as ReturnType<typeof createClient>).execute({ sql, args: args as (string | number | null)[] });
  return result.rows as unknown as T[];
}

export async function initDb() {
  if (!ready) ready = (async () => {
    await query('CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, phone TEXT UNIQUE, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS otp (phone TEXT PRIMARY KEY, code TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0)');
    await query('CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS stories (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await query('CREATE TABLE IF NOT EXISTS ads (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    for (const chat of initialChats) await query('INSERT INTO chats (id,payload) VALUES (?,?) ON CONFLICT(id) DO NOTHING', [chat.id, JSON.stringify(chat)]);
    for (const messages of Object.values(initialMessages)) for (const message of messages) await query('INSERT INTO messages (id,chat_id,payload) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING', [message.id, message.chatId, JSON.stringify(message)]);
    await query('INSERT INTO users (id,phone,payload) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING', ['102458', null, JSON.stringify(defaultProfile)]);
  })().catch(error => { ready = null; throw error; });
  await ready;
}

export async function getChats(): Promise<Chat[]> {
  await initDb();
  const rows = await query<{payload: string}>('SELECT payload FROM chats');
  const data = rows.map(r => JSON.parse(r.payload) as Chat);
  return data.sort((a,b) => (Number(b.pinned || false)-Number(a.pinned || false)) || (initialChats.findIndex(c=>c.id===a.id) - initialChats.findIndex(c=>c.id===b.id)));
}

export async function getMessages(chatId: string): Promise<Message[]> {
  await initDb();
  const rows = await query<{payload: string}>('SELECT payload FROM messages WHERE chat_id=?', [chatId]);
  return rows.map(r => JSON.parse(r.payload) as Message).sort((a,b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
}

export async function saveMessage(message: Message) {
  await initDb();
  await query('INSERT INTO messages (id,chat_id,payload) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload', [message.id, message.chatId, JSON.stringify(message)]);
}
