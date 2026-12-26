import { NextRequest, NextResponse } from 'next/server';
import { getMessages, saveMessage, query } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { randomUUID } from 'node:crypto';
import type { Message } from '@/lib/types';

export async function GET(request: NextRequest) { try { await requireUser(); const chatId = request.nextUrl.searchParams.get('chatId'); if (!chatId) return NextResponse.json({error:'chatId required'},{status:400}); return NextResponse.json(await getMessages(chatId)); } catch { return NextResponse.json({error:'لطفاً وارد شوید.'},{status:401}); } }
export async function POST(request: NextRequest) { try { const user = await requireUser(); const body = await request.json(); if (!body.chatId || (!String(body.text || '').trim() && !body.attachment)) return NextResponse.json({error:'پیام خالی است.'},{status:400}); const message: Message = { id: randomUUID(), chatId: String(body.chatId), senderId: user.numericId, sender: user.name, text: String(body.text || '').slice(0,10000), kind: body.kind || 'text', attachment: body.attachment, own: true, read: false, createdAt: new Date().toISOString(), time: new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Tehran'}).format(new Date()) }; await saveMessage(message); return NextResponse.json(message,{status:201}); } catch { return NextResponse.json({error:'ارسال پیام انجام نشد.'},{status:400}); } }
export async function DELETE(request: NextRequest) { try { await requireUser(); const id=request.nextUrl.searchParams.get('id'); if (!id) return NextResponse.json({error:'id required'},{status:400}); await query('DELETE FROM messages WHERE id=?',[id]); return NextResponse.json({ok:true}); } catch { return NextResponse.json({error:'حذف پیام انجام نشد.'},{status:400}); } }
