import { db } from '../db';
import { A, esc, dt, shekel, badge } from './ui';
import { expressIds, expressTag } from './express';
import { PAY_STATUS } from './menu';
// Finding a customer by name, e-mail or phone. Every typed word has to appear somewhere, in any order, so a full name
// ("משה כהן", "כהן משה") finds him even though first and last name are separate fields.
export const words = (q: string) => String(q || '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
const ci = (w: string) => ({ contains: w, mode: 'insensitive' as const });
export const orderPerson = (q: string) => words(q).map((w) => ({ OR: [{ firstName: ci(w) }, { lastName: ci(w) }, { email: ci(w) }, { phone: { contains: w } }] }));
export const userPerson = (q: string) => words(q).map((w) => ({ OR: [{ name: ci(w) }, { email: ci(w) }, { phone: { contains: w } }] }));

/** top bar, while typing (owner 2026-12-24): customers, orders and products under the search box; Enter still opens the full results */
export async function liveSearch(raw: string) {
  const q = String(raw || '').trim(); if (words(q).join('').length < 2) return '';
  const n = /^\d{1,9}$/.test(q) ? Number(q) : 0;
  const [users, orders, products, exp] = await Promise.all([
    db.user.findMany({ where: { OR: [...(n ? [{ id: n }] : []), { AND: userPerson(q) }] }, orderBy: { id: 'desc' }, take: 6, select: { id: true, name: true, email: true, phone: true } }),
    db.order.findMany({ where: { deleted: false, OR: [...(n ? [{ id: n }, { orderNumber: { startsWith: q } }] : []), { AND: orderPerson(q) }] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 6, select: { id: true, orderNumber: true, firstName: true, lastName: true, total: true, createdAt: true, paymentStatus: true, shippingMethodId: true } }),
    db.product.findMany({ where: { status: { gte: 0 }, OR: [...(n ? [{ id: n }] : []), { AND: words(q).map((w) => ({ name: ci(w) })) }, { sku: q }] }, orderBy: { id: 'desc' }, take: 5, select: { id: true, name: true } }),
    expressIds(),
  ]);
  const row = (href: string, title: string, sub: string) => `<a class="adm-live-i" href="${href}"><b>${title}</b><span>${sub}</span></a>`;
  const group = (t: string, rows: string[]) => (rows.length ? `<div class="adm-live-h">${t}</div>${rows.join('')}` : '');
  return group('לקוחות', users.map((u) => row(A('user', 'edit_user', { id: u.id }), esc(u.name || u.email), `<span dir="ltr">${esc(u.phone || u.email)}</span>`))) +
    group('הזמנות', orders.map((o) => row(A('orders', 'view', { id: o.id }), `${esc(`${o.firstName} ${o.lastName}`.trim())} <em>#${esc(o.orderNumber || String(o.id))}</em>${expressTag(exp, o)}`, `${dt(o.createdAt, false)} · ${shekel(o.total)}${o.paymentStatus === 'completed' ? '' : ' ' + badge(PAY_STATUS.find(([k]) => k === o.paymentStatus)?.[1] || o.paymentStatus, 'warning')}`))) +
    group('מוצרים', products.map((p) => row(A('products', 'edit', { id: p.id }), esc(p.name), `#${p.id}`))) ||
    '<div class="adm-live-none">לא נמצא כלום</div>';
}
