import { db } from './db';
import { afterPayment, grantForOrder } from './orders';
// One time, owner 2026-12-24: order 44634 was paid on 2026-12-22, but a clash between PayPlus's notice and the customer's return
// stopped everything after the payment (stock, status, mails, invoice). Runs once per database (the Setting row is the lock),
// and only while the order has no invoice yet – an order that already has one was completed.
export async function finishCutOrder(id: number) {
  const key = `finished_order_${id}`;
  try { await db.setting.create({ data: { key, value: new Date().toISOString() } }); } catch { return; }
  const o = await db.order.findUnique({ where: { id }, include: { items: true } });
  if (!o || o.legacy || o.isTest || o.paymentStatus !== 'completed' || o.invoiceNumber || o.invoiceId) {
    console.log('[finish order]', id, 'skipped', !o ? 'not here' : `paid=${o.paymentStatus === 'completed'} invoice=${!!o.invoiceNumber}`); return;
  }
  const stock = async () => (await db.product.findMany({ where: { id: { in: o.items.map((i) => i.productId || 0) } }, select: { id: true, quantity: true } })).map((p) => `${p.id}:${p.quantity}`).join(' ');
  const before = await stock();
  await grantForOrder(id); await afterPayment({ ...o, couponCode: '' }); // the coupon was already counted: that step came before the clash
  const n = await db.order.findUnique({ where: { id }, select: { invoiceNumber: true, invoiceError: true, userStatusId: true } });
  console.log('[finish order]', id, 'done; lines', o.items.map((i) => `${i.productId}/${i.mode}x${i.quantity}`).join(' '), '| stock before', before, '| after', await stock(), '| invoice', n?.invoiceNumber || 'none ' + (n?.invoiceError || ''), '| status', n?.userStatusId);
}
