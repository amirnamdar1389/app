import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { query } from '@/lib/db';

export async function GET() { return NextResponse.json(await currentUser()); }
export async function PATCH(request: NextRequest) { try { const user=await currentUser(); if(!user) return NextResponse.json({error:'لطفاً وارد شوید.'},{status:401}); const body=await request.json(); const username=String(body.username || user.username).replace(/[^a-zA-Z0-9_]/g,'').slice(0,32); if(username.length<3) return NextResponse.json({error:'نام کاربری حداقل ۳ حرف انگلیسی یا عدد باشد.'},{status:400}); const existing=await query<{payload:string}>('SELECT payload FROM users WHERE id=?',[user.numericId]); const stored=existing[0]?JSON.parse(existing[0].payload):{}; const next={...user,passwordHash:stored.passwordHash,name:String(body.name || user.name).slice(0,80),username,bio:String(body.bio ?? user.bio).slice(0,200),avatar:body.avatar || user.avatar}; await query('UPDATE users SET payload=? WHERE id=?',[JSON.stringify(next),user.numericId]); return NextResponse.json(next); } catch { return NextResponse.json({error:'ذخیره نشد.'},{status:400}); } }
