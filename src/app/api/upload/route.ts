import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireUser } from '@/lib/auth';

const allowed = new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','audio/webm','audio/ogg','audio/mp4','application/pdf','application/zip','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
export async function POST(request: NextRequest) { try { await requireUser(); const form=await request.formData(); const file=form.get('file'); if(!(file instanceof File)) return NextResponse.json({error:'فایل انتخاب نشده است.'},{status:400}); if(file.size>25*1024*1024) return NextResponse.json({error:'حداکثر حجم فایل ۲۵ مگابایت است.'},{status:413}); if(!allowed.has(file.type)) return NextResponse.json({error:'این نوع فایل پشتیبانی نمی‌شود.'},{status:415}); const ext=path.extname(file.name).replace(/[^a-zA-Z0-9.]/g,'').slice(0,10) || (file.type.startsWith('image/')?'.png':'.bin'); const name=randomUUID()+ext; const dir=path.join(process.env.DATA_DIR || 'data','uploads'); await mkdir(dir,{recursive:true}); await writeFile(path.join(dir,name),Buffer.from(await file.arrayBuffer())); return NextResponse.json({name:file.name,url:`/api/upload/${name}`,size:file.size>1024*1024?`${(file.size/1024/1024).toFixed(1)} مگابایت`:`${Math.ceil(file.size/1024)} کیلوبایت`,mime:file.type}); } catch { return NextResponse.json({error:'آپلود انجام نشد.'},{status:400}); } }
