// Product counters for "סטטיסטיקת מוצרים": a cumulative row (ProductStat) and a row per Israel day (ProductStatDay).
// Never throws into a page or an API call.
import { db } from './db';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
export async function bumpStat(productId: number, kind: 'views' | 'carts' | 'wishes') {
  if (!productId) return;
  const day = today();
  await Promise.all([
    db.productStat.upsert({ where: { productId }, create: { productId, [kind]: 1 }, update: { [kind]: { increment: 1 } } }),
    db.productStatDay.upsert({ where: { productId_day: { productId, day } }, create: { productId, day, [kind]: 1 }, update: { [kind]: { increment: 1 } } }),
  ]).catch(() => {});
}
/** Israel date N days ago, YYYY-MM-DD */
export const daysAgo = (n: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(Date.now() - n * 864e5));
