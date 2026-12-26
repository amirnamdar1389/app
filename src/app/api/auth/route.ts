import { NextRequest, NextResponse } from 'next/server';
import { randomInt, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { query, initDb } from '@/lib/db';
import { currentUser, demoMode, hash, makeSession, normalizePhone, passwordHash, passwordMatches } from '@/lib/auth';

export async function GET() { return NextResponse.json({ user: await currentUser(), demo: demoMode() }); }
export async function POST(request: NextRequest) {
  try {
    await initDb(); const body = await request.json();
    if (body.action === 'logout') { const jar=await cookies(); const token=jar.get('zirra_session')?.value; if(token) await query('DELETE FROM sessions WHERE token=?',[hash(token)]); jar.delete('zirra_session'); return NextResponse.json({ok:true}); }
    const phone = normalizePhone(String(body.phone || '')); if (!phone) return NextResponse.json({error:'شماره موبایل معتبر نیست.'},{status:400});
    if (body.action === 'send') {
      const existing = await query<{expires_at:string}>('SELECT expires_at FROM otp WHERE phone=?',[phone]);
      if (existing[0] && new Date(existing[0].expires_at).getTime() > Date.now()+240000) return NextResponse.json({error:'لطفاً یک دقیقه صبر کنید.'},{status:429});
      const code = String(randomInt(10000,99999));
      if (process.env.SMS_IR_API_KEY && process.env.SMS_IR_TEMPLATE_ID) {
        const response = await fetch('https://api.sms.ir/v1/send/verify',{method:'POST',headers:{'Content-Type':'application/json','X-API-KEY':process.env.SMS_IR_API_KEY},body:JSON.stringify({mobile:phone.replace('+98','0'),templateId:Number(process.env.SMS_IR_TEMPLATE_ID),parameters:[{name:process.env.SMS_IR_CODE_PARAMETER || 'CODE',value:code}]}),signal:AbortSignal.timeout(15000)});
        const result = await response.json(); if(!response.ok || result.status !== 1) return NextResponse.json({error:'ارسال پیامک انجام نشد. تنظیمات sms.ir را بررسی کنید.'},{status:502});
      } else if (!demoMode()) return NextResponse.json({error:'سرویس پیامک پیکربندی نشده است.'},{status:503});
      await query('INSERT INTO otp (phone,code,expires_at,attempts) VALUES (?,?,?,0) ON CONFLICT(phone) DO UPDATE SET code=excluded.code,expires_at=excluded.expires_at,attempts=0',[phone,hash(code),new Date(Date.now()+300000).toISOString()]);
      return NextResponse.json({ok:true,...(demoMode() && !process.env.SMS_IR_API_KEY ? {demoCode:code} : {})});
    }
    if (body.action === 'verify') {
      const rows=await query<{code:string;expires_at:string;attempts:number}>('SELECT * FROM otp WHERE phone=?',[phone]); const otp=rows[0];
      if (!otp || new Date(otp.expires_at).getTime()<Date.now()) return NextResponse.json({error:'کد منقضی شده است.'},{status:400});
      if (otp.attempts>=5) return NextResponse.json({error:'تلاش بیش از حد مجاز؛ دوباره کد بگیرید.'},{status:429});
      await query('UPDATE otp SET attempts=attempts+1 WHERE phone=?',[phone]);
      if (hash(String(body.code || ''))!==otp.code) return NextResponse.json({error:'کد واردشده درست نیست.'},{status:400});
      const existing=await query<{id:string;payload:string}>('SELECT * FROM users WHERE phone=?',[phone]);
      let id=existing[0]?.id || String(randomInt(100000,999999)); let user=existing[0] ? JSON.parse(existing[0].payload) : {name:'کاربر جدید',username:'user_'+id,phone,bio:'',avatar:'/avatars/amir.png',numericId:id,role:normalizePhone(process.env.ADMIN_PHONE || '')===phone ? 'admin':'user'};
      if (user.passwordHash && !passwordMatches(String(body.password || ''),user.passwordHash)) return NextResponse.json({error:'رمز دو مرحله‌ای لازم است.',requiresPassword:true},{status:403});
      if (!existing[0]) await query('INSERT INTO users (id,phone,payload) VALUES (?,?,?)',[id,phone,JSON.stringify(user)]);
      await query('DELETE FROM otp WHERE phone=?',[phone]); await makeSession(id); return NextResponse.json({ok:true,user:{...user,passwordHash:undefined}});
    }
    if (body.action === 'password') { const user=await currentUser(); if(!user) return NextResponse.json({error:'ابتدا وارد شوید.'},{status:401}); if(String(body.password||'').length<6) return NextResponse.json({error:'رمز باید حداقل ۶ نویسه باشد.'},{status:400}); const next={...user,passwordHash:passwordHash(body.password)}; await query('UPDATE users SET payload=? WHERE id=?',[JSON.stringify(next),user.numericId]); return NextResponse.json({ok:true}); }
    return NextResponse.json({error:'درخواست نامعتبر است.'},{status:400});
  } catch { return NextResponse.json({error:'درخواست انجام نشد.'},{status:400}); }
}
