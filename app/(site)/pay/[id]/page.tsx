import { notFound } from 'next/navigation';
import { db } from '@/lib/db';
import { currentUser } from '@/lib/auth';
import { canSeeOrder } from '@/lib/guest';
import { esc } from '@/lib/render';
import { money } from '@/lib/format';
import { testPayments } from '@/lib/payments';
import { orderDetailHtml } from '@/lib/orderView';
import { payplusReady, payplusLive, settleOrder } from '@/lib/payplus';
import { paypalReady } from '@/lib/paypal';
import { getSettings } from '@/lib/settings';
import { parseScripts, trackingEnabled } from '@/lib/headerCodes';
import { parseGaEvents, gaFor, gaScript } from '@/lib/gaEvents';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'תשלום | גרינטק', robots: { index: false } };

const PHONE = '050-8-666-800';
const svgCard = '<svg viewBox="0 0 48 32" aria-hidden="true"><rect x="1" y="1" width="46" height="30" rx="5" fill="#2a2b2c"/><rect x="1" y="7" width="46" height="5" fill="#cadb2d"/></svg>';
const svgPP = '<svg viewBox="0 0 24 28" aria-hidden="true"><path d="M7.6 1.5h7.2c3.9 0 5.4 2 5 4.8-.5 3.5-2.8 5.4-6 5.4h-1.9c-.5 0-.8.3-.9.8l-.9 5.4c0 .3-.3.5-.6.5H5.9c-.4 0-.6-.3-.5-.6L8.6 2c.1-.3.5-.5 1-.5Z" fill="#003087"/><path d="M21.2 5.8c-.5 3.6-3.1 5.6-6.5 5.6h-1.5c-.5 0-.8.3-.9.7l-1.1 6.6c0 .3-.3.5-.6.5H7.8c-.4 0-.6-.3-.5-.6l.2-1.4.8-5.4c.1-.5.5-.8.9-.8h1.9c3.2 0 5.5-1.9 6-5.4.1-.7.1-1.3 0-1.9 2.4.5 4 1.9 4.1 4.1Z" fill="#009cde"/></svg>';
const cardBtn = (id: number, label = 'לתשלום מאובטח בכרטיס אשראי') => payplusReady() ? `<form method="post" action="/api/payplus/start"><input type="hidden" name="order" value="${id}"><button class="btn btn-primary">${label}</button></form>` : '';
const paypalBtn = (id: number) => paypalReady() ? `<form method="post" action="/api/paypal/start"><input type="hidden" name="order" value="${id}"><button class="gt-btn-paypal" aria-label="תשלום ב-PayPal">${svgPP}<span>תשלום ב‑PayPal</span></button></form>` : '';
async function methodBox(o: { id: number; total: any; paymentMethod: number; orderNumber: string }) {
  const num = esc(o.orderNumber || String(o.id));
  if (o.paymentMethod === 3) {
    const bank = (await db.block.findUnique({ where: { id: 3 } }))?.content || '';
    return `<div class="gt-paybox"><h5>העברה בנקאית</h5><p>ההזמנה נשמרה. כדי להשלים אותה יש להעביר <b>${money(o.total)}</b> לחשבון שלהלן, ולציין בהעברה את מספר ההזמנה <b dir="ltr">${num}</b>.</p><div class="gt-bank">${bank}</div><p class="small text-secondary mb-0">ההזמנה תטופל מיד כשההעברה תתקבל. מוצרים להורדה ייפתחו באזור האישי אחרי אישור התשלום.</p></div>
${payplusReady() || paypalReady() ? `<div class="gt-paybox"><h5>מעדיפים לשלם עכשיו?</h5><div class="gt-pay-alt">${cardBtn(o.id)}${paypalBtn(o.id)}</div></div>` : ''}`;
  }
  if (o.paymentMethod === 1) {
    return `<div class="gt-paybox"><h5>תשלום בטלפון</h5><p>ההזמנה נשמרה. נציג שלנו יחזור אליך בשעות הפעילות (א׳–ה׳ 10:00–16:00) להשלמת התשלום.</p><p>אפשר גם להתקשר אלינו: <a href="tel:0508666800" dir="ltr"><b>${PHONE}</b></a>, ולמסור את מספר ההזמנה <b dir="ltr">${num}</b>.</p></div>
${payplusReady() || paypalReady() ? `<div class="gt-paybox"><h5>מעדיפים לשלם עכשיו?</h5><div class="gt-pay-alt">${cardBtn(o.id)}${paypalBtn(o.id)}</div></div>` : ''}`;
  }
  if (o.paymentMethod === 2 && !paypalReady()) {
    return `<div class="gt-paybox"><h5>${svgPP} תשלום ב‑PayPal</h5><p>ההזמנה נשמרה. נציג שלנו ישלח אליך בקשת תשלום ב‑PayPal למייל שמסרת, בשעות הפעילות (א׳–ה׳ 10:00–16:00). מספר ההזמנה: <b dir="ltr">${num}</b>.</p></div>
${payplusReady() ? `<div class="gt-paybox"><h5>מעדיפים לשלם עכשיו?</h5><div class="gt-pay-alt">${cardBtn(o.id)}</div></div>` : ''}`;
  }
  if (o.paymentMethod === 2 && paypalReady()) {
    return `<div class="gt-paybox"><h5>${svgPP} תשלום ב‑PayPal</h5><p>${money(o.total)} · התשלום מתבצע באתר המאובטח של PayPal, ובסיומו תחזרו לכאן אוטומטית.</p><div class="gt-pay-alt">${paypalBtn(o.id)}${cardBtn(o.id, 'או בכרטיס אשראי')}</div></div>`;
  }
  return payplusReady() ? `<div class="gt-paybox"><h5>${svgCard} תשלום מאובטח בכרטיס אשראי</h5><p>${money(o.total)} · התשלום מתבצע בדף המאובטח של PayPlus${payplusLive() ? '' : ' (מסוף בדיקות – כרטיסי ניסיון בלבד)'}. פרטי הכרטיס לא נשמרים באתר.</p><div class="gt-pay-alt">${cardBtn(o.id, 'לתשלום')}${paypalBtn(o.id)}</div></div>` : '';
}

// after buying without signing in: the files are open here; the same order also waits in the account of that e-mail
const guestAfter = (o: { email: string }, digital: boolean) => `<div class="gt-guest-after"><b>ההזמנה שמורה בחשבון על שם <span dir="ltr">${esc(o.email)}</span></b><p>${digital ? 'את הקבצים אפשר להוריד כאן, מהמכשיר הזה, במשך 7 ימים. כדי להוריד גם בהמשך או ממכשיר אחר' : 'כדי לעקוב אחרי ההזמנה בכל זמן'}, בוחרים סיסמה פעם אחת:</p><form method="post" action="/api/auth/forgot"><input type="hidden" name="email" value="${esc(o.email)}"><button class="btn btn-secondary-outline">שלחו לי קישור לבחירת סיסמה</button></form></div>`;

export default async function Pay({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string>> }) {
  const u = await currentUser(); const id = +(await params).id; const sp = await searchParams;
  let o = await db.order.findUnique({ where: { id }, include: { items: true } });
  if (!o || !(await canSeeOrder(o, u))) notFound();
  const guest = !(u && o.userId === u.id); // bought without signing in
  // back from PayPlus and still not marked (the server notice may be a moment late): ask PayPlus again. Never touch cookies here –
  // Next.js throws while a page renders, and a customer who had just paid then saw "לתשלום"; the cart is emptied in /api/payplus/return
  if (o.paymentStatus !== 'completed' && o.payRequestUid && payplusReady() && sp.pp) {
    try { await settleOrder(o.id); } catch (e) { console.error('payplus settle', o.id, String(e).replace(/\s+/g, ' ').slice(0, 300)); }
    o = (await db.order.findUnique({ where: { id }, include: { items: true } }))!;
  }
  const digital = o.items.some((i) => i.mode === 'digital' || i.mode === 'both');
  const body = o.paymentStatus === 'completed'
    ? `<h1 class="header-text text-center">תודה! ההזמנה התקבלה</h1><p class="subheader-text text-center">אישור נשלח גם למייל שלך</p>${await orderDetailHtml(o as any, { viewer: guest ? null : u })}${guest ? guestAfter(o, digital) : `<p class="go-after">${digital ? '<a class="btn btn-primary" href="/account?tab=downloads">להורדות שלי</a>' : ''}<a class="btn btn-secondary-outline" href="/account?tab=orders">להזמנות שלי</a></p>`}`
    : `<h1 class="header-text">${o.paymentMethod === 1 || o.paymentMethod === 3 || (o.paymentMethod === 2 && !paypalReady()) ? 'ההזמנה התקבלה' : 'תשלום על הזמנה ' + o.id}</h1><p class="subheader-text">${o.paymentMethod === 1 || o.paymentMethod === 3 || (o.paymentMethod === 2 && !paypalReady()) ? `מספר הזמנה ${o.id} · ` : ''}לתשלום: ${money(o.total)}</p>${sp.fail ? '<p class="gt-flash err">התשלום בוטל. אפשר לנסות שוב.</p>' : ''}
${sp.pp && o.paymentStatus !== 'completed' ? '<p class="gt-flash">התשלום מתעדכן… אם שילמת, ההזמנה תסומן כשולמה בתוך דקה. <a href="?pp=1">רענון</a></p>' : ''}${sp.err === 'gateway' ? '<p class="gt-flash err">לא הצלחנו לפתוח את דף התשלום. נסה שוב בעוד רגע.</p>' : ''}
${await methodBox(o)}<div class="card custom-card"><div class="card-body">${testPayments() ? '<h5 class="card-title">סליקה בסביבת בדיקה</h5><p>זה מסך סליקה מדומה, בלי חיוב.</p>' : '<h5 class="card-title">פרטי ההזמנה</h5>'}
<ul>${o.items.map((i) => `<li>${esc(i.name)} – ${money(Number(i.price) * i.quantity)}</li>`).join('')}</ul>
${testPayments() ? `<form method="post" action="/api/pay" class="d-flex gap-3"><input type="hidden" name="order" value="${o.id}"><button class="btn btn-primary" name="action" value="approve">אישור תשלום (בדיקה)</button><button class="btn btn-secondary-outline" name="action" value="cancel">ביטול</button></form>` : payplusReady() ? '' : '<p class="gt-flash err">התשלום באתר אינו זמין כרגע. נציג יחזור אליך להשלמת ההזמנה.</p>'}</div></div>`;
  // conversion codes (admin → headers → order_success), only those not already loaded on every page
  let conv: ReturnType<typeof parseScripts> = [];
  let ga = '';
  if (o.paymentStatus === 'completed' && trackingEnabled()) {
    const st = await getSettings().catch(() => ({} as Record<string, string>));
    const landing = new Set(parseScripts(st.header_landing || '').map((t) => (t.src || t.code || '').trim()));
    conv = parseScripts(st.header_order_success || '').filter((t) => !landing.has((t.src || t.code || '').trim()));
    ga = gaScript(gaFor(parseGaEvents(st.ga_events), 'purchase', o.items.map((i) => i.productId || 0)));
  }
  return (<>
    <div dangerouslySetInnerHTML={{ __html: `<section class="content-section"><div class="container">${body}</div></section>` }} />
    {ga ? <script dangerouslySetInnerHTML={{ __html: ga }} /> : null}
    {conv.map((c, i) => (c.src ? <script key={i} src={c.src} async={c.async} /> : <script key={i} dangerouslySetInnerHTML={{ __html: c.code! }} />))}
  </>);
}
