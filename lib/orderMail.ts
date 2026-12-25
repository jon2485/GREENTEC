// Customer e-mails about an order: confirmation after payment, a status change (statuses with "שליחת הודעה"),
// the tracking link, and an admin note marked "לשלוח ללקוח". Sent from MAIL_FROM through lib/mail.ts.
// They never throw: a mail problem must not break a payment or an admin save.
import { db } from './db';
import { sendMail } from './mail';
import { money } from './format';
import { SITE } from './seo';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const num = (o: { orderNumber?: string | null; id: number }) => o.orderNumber || String(o.id);
const orderLink = (id: number) => `${SITE}/account?tab=orders&order=${id}`;
const button = (href: string, text: string) => `<p style="margin:22px 0"><a href="${esc(href)}" style="display:inline-block;background:#cadb2d;color:#2a2b2c;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(text)}</a></p>`;
const wrap = (title: string, body: string) => `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#2a2b2c;max-width:600px;margin:auto">
<h2 style="font-size:20px;margin:0 0 12px">${esc(title)}</h2>${body}
<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px"><p style="font-size:13px;color:#666">גרינטק – מוזיקה ותוכן יהודי · ${esc(SITE.replace(/^https?:\/\//, ''))}<br>שירות לקוחות: 050-8-666-800 · א׳–ה׳ 10:00–16:00</p></div>`;

async function load(orderId: number) {
  return db.order.findUnique({ where: { id: orderId }, include: { items: true, user: { select: { email: true } } } });
}
const recipient = (o: NonNullable<Awaited<ReturnType<typeof load>>>) => (o.email || o.user?.email || '').trim();
const hello = (o: { firstName?: string | null }) => `<p>שלום${o.firstName ? ' ' + esc(o.firstName) : ''},</p>`;

/** Israel Post's tracking page with the item already searched (its address checked on the live site 2026-12-24; no /en = Hebrew). */
export const postTrackingUrl = (n: string) => `https://doar.israelpost.co.il/deliverytracking?itemcode=${encodeURIComponent(n)}`;
/** The item number inside an Israel Post link ('' = none, or another courier). */
export function postItem(link: string) { try { const u = new URL(link); return /(^|\.)israelpost\.co\.il$/i.test(u.hostname) ? (u.searchParams.get('itemcode') || '').trim() : ''; } catch { return ''; } }
/** Is this a link (to show as a button) or just a tracking number? */
export function trackingHref(code: string) {
  const c = String(code || '').trim();
  if (!c) return '';
  if (/^https?:\/\//i.test(c)) return c;
  return postTrackingUrl(c);
}

async function send(o: NonNullable<Awaited<ReturnType<typeof load>>>, subject: string, title: string, body: string) {
  const to = recipient(o); if (!to || o.isTest && process.env.STAGING !== '1') return false;
  return sendMail(to, subject, wrap(title, body), '').catch(() => false);
}

export async function mailOrderConfirmation(orderId: number) {
  try {
    const o = await load(orderId); if (!o) return false;
    const digital = o.items.some((i) => i.mode === 'digital' || i.mode === 'both');
    const shipped = o.items.some((i) => i.mode !== 'digital');
    const rows = o.items.map((i) => `<tr><td style="padding:6px 0">${esc(i.name)}${i.quantity > 1 ? ` × ${i.quantity}` : ''}</td><td style="padding:6px 0;text-align:left;white-space:nowrap">${money(Number(i.price) * i.quantity)}</td></tr>`).join('');
    const body = `${hello(o)}<p>תודה על הרכישה! קיבלנו את התשלום להזמנה מספר <b dir="ltr">${esc(num(o))}</b>.</p>
<table style="width:100%;border-collapse:collapse;font-size:15px">${rows}
${shipped ? `<tr><td style="padding:6px 0;border-top:1px solid #eee">משלוח</td><td style="padding:6px 0;border-top:1px solid #eee;text-align:left">${Number(o.shippingPrice) ? money(o.shippingPrice) : 'חינם'}</td></tr>` : ''}
${Number(o.discount) ? `<tr><td style="padding:6px 0">הנחה</td><td style="padding:6px 0;text-align:left">-${money(o.discount)}</td></tr>` : ''}
<tr><td style="padding:8px 0;border-top:2px solid #2a2b2c"><b>סה״כ</b></td><td style="padding:8px 0;border-top:2px solid #2a2b2c;text-align:left"><b>${money(o.total)}</b></td></tr></table>
${digital ? '<p>ההורדות שלך כבר זמינות באזור האישי, תחת "ההזמנות שלי".</p>' : ''}${shipped ? '<p>נעדכן אותך במייל כשהחבילה תצא אליך, יחד עם קישור למעקב.</p>' : ''}
${button(orderLink(o.id), digital ? 'להורדות ולפרטי ההזמנה' : 'לפרטי ההזמנה')}`;
    return await send(o, `אישור הזמנה ${num(o)} – גרינטק`, 'תודה על ההזמנה!', body);
  } catch { return false; }
}

/** "הקובץ שלך מוכן" – once, only when the customer asked for it and closed the page. No file address in the mail: a link to the personal area. */
export async function mailPackReady(packId: string) {
  try {
    const p = await db.downloadPack.findUnique({ where: { id: packId }, include: { user: { select: { email: true, name: true } } } });
    if (!p || p.status !== 'ready' || !p.notify || p.notifiedAt) return false;
    const first = await db.downloadPack.updateMany({ where: { id: p.id, notifiedAt: null }, data: { notifiedAt: new Date() } }); if (!first.count) return false;
    if (p.seenAt && Date.now() - p.seenAt.getTime() < 20000) return false; // the page is open: the download starts there by itself
    const to = (p.user?.email || '').trim(); if (!to) return false;
    const body = `<p>שלום${p.user?.name ? ' ' + esc(p.user.name.split(' ')[0]) : ''},</p><p>הקובץ עם ${p.total} האלבומים שלך מוכן ומחכה לך באזור האישי. הוא יישמר שם 7 ימים, ואפשר להכין אותו שוב בכל עת.</p>
${button(p.orderId ? orderLink(p.orderId) : `${SITE}/account?tab=downloads`, 'להורדה באזור האישי')}<p style="font-size:14px;color:#666">מטעמי אבטחה, ההורדה פועלת רק אחרי התחברות לחשבון שלך.</p>`;
    return await sendMail(to, 'האלבומים שלך מוכנים להורדה – גרינטק', wrap('האלבומים שלך מוכנים', body), '').catch(() => false);
  } catch { return false; }
}

// variables in status titles/messages (legacy order-status screen): {שם פרטי} {שם משפחה} {שם מלא} {מספר הזמנה} {קישור להזמנה} {סה"כ לתשלום}
export function fillVars(t: string, o: any, html = true) {
  const e = html ? esc : (x: unknown) => String(x ?? '');
  const map: Record<string, string> = { 'שם פרטי': e(o.firstName), 'שם משפחה': e(o.lastName), 'שם מלא': e(`${o.firstName || ''} ${o.lastName || ''}`.trim()), 'מספר הזמנה': e(num(o)), 'קישור להזמנה': orderLink(o.id), 'סה"כ לתשלום': e(money(o.total)), 'סה״כ לתשלום': e(money(o.total)) };
  return String(t || '').replace(/\{([^{}]{2,20})\}/g, (m, k) => (k.trim() in map ? map[k.trim()] : m));
}
export async function mailStatusChange(orderId: number, statusId: number) {
  try {
    const [o, st] = await Promise.all([load(orderId), db.orderStatus.findUnique({ where: { id: statusId } })]);
    if (!o || !st || !st.sendMessage) return false;
    const track = trackingHref(o.trackingCode || '');
    const body = `${hello(o)}<p>הסטטוס של הזמנה מספר <b dir="ltr">${esc(num(o))}</b> עודכן: <b>${esc(st.title)}</b></p>${fillVars(st.message || '', o)}${track ? button(track, 'למעקב אחר החבילה') : ''}${button(orderLink(o.id), 'לפרטי ההזמנה')}`;
    return await send(o, st.mailTitle ? fillVars(st.mailTitle, o, false) : `${st.title} – הזמנה ${num(o)}`, st.title, body);
  } catch { return false; }
}

/** The parcel left: tracking number and link, how it arrives, what is in it (design and shipping terms: lib/trackingMail.ts). */
export async function mailTracking(orderId: number) {
  try {
    const o = await load(orderId); if (!o || !o.trackingCode) return false;
    const to = recipient(o); if (!to || (o.isTest && process.env.STAGING !== '1')) return false;
    const code = o.trackingCode.trim(); const ship = o.items.filter((i) => i.mode !== 'digital');
    const [method, prods] = await Promise.all([
      o.shippingMethodId ? db.shippingMethod.findUnique({ where: { id: o.shippingMethodId }, select: { name: true } }) : null,
      db.product.findMany({ where: { id: { in: ship.map((i) => i.productId).filter((x): x is number => !!x) } }, select: { id: true, mainImage: true } }),
    ]);
    const img = (id: number | null) => { const u = prods.find((p) => p.id === id)?.mainImage || ''; return u ? u.replace('/resized/large/', '/resized/medium/') : ''; };
    const { trackingMailHtml } = await import('./trackingMail');
    const m = trackingMailHtml({ num: num(o), firstName: o.firstName, link: trackingHref(code), code: /^https?:\/\//i.test(code) ? '' : code, method: method?.name, country: o.country, phone: o.phone, address: o.address, houseNumber: o.houseNumber, apartment: o.apartment, floor: o.floor, city: o.city,
      items: ship.map((i) => ({ name: i.name, quantity: i.quantity, img: img(i.productId) })), orderUrl: orderLink(o.id) });
    return await sendMail(to, `החבילה שלך נשלחה – הזמנה ${num(o)}`, m.html, m.text).catch(() => false);
  } catch (e) { console.error('[mail] tracking', orderId, String(e).slice(0, 200)); return false; }
}

/** The same mail for a customer without an order on the site (admin: "שליחת מעקב בלי הזמנה"). How it arrives is read from the shipment number. */
export async function freeTrackingMail(o: { name: string; link: string; items: string[] }) {
  const { trackingMailHtml, shipTerms } = await import('./trackingMail'); const n = postItem(o.link); let method = '';
  if (n) { // our own method of the same kind, for the number of days
    const kind = shipTerms('דואר רשום', 'IL', n).kind;
    const all = await db.shippingMethod.findMany({ where: { active: true }, orderBy: { sort: 'asc' }, select: { name: true } });
    method = all.find((m) => shipTerms(m.name).kind === kind)?.name || 'דואר רשום';
  }
  return { subject: 'החבילה שלך מגרינטק נשלחה', ...trackingMailHtml({ firstName: o.name, link: o.link, method, country: 'IL', items: o.items.map((name) => ({ name, quantity: 1 })) }) };
}

export async function mailMemo(orderId: number, text: string) {
  try {
    const o = await load(orderId); if (!o) return false;
    const body = `${hello(o)}<p>עדכון להזמנה מספר <b dir="ltr">${esc(num(o))}</b>:</p><p>${esc(text).replace(/\n/g, '<br>')}</p>${button(orderLink(o.id), 'לפרטי ההזמנה')}`;
    return await send(o, `עדכון להזמנה ${num(o)} – גרינטק`, 'עדכון להזמנה שלך', body);
  } catch { return false; }
}

/** Safety net: a paid download whose file was never uploaded (or a bundle component without a file) → e-mail the shop at once,
 *  so the team can upload it / send it. The customer already sees "הקובץ יהיה זמין להורדה בקרוב" in the personal area. */
export async function alertMissingFiles(orderId: number) {
  try {
    const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, isTest: true, items: { select: { id: true, name: true, mode: true, product: { select: { id: true, name: true, digitalFile: true, onlyDigital: true, bundleItems: { select: { product: { select: { id: true, name: true, digitalFile: true } } } } } } } } } });
    if (!o) return false;
    const missing: { id: number; name: string }[] = []; const manual: { id: number; name: string }[] = [];
    for (const i of o.items) {
      const p = i.product; if (!p || !(i.mode === 'digital' || i.mode === 'both' || p.onlyDigital)) continue;
      const parts = p.bundleItems.length ? [p, ...p.bundleItems.map((b) => b.product)] : [p];
      const with_ = parts.filter((x) => x.digitalFile);
      if (!with_.length) missing.push({ id: p.id, name: p.name }); else if (p.bundleItems.length) for (const b of p.bundleItems) if (!b.product.digitalFile) missing.push({ id: b.product.id, name: b.product.name });
      // legacy "file" that is only a note ("יישלח במייל") – the team sends the content by e-mail, as on the legacy site
      for (const x of with_) if (/\.txt$/i.test(x.digitalFile)) manual.push({ id: x.id, name: x.name });
    }
    if (!missing.length && !manual.length) return false;
    const to = ((await db.setting.findUnique({ where: { key: 'email' } }))?.value || '').trim() || 'sales@greentec.co.il';
    const li = (m: { id: number; name: string }) => `<li><a href="${esc(SITE)}/admin?am=products&ac=edit&id=${m.id}#digital">${esc(m.name)}</a> (#${m.id})</li>`;
    const head = `<p>הזמנה <b dir="ltr">${esc(num(o))}</b>${o.isTest ? ' [הזמנת בדיקה]' : ''}:</p>`;
    const a = missing.length ? `<p><b>נקנתה הורדה של מוצר שאין לו קובץ באתר:</b></p><ul>${missing.map(li).join('')}</ul><p>הלקוח רואה באזור האישי "הקובץ יהיה זמין להורדה בקרוב". ברגע שתעלו את הקובץ (עריכת מוצר → קבצים דיגיטליים) כפתור ההורדה יופיע אצלו מעצמו.</p>` : '';
    const b = manual.length ? `<p><b>מוצרים שנשלחים ללקוח במייל (כמו באתר הישן):</b></p><ul>${manual.map(li).join('')}</ul><p>יש לשלוח ללקוח את התוכן למייל שבהזמנה.</p>` : '';
    const subject = missing.length ? `נדרש קובץ להורדה – הזמנה ${num(o)}` : `לשלוח ללקוח במייל – הזמנה ${num(o)}`;
    return await sendMail(to, subject, wrap(missing.length ? 'נמכר מוצר דיגיטלי בלי קובץ' : 'נמכר מוצר שנשלח במייל', head + a + b + button(`${SITE}/admin?am=orders&ac=view&id=${o.id}`, 'לצפייה בהזמנה')), '').catch(() => false);
  } catch { return false; }
}

/** New paid order → the shop's own mailbox (Setting "orders_email", else "email", else sales@greentec.co.il), like the legacy
 *  site's "הזמנה חדשה" notice. Sent once, from completeOrder (first payment only). Never for test orders in production. */
export async function mailShopNewOrder(orderId: number) {
  try {
    const o = await load(orderId); if (!o || (o.isTest && process.env.STAGING !== '1')) return false;
    const st = await db.setting.findMany({ where: { key: { in: ['orders_email', 'email'] } } });
    const val = (k: string) => (st.find((x) => x.key === k)?.value || '').trim();
    // one or more addresses, comma separated (e.g. the owner's own-domain mailbox and a personal one)
    const tos = (val('orders_email') || val('email') || 'sales@greentec.co.il').split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /@/.test(x));
    const modeName: Record<string, string> = { digital: 'הורדה', both: 'אלבום + הורדה', physical: 'עותק פיזי', link: 'מהדורה נוספת', checkout: 'מוצר קופה' };
    const rows = o.items.map((i) => `<tr><td style="padding:5px 0">${esc(i.name)}${i.quantity > 1 ? ` × ${i.quantity}` : ''} <span style="color:#666">(${esc(modeName[i.mode] || i.mode)})</span></td><td style="padding:5px 0;text-align:left;white-space:nowrap">${money(Number(i.price) * i.quantity)}</td></tr>`).join('');
    const who = [`${o.firstName || ''} ${o.lastName || ''}`.trim(), recipient(o), (o as any).phone || ''].filter(Boolean).map(esc).join(' · ');
    // express courier: first thing in the subject and a bright strip in the mail (owner 2026-12-24)
    const { isExpress } = await import('./admin/express');
    const express = o.shippingMethodId ? isExpress((await db.shippingMethod.findUnique({ where: { id: o.shippingMethodId }, select: { name: true } }))?.name) : false;
    const body = `${express ? '<p style="background:#e8590c;color:#fff;font-size:20px;font-weight:bold;text-align:center;padding:12px;border-radius:8px;margin:0 0 16px">משלוח אקספרס</p>' : ''}<p>התקבלה הזמנה חדשה ששולמה: <b dir="ltr">${esc(num(o))}</b></p><p>${who}</p>
<table style="width:100%;border-collapse:collapse;font-size:15px">${rows}
${Number(o.shippingPrice) ? `<tr><td style="padding:5px 0">משלוח</td><td style="padding:5px 0;text-align:left">${money(o.shippingPrice)}</td></tr>` : ''}
${Number(o.discount) ? `<tr><td style="padding:5px 0">הנחה</td><td style="padding:5px 0;text-align:left">-${money(o.discount)}</td></tr>` : ''}
<tr><td style="padding:8px 0;border-top:2px solid #2a2b2c"><b>סה״כ</b></td><td style="padding:8px 0;border-top:2px solid #2a2b2c;text-align:left"><b>${money(o.total)}</b></td></tr></table>
${button(`${SITE}/admin?am=orders&ac=view&id=${o.id}`, 'לצפייה בהזמנה בניהול')}`;
    const { sendMailDetailed } = await import('./mail');
    let any = false;
    for (const to of tos) {
      const r = await sendMailDetailed(to, `${express ? 'אקספרס! ' : ''}הזמנה חדשה ${num(o)} – ${money(o.total)}`, wrap('הזמנה חדשה באתר', body), '').catch((e) => ({ ok: false, error: String(e) }));
      console.log('[mail] shop new-order notice', o.id, to.split('@')[1], r.ok ? 'sent' : (r as any).queued ? 'kept for another try' : 'FAILED ' + String((r as any).status || '') + ' ' + String((r as any).error || '').slice(0, 200));
      any = any || r.ok;
    }
    return any;
  } catch (e) { console.error('[mail] shop new-order notice error', orderId, String(e).slice(0, 300)); return false; }
}
