import { publicOrigin } from '@/lib/origin';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { cartView } from '@/lib/cartData';
import { saveCart } from '@/lib/cart';
import { paypalReady } from '@/lib/paypal';

export async function POST(req: Request) {
  const u = await currentUser();
  if (!u) return NextResponse.redirect(new URL('/login?next=/checkout', publicOrigin(req)), 303);
  const f = await req.formData(); const g = (k: string) => String(f.get(k) || '').trim();
  const v = await cartView(undefined, g('coupon') || undefined, +g('shipping') || undefined, g('country') || undefined);
  const cname = v.needsShipping ? (await db.country.findFirst({ where: { code: v.country } }))?.name || v.country : '';
  if (!v.items.length) return NextResponse.redirect(new URL('/cart', publicOrigin(req)), 303);
  if (v.stockProblem) return NextResponse.redirect(new URL('/cart?stock=1', publicOrigin(req)), 303);
  if (!g('firstName') || !g('email') || !g('phone') || (v.needsShipping && (!g('address') || !g('city') || !v.method))) return NextResponse.redirect(new URL('/checkout?err=1', publicOrigin(req)), 303);
  const order = await db.order.create({ data: {
    userId: u.id, paymentMethod: +g('paymentMethod') || 5, paymentStatus: 'pending', userStatusId: 1,
    shippingMethodId: v.method?.id ?? null, shippingPrice: v.shipping, couponCode: v.coupon?.code || '', discount: v.discount, total: v.total,
    firstName: g('firstName'), lastName: g('lastName'), email: g('email'), phone: g('phone'), address: g('address'), city: g('city'), zip: g('zip'), ...(cname ? { country: cname } : {}), notes: g('notes'),
    ip: req.headers.get('x-forwarded-for') || '', userAgent: req.headers.get('user-agent') || '', isTest: process.env.STAGING === '1',
    items: { create: v.items.map((i: any) => ({ productId: i.product.id, name: (i.variant ? `${i.product.name} (${i.variant})` : i.product.name) + (i.mode === 'link' ? ` – ${i.label}` : ''), sku: i.product.sku || String(i.product.id), mode: i.mode, quantity: i.qty, origPrice: i.unit, price: i.unit })) },
  } });
  // bank transfer / phone: the order is placed now and paid offline – the cart is done
  if (order.paymentMethod === 1 || order.paymentMethod === 3 || (order.paymentMethod === 2 && !paypalReady())) await saveCart([]);
  return NextResponse.redirect(new URL(`/pay/${order.id}`, publicOrigin(req)), 303);
}
