import { mailOrderConfirmation } from './orderMail';
import { db } from './db';
// Every step after the payment stands on its own: one that fails is logged and the rest still run (a clash between the gateway's
// notice and the customer's return used to cut the stock, the mails and the invoice of a paid order).
async function step(orderId: number, name: string, fn: () => Promise<unknown>) {
  try { await fn(); } catch (e) { console.error('completeOrder', orderId, name, String(e).replace(/\s+/g, ' ').slice(0, 300)); }
}
// Marks an order paid and grants download rights for every digital line (digital / both).
export async function completeOrder(orderId: number, reference = '', payCard = '') {
  // atomic: the gateway's server callback and the customer's return to the site can arrive at the same moment –
  // only the first one marks the order paid, uses the coupon and takes the stock
  const first = await db.order.updateMany({ where: { id: orderId, NOT: { paymentStatus: 'completed' } }, data: { paymentStatus: 'completed', paidAt: new Date(), reference, ...(payCard ? { payCard } : {}) } });
  const o = await loadPaid(orderId);
  await step(o.id, 'downloads', () => grantForOrder(o.id));
  if (!first.count) return o; // already paid: no second stock decrement / coupon use
  await afterPayment(o);
  return o;
}
// Everything that follows the first payment of an order: coupon, stock, status, one-file download, mails, invoice.
export async function afterPayment(o: Awaited<ReturnType<typeof loadPaid>>) {
  if (o.couponCode) await db.coupon.update({ where: { code: o.couponCode }, data: { used: { increment: 1 } } }).catch(() => {});
  // take the stock; a line whose purchase leaves the product at 0 is marked, so the admin order shows "המלאי אזל"
  for (const i of o.items) if (i.productId && i.mode !== 'digital' && i.mode !== 'link') await step(o.id, 'stock', async () => {
    const left = await db.$queryRaw<{ quantity: number }[]>`UPDATE "Product" SET "quantity" = GREATEST("quantity" - ${i.quantity}, 0) WHERE "id" = ${i.productId} AND "quantity" IS NOT NULL AND "quantity" > 0 RETURNING "quantity"`;
    if (left.length && left[0].quantity === 0) await db.orderItem.update({ where: { id: i.id }, data: { stockOut: true } });
  });
  // a download-only order is done once paid (as on the legacy site: "הרכישה הדיגיטלית הושלמה!"); shipped orders keep their status
  await step(o.id, 'status', async () => {
    const items = await db.orderItem.findMany({ where: { orderId: o.id }, select: { mode: true, product: { select: { onlyDigital: true } } } });
    if (items.length && items.every((i) => i.mode === 'digital' || (!!i.product?.onlyDigital && i.mode !== 'both' && i.mode !== 'link' && i.mode !== 'checkout'))) {
      const st = await db.orderStatus.findFirst({ where: { title: { contains: 'הרכישה הדיגיטלית הושלמה' } }, select: { id: true } });
      if (st && st.id !== o.userStatusId) { await db.order.update({ where: { id: o.id }, data: { userStatusId: st.id } }); o.userStatusId = st.id; }
    }
  });
  await step(o.id, 'pack', async () => (await import('./packs')).prebuildOrderPack(o.id)); // 5+ albums: their one-file download is ready by the time the customer gets there
  await step(o.id, 'confirmation mail', () => mailOrderConfirmation(o.id)); // first payment only (never on a repeated callback)
  await step(o.id, 'shop mail', async () => (await import('./orderMail')).mailShopNewOrder(o.id)); // the shop's own "new order" notice
  await step(o.id, 'missing files', async () => (await import('./orderMail')).alertMissingFiles(o.id)); // a download sold before its file was uploaded → tell the team
  if (!o.isTest) await step(o.id, 'invoice', async () => (await import('./greenInvoice')).issueInvoice(o.id)); // חשבונית מס / קבלה (off unless GREENINVOICE_MODE is set)
}
const loadPaid = (id: number) => db.order.findUniqueOrThrow({ where: { id }, include: { items: true } });
export async function grantForOrder(orderId: number) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { items: { include: { product: true } } } });
  if (!o || !o.userId || o.paymentStatus !== 'completed') return 0;
  const rows: { userId: number; productId: number; orderId: number }[] = [];
  for (const i of o.items) {
    if (!i.productId || !i.product) continue;
    const digital = i.mode === 'digital' || i.mode === 'both' || i.product.onlyDigital;
    if (!digital) continue;
    rows.push({ userId: o.userId, productId: i.productId, orderId: o.id });
  }
  // one INSERT … ON CONFLICT DO NOTHING: two confirmations of the same payment at the same moment do not clash
  if (rows.length) await db.downloadGrant.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}
