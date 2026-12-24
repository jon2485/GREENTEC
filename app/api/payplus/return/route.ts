import { publicOrigin } from '@/lib/origin';
// PayPlus sends the customer back here after paying. A page cannot change cookies while it renders, so this route confirms
// the payment with PayPlus, empties the cart and only then shows the order page (already marked as paid).
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { canSeeOrder } from '@/lib/guest';
import { payplusReady, settleOrder } from '@/lib/payplus';
import { saveCart } from '@/lib/cart';

export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const site = publicOrigin(req); const id = +String(new URL(req.url).searchParams.get('order') || 0);
  const [u, o] = await Promise.all([currentUser(), id ? db.order.findUnique({ where: { id }, select: { id: true, userId: true } }) : null]);
  if (!o) return NextResponse.redirect(new URL('/account?tab=orders', site), 303);
  let paid = false;
  try { const r = payplusReady() ? await settleOrder(o.id) : 'none'; paid = r === 'paid' || r === 'already'; }
  catch (e) { console.error('payplus return', o.id, String(e).replace(/\s+/g, ' ').slice(0, 300)); }
  if (paid && (await canSeeOrder(o, u))) await saveCart([]).catch(() => {});
  return NextResponse.redirect(new URL(`/pay/${o.id}?pp=1`, site), 303);
}
