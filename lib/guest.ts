// Buying without signing in (owner 2026-12-24). The order still belongs to the account of the e-mail that was typed (created without
// a password when it is new), but the browser is NOT signed in to that account: it only gets a signed cookie with the numbers of the
// orders it made itself. That opens the pay page and the downloads of those orders, in this browser only, for 7 days –
// nothing in an address, so there is no link that can be passed on, and typing somebody else's e-mail shows nothing of his.
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db } from './db';

const NAME = 'gt_guest'; const DAYS = 7; const MAX = 10;
const sign = (v: string) => createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret-change-me').update('guest|' + v).digest('hex');
export function readGuest(t?: string): number[] {
  const [ids, exp, sig] = String(t || '').split('.');
  if (!ids || !exp || !sig || !(Number(exp) > Date.now())) return [];
  const a = Buffer.from(sign(`${ids}.${exp}`)), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b) ? ids.split('-').map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
}
export async function guestOrders() { return readGuest((await cookies()).get(NAME)?.value); }
/** route handlers only (a page cannot set cookies while it renders) */
export async function addGuestOrder(id: number) {
  const ids = [...(await guestOrders()).filter((x) => x !== id), id].slice(-MAX).join('-'); const exp = Date.now() + DAYS * 86400e3;
  (await cookies()).set(NAME, `${ids}.${exp}.${sign(`${ids}.${exp}`)}`, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 86400 });
}
/** the signed-in owner of the order, or the browser that made it without signing in */
export async function canSeeOrder(o: { id: number; userId: number | null } | null | undefined, u: { id: number } | null | undefined) {
  if (!o) return false;
  if (u && o.userId === u.id) return true;
  return (await guestOrders()).includes(o.id);
}
/** the paid order of this browser that includes a download of this product (itself or as part of a set) */
export async function guestDownload(productId: number) {
  const ids = await guestOrders(); if (!ids.length) return null;
  return db.order.findFirst({
    where: { id: { in: ids }, paymentStatus: 'completed', items: { some: { AND: [
      { OR: [{ productId }, { product: { bundleItems: { some: { productId } } } }] },
      { OR: [{ mode: { in: ['digital', 'both'] } }, { product: { onlyDigital: true } }] },
    ] } } },
    select: { id: true, userId: true },
  });
}
