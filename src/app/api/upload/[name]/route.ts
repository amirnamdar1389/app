import { NextRequest } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { requireUser } from '@/lib/auth';

export async function GET(_request: NextRequest, { params }: { params: Promise<{name:string}> }) { try { await requireUser(); const {name}=await params; if(!/^[a-zA-Z0-9.-]+$/.test(name)) return new Response('Not found',{status:404}); const file=await readFile(path.join(process.env.DATA_DIR || 'data','uploads',name)); const ext=path.extname(name); const mime:Record<string,string>={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.pdf':'application/pdf','.mp4':'video/mp4','.webm':'video/webm','.ogg':'audio/ogg','.zip':'application/zip','.txt':'text/plain'}; return new Response(file,{headers:{'Content-Type':mime[ext]||'application/octet-stream','Cache-Control':'private, max-age=3600','Content-Disposition':'inline'}}); } catch { return new Response('Not found',{status:404}); } }
