import { publicOrigin } from '@/lib/origin';
// Opens the PayPlus payment page for one of the customer's own unpaid orders.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { canSeeOrder } from '@/lib/guest';
import { payplusReady, createPaymentLink } from '@/lib/payplus';

export async function POST(req: Request) {
  const u = await currentUser(); const f = await req.formData(); const id = +String(f.get('order') || 0);
  const o = id ? await db.order.findUnique({ where: { id } }) : null;
  if (!o || !(await canSeeOrder(o, u))) return NextResponse.redirect(new URL('/account?tab=orders', publicOrigin(req)), 303);
  if (o.paymentStatus === 'completed') return NextResponse.redirect(new URL(`/pay/${o.id}`, publicOrigin(req)), 303);
  if (!payplusReady()) return NextResponse.redirect(new URL(`/pay/${o.id}?err=gateway`, publicOrigin(req)), 303);
  try {
    const { link, uid } = await createPaymentLink(o, publicOrigin(req));
    await db.order.update({ where: { id: o.id }, data: { payRequestUid: uid, paymentStatus: 'pending', paymentMethod: 5 } });
    return NextResponse.redirect(link, 303);
  } catch (e) {
    console.error('payplus start', o.id, String(e).slice(0, 200));
    return NextResponse.redirect(new URL(`/pay/${o.id}?err=gateway`, publicOrigin(req)), 303);
  }
}
