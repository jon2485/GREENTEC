import { publicOrigin } from '@/lib/origin';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { cartView } from '@/lib/cartData';
import { addGuestOrder } from '@/lib/guest';
import { limited } from '@/lib/passwordLink';

export async function POST(req: Request) {
  const u = await currentUser();
  const f = await req.formData(); const g = (k: string) => String(f.get(k) || '').trim();
  const v = await cartView(undefined, g('coupon') || undefined, +g('shipping') || undefined, g('country') || undefined);
  const cname = v.needsShipping ? (await db.country.findFirst({ where: { code: v.country } }))?.name || v.country : '';
  if (!v.items.length) return NextResponse.redirect(new URL('/cart', publicOrigin(req)), 303);
  if (v.stockProblem) return NextResponse.redirect(new URL('/cart?stock=1', publicOrigin(req)), 303);
  if (!g('firstName') || !g('email') || !g('phone') || (v.needsShipping && (!g('address') || !g('houseNumber') || !g('city') || !v.method))) return NextResponse.redirect(new URL('/checkout?err=1', publicOrigin(req)), 303);
  // without signing in: the order goes to the account of the typed e-mail (a new one gets an account without a password),
  // and this browser may see only this order (lib/guest.ts)
  let buyer: { id: number; active: boolean } | null = u;
  if (!buyer) {
    const email = g('email').toLowerCase(); const back = (e: string) => NextResponse.redirect(new URL('/checkout?err=' + e, publicOrigin(req)), 303);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return back('email');
    if (limited('guest:' + ((req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local'), 40)) return back('rate'); // many homes share one address behind a filtered connection
    const find = () => db.user.findUnique({ where: { email }, select: { id: true, active: true } });
    buyer = await find();
    if (!buyer) buyer = await db.user.create({ data: { email, name: `${g('firstName')} ${g('lastName')}`.trim(), phone: g('phone'), type: 0, passwordHash: '' }, select: { id: true, active: true } }).catch(find);
    if (!buyer || !buyer.active) return back('contact');
  }
  const order = await db.order.create({ data: {
    userId: buyer.id, paymentMethod: +g('paymentMethod') || 5, paymentStatus: 'pending', userStatusId: 1,
    shippingMethodId: v.method?.id ?? null, shippingPrice: v.shipping, couponCode: v.coupon?.code || '', discount: v.discount, total: v.total,
    firstName: g('firstName'), lastName: g('lastName'), email: g('email'), phone: g('phone'), address: g('address'), houseNumber: g('houseNumber'), apartment: g('apartment'), floor: g('floor'), city: g('city'), zip: g('zip'), ...(cname ? { country: cname } : {}), notes: g('notes'),
    ip: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', isTest: process.env.STAGING === '1',
    items: { create: v.items.map((i: any) => ({ productId: i.product.id, name: (i.variant ? `${i.product.name} (${i.variant})` : i.product.name) + (i.mode === 'link' ? ` – ${i.label}` : ''), sku: i.product.sku || String(i.product.id), mode: i.mode === 'checkout' ? 'physical' : i.mode, quantity: i.qty, origPrice: i.unit, price: i.unit })) },
  } });
  if (!u) await addGuestOrder(order.id);
  // the cart stays until the order is paid (card / PayPal return); owner 2026-12-06: never empty it before payment
  return NextResponse.redirect(new URL(`/pay/${order.id}`, publicOrigin(req)), 303);
}
