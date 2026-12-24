import { streetLine } from '@/lib/format';
// חשבונית ירוקה (morning) – a "חשבונית מס / קבלה" (type 320) for every paid order, like the legacy site:
// description = order number, one row per order line (catalogNum = מק"ט, prices include VAT), shipping and discount rows,
// the payment (credit card brand / last 4 digits / regular or payments, or PayPal), PDF e-mailed to the customer.
// Railway variables (never in the repo): GREENINVOICE_API_ID, GREENINVOICE_API_SECRET,
//   GREENINVOICE_MODE = off (default) | preview (builds the document with /documents/preview – nothing is issued or sent)
//                     | live (issues real documents – production only, with the owner's approval).
// Never throws into a payment: a failure is stored on the order (invoiceError) and can be retried from the admin.
import { db } from './db';

const env = (k: string) => (process.env[k] || '').trim();
const API = () => (env('GREENINVOICE_SANDBOX') === '1' ? 'https://sandbox.d.greeninvoice.co.il/api/v1/' : 'https://api.greeninvoice.co.il/api/v1/');
export const invoiceMode = (): 'off' | 'preview' | 'live' => {
  const m = env('GREENINVOICE_MODE').toLowerCase();
  if (!env('GREENINVOICE_API_ID') || !env('GREENINVOICE_API_SECRET')) return 'off';
  if (m === 'live' && env('STAGING') !== '1') return 'live'; // a staging server never issues real documents
  return m === 'preview' || m === 'live' ? 'preview' : 'off';
};

// token (2026 API): POST https://api.morning.co/idp/v1/oauth/token {grant_type, client_id, client_secret} → {accessToken, expiresAt}, valid 1 hour
const TOKEN_URL = () => (env('GREENINVOICE_SANDBOX') === '1' ? 'https://api.sandbox.morning.dev' : 'https://api.morning.co') + '/idp/v1/oauth/token';
let tok: { v: string; until: number } | null = null;
async function token(force = false) {
  if (!force && tok && tok.until > Date.now()) return tok.v;
  const r = await fetch(TOKEN_URL(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grant_type: 'client_credentials', client_id: env('GREENINVOICE_API_ID'), client_secret: env('GREENINVOICE_API_SECRET') }), signal: AbortSignal.timeout(20000) });
  const text = await r.text(); let j: any = null; try { j = JSON.parse(text); } catch {}
  const v = j?.accessToken || j?.access_token || j?.token || '';
  if (!r.ok || !v) throw new Error(`חשבונית ירוקה: התחברות נכשלה (HTTP ${r.status}: ${(j?.error_description || j?.error || j?.errorMessage || text || '').toString().replace(/\s+/g, ' ').slice(0, 160)})`);
  const exp = Date.parse(j?.expiresAt || '') || Date.now() + 60 * 60 * 1000;
  tok = { v, until: Math.min(exp, Date.now() + 60 * 60 * 1000) - 5 * 60 * 1000 };
  return v;
}
async function call(path: string, body: any, retry = true): Promise<any> {
  const r = await fetch(API() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token()}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  if (r.status === 401 && retry) { tok = null; return call(path, body, false); }
  const text = await r.text(); let j: any = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw new Error(`חשבונית ירוקה ${path}: HTTP ${r.status} ${(j?.errorMessage || j?.message || text).toString().replace(/\s+/g, ' ').slice(0, 240)}`);
  return j;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const israelDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(d); // YYYY-MM-DD
const CARD: [RegExp, number][] = [[/isracard|ישראכרט/i, 1], [/visa|ויזה/i, 2], [/master|מאסטר/i, 3], [/amex|american|אמריקן/i, 4], [/diners|דיינרס/i, 5]];
export type PayCard = { brand?: string; last4?: string; payments?: number };

/** the document body for an order (exported for tests) */
export function buildDocument(o: any) {
  const name = `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email || 'לקוח';
  const email = String(o.email || o.user?.email || '').trim();
  const income: any[] = o.items.filter((i: any) => i.exists !== false && i.quantity > 0).map((i: any) => ({
    ...(i.sku || i.product?.sku ? { catalogNum: String(i.sku || i.product?.sku) } : {}),
    description: String(i.name).slice(0, 250), quantity: i.quantity, price: r2(Number(i.price)), currency: 'ILS', vatType: 1,
  }));
  if (Number(o.shippingPrice) > 0) income.push({ description: 'משלוח', quantity: 1, price: r2(Number(o.shippingPrice)), currency: 'ILS', vatType: 1 });
  if (Number(o.discount) > 0) income.push({ description: `הנחה${o.couponCode ? ` (קופון ${o.couponCode})` : ''}`, quantity: 1, price: -r2(Number(o.discount)), currency: 'ILS', vatType: 1 });
  const total = r2(Number(o.total));
  const sum = r2(income.reduce((s, i) => s + i.price * i.quantity, 0));
  if (Math.abs(sum - total) >= 0.01) income.push({ description: 'התאמת סכום', quantity: 1, price: r2(total - sum), currency: 'ILS', vatType: 1 }); // edited orders: the document always equals what was charged
  let card: PayCard = {}; try { card = JSON.parse(o.payCard || '{}'); } catch {}
  // the payment keeps its own date; the document is dated the day it is issued – חשבונית ירוקה refuses a date before its last document
  const paid = israelDate(o.paidAt || new Date());
  const payment: any = o.paymentMethod === 2
    ? { type: 5, date: paid, price: total, currency: 'ILS' }
    : o.paymentMethod === 3 ? { type: 4, date: paid, price: total, currency: 'ILS' }
    : { type: 3, date: paid, price: total, currency: 'ILS', ...(CARD.find(([re]) => re.test(card.brand || ''))?.[1] ? { cardType: CARD.find(([re]) => re.test(card.brand || ''))![1] } : {}), ...(card.last4 ? { cardNum: String(card.last4).slice(-4) } : {}), dealType: (card.payments || 1) > 1 ? 2 : 1, numPayments: card.payments || 1 };
  return {
    description: String(o.orderNumber || o.id), type: 320, date: israelDate(), lang: 'he', currency: 'ILS', vatType: 0, rounding: false, signed: true,
    attachment: !!email,
    client: { name, ...(email ? { emails: [email] } : {}), ...(o.phone ? { phone: String(o.phone) } : {}), ...(o.address ? { address: streetLine(o) } : {}), ...(o.city ? { city: String(o.city) } : {}), ...(o.zip ? { zip: String(o.zip) } : {}), country: 'IL', add: false },
    income, payment: [payment],
  };
}

/** issue (or, on staging, preview) the invoice of a paid order. Idempotent: an order gets one document. */
export async function issueInvoice(orderId: number, opts: { force?: boolean } = {}): Promise<{ ok: boolean; message: string; number?: string; url?: string }> {
  const mode = invoiceMode();
  if (mode === 'off') return { ok: false, message: 'חשבונית ירוקה לא מחוברת (GREENINVOICE_MODE כבוי או חסרים מפתחות)' };
  const o = await db.order.findUnique({ where: { id: orderId }, include: { items: { orderBy: { id: 'asc' }, include: { product: { select: { sku: true } } } }, user: { select: { email: true } } } });
  if (!o) return { ok: false, message: 'ההזמנה לא נמצאה' };
  if (o.invoiceNumber) return { ok: true, message: `כבר הופקה חשבונית ${o.invoiceNumber}`, number: o.invoiceNumber, url: o.invoiceUrl };
  if (o.paymentStatus !== 'completed') return { ok: false, message: 'ההזמנה עדיין לא שולמה' };
  if (o.legacy && !opts.force) return { ok: false, message: 'הזמנה מהאתר הישן – החשבונית שלה כבר הופקה שם' };
  if (Number(o.total) <= 0) return { ok: false, message: 'הזמנה בסכום 0 – אין חשבונית' };
  if (o.isTest && mode === 'live') return { ok: false, message: 'הזמנת בדיקה – לא מפיקים עליה חשבונית אמיתית' };
  // claim the order first, so a callback and a customer return arriving together never issue two documents
  const claim = await db.order.updateMany({ where: { id: o.id, invoiceNumber: '', invoiceId: '' }, data: { invoiceId: 'pending' } });
  if (!claim.count) return { ok: false, message: 'החשבונית כבר בהפקה' };
  try {
    const doc = buildDocument(o);
    if (mode === 'preview') {
      await call('documents/preview', { ...doc, attachment: false });
      await db.order.update({ where: { id: o.id }, data: { invoiceId: '', invoiceError: `תצוגה מקדימה תקינה ${israelDate()} (באתר הבדיקה לא מופקת חשבונית אמיתית)` } });
      return { ok: true, message: 'תצוגה מקדימה של החשבונית נבנתה בהצלחה (לא הופקה חשבונית אמיתית)' };
    }
    const j = await call('documents', doc);
    const number = String(j?.number ?? ''); const url = String(j?.url?.he || j?.url?.origin || '');
    await db.order.update({ where: { id: o.id }, data: { invoiceId: String(j?.id || ''), invoiceNumber: number, invoiceUrl: url, invoiceError: '' } });
    return { ok: true, message: `הופקה חשבונית מס / קבלה ${number}`, number, url };
  } catch (e) {
    const msg = String((e as Error)?.message || e).slice(0, 400);
    console.error('greeninvoice', o.id, msg);
    await db.order.update({ where: { id: o.id }, data: { invoiceId: '', invoiceError: msg } }).catch(() => {});
    return { ok: false, message: msg };
  }
}

/** preview PDF (base64) of an order's document – admin check, issues nothing */
export async function previewInvoice(orderId: number) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { items: { orderBy: { id: 'asc' }, include: { product: { select: { sku: true } } } }, user: { select: { email: true } } } });
  if (!o) throw new Error('ההזמנה לא נמצאה');
  const j = await call('documents/preview', { ...buildDocument(o), attachment: false });
  return String(j?.file || '');
}

/** connection check with an invented order (no customer data): token + /documents/preview. Issues nothing. */
export async function previewSample() {
  const o = { id: 0, orderNumber: 'TEST-PREVIEW', firstName: 'לקוח', lastName: 'לדוגמה', email: '', phone: '', total: 65, shippingPrice: 15, discount: 0, paymentMethod: 5, paidAt: new Date(), payCard: JSON.stringify({ brand: 'Visa', last4: '1234', payments: 1 }), items: [{ name: 'מוצר לדוגמה', sku: '7290000000000', quantity: 1, price: 50, exists: true }] };
  const j = await call('documents/preview', { ...buildDocument(o), attachment: false });
  return { mode: invoiceMode(), pdfBytes: j?.file ? Buffer.from(String(j.file), 'base64').length : 0, file: String(j?.file || '') };
}
