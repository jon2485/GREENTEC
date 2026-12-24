import { publicOrigin } from '@/lib/origin';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { hashPassword, setSession } from '@/lib/auth';
export async function POST(req: Request) {
  const f = await req.formData();
  const email = String(f.get('email') || '').trim().toLowerCase(); const pw = String(f.get('password') || '');
  const name = String(f.get('name') || '').trim(); const phone = String(f.get('phone') || '').trim();
  // back to where the customer came from (the checkout), only a path on this site
  const n = String(f.get('next') || ''); const next = /^\/(?![\/\\])/.test(n) ? n : '/account';
  const err = (e: number) => NextResponse.redirect(new URL(`/signup?err=${e}&next=${encodeURIComponent(next)}`, publicOrigin(req)), 303);
  if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 6) return err(1);
  const ex = await db.user.findUnique({ where: { email } });
  if (ex) return err(2);
  const u = await db.user.create({ data: { email, name, phone, passwordHash: hashPassword(pw) } });
  await setSession(u.id);
  return NextResponse.redirect(new URL(next, publicOrigin(req)), 303);
}
