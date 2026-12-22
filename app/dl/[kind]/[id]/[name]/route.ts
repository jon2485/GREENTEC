// The only address of a purchased file: /dl/pack/<id>/<name>.zip and /dl/album/<product>/<name>. The session is checked
// on every request, also when a broken download is resumed, so the address is useless to anyone else (→ sign-in page).
// Cloudflare Worker services/dl-worker sits in front of /dl/*: it follows the redirect below itself and hands the file
// over, so the customer never sees the storage address. Without the Worker the redirect still works, for one minute.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { canDownload } from '@/lib/downloads';
import { publicOrigin } from '@/lib/origin';
import { signedDownload, storageReady } from '@/lib/storage';
import { getPack, isAdmin, stillAllowed } from '@/lib/packs';

export const dynamic = 'force-dynamic';
const SECONDS = 60;
const text = (t: string, status: number) => new NextResponse(`<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>גרינטק</title><body style="font-family:Arial,sans-serif;text-align:center;padding:60px 20px;font-size:18px;color:#2a2b2c"><p>${t}</p><p><a href="/account?tab=downloads" style="color:#6b7500">להורדות שלי</a></p></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string; name: string }> }) {
  const { kind, id } = await params; const u = await currentUser();
  if (!u) return NextResponse.redirect(new URL('/login?next=' + encodeURIComponent('/account?tab=downloads'), publicOrigin(req)), { status: 302, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!storageReady()) return text('אחסון הקבצים לא הוגדר', 503);
  const range = req.headers.get('range') || ''; const first = req.method === 'GET' && req.headers.get('x-gt-worker') !== 'HEAD' && (!range || range === 'bytes=0-'); // a real start: not a resumed part, not a browser's size check
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim(); let key = '', name = '';
  if (kind === 'pack') {
    const p = await getPack(u, id); if (!p) return text('הקובץ לא נמצא בחשבון שלך', 404);
    if (p.status !== 'ready' || !p.fileKey) return text('הקובץ כבר לא זמין. אפשר להכין אותו שוב בלחיצה אחת באזור האישי.', 410);
    if (!(await stillAllowed(u, p))) return text('אין הרשאת הורדה לקובץ הזה', 403);
    key = p.fileKey; name = p.title + '.zip';
    if (first) {
      await db.downloadPack.update({ where: { id: p.id }, data: { downloads: { increment: 1 }, lastDownloadAt: new Date(), expiresAt: new Date(Date.now() + 7 * 864e5) } });
      if (!isAdmin(u)) await db.downloadLog.createMany({ data: ((p.items as any[]) || []).map((i) => ({ userId: u.id, productId: i.p, ip })) });
    }
  } else if (kind === 'album') {
    const p = /^\d{1,9}$/.test(id) ? await db.product.findUnique({ where: { id: +id }, select: { id: true, name: true, digitalFile: true } }) : null;
    if (!p?.digitalFile) return text('הקובץ עדיין לא הועלה למערכת', 404);
    if (!isAdmin(u) && !(await canDownload(u.id, p.id))) return text('אין הרשאת הורדה למוצר זה', 403);
    key = p.digitalFile; name = `${p.name}.${p.digitalFile.split('.').pop() || 'zip'}`;
    if (first) await db.downloadLog.create({ data: { userId: u.id, productId: p.id, ip } });
  } else return text('הכתובת לא נמצאה', 404);
  return NextResponse.redirect(await signedDownload(key, name, SECONDS), { status: 302, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex', 'X-Gt-File': '1' } });
}
