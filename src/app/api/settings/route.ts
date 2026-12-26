import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { query, initDb } from '@/lib/db';
export async function GET() { const user=await currentUser(); if(!user) return NextResponse.json({}); await initDb(); const rows=await query<{payload:string}>('SELECT payload FROM settings WHERE id=?',[user.numericId]); return NextResponse.json(rows[0]?JSON.parse(rows[0].payload):{}); }
export async function PATCH(request: NextRequest) { const user=await currentUser(); if(!user) return NextResponse.json({error:'لطفاً وارد شوید.'},{status:401}); await initDb(); const body=await request.json(); await query('INSERT INTO settings (id,payload) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',[user.numericId,JSON.stringify(body)]); return NextResponse.json(body); }
