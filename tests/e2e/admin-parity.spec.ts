// Legacy-admin parity added 2026-12-08 (owner: "everything I had in the old admin must exist in the new one").
import { test, expect, db, loginAdmin, newCustomer, open, productUrl } from './helpers';

const post = (page: any, url: string, form: Record<string, string | string[]>) => {
  const fd = new URLSearchParams(); for (const [k, v] of Object.entries(form)) for (const x of ([] as string[]).concat(v)) fd.append(k, x);
  return page.request.post(url, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: fd.toString() });
};

test.describe('התאמה לניהול הישן', () => {
  test('משלוחים: לשוניות, טבלת משקלים ורשימת ארצות כתיבות סימון', async ({ page }) => {
    await loginAdmin(page);
    const m = await db.shippingMethod.create({ data: { name: 'בדיקת משלוח ' + Date.now(), active: false, weights: '[]', countries: '' } });
    try {
      await page.goto(`/admin?am=shipping&ac=edit&id=${m.id}`);
      for (const t of ['כללי', 'מחיר', 'משקלים', 'רשימת ארצות']) await expect(page.locator('.nav-tabs, [role=tablist]').first()).toContainText(t);
      expect(await page.locator('input[name="countries_c"]').count()).toBeGreaterThanOrEqual(231);
      const r = await post(page, `/admin/adminAjax/shipping/save_shippingMethod/${m.id}`, { name: m.name, weights: '__tiers', w_upto: ['2', '0.5', ''], w_price: ['20', '15', ''], countries: '__countries', countries_c: ['IL', 'US'] });
      expect((await r.json()).status).toBe('success');
      const after = await db.shippingMethod.findUnique({ where: { id: m.id } });
      expect(JSON.parse(after!.weights)).toEqual([{ upTo: 0.5, price: 15 }, { upTo: 2, price: 20 }]);
      expect(after!.countries).toBe('IL,US');
    } finally { await db.shippingMethod.delete({ where: { id: m.id } }); }
  });

  test('רשימת ארצות: 249 ארצות כמו במערכת הישנה', async () => {
    expect(await db.country.count()).toBeGreaterThanOrEqual(249);
  });

  test('הפרופיל שלי: שינוי סיסמה דורש את הסיסמה העדכנית ואימות', async ({ page }) => {
    const me = await loginAdmin(page);
    await page.goto('/admin?am=admin&ac=profile');
    for (const t of ['מידע אישי', 'שינוי סיסמא', 'תמונה']) await expect(page.locator('body')).toContainText(t);
    const r1 = await post(page, '/admin/adminAjax/admin/profile', { email: me!.email, firstName: 'א', lastName: 'ב', oldPassword: 'wrong-password', password: 'NewPass12345', password2: 'NewPass12345' });
    expect((await r1.json()).status).toBe('error');
    const r2 = await post(page, '/admin/adminAjax/admin/profile', { email: me!.email, firstName: 'א', lastName: 'ב', oldPassword: '', password: 'NewPass12345', password2: 'Other12345' });
    expect((await r2.json()).message).toContain('אינם זהים');
    const after = await db.user.findUnique({ where: { id: me!.id } });
    expect(after!.passwordHash).toBe(me!.passwordHash);
    await db.user.update({ where: { id: me!.id }, data: { name: me!.name } });
  });

  test('קופונים: יצירת קודים בכמות', async ({ page }) => {
    await loginAdmin(page);
    const pre = 'T' + Date.now().toString(36).toUpperCase().slice(-5);
    const r = await post(page, '/admin/adminAjax/coupons/bulk', { quantity: '5', length: '6', pre, kind: 'percent', amount: '10' });
    expect((await r.json()).status).toBe('success');
    const cs = await db.coupon.findMany({ where: { code: { startsWith: pre } } });
    expect(cs).toHaveLength(5); for (const c of cs) { expect(c.code).toHaveLength(pre.length + 6); expect(c.maxUses).toBe(1); }
    await db.coupon.deleteMany({ where: { code: { startsWith: pre } } });
  });

  test('מוצר: שדות מאפיינים (רוחב, אורך, מידה, אריזות) ומוצר קופה מוצע בקופה', async ({ page, browser, watch }) => {
    const p = await db.product.findFirst({ where: { status: 1, physicalPrice: { not: null }, variantsJson: '', quantity: null }, orderBy: { id: 'asc' } })
      || await db.product.findFirst({ where: { status: 1, price: { not: null }, variantsJson: '', digitalPrice: null }, orderBy: { id: 'asc' } });
    const offer = await db.product.findFirst({ where: { status: 1, id: { not: p!.id }, variantsJson: '' }, orderBy: { id: 'desc' } });
    const before = { ...offer! };
    try {
      await loginAdmin(page);
      await page.goto(`/admin?am=products&ac=edit&id=${offer!.id}`);
      for (const t of ['רוחב הפריט', 'אורך הפריט', 'מידה', 'כמות באריזה גדולה', 'כמות באריזה קטנה', 'מוצג כשסכום הסל מעל']) await expect(page.locator('body')).toContainText(t);
      await db.product.update({ where: { id: offer!.id }, data: { checkoutProduct: true, checkoutCartSum: 1, checkoutPrice: 9.9 } });
      const ctx = await browser.newContext(); const c = await ctx.newPage();
      await newCustomer(c);
      await c.request.post('/api/cart', { data: { id: p!.id } });
      await c.goto('/checkout');
      const btn = c.locator(`[data-gt-offer="${offer!.id}"]`);
      await expect(btn).toBeVisible();
      await Promise.all([c.waitForLoadState('load'), btn.click()]);
      await c.waitForTimeout(800);
      await expect(c.locator('.card-summary')).toContainText('תוספת בקופה');
      await ctx.close();
    } finally { await db.product.update({ where: { id: offer!.id }, data: { checkoutProduct: before.checkoutProduct, checkoutCartSum: before.checkoutCartSum, checkoutPrice: before.checkoutPrice } }); }
  });
});
