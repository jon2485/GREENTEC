import { logLogin } from '@/lib/activity';
import { publicOrigin } from '@/lib/origin';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { setSession, verifyPassword } from '@/lib/auth';
import { sendPasswordLink, limited } from '@/lib/passwordLink';
export async function POST(req: Request) {
  const f = await req.formData();
  const email = String(f.get('email') || '').trim().toLowerCase(); const pw = String(f.get('password') || '');
  const next = String(f.get('next') || '/account');
  const u = await db.user.findUnique({ where: { email } });
  // customers imported from the old site have no password yet → send them to set one
  // the set-password link is e-mailed right away (no second form), at most 5 times / 15 minutes per address
  if (u && u.active && !u.passwordHash) {
    if (!limited('mail:' + email)) await sendPasswordLink(email, publicOrigin(req), true);
    return NextResponse.redirect(new URL('/forgot-password?legacy=1&sent=1', publicOrigin(req)), 303);
  }
  if (!u || !u.active || !verifyPassword(pw, u.passwordHash)) return NextResponse.redirect(new URL(`/login?err=1&next=${encodeURIComponent(next)}`, publicOrigin(req)), 303);
  await setSession(u.id); await db.user.update({ where: { id: u.id }, data: { lastSeen: new Date() } }); await logLogin(u.id);
  // only a path on this site (not "//host" or "/\\host", which browsers treat as another site)
  const safe = /^\/(?![\/\\])/.test(next) ? next : '/account';
  return NextResponse.redirect(new URL(safe, publicOrigin(req)), 303);
}
