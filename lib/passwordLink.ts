// One-time "set a new password" link (1 hour), used by "שכחתי סיסמה" and by the first login of a customer imported
// from the old site (no password yet). Same answer whether or not the e-mail exists.
import { randomBytes, createHash } from 'node:crypto';
import { db } from './db';
import { sendMail } from './mail';

const hits = new Map<string, number[]>(); // per key: 5 requests / 15 minutes
export function limited(key: string, max = 5) { const now = Date.now(); const a = (hits.get(key) || []).filter((t) => now - t < 15 * 60e3); a.push(now); hits.set(key, a); return a.length > max; }

export async function sendPasswordLink(email: string, site: string, firstTime = false) {
  const u = await db.user.findUnique({ where: { email } });
  if (!u || !u.active) return false;
  const token = randomBytes(32).toString('base64url');
  await db.passwordReset.deleteMany({ where: { userId: u.id, OR: [{ usedAt: { not: null } }, { expiresAt: { lt: new Date() } }] } });
  await db.passwordReset.create({ data: { userId: u.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600e3) } });
  const link = `${site}/reset-password?token=${token}`;
  const hi = `<p>שלום${u.name ? ' ' + u.name.replace(/[<>&]/g, '') : ''},</p>`;
  const intro = firstTime
    ? '<p>ברוכים הבאים לאתר החדש של גרינטק! כל ההזמנות וההורדות שלך נשמרו. כדי להיכנס בפעם הראשונה, צריך רק לבחור סיסמה חדשה:</p>'
    : '<p>קיבלנו בקשה להגדיר סיסמה לחשבון שלך באתר גרינטק.</p>';
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6">${hi}${intro}<p><a href="${link}" style="display:inline-block;background:#cadb2d;color:#2a2b2c;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">בחירת סיסמה וכניסה לחשבון</a></p><p style="font-size:13px;color:#666">הקישור בתוקף לשעה אחת. אם לא ביקשת זאת, אפשר להתעלם מההודעה.</p></div>`;
  await sendMail(email, firstTime ? 'כניסה ראשונה לאתר החדש – גרינטק' : 'הגדרת סיסמה – גרינטק', html, `לבחירת סיסמה וכניסה לחשבון: ${link} (בתוקף לשעה)`, 45).catch(() => false);
  return true;
}
