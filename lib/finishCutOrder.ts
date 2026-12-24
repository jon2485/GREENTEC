import { db } from './db';
import { mailOrderConfirmation, mailShopNewOrder } from './orderMail';
import { issueInvoice } from './greenInvoice';
// One time, owner 2026-12-24: order 44634 was paid on 2026-12-22, but a clash between PayPlus's notice and the customer's return
// stopped everything after the payment. Its status was completed on 2026-12-24 06:25; the mail provider was down at that moment and
// the invoice was refused because of its date, so the mails and the invoice are done here. The Setting row is the lock.
export async function finishCutOrder(id: number) {
  try { await db.setting.create({ data: { key: `finished_order_${id}_mail`, value: new Date().toISOString() } }); } catch { return; }
  const o = await db.order.findUnique({ where: { id }, select: { legacy: true, isTest: true, paymentStatus: true, invoiceNumber: true } });
  if (!o || o.legacy || o.isTest || o.paymentStatus !== 'completed') { console.log('[finish order]', id, 'skipped'); return; }
  await mailOrderConfirmation(id); await mailShopNewOrder(id);
  const r = o.invoiceNumber ? { ok: true, message: 'had one' } : await issueInvoice(id);
  console.log('[finish order]', id, 'mails handed over; invoice', r.ok, r.message);
}
