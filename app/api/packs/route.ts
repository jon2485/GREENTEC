// The customer asks for one file with all (or the ticked) albums → { pack } (an existing file is reused) or { error }.
import { NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { packsVisible, requestPack } from '@/lib/packs';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const u = await currentUser(); if (!u) return NextResponse.json({ error: 'צריך להתחבר מחדש', login: true }, { status: 401 });
  if (!(await packsVisible(u))) return NextResponse.json({ error: 'לא זמין' }, { status: 403 });
  const b: any = await req.json().catch(() => ({}));
  const ids = Array.isArray(b?.ids) ? b.ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0).slice(0, 5000) : [];
  const r = await requestPack(u, { orderId: Number(b?.orderId) || undefined, ids }, { notify: true, priority: 1 });
  return NextResponse.json(r, { status: r.error ? 400 : 200, headers: { 'Cache-Control': 'no-store' } });
}
