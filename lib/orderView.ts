import { streetLine } from '@/lib/format';
// The customer's view of one order (personal area → הזמנות → צפייה, and the thank-you page after payment).
// Owner 2026-12-17: laid out like a big Israeli shop's order page (header with number / date / status, a row per product with
// its picture, unit price and quantity, delivery and payment rows, a summary footer) – in Greentec's colours (#2a2b2c / #cadb2d).
import { db } from './db';
import { money } from './format';
import { thumb } from './render';
import { PAY_TITLE } from './payMethods';
import { trackingHref } from './orderMail';
import { orderLineFiles, lineButtonsHtml } from './orderFiles';
import { packBlock } from './packs';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
const PAY: Record<string, string> = { pending: 'ממתין לתשלום', failed: 'התשלום נכשל', processing: 'בטיפול', 'on-hold': 'בהמתנה', cancelled: 'בוטלה', completed: 'שולמה', refunded: 'הוחזר' };
const MODE: Record<string, string> = { digital: 'הורדה דיגיטלית', both: 'עותק פיזי + הורדה', physical: 'עותק פיזי', link: 'מהדורה נוספת', checkout: 'מוצר קופה' };
const dmy = (d?: Date | null) => {
  if (!d) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}.${p.year} · ${p.hour}:${p.minute}`;
};
const I = {
  box: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5Z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
  dl: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  doc: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
};

type O = { id: number; orderNumber: string | null; createdAt: Date; paidAt: Date | null; paymentStatus: string; paymentMethod: number; userStatusId: number | null; total: any; shippingPrice: any; shippingMethodId: number | null; discount: any; couponCode: string; address: string; houseNumber?: string; apartment?: string; floor?: string; city: string; trackingCode: string; payCard: string; invoiceUrl: string | null; invoiceNumber: string | null; items: { id: number; productId: number | null; name: string; mode: string; quantity: number; price: any; origPrice?: any }[]; legacy?: boolean };

export async function orderDetailHtml(o: O, opts: { back?: boolean; viewer?: { id: number; type: number } | null } = {}) {
  const [statuses, lf, prods, ship] = await Promise.all([
    db.orderStatus.findMany({ select: { id: true, title: true, message: true } }),
    orderLineFiles([o.id]),
    db.product.findMany({ where: { id: { in: o.items.map((i) => i.productId).filter(Boolean) as number[] } }, select: { id: true, mainImage: true, urlPath: true, price: true, newPrice: true } }),
    o.shippingMethodId ? db.shippingMethod.findUnique({ where: { id: o.shippingMethodId }, select: { name: true } }).catch(() => null) : Promise.resolve(null),
  ]);
  const st: any = statuses.find((s: any) => s.id === o.userStatusId);
  const paid = o.paymentStatus === 'completed';
  const pack = paid ? await packBlock(opts.viewer, { orderId: o.id }) : ''; // 5+ albums: all of them in one file
  const num = o.orderNumber || String(o.id);
  const shipped = o.items.some((i) => i.mode !== 'digital');
  const files = lf.get(o.id) || [];
  const count = o.items.reduce((n, i) => n + i.quantity, 0);
  let card: any = {}; try { card = JSON.parse(o.payCard || '{}'); } catch {}
  const payLine = `${esc(PAY_TITLE[o.paymentMethod] || 'כרטיס אשראי')}${card.brand && o.paymentMethod === 5 ? ` · ${esc(card.brand)}` : ''}${card.last4 ? ` <span dir="ltr">•••• ${esc(card.last4)}</span>` : ''}${Number(card.payments) > 1 ? ` · ${Number(card.payments)} תשלומים` : ''}`;
  const pill = paid ? (st?.title || 'שולמה') : PAY[o.paymentStatus] || o.paymentStatus;

  const row = (i: O['items'][number]) => {
    const p = prods.find((x) => x.id === i.productId);
    // legacy lines sometimes hold the LINE total in price (qty 4 × ₪30 → 120)
    const unit = o.legacy && i.quantity > 1 && i.origPrice != null && Math.abs(Number(i.price) - Number(i.origPrice) * i.quantity) < 0.01 ? Number(i.origPrice) : Number(i.price);
    const old = p && p.newPrice != null && p.price != null && Number(p.price) > unit + 0.001 && i.mode === 'physical' ? Number(p.price) : null;
    const img = `<img src="${esc(thumb(p?.mainImage || ''))}" alt="${esc(i.name)}" loading="lazy">`;
    const name = p?.urlPath ? `<a href="${esc(encodeURI(p.urlPath))}">${esc(i.name)}</a>` : esc(i.name);
    return `<div class="go-item"><div class="go-img">${img}</div><div class="go-info"><div class="go-name">${name}</div><div class="go-mode">${esc(MODE[i.mode] || '')}</div><div class="go-unit">מחיר ליחידה ${money(unit)}</div>${lineButtonsHtml(files.find((x) => x.itemId === i.id), paid, esc, !!pack)}</div><div class="go-price">${old ? `<del>${money(old * i.quantity)}</del>` : ''}<b>${money(unit * i.quantity)}</b><span class="go-qty" aria-label="כמות">${i.quantity}</span></div></div>`;
  };

  return `<div class="go-wrap font-heebo">
${opts.back ? '<a class="go-back" href="/account?tab=orders">→ חזרה להזמנות שלי</a>' : ''}
<div class="go-card">
<div class="go-head"><div><div class="go-num">הזמנה מס׳: <b dir="ltr">${esc(num)}</b></div><div class="go-sub">מסופק ע״י: גרינטק</div><div class="go-sub">תאריך הזמנה: <span dir="ltr">${dmy(o.createdAt)}</span></div></div><span class="go-pill${paid ? ' ok' : ''}">${esc(pill)}</span></div>
<div class="go-deliver"><span class="go-ico">${shipped ? I.box : I.dl}</span><div><b>${shipped ? `משלוח${(ship as any)?.name ? ` · ${esc((ship as any).name)}` : ''}` : 'הורדה דיגיטלית'}</b><div class="go-sub">${shipped ? esc([streetLine(o), o.city].filter(Boolean).join(', ')) : paid ? 'הקבצים זמינים להורדה כאן ובאזור האישי תחת "ההורדות שלי"' : 'ההורדה תיפתח מיד אחרי התשלום'}</div></div>
${o.trackingCode ? `<a class="go-track" href="${esc(trackingHref(o.trackingCode))}" target="_blank" rel="noopener">${I.box}<span>מעקב הזמנה</span></a>` : ''}</div>
${st?.message && paid ? `<div class="go-msg gt-status-msg">${st.message}</div>` : ''}
${pack}<div class="go-items">${o.items.map(row).join('')}</div>
${shipped ? `<div class="go-line"><span>עלות משלוח</span><span>${Number(o.shippingPrice) ? money(o.shippingPrice) : 'חינם'}</span></div>` : ''}
${Number(o.discount) ? `<div class="go-line"><span>הנחה${o.couponCode ? ` (קופון <span dir="ltr">${esc(o.couponCode)}</span>)` : ''}</span><span>-${money(o.discount)}</span></div>` : ''}
<div class="go-pay"><b>אמצעי תשלום</b><div class="go-line"><span>${payLine}</span><span>${money(o.total)}</span></div>
${o.invoiceUrl ? `<a class="go-inv" href="${esc(o.invoiceUrl)}" target="_blank" rel="noopener">${I.doc}<span>חשבונית מס / קבלה${o.invoiceNumber ? ` ${esc(o.invoiceNumber)}` : ''}</span></a>` : ''}
${!paid && o.paymentStatus === 'pending' ? `<a class="btn btn-primary mt-2" href="/pay/${o.id}">להשלמת התשלום</a>` : ''}</div>
<div class="go-foot"><span>סה״כ מוצרים: <b>(${count} ${count === 1 ? 'פריט' : 'פריטים'})</b></span><span>סה״כ ${paid ? 'שולם' : 'לתשלום'}: <b class="go-total">${money(o.total)}</b></span></div>
</div></div>`;
}
