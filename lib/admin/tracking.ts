// "קישור מעקב" – the shop pastes the courier's link, the customer gets it by mail as a button (owner 2026-12-24:
// "we enter a link the customer can click and follow"). From the orders list (popup, admin.js [data-track]) and from the order itself.
import { db } from '../db';
import { mailTracking, trackingHref, postTrackingUrl, postItem } from '../orderMail';
import { A, AJ, esc, card, dt } from './ui';

export const SHIP_MODES = ['physical', 'both', 'link', 'checkout'];
export const TRACK_MEMO = 'קישור מעקב נשלח ללקוח במייל';
const DONE = /נשלחה|הושלמ|הושלם|בוטלה/; // statuses after which nothing is left to send
const PICKUP = /איסוף/;                 // collected by the customer: no tracking

/** The link inside whatever was pasted – the link alone, or the courier's whole message. '' = no link in it. */
export function extractLink(raw: string): string {
  const t = String(raw || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim(); // direction marks copied with Hebrew text
  const m = t.match(/https?:\/\/[^\s<>"'`]+/i)?.[0] || t.match(/(?:^|[\s:(])((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"'`]+)/i)?.[1] || '';
  if (!m) return '';
  const s = (/^https?:/i.test(m) ? m : 'https://' + m).replace(/[.,;:!?)\]}\u0590-\u05ff]+$/, '');
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && /\.[a-z]{2,}$/i.test(u.hostname) && !u.username ? s : ''; } catch { return ''; }
}

/** An Israel Post item number (13 characters, ends in IL): registered RR123456789IL, courier 01123456789IL, EMS EE… */
export function postNumber(raw: string): string {
  const t = String(raw || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').toUpperCase();
  const whole = t.replace(/[\s-]+/g, ''); if (/^[A-Z0-9]{2}\d{9}IL$/.test(whole)) return whole; // typed with spaces or dashes
  return t.match(/(?:^|[^A-Z0-9])([A-Z0-9]{2}\d{9}IL)(?![A-Z0-9])/)?.[1] || '';
}
/** What the customer gets: the pasted link, or – for an Israel Post number – the same link the post's own site gives after a search
 *  (owner 2026-12-24: he used to search every number there and copy the address). '' = neither. */
export function trackingLink(raw: string): string {
  const link = extractLink(raw);
  let post = false; try { post = !!link && /(^|\.)israelpost\.co\.il$/i.test(new URL(link).hostname); } catch { /* not a link */ }
  if (link && (!post || postItem(link))) return link;
  const n = postNumber(link ? raw.replace(link, ' ') : raw); // the post's page without a number would open an empty search
  return n ? postTrackingUrl(n) : '';
}

type Ship = { id: number; name: string }; type Status = { id: number; title: string };
export const doneIds = (st: Status[]) => st.filter((s) => DONE.test(s.title)).map((s) => s.id);
export const pickupIds = (ships: Ship[]) => ships.filter((s) => PICKUP.test(s.name)).map((s) => s.id);
/** "עוד לא נשלחו": paid orders of the new site with something to ship, no tracking link and no closing status. */
export function toSendWhere(st: Status[], ships: Ship[]) {
  return {
    paymentStatus: 'completed', deleted: false, legacy: false, trackingCode: '', ...(process.env.STAGING === '1' ? {} : { isTest: false }), items: { some: { mode: { in: SHIP_MODES } } },
    AND: [{ OR: [{ userStatusId: null }, { userStatusId: { notIn: doneIds(st) } }] }, { OR: [{ shippingMethodId: null }, { shippingMethodId: { notIn: pickupIds(ships) } }] }],
  };
}
const shippable = (o: any) => (o.items || []).some((i: any) => SHIP_MODES.includes(i.mode));

/** The button of an order in the orders list: "קישור מעקב" while it waits, "קישור נשלח" once there is one (opens the same popup). */
export function trackBtn(o: any, done: number[], pickup: number[]) {
  if (o.deleted || !shippable(o)) return '';
  const wait = !o.trackingCode && o.paymentStatus === 'completed' && !o.legacy && !done.includes(o.userStatusId) && !pickup.includes(o.shippingMethodId);
  if (!wait && !o.trackingCode) return '';
  const name = `${o.firstName || ''} ${o.lastName || ''}`.trim();
  return `<button type="button" class="btn btn-sm ${wait ? 'btn-primary' : 'btn-light'} trk-btn" data-ico="1" data-track="${o.id}" data-track-num="${esc(o.orderNumber || String(o.id))}" data-track-name="${esc(name)}" data-track-mail="${esc(o.email || '')}" data-track-link="${esc(trackingHref(o.trackingCode || ''))}"><i class="icon-${wait ? 'link' : 'check'}" aria-hidden="true"></i> ${wait ? 'קישור מעקב' : 'קישור נשלח'}</button>`;
}

/** The card on the order page. */
export function trackCard(o: any, pickup: number[]) {
  if (!o.trackingCode && ((o.items.length && !o.items.some((i: any) => i.mode !== 'digital')) || pickup.includes(o.shippingMethodId))) return '';
  const last = (o.memos || []).find((m: any) => m.text.startsWith(TRACK_MEMO)); // newest first
  const cur = trackingHref(o.trackingCode || '');
  return card('מעקב משלוח', `<form data-ajax action="${AJ('orders', 'send_tracking', o.id)}" class="trk-form"><label class="form-label" for="trkIn">קישור מעקב הזמנה</label><input class="form-control" id="trkIn" name="trackingCode" dir="ltr" autocomplete="off" placeholder="RR123456789IL" value="${esc(cur)}"><div class="form-text">מספיק מספר המשלוח של דואר ישראל, והאתר בונה את הקישור. אפשר גם להדביק קישור מלא. ${o.email ? `המייל יישלח אל <span dir="ltr">${esc(o.email)}</span>` : 'אין כתובת מייל בהזמנה: הקישור יופיע רק באזור האישי של הלקוח'}.</div>
<div class="d-flex flex-wrap gap-2 align-items-center mt-3"><button class="btn btn-sm btn-primary">${o.trackingCode ? 'שמירה ושליחה שוב ללקוח' : 'שמירה ושליחה ללקוח'}</button>${cur ? `<a class="btn btn-sm btn-light" href="${esc(cur)}" target="_blank" rel="noopener noreferrer">פתיחת הקישור</a>` : ''}${last ? `<span class="small text-muted">נשלח ללקוח ב־${dt(last.createdAt)}</span>` : ''}</div></form>`);
}

/** Save the link, mark the order "החבילה נשלחה!" and mail the customer. An emptied field removes the link (no mail). */
export async function sendTracking(id: number, f: FormData) {
  const raw = String(f.get('trackingCode') || '').trim();
  const o = await db.order.findUnique({ where: { id }, select: { id: true, email: true, trackingCode: true, userStatusId: true, user: { select: { email: true } } } });
  if (!o) return { status: 'error', message: 'ההזמנה לא נמצאה' };
  if (!raw) {
    if (!o.trackingCode) return { status: 'error', message: 'צריך להדביק קישור מעקב' };
    await db.order.update({ where: { id }, data: { trackingCode: '' } }); return { status: 'success', message: 'קישור המעקב הוסר', reload: true };
  }
  const link = trackingLink(raw);
  if (!link) return { status: 'error', message: extractLink(raw) ? 'בקישור הזה אין מספר משלוח. אפשר להזין רק את המספר, והאתר יבנה את הקישור' : 'לא נמצא כאן קישור או מספר משלוח. מספר של דואר ישראל כולל 13 תווים ונגמר ב־IL. לחברה אחרת מדביקים קישור מלא' };
  const statuses = await db.orderStatus.findMany({ select: { id: true, title: true } });
  const sent = statuses.find((s) => /החבילה נשלחה/.test(s.title));
  const closed = o.userStatusId != null && doneIds(statuses).includes(o.userStatusId); // a finished or cancelled order keeps its status
  await db.order.update({ where: { id }, data: { trackingCode: link, ...(sent && !closed ? { userStatusId: sent.id } : {}) } });
  const mailed = await mailTracking(id); // the only mail: it carries the link, so the status change does not send a second one
  if (mailed) await db.orderMemo.create({ data: { orderId: id, text: `${TRACK_MEMO}: ${link}` } });
  const to = (o.email || o.user?.email || '').trim();
  return { status: 'success', message: mailed ? 'הקישור נשלח ללקוח במייל' : to ? 'הקישור נשמר ומופיע באזור האישי, אבל המייל לא נשלח' : 'הקישור נשמר. אין מייל בהזמנה, ולכן לא נשלח מייל', mailed, reload: true };
}

/** "שליחת מעקב בלי הזמנה" (owner 2026-12-25): the same mail to a customer who ordered by phone and has no order on the site.
 *  act=preview returns the mail without sending. Two mistakes are caught once (the answer has confirm: true, force=1 sends anyway):
 *  the customer does have an order that waits for a link, and a number that was already used. */
export async function sendFreeTracking(f: FormData) {
  const t = (k: string) => String(f.get(k) || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
  const bad = (message: string, extra: object = {}) => ({ status: 'error', message, ...extra });
  const name = t('name').replace(/\s+/g, ' ').slice(0, 80), email = t('email').toLowerCase(), items = t('items').split(/\r?\n/).map((x) => x.trim().slice(0, 160)).filter(Boolean).slice(0, 40);
  const raw = t('trackingCode'); const link = trackingLink(raw);
  if (!link) return bad(!raw ? 'צריך להזין מספר משלוח או קישור מעקב' : extractLink(raw) ? 'בקישור הזה אין מספר משלוח. אפשר להזין רק את המספר, והאתר יבנה את הקישור' : 'לא נמצא כאן קישור או מספר משלוח. מספר של דואר ישראל כולל 13 תווים ונגמר ב־IL. לחברה אחרת מדביקים קישור מלא', { field: 'trackingCode' });
  const { freeTrackingMail } = await import('../orderMail');
  const m = await freeTrackingMail({ name, link, items });
  if (t('act') === 'preview') return { status: 'success', html: m.html, subject: m.subject };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad('כתובת המייל אינה תקינה', { field: 'email' });
  if (t('force') !== '1') {
    const same = { equals: email, mode: 'insensitive' as const }; const sel = { id: true, orderNumber: true, firstName: true, lastName: true };
    const who = (o: { id: number; orderNumber: string | null; firstName: string | null; lastName: string | null }) => `${o.orderNumber || o.id}${`${o.firstName || ''} ${o.lastName || ''}`.trim() ? ' של ' + `${o.firstName || ''} ${o.lastName || ''}`.trim() : ''}`;
    const n = postItem(link); const used = await db.order.findFirst({ where: { trackingCode: n ? { contains: n } : link, deleted: false }, select: sel });
    if (used) return bad(`המספר הזה כבר רשום בהזמנה ${who(used)}.`, { confirm: true, href: A('orders', 'view', { id: used.id }) });
    const before = await db.trackingMail.findFirst({ where: { link }, orderBy: { id: 'desc' } });
    if (before) return bad(`המספר הזה כבר נשלח אל ${before.email} ב־${dt(before.createdAt)}.`, { confirm: true });
    const ships = await db.shippingMethod.findMany({ select: { id: true, name: true } }); const statuses = await db.orderStatus.findMany({ select: { id: true, title: true } });
    const { legacy: _any, ...waits } = toSendWhere(statuses, ships); // old-site orders too
    const open = await db.order.findFirst({ where: { ...waits, createdAt: { gte: new Date(Date.now() - 60 * 864e5) }, AND: [...waits.AND, { OR: [{ email: same }, { user: { email: same } }] }] }, orderBy: { id: 'desc' }, select: sel });
    if (open) return bad(`יש באתר הזמנה שמחכה למספר משלוח: ${who(open)}. כדאי לעדכן בה, כדי שהקישור יופיע גם באזור האישי.`, { confirm: true, href: A('orders', 'view', { id: open.id }) });
  }
  const { sendMail } = await import('../mail');
  if (!(await sendMail(email, m.subject, m.html, m.text).catch(() => false))) return bad('המייל לא נשלח. בדקו את הכתובת ונסו שוב');
  await db.trackingMail.create({ data: { name, email, link, items: items.join('\n') } });
  return { status: 'success', message: 'הקישור נשלח ללקוח במייל', mailed: true };
}
/** the last ones sent, for the popup */
export async function freeTrackingList() {
  const rows = await db.trackingMail.findMany({ orderBy: { id: 'desc' }, take: 5 });
  return { status: 'success', rows: rows.map((r) => ({ name: r.name, email: r.email, code: postItem(r.link) || r.link, link: r.link, at: dt(r.createdAt) })) };
}
