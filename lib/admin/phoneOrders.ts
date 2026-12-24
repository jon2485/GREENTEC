import { db } from '../db';
import { expressIds, expressTag } from './express';
import { A, AJ, esc, btn, actBtn, dt, shekel } from './ui';
// Orders placed with "תשלום בטלפון": the customer waits for a call (owner 2026-12-24: "alert me in the admin").
// Waiting = method phone, still "ממתין לתשלום", and nobody pressed "טיפלתי" (kept as an order memo, so the order shows when it was done).
// Any other payment status set by hand (שולם, מושהה, מבוטל…) ends the alert too. Orders of the old site are not counted.
export const PHONE_DONE = 'הזמנה טלפונית – טופלה';
export const phoneWaiting = () => ({
  paymentMethod: 1, paymentStatus: 'pending', deleted: false, legacy: false, ...(process.env.STAGING === '1' ? {} : { isTest: false }),
  memos: { none: { text: { startsWith: PHONE_DONE } } },
});
export const isPhoneWaiting = (o: any) => o.paymentMethod === 1 && o.paymentStatus === 'pending' && !o.deleted && !o.legacy && (process.env.STAGING === '1' || !o.isTest) && !(o.memos || []).some((m: any) => m.text.startsWith(PHONE_DONE));

export const telLink = (phone: string, cls = 'btn btn-sm btn-success adm-call') => { const p = String(phone || '').replace(/[^\d+]/g, ''); return p ? `<a class="${cls}" href="tel:${esc(p)}"><i class="icon-phone"></i> חיוג</a>` : ''; };
export const doneBtn = (id: number) => actBtn(AJ('orders', 'phone_done', id), 'טיפלתי', '', 'btn-light');

const SHOW = 5;
/** the red box above every admin screen; '' when nobody waits */
export async function phoneAlert() {
  const where = phoneWaiting();
  const [count, rows] = await Promise.all([db.order.count({ where }), db.order.findMany({ where, orderBy: { id: 'desc' }, take: SHOW, select: { id: true, orderNumber: true, firstName: true, lastName: true, phone: true, total: true, createdAt: true, shippingMethodId: true } })]);
  if (!count) return { count: 0, last: 0, html: '' };
  const exp = await expressIds();
  const html = `<div class="adm-phone" role="alert"><div class="adm-phone-h"><i class="icon-phone" aria-hidden="true"></i><b>${count === 1 ? 'הזמנה טלפונית אחת ממתינה לשיחה ממך' : `${count} הזמנות טלפוניות ממתינות לשיחה ממך`}</b>${btn(A('orders', 'manage', { phone: 'wait' }), 'לכל הממתינות', 'btn-light')}</div>
<ul>${rows.map((o) => `<li><a class="adm-phone-o" href="${A('orders', 'view', { id: o.id })}"><b>#${esc(o.orderNumber || String(o.id))}</b> <span>${esc(`${o.firstName} ${o.lastName}`.trim())}</span></a>${expressTag(exp, o)}<span class="adm-phone-i"><span dir="ltr">${esc(o.phone)}</span> · ${shekel(o.total)} · ${dt(o.createdAt)}</span><span class="adm-phone-b">${telLink(o.phone)}${doneBtn(o.id)}</span></li>`).join('')}</ul></div>`;
  return { count, last: rows[0].id, html };
}
export async function phoneDone(id: number, who: string) {
  const o = await db.order.findUnique({ where: { id }, include: { memos: true } });
  if (!o) return { status: 'error', message: 'ההזמנה לא נמצאה' };
  if (isPhoneWaiting(o)) await db.orderMemo.create({ data: { orderId: id, text: `${PHONE_DONE}${who ? ` (${who})` : ''}` } });
  return { status: 'success', message: 'סומן שטופל. ההזמנה עדיין ממתינה לתשלום', reload: true };
}
