import { publicOrigin } from '@/lib/origin';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser, ADMIN_TYPES } from '@/lib/auth';
import { canDownload } from '@/lib/downloads';
import { guestDownload } from '@/lib/guest';
import { packsVisible } from '@/lib/packs';
import { signedDownload, storageReady } from '@/lib/storage';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser(); const id = +(await params).id;
  // bought in this browser without signing in: the files of that order only (lib/guest.ts)
  const own = u && (ADMIN_TYPES.includes(u.type) || (await canDownload(u.id, id)));
  const guest = own ? null : await guestDownload(id);
  if (!u && !guest) return NextResponse.redirect(new URL(`/login?next=/account?tab=downloads`, publicOrigin(req)));
  const p = await db.product.findUnique({ where: { id } });
  if (!p || !p.digitalFile) return new NextResponse('הקובץ עדיין לא הועלה למערכת', { status: 404 });
  if (!own && !guest) return new NextResponse('אין הרשאת הורדה למוצר זה', { status: 403 });
  if (!storageReady()) return new NextResponse('אחסון הקבצים לא הוגדר', { status: 503 });
  const ext = p.digitalFile.split('.').pop() || 'zip';
  // the new way (app/dl): the address itself asks for the sign-in. Same opening switch as the one-file download.
  if (u && own && (await packsVisible(u))) return NextResponse.redirect(new URL(`/dl/album/${id}/${encodeURIComponent(p.name.replace(/[\\/?#%"]+/g, ' ').trim())}.${ext}`, publicOrigin(req)), 302);
  const url = await signedDownload(p.digitalFile, `${p.name}.${ext}`);
  await db.downloadLog.create({ data: { userId: own ? u!.id : guest!.userId, productId: id, ip: req.headers.get('x-forwarded-for') || '' } });
  return NextResponse.redirect(url, 302);
}
