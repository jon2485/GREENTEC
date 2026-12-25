import { redirect } from 'next/navigation';
import { cartView } from '@/lib/cartData';
import { currentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { esc } from '@/lib/render';
import { money } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'תשלום | גרינטק', robots: { index: false } };

import { payMethodsHtml, PAY_SUBMIT } from '@/lib/payMethods';
import { googleButton } from '@/lib/google';
const ERR: Record<string, string> = { email: 'כתובת המייל אינה תקינה. נא לבדוק ולנסות שוב.', rate: 'יותר מדי ניסיונות. נסו שוב בעוד כרבע שעה.', contact: 'לא ניתן להשלים את ההזמנה עם כתובת המייל הזו. נא לפנות אלינו: 050-8-666-800.' };
export default async function Checkout({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const u = await currentUser();
  const v = await cartView(undefined, sp.coupon, sp.shipping ? +sp.shipping : undefined, sp.country || undefined);
  // "מוצר קופה" (legacy): products offered here for an extra price once the cart reaches their sum
  const base = v.items.filter((i: any) => i.mode !== 'checkout').reduce((a: number, i: any) => a + i.total, 0);
  const inCart = new Set(v.items.map((i: any) => i.product.id));
  const offers = base ? (await db.product.findMany({ where: { status: 1, checkoutProduct: true, checkoutPrice: { not: null } }, take: 50, orderBy: { id: 'asc' } }))
    .filter((p: any) => !inCart.has(p.id) && (p.checkoutCartSum == null || base >= Number(p.checkoutCartSum)) && p.quantity !== 0).slice(0, 3) : []; // filter first, then the first 3 that qualify
  const offerBox = offers.length ? `<div class="gt-offer mb-3">${offers.map((p: any) => `<div class="d-flex align-items-center gap-3"><div class="flex-grow-1"><b>${esc(p.name)}</b><div class="small text-secondary">תוספת מיוחדת להזמנה הזו – ${money(Number(p.checkoutPrice))}</div></div><button type="button" class="btn btn-primary btn-sm" data-gt-offer="${p.id}">הוספה</button></div>`).join('')}</div>` : '';
  const countries = v.needsShipping ? (await db.country.findMany({ where: { active: true } })).filter((c) => c.code).sort((a, b) => (a.code === 'IL' ? -1 : b.code === 'IL' ? 1 : a.name.localeCompare(b.name, 'he'))) : [];
  const qs = (o: Record<string, string | number | undefined>) => { const q = new URLSearchParams(); const all = { coupon: sp.coupon, country: v.country === 'IL' ? undefined : v.country, shipping: sp.shipping, ...o }; for (const [k, x] of Object.entries(all)) if (x !== undefined && x !== '') q.set(k, String(x)); return '?' + q.toString(); };
  if (!v.items.length) redirect('/cart');
  const last = u ? await db.order.findFirst({ where: { userId: u.id }, orderBy: { id: 'desc' } }) : null;
  const val = (k: string, d = '') => esc((last as any)?.[k] || d);
  const [fn, ...ln] = (u?.name || '').split(' ');
  const card = (title: string, body: string) => `<div class="card mb-24px"><div class="card-body"><div class="d-flex gap-3 align-items-center mb-20px"><h5 class="fs-5 mb-0 font-heebo fw-normal tracking-tight text-dark">${title}</h5></div><div class="font-heebo">${body}</div></div></div>`;
  const inp = (n: string, l: string, req: boolean, v2: string, ph = '', type = 'text') => `<label class="form-label">${l}${req ? ' <span class="text-danger">*</span>' : ''}</label><input type="${type}" name="${n}" class="form-control" placeholder="${ph}" value="${v2}"${req ? ' required' : ''}>`;
  // shipping methods as cards (owner 2026-12-21: "more modern and clear"): icon, name, delivery time and price at a glance;
  // the method's notes from the admin open under the chosen card only
  const ICON: Record<string, string> = {
    pickup: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6"/></svg>',
    express: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 6h13v10H1zM14 10h4l3 3v3h-7M5.5 19a2 2 0 100-4 2 2 0 000 4zM17.5 19a2 2 0 100-4 2 2 0 000 4z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18v14H3zM3 6l9 7 9-7"/></svg>',
  };
  const shipCard = (m: any, sel: boolean, href: string) => {
    let name = String(m.name || '').trim();
    const t = name.match(/(\d+\s*(?:-|–|עד)\s*\d+)\s*ימי\s*עסקים/);
    if (t) name = name.replace(t[0], '').replace(/[,\s–-]+$/, '').replace(/\s{2,}/g, ' ').replace(/,\s*\(/, ' (').trim();
    const kind = /איסוף/.test(m.name) ? 'pickup' : /שליח|אקספרס|express/i.test(m.name) ? 'express' : 'mail';
    const price = m.quote.price ? money(m.quote.price) : 'חינם';
    const chips = [t ? `<span class="gt-ship-chip">${esc(t[1].replace(/\s*(?:-|–)\s*/, '–').replace(/\s*עד\s*/, '–'))} ימי עסקים</span>` : '',
      m.quote.freeFrom != null && m.quote.price ? `<span class="gt-ship-chip gt-ship-chip-free">חינם מעל ${money(m.quote.freeFrom)}</span>` : '',
      m.quote.byWeight ? '<span class="gt-ship-chip">לפי משקל החבילה</span>' : ''].join('');
    return `<div class="gt-ship${sel ? ' is-sel' : ''}"><label class="gt-ship-row" for="sh${m.id}"><input class="gt-ship-radio" type="radio" name="shipping" value="${m.id}" id="sh${m.id}"${sel ? ' checked' : ''} onchange="gtCheckoutGo('${href}', this)"><span class="gt-ship-ico">${ICON[kind]}</span><span class="gt-ship-main"><span class="gt-ship-name">${esc(name)}</span>${chips ? `<span class="gt-ship-chips">${chips}</span>` : ''}</span><span class="gt-ship-price${m.quote.price ? '' : ' is-free'}">${price}</span></label>${sel && m.content ? `<div class="gt-ship-info">${m.content}</div>` : ''}</div>`;
  };
  const ship = v.needsShipping ? card('פרטי משלוח', `<div class="mb-3">${inp('address', 'רחוב', true, val('address'), 'שם הרחוב')}</div><div class="row"><div class="col-4 mb-3">${inp('houseNumber', 'מספר בית', true, val('houseNumber'), '', 'text" inputmode="numeric')}</div><div class="col-4 mb-3">${inp('floor', 'קומה', false, val('floor'), 'מומלץ')}</div><div class="col-4 mb-3">${inp('apartment', 'דירה', false, val('apartment'), 'מומלץ')}</div></div><p class="small text-secondary mt-n2 mb-3">כדאי למלא קומה ודירה – כך החבילה תגיע אליך בלי עיכובים.</p><div class="row"><div class="col-6 mb-3">${inp('city', 'עיר', true, val('city'))}</div><div class="col-6 mb-3">${inp('zip', 'מיקוד', false, val('zip'))}</div></div>
<div class="mb-3"><label class="form-label">ארץ <span class="text-danger">*</span></label><select class="form-select" name="country" onchange="gtCheckoutGo(this.options[this.selectedIndex].dataset.qs)">${countries.map((c) => `<option value="${esc(c.code)}" data-qs="${esc(qs({ country: c.code === 'IL' ? '' : c.code, shipping: '' }))}"${c.code === v.country ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
<div class="mb-3" id="gtShipBox"><label class="form-label">שיטת משלוח</label>${v.noMethod ? '<p class="gt-flash err">אין כרגע שיטת משלוח לארץ זו. נא לפנות אלינו בטלפון 050-8-666-800 או במייל.</p>' : `<div class="gt-ship-list">${v.methods.map((m: any) => shipCard(m, m.id === v.method?.id, esc(qs({ shipping: m.id })))).join('')}</div>`}</div>`) : '';
  // not signed in: buying needs no account; signing in is offered, never required (owner 2026-12-24)
  const next = `/checkout${qs({})}`;
  const guestBox = `<div class="gt-guest"><div class="gt-guest-t"><b>אפשר לקנות בלי להירשם</b><span>ממלאים את הפרטים כאן למטה וממשיכים לתשלום.</span></div><div class="gt-guest-a">${googleButton(next).split('\n<div class="gt-or">')[0]}<a class="gt-guest-login" href="/login?next=${encodeURIComponent(next)}">יש לי חשבון, להתחברות</a></div></div>`;
  const html = `<section class="content-section"><div class="container"><h1 class="header-text">תשלום</h1><p class="subheader-text">יש לך ${v.count} מוצרים בסל</p>
${process.env.STAGING === '1' ? '<p class="gt-flash">סביבת בדיקה: התשלום כאן מדומה ואינו מחייב כרטיס אשראי.</p>' : ''}${sp.err ? `<p class="gt-flash err">${ERR[sp.err] || 'נא למלא את כל שדות החובה.'}</p>` : ''}${u ? '' : guestBox}
<form method="post" action="/api/checkout"><input type="hidden" name="coupon" value="${esc(sp.coupon || '')}">${!v.needsShipping ? '' : ''}<div class="row"><div class="col-12 col-lg-6 px-md-3">
${card('פרטי החשבון', `<div class="row"><div class="col-6 mb-3">${inp('firstName', 'שם פרטי', true, val('firstName', fn))}</div><div class="col-6 mb-3">${inp('lastName', 'שם משפחה', false, val('lastName', ln.join(' ')))}</div></div>`)}
${card('פרטי קשר', `<div class="mb-3">${inp('email', 'דואר אלקטרוני', true, val('email', u?.email), 'example@email.com', 'email')}<div class="gt-mailfix" data-gt-mailfix role="status" hidden></div></div><div>${inp('phone', 'טלפון', true, val('phone', u?.phone), '050-1234567', 'tel')}</div>`)}
${ship}${card('הערות להזמנה', '<textarea class="form-control" name="notes" rows="3" placeholder="הערות מיוחדות (אופציונלי)"></textarea>')}
</div><div class="col-12 col-lg-6 px-md-3"><div class="card card-summary"><div class="card-body font-heebo"><h6 class="card-title font-heebo">ההזמנה שלך</h6>${offerBox}<div class="d-flex flex-column gap-3 items border-bottom pb-4">
${v.items.map((i: any) => `<div class="d-flex justify-content-between"><p class="mb-0">${esc(i.product.name)} <small class="text-secondary">· ${esc(i.label)}${i.qty > 1 ? ' × ' + i.qty : ''}</small></p><p class="mb-0">${money(i.total)}</p></div>`).join('')}
<div class="d-flex justify-content-between"><p class="mb-0">משלוח</p><p class="mb-0">${!v.needsShipping ? 'ללא' : v.shipping ? money(v.shipping) : 'חינם'}</p></div>${v.discount ? `<div class="d-flex justify-content-between"><p class="mb-0">הנחה (${esc(v.coupon?.code)})</p><p class="mb-0">-${money(v.discount)}</p></div>` : ''}</div>
<div class="d-flex justify-content-between py-4 border-bottom"><h5 class="fs-5 mb-0">סה״כ</h5><h5 class="fs-4 text-green mb-0">${money(v.total)}</h5></div>
<div class="py-3"><div class="form-label mb-2">אמצעי תשלום</div>${payMethodsHtml()}</div>
<button type="submit" class="btn btn-primary w-100 gt-pay-submit" data-gt-pay-submit>${PAY_SUBMIT[5]}</button><p class="gt-pay-secure"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 0 1 6 0v3H9Z"/></svg> התשלום מאובטח ומוצפן. פרטי האשראי לא נשמרים באתר.</p></div></div></div></div></form></div></section>`;
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
