import { publicOrigin } from '@/lib/origin';
// "שכחתי סיסמה": e-mails a one-time link valid for 1 hour. The answer is the same whether or not the e-mail exists.
import { NextResponse } from 'next/server';
import { sendPasswordLink, limited } from '@/lib/passwordLink';

export async function POST(req: Request) {
  const f = await req.formData();
  const email = String(f.get('email') || '').trim().toLowerCase();
  const back = (q: string) => NextResponse.redirect(new URL('/forgot-password?' + q, publicOrigin(req)), 303);
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  if (limited('ip:' + ip)) return back('err=rate');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back('err=email');
  await sendPasswordLink(email, publicOrigin(req));
  return back('sent=1');
}
