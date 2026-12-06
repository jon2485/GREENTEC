import { publicOrigin } from '@/lib/origin';
// PayPal sends the customer back here after approving. We capture with PayPal and mark the order paid only when PayPal
// answers COMPLETED for this order (custom_id) with the same amount in ILS. The PayPal order id must be the one we opened.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { completeOrder } from '@/lib/orders';
import { paypalCapture } from '@/lib/paypal';
import { saveCart } from '@/lib/cart';

export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const u = new URL(req.url); const site = publicOrigin(req);
  const id = +String(u.searchParams.get('order') || 0); const token = String(u.searchParams.get('token') || '');
  const o = id ? await db.order.findUnique({ where: { id } }) : null;
  if (!o) return NextResponse.redirect(new URL('/account?tab=orders', site), 303);
  if (o.paymentStatus === 'completed') return NextResponse.redirect(new URL(`/pay/${o.id}`, site), 303);
  if (!token || o.payRequestUid !== 'paypal:' + token) return NextResponse.redirect(new URL(`/pay/${o.id}?fail=1`, site), 303);
  try {
    const c = await paypalCapture(token);
    if (!c.completed || c.orderId !== o.id || c.currency !== 'ILS' || Math.abs(c.amount - Number(o.total)) > 0.01) {
      if (c.completed) await db.order.update({ where: { id: o.id }, data: { importWarning: `PayPal: שולם ${c.amount} ${c.currency} – שונה מסכום ההזמנה, לבדיקה ידנית` } });
      return NextResponse.redirect(new URL(`/pay/${o.id}?fail=1`, site), 303);
    }
    await completeOrder(o.id, `PayPal ${c.captureId}`.trim(), JSON.stringify({ brand: 'PayPal' }));
    await saveCart([]).catch(() => {});
    return NextResponse.redirect(new URL(`/pay/${o.id}`, site), 303);
  } catch (e) {
    console.error('paypal return', o.id, String(e).slice(0, 200));
    return NextResponse.redirect(new URL(`/pay/${o.id}?err=gateway`, site), 303);
  }
}
