import { db } from './db';
import { getCart, type CartLine } from './cart';
import { priceOptions } from './format';
import { parseVariants, resolveChoice } from './variants';
import { availFor, stockMsg } from './stock';
import { ISRAEL, offeredIn, methodPrice } from './shipping';

export async function cartView(lines?: CartLine[], couponCode?: string, shippingId?: number, country: string = ISRAEL) {
  lines = lines ?? (await getCart());
  const ids = [...new Set(lines.map((l) => l.id))];
  const prods = ids.length ? await db.product.findMany({ where: { id: { in: ids }, status: 1 } }) : [];
  const items = lines.map((l) => {
    const p = prods.find((x) => x.id === l.id); if (!p) return null;
    // "מוצר קופה" (legacy): offered at the checkout for an extra price when the rest of the cart reaches a sum
    if (l.mode === 'checkout') { const cp = (p as any).checkoutPrice; if (!(p as any).checkoutProduct || cp == null) return null; return { ...l, qty: 1, mode: 'checkout', product: p, label: 'תוספת בקופה', variant: '', unit: Number(cp), total: Number(cp), avail: null, stockProblem: '' }; }
    const opts = priceOptions(p); const o = opts.find((x) => x.key === l.mode) || opts[0];
    if (!o) return null;
    const ch = o.key === 'digital' ? { unit: o.price, label: '', stock: null } : resolveChoice(parseVariants((p as any).variantsJson), o.price, l.v, l.pr);
    if (!ch) return null;
    const label = ch.label ? (opts.length > 1 ? o.label + ' · ' : '') + ch.label : o.label;
    const vars = parseVariants((p as any).variantsJson);
    const avail = availFor(p as any, o.key, ch.stock ?? null, !!vars?.groups.length);
    return { ...l, mode: o.key, product: p, label, variant: ch.label, unit: ch.unit, total: ch.unit * l.qty, avail, stockProblem: avail === 0 ? stockMsg(0) : '' };
  }).filter(Boolean) as any[];
  const base = items.filter((i) => i.mode !== 'checkout').reduce((a, i) => a + i.total, 0);
  for (let k = items.length - 1; k >= 0; k--) { const i = items[k]; if (i.mode === 'checkout' && (!base || (i.product.checkoutCartSum != null && base < Number(i.product.checkoutCartSum)))) items.splice(k, 1); }
  const subtotal = items.reduce((a, i) => a + i.total, 0);
  const needsShipping = items.some((i) => i.mode !== 'digital');
  country = (country || ISRAEL).toUpperCase();
  const weight = items.filter((i) => i.mode !== 'digital').reduce((a, i) => a + (Number(i.product.weight) || 0) * i.qty, 0);
  const methods = (await db.shippingMethod.findMany({ where: { active: true }, orderBy: { sort: 'asc' } }))
    .filter((m) => offeredIn(m, country)).map((m) => ({ ...m, quote: methodPrice(m, subtotal, weight) }));
  const method = needsShipping ? methods.find((m) => m.id === shippingId) || methods[0] || null : null;
  let shipping = 0;
  if (method) shipping = method.quote.price;
  let discount = 0; let coupon: any = null; let couponError = '';
  if (couponCode) {
    coupon = await db.coupon.findUnique({ where: { code: couponCode.trim() } });
    const valid = coupon && coupon.active && (!coupon.expiresAt || coupon.expiresAt > new Date()) && (coupon.maxUses == null || coupon.used < coupon.maxUses) && (coupon.minTotal == null || subtotal >= Number(coupon.minTotal));
    if (!valid) { couponError = 'הקופון אינו בתוקף'; coupon = null; }
    else if (coupon.kind === 'percent') discount = Math.round(subtotal * Number(coupon.amount)) / 100;
    else if (coupon.kind === 'amount') discount = Math.min(subtotal, Number(coupon.amount));
    else if (coupon.kind === 'free_shipping') { discount = shipping; }
  }
  const total = Math.max(0, subtotal + shipping - discount);
  return { items, stockProblem: items.some((i: any) => i.stockProblem), subtotal, shipping, discount, total, needsShipping, methods, method, country, weight, noMethod: needsShipping && !method, coupon, couponError, count: items.reduce((a, i) => a + i.qty, 0) };
}
