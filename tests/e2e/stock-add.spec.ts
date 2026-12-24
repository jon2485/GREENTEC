// "הוספת מלאי" (owner 2026-12-24): a purchase takes stock → the product shows what is left, with a button that adds stock in place.
import { test, expect, db, loginAdmin } from './helpers';

test('הוספת מלאי מתוך ההזמנה: רק המוצר שמולא חוזר, השאר נשארים "אזל"', async ({ page }) => {
  test.setTimeout(90_000);
  const tag = 'E2E-STK' + Date.now();
  const mk = (n: string, quantity: number | null) => db.product.create({ data: { name: `${tag} ${n}`, urlPath: `/e2e/${tag}-${n}`, status: 1, price: 20, physicalPrice: 20, quantity, variantsJson: '{}' } });
  const a = await mk('a', 1), b = await mk('b', 1), c = await mk('c', 9), free = await mk('free', null);
  const line = (p: { id: number; name: string }, mode = 'physical') => ({ productId: p.id, name: p.name, mode, quantity: 1, price: 20 });
  const o = await db.order.create({ data: { orderNumber: tag, email: `${tag}@e2e.invalid`.toLowerCase(), firstName: tag, total: 80, items: { create: [line(a), line(b), line(c), line(free), line(c, 'digital')] } } });
  const q = async (id: number) => (await db.product.findUniqueOrThrow({ where: { id }, select: { quantity: true } })).quantity;
  try {
    await loginAdmin(page);
    await page.request.post(`/admin/adminAjax/orders/save_payment/${o.id}`, { multipart: { paymentStatus: 'completed', paymentMethod: '5', userStatusId: '', reference: '' } });
    expect([await q(a.id), await q(b.id), await q(c.id), await q(free.id)]).toEqual([0, 0, 8, null]);
    await page.goto(`/admin?am=orders&ac=manage&onum=${tag}`);
    const row = page.locator('tr', { hasText: tag }).first(); await expect(row.locator('[data-stk-out]')).toBeVisible();
    // the customer popup: every product with what is left of it
    await row.locator('[data-customer]').click(); const li = (n: string) => page.locator('.cust-ord.cur li.has-stk', { hasText: `${tag} ${n}` });
    await expect(li('a').locator('.stk-left')).toHaveText('אזל'); await expect(li('c').locator('.stk-left')).toHaveText('נשארו 8'); await expect(page.locator('.cust-ord.cur li.has-stk')).toHaveCount(3);
    await li('a').locator('[data-stock]').click(); const box = page.locator('#stkModal');
    await box.locator('[data-n="1"]').click(); await expect(box.locator('.stk-will')).toHaveText('יהיו 1'); await box.locator('.stk-go').click(); await expect(box).toHaveCount(0);
    await expect(li('a').locator('.stk-left')).toHaveText('נשאר 1'); await expect(li('b').locator('.stk-left')).toHaveText('אזל');
    expect([await q(a.id), await q(b.id)]).toEqual([1, 0]);
    // the order's own button: all its counted products; the tag goes away only when all of them are back
    await page.locator('#custModal .cust-x').click(); await expect(row.locator('[data-stk-out]')).toBeVisible();
    await row.locator('[data-stock]').click(); await expect(box.locator('.stk-row')).toHaveCount(3);
    await box.locator('.stk-row', { hasText: `${tag} b` }).locator('input[name=add]').fill('5'); await box.locator('.stk-go').click();
    await expect(row.locator('[data-stk-out]')).toHaveCount(0); expect(await q(b.id)).toBe(5);
    // the order screen keeps the history and shows today's stock
    await page.goto(`/admin?am=orders&ac=view&id=${o.id}`); await expect(page.locator('.alert-danger li', { hasText: `${tag} b` })).toContainText('נשארו 5');
    await page.goto('/admin?am=products&ac=inventory&f=sold'); await expect(page.locator('.stk-table tr', { hasText: `${tag} a` })).toContainText('נשאר 1');
    const post = async (add: string, id: number) => (await page.request.post('/admin/adminAjax/products/add_stock', { form: { pid: String(id), add } })).json();
    expect((await post('x', a.id)).status).toBe('error'); expect((await post('', a.id)).status).toBe('error'); expect((await post('3', free.id)).status).toBe('error'); expect(await q(free.id)).toBeNull();
    await Promise.all([1, 2, 3, 4].map(() => post('1', a.id))); expect(await q(a.id)).toBe(5);
  } finally {
    await db.order.deleteMany({ where: { orderNumber: tag } }); await db.product.deleteMany({ where: { id: { in: [a.id, b.id, c.id, free.id] } } });
  }
});
