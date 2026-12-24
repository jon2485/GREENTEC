// "משתמש ספק" (supplier user), as on greentec.co.il: a registered user whom the admin made "משתמש פרימיום" (type 50)
// and linked to products (product → מאפייני מוצר → משתמש ספק). He sees every paid sale of his products in his
// personal area ("רכישות למוצרים שלי": order number, date and time, product, quantity, price – never the buyer),
// the admin sees the same lines in the user card ("הזמנות ספק", with a סטטוס tick) and reports them by date range
// (דו"חות → קבצים דיגיטליים → משתמש ספק).
import { db } from './db';
import { israelDay } from './tz';

export const VENDOR_TYPES = [50, 80]; // 50 = משתמש פרימיום (what the legacy site uses), 80 = ספק
export const vendorUsers = () => db.user.findMany({ where: { type: { in: VENDOR_TYPES } }, select: { id: true, name: true, email: true, legacyId: true }, orderBy: { name: 'asc' } });

/** Paid sale lines of the products linked to this user, newest first. */
/** hidden: true = only the lines the admin took off the supplier's view ("לא להציג לספק" / "לא להציג לאמן"). */
export function vendorSalesWhere(userId: number, q: { from?: string; to?: string; after?: Date | null; hidden?: boolean } = {}) {
  const paid: any = {}; if (q.from) paid.gte = israelDay(q.from); if (q.to) paid.lte = israelDay(q.to, true); if (q.after) paid.gt = q.after;
  // test orders count only on the staging site (so a test purchase there shows up for the rights holder); never in production
  const test = process.env.STAGING === '1' ? {} : { isTest: false };
  return { vendorHidden: !!q.hidden, product: { vendorUserId: userId }, order: { paymentStatus: 'completed', deleted: false, ...test, ...(q.from || q.to || q.after ? { paidAt: paid } : {}) } } as const;
}
export async function vendorSales(userId: number, q: { from?: string; to?: string; after?: Date | null; hidden?: boolean; page?: number; per?: number } = {}) {
  const where = vendorSalesWhere(userId, q);
  const per = q.per || 100; const [total, agg] = await Promise.all([db.orderItem.count({ where }), db.orderItem.aggregate({ where, _sum: { quantity: true } })]);
  const pages = Math.max(1, Math.ceil(total / per)); const page = Math.min(Math.max(1, q.page || 1), pages);
  const items = await db.orderItem.findMany({ where, include: { order: { select: { id: true, orderNumber: true, paidAt: true, createdAt: true, isTest: true } } }, orderBy: [{ order: { paidAt: 'desc' } }, { id: 'desc' }], skip: (page - 1) * per, take: per });
  return { total, qty: agg._sum.quantity || 0, page, pages, per, items };
}
/** Up to when a supplier has seen his sales (owner 2026-12-24: "how many orders he has not viewed, and a link to them").
 *  sales = his last visit to "רכישות למוצרים שלי". No such visit is recorded: 'login' = his last sign-in before the log started
 *  (he may have looked at his sales then), 'log' = he signed in later without opening them → since the log started,
 *  'none' = he has not signed in to this site → everything sold since it went live. Only this site counts: the legacy dates that were
 *  copied to User.lastSeen are ignored (owner 2026-12-24: "the old site is not interesting, only the new one"). */
const LOG_START = new Date('2026-12-21T19:00:00+02:00');
export const GO_LIVE = new Date('2026-12-17T14:04:00+02:00');
export type VendorSeen = { login: Date | null; sales: Date | null; since: Date; why: 'sales' | 'login' | 'log' | 'none' };
export async function vendorSeen(ids: number[]): Promise<Map<number, VendorSeen>> {
  const [users, last] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, lastSeen: true } }),
    db.userActivity.groupBy({ by: ['userId', 'kind'], where: { userId: { in: ids } }, _max: { at: true } }),
  ]);
  return new Map(users.map((u): [number, VendorSeen] => {
    const mine = last.filter((l) => l.userId === u.id);
    const sales = mine.find((l) => l.kind === 'sales')?._max.at || null;
    const login = [u.lastSeen, ...mine.map((l) => l._max.at)].filter((d): d is Date => !!d && d >= GO_LIVE).sort((a, b) => +b - +a)[0] || null;
    if (sales) return [u.id, { login, sales, why: 'sales', since: sales }];
    return [u.id, login ? (login < LOG_START ? { login, sales, why: 'login', since: login } : { login, sales, why: 'log', since: LOG_START }) : { login, sales, why: 'none', since: GO_LIVE }];
  }));
}
/** Orders (and their lines) paid after that moment, for all the suppliers in one query. The same lines as vendorSales({ after }).
 *  null = could not be counted (logged); the screens then show "–" and still open. */
export async function vendorUnseen(seen: Map<number, VendorSeen>): Promise<Map<number, { orders: number; lines: number }> | null> {
  if (!seen.size) return new Map();
  const vals = [...seen].map(([id, s]) => `(${Math.trunc(id)},${(+s.since / 1000).toFixed(3)}::numeric)`).join(','); // numbers only
  try {
  const rows: { id: number; orders: number; lines: number }[] = await db.$queryRawUnsafe(`SELECT v.id::int AS id, COUNT(DISTINCT o.id)::int AS orders, COUNT(*)::int AS lines
    FROM (VALUES ${vals}) AS v(id, since) JOIN "Product" p ON p."vendorUserId" = v.id JOIN "OrderItem" i ON i."productId" = p.id AND NOT i."vendorHidden"
    JOIN "Order" o ON o.id = i."orderId" WHERE o."paymentStatus" = 'completed' AND NOT o.deleted${process.env.STAGING === '1' ? '' : ' AND NOT o."isTest"'}
    AND EXTRACT(EPOCH FROM o."paidAt")::numeric > v.since GROUP BY v.id`);
  return new Map(rows.map((r) => [r.id, { orders: r.orders, lines: r.lines }]));
  } catch (e) { console.error('[vendorUnseen]', e instanceof Error ? e.message : e); return null; }
}
/** "לא להציג לספק" on a whole order (user card → הזמנות ספק): every line of that order that belongs to this supplier. */
export const hideVendorOrder = async (userId: number, orderId: number, on: boolean) => (await db.orderItem.updateMany({ where: { orderId, product: { vendorUserId: userId } }, data: { vendorHidden: on } })).count;
/** How many of his orders are off his view. */
export const vendorHiddenOrders = async (userId: number) => (await db.orderItem.findMany({ where: vendorSalesWhere(userId, { hidden: true }), distinct: ['orderId'], select: { orderId: true } })).length;
export const hasVendorProducts = async (userId: number) => (await db.product.count({ where: { vendorUserId: userId } })) > 0;
/** Date and time as the legacy site prints them: 26/11/2026 20:30 */
export const dmyhm = (d?: Date | null) => {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`;
};
