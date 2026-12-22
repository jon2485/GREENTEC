// Called by services/packer when a file is ready. Needs no secret: it can only send, once, an e-mail that is already due.
import { NextResponse } from 'next/server';
import { mailPackReady } from '@/lib/orderMail';

export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const b: any = await req.json().catch(() => ({})); const id = String(b?.id || '');
  if (/^[a-z0-9]{10,40}$/i.test(id)) await mailPackReady(id);
  return NextResponse.json({ ok: true });
}
