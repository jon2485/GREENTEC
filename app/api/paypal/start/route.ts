import { publicOrigin } from '@/lib/origin';
// Sends the customer to PayPal for one of his own unpaid orders.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { canSeeOrder } from '@/lib/guest';
import { paypalReady, paypalStart } from '@/lib/paypal';

export async function POST(req: Request) {
  const u = await currentUser(); const f = await req.formData(); const id = +String(f.get('order') || 0);
  const o = id ? await db.order.findUnique({ where: { id } }) : null;
  const site = publicOrigin(req);
  if (!o || !(await canSeeOrder(o, u))) return NextResponse.redirect(new URL('/account?tab=orders', site), 303);
  if (o.paymentStatus === 'completed') return NextResponse.redirect(new URL(`/pay/${o.id}`, site), 303);
  if (!paypalReady()) return NextResponse.redirect(new URL(`/pay/${o.id}?err=gateway`, site), 303);
  try {
    const { id: ppId, link } = await paypalStart(o, site);
    await db.order.update({ where: { id: o.id }, data: { payRequestUid: 'paypal:' + ppId, paymentMethod: 2 } });
    return NextResponse.redirect(link, 303);
  } catch (e) {
    console.error('paypal start', o.id, String(e).slice(0, 200));
    return NextResponse.redirect(new URL(`/pay/${o.id}?err=gateway`, site), 303);
  }
}
