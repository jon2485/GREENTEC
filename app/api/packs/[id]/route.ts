// Progress of one file, asked every few seconds by the open page.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { getPack, viewOf } from '@/lib/packs';

export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await currentUser(); if (!u) return NextResponse.json({ error: 'צריך להתחבר מחדש', login: true }, { status: 401 });
  const p = await getPack(u, (await params).id); if (!p) return NextResponse.json({ error: 'הקובץ לא נמצא' }, { status: 404 });
  if (p.status === 'queued' || p.status === 'building') await db.downloadPack.updateMany({ where: { id: p.id }, data: { seenAt: new Date() } });
  return NextResponse.json({ pack: viewOf(p) }, { headers: { 'Cache-Control': 'no-store' } });
}
