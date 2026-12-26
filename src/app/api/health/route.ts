import { NextResponse } from 'next/server';
import { query, initDb } from '@/lib/db';
export async function GET() { try { await initDb(); await query('SELECT 1'); return NextResponse.json({status:'ok',service:'zirra-chat',database:process.env.DATABASE_URL?.startsWith('postgres')?'postgresql':'sqlite'}); } catch { return NextResponse.json({status:'error'},{status:503}); } }
