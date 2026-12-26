import { NextRequest, NextResponse } from 'next/server';
import { getChats, initDb, query } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { randomUUID } from 'node:crypto';

export async function GET() { try { await requireUser(); return NextResponse.json(await getChats()); } catch { return NextResponse.json({ error: 'لطفاً وارد شوید.' }, { status: 401 }); } }
export async function POST(request: NextRequest) {
  try { await requireUser(); const body = await request.json(); const name = String(body.name || '').trim().slice(0,80); if (!name) return NextResponse.json({error:'نام گفتگو الزامی است.'},{status:400}); const kind = ['group','private','channel'].includes(body.kind) ? body.kind : 'private'; const chat = { id: randomUUID(), name, kind, avatar: body.avatar || (kind === 'group' ? 'design' : kind === 'channel' ? 'channel' : '/avatars/amir.png'), preview: 'گفتگو را شروع کنید', time: 'اکنون', unread: 0, members: kind === 'private' ? 2 : 1, username: body.username || '', color: '#7165ed' }; await initDb(); await query('INSERT INTO chats (id,payload) VALUES (?,?)', [chat.id, JSON.stringify(chat)]); return NextResponse.json(chat, { status: 201 }); } catch { return NextResponse.json({error:'ایجاد گفتگو انجام نشد.'},{status:400}); }
}
export async function PATCH(request: NextRequest) { try { await requireUser(); const body = await request.json(); const chats = await getChats(); const chat = chats.find(c=>c.id===body.id); if (!chat) return NextResponse.json({error:'گفتگو پیدا نشد.'},{status:404}); const next = {...chat, ...Object.fromEntries(Object.entries(body).filter(([k])=>['pinned','muted','unread'].includes(k)))}; await query('UPDATE chats SET payload=? WHERE id=?',[JSON.stringify(next),chat.id]); return NextResponse.json(next); } catch { return NextResponse.json({error:'تغییرات ذخیره نشد.'},{status:400}); } }
