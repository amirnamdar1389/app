import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { query, initDb } from '@/lib/db';
import { randomUUID } from 'node:crypto';
export async function POST(request: NextRequest) { try { const user=await requireUser(); await initDb(); const body=await request.json(); const report={id:randomUUID(),target:String(body.target||'').slice(0,100),reason:String(body.reason||'').slice(0,500),reporter:user.numericId,status:'open',createdAt:new Date().toISOString()}; await query('INSERT INTO reports (id,payload) VALUES (?,?)',[report.id,JSON.stringify(report)]); return NextResponse.json(report,{status:201}); } catch { return NextResponse.json({error:'ثبت گزارش انجام نشد.'},{status:400}); } }
