// "הוספת מלאי" (owner 2026-12-24: "when a purchase takes stock down, a quick button to add stock, without going into every product").
// One button + popup (admin.js [data-stock]) used by the orders list, the order, the dashboard and the מלאי screen.
import { db } from '../db';
import { parseVariants } from '../variants';
import { A, esc, card, table, btn, dt } from './ui';

type P = { id: number; name: string; quantity: number | null; variantsJson?: string };
type Line = { productId: number | null; mode: string };
/** The same lines whose payment takes stock (lib/orders.ts afterPayment). */
const takesStock = (i: Line) => !!i.productId && i.mode !== 'digital' && i.mode !== 'link';
/** A product whose stock is one number: counted (null = unlimited) and not kept per size / colour (those: מלאי וריאציות). */
export const hasOneStock = (p?: P | null): p is P & { quantity: number } => !!p && p.quantity !== null && !parseVariants(p.variantsJson)?.groups.length;

/** This purchase left the product at 0 (OrderItem.stockOut). Not for a product with sizes / colours: its own number is not what is sold. */
export const ranOut = (i: { stockOut: boolean }, p?: P | null) => i.stockOut && !(p && parseVariants(p.variantsJson)?.groups.length);

// the wording and the colours are repeated in admin.js (stkText / stkClass), which updates the page after an addition
const text = (n: number) => (n === 0 ? 'אזל' : n === 1 ? 'נשאר 1' : `נשארו ${n.toLocaleString('he-IL')}`);
const cls = (n: number) => (n === 0 ? ' is-out' : n <= 2 ? ' is-low' : '');

export const leftHtml = (p: { id: number; quantity: number }) => `<span class="stk-left${cls(p.quantity)}" data-stk-left="${p.id}">${text(p.quantity)}</span>`;
export function stockBtn(ps: (P & { quantity: number })[], withLeft = false, label = 'הוספת מלאי') {
  if (!ps.length) return '';
  const low = Math.min(...ps.map((p) => p.quantity));
  return `<button type="button" class="btn btn-sm btn-light stk-btn${withLeft ? cls(low) : ''}" data-ico="1" data-stock="${esc(JSON.stringify(ps.map((p) => ({ id: p.id, n: p.name, q: p.quantity }))))}"${withLeft ? ' data-stk-min="1"' : ''}><i class="icon-plus" aria-hidden="true"></i> ${withLeft ? `מלאי · <span class="stk-n">${text(low)}</span>` : label}</button>`;
}
/** A paid order of this site, up to 30 days old: its purchase took stock and may still need a refill. */
export const recentSale = (o: any) => !o.deleted && !o.legacy && o.paymentStatus === 'completed' && !!o.paidAt && +o.paidAt > Date.now() - 30 * 864e5;
/** Orders list: what is left of the order's products (the lowest), and the button for all of them. */
export function orderStockBtn(o: any) {
  if (!recentSale(o)) return '';
  const ps = new Map<number, P & { quantity: number }>();
  for (const i of o.items) if (takesStock(i) && hasOneStock(i.product)) ps.set(i.product.id, i.product);
  return stockBtn([...ps.values()], true);
}
/** Order screen, under the product's name. */
export function lineStock(i: Line, p?: P | null) {
  if (!takesStock(i) || !p) return '';
  const bySize = !!parseVariants(p.variantsJson)?.groups.length;
  if (hasOneStock(p)) return `<div class="stk-line">מלאי עכשיו: ${leftHtml(p)}${stockBtn([p])}</div>`;
  return bySize ? `<div class="stk-line"><a href="${A('products', 'edit', { id: i.productId })}#vars">מלאי לפי מידה / צבע</a></div>` : '';
}

/** Customer popup, at the end of a product's line. */
export const popStock = (i: Line & { product?: P | null }) => (takesStock(i) && hasOneStock(i.product) ? `<span class="stk-inline">${leftHtml(i.product)}${stockBtn([i.product], false, 'מלאי')}</span>` : '');

type Sold = P & { quantity: number; mainImage: string; sold: number; last: Date };
/** Products that purchases on this site took stock from in the last 30 days, the lowest stock first. */
export async function soldProducts(): Promise<Sold[]> {
  const since = new Date(Date.now() - 30 * 864e5);
  const items = await db.orderItem.findMany({
    where: { mode: { notIn: ['digital', 'link'] }, product: { status: { gte: 0 }, quantity: { not: null } }, order: { paymentStatus: 'completed', deleted: false, legacy: false, paidAt: { gte: since }, ...(process.env.STAGING === '1' ? {} : { isTest: false }) } },
    select: { quantity: true, order: { select: { paidAt: true } }, product: { select: { id: true, name: true, quantity: true, mainImage: true, variantsJson: true } } },
  });
  const m = new Map<number, Sold>();
  for (const i of items) {
    if (!hasOneStock(i.product)) continue;
    const at = i.order.paidAt!; const s = m.get(i.product.id) || { ...(i.product as any), sold: 0, last: at };
    s.sold += i.quantity; if (at > s.last) s.last = at; m.set(i.product.id, s);
  }
  return [...m.values()].sort((a, b) => a.quantity - b.quantity || +b.last - +a.last);
}
const rows = (list: Sold[]) => list.map((p) => [
  p.mainImage ? `<img src="${esc(p.mainImage)}" class="adm-thumb-sm" alt="" loading="lazy">` : '', `<a href="${A('products', 'edit', { id: p.id })}">${esc(p.name)}</a>`,
  p.sold.toLocaleString('he-IL'), dt(p.last, false), leftHtml(p), stockBtn([p])]);
const HEAD = ['', 'מוצר', 'נמכרו ב־30 יום', 'קנייה אחרונה', 'במלאי עכשיו', 'פעולות'];
export const soldTable = async () => { const list = await soldProducts(); return { n: list.length, html: table(HEAD, rows(list), 'stk-table') }; };
/** Dashboard: the ones closest to running out. */
export async function soldCard() {
  const list = await soldProducts(); if (!list.length) return '';
  const top = list.slice(0, 8);
  return card('מלאי שירד בקניות', table(HEAD, rows(top), 'stk-table') + (list.length > top.length ? `<p class="small text-muted mt-2 mb-0">מוצגים ${top.length} המוצרים שנשאר מהם הכי מעט.</p>` : ''), btn(A('products', 'inventory', { f: 'sold' }), `כל המוצרים שנמכרו (${list.length.toLocaleString('he-IL')})`, 'btn-light'));
}

/** POST products/add_stock: pid[] + add[] (a minus takes back a mistake). Added in the database itself, so a purchase at the same moment is not lost. */
export async function addStock(f: FormData) {
  const pid = f.getAll('pid').map(Number), add = f.getAll('add').map((v) => { const s = String(v).trim(); return s === '' ? 0 : Number(s); });
  if (!pid.length || pid.length !== add.length || pid.some((n) => !Number.isInteger(n) || n < 1)) return { status: 'error' as const, message: 'חסר מוצר' };
  if (add.some((n) => !Number.isInteger(n) || Math.abs(n) > 99999)) return { status: 'error' as const, message: 'צריך להקליד מספר שלם' };
  if (!add.some((n) => n)) return { status: 'error' as const, message: 'צריך להקליד כמה להוסיף' };
  const left: Record<number, number> = {}; const bad: number[] = [];
  for (const [k, id] of pid.entries()) if (add[k]) {
    const r = await db.$queryRaw<{ quantity: number }[]>`UPDATE "Product" SET "quantity" = GREATEST("quantity" + ${add[k]}, 0) WHERE "id" = ${id} AND "quantity" IS NOT NULL RETURNING "quantity"`;
    if (r.length) left[id] = r[0].quantity; else bad.push(id);
  }
  const done = Object.values(left);
  if (!done.length) return { status: 'error' as const, message: 'המלאי לא עודכן: המוצר לא נמצא או שאין לו הגבלת מלאי' };
  return { status: 'success' as const, message: (done.length === 1 ? `המלאי עודכן. עכשיו במלאי: ${done[0].toLocaleString('he-IL')}` : `המלאי עודכן ב־${done.length} מוצרים`) + (bad.length ? `. לא עודכן: ${bad.map((x) => '#' + x).join(', ')}` : ''), left };
}
