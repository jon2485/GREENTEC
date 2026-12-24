import { test, expect, db, priceOptions, open, clean, newCustomer, productUrl } from './helpers';

async function fillCheckout(page: import('@playwright/test').Page) {
  const set = async (n: string, v: string) => { const el = page.locator(`form[action="/api/checkout"] [name="${n}"]`); if (await el.count()) { if (!(await el.inputValue())) await el.fill(v); } };
  await set('firstName', 'בדיקה'); await set('lastName', 'אוטומטית'); await set('email', 'e2e@test.local'); await set('phone', '0500000000');
  await set('address', 'רחוב הבדיקה'); await set('houseNumber', '1'); await set('city', 'ירושלים'); await set('zip', '9100000');
}
async function payTest(page: import('@playwright/test').Page) {
  await Promise.all([page.waitForURL(/\/pay\/\d+/), page.locator('form[action="/api/checkout"] button[type="submit"]').click()]);
  const orderId = +page.url().match(/\/pay\/(\d+)/)![1];
  await Promise.all([page.waitForURL(/ok=1/), page.locator('form[action="/api/pay"] button[value="approve"]').click()]);
  return orderId;
}

test.describe('קנייה מלאה', () => {
  test('הורדה דיגיטלית: סל → קופה → תשלום בדיקה → זכות הורדה', async ({ page, watch }) => {
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { not: null }, variantsJson: '' }, orderBy: { id: 'desc' } });
    const u = await newCustomer(page);
    await open(page, watch, productUrl(p!.urlPath));
    const btn = page.locator('.pp-addbtn[data-mode="digital"]').first().or(page.locator('#ppAdd'));
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/cart') && r.status() === 200), btn.first().click()]);
    await open(page, watch, '/cart');
    await expect(page.getByText(p!.name).first()).toBeVisible();
    await page.locator('a.cs-go').first().click();
    await expect(page).toHaveURL(/\/checkout/);
    await fillCheckout(page);
    const orderId = await payTest(page);
    await expect(page.getByText('תודה! ההזמנה התקבלה')).toBeVisible();
    const o = await db.order.findUnique({ where: { id: orderId }, include: { items: true } });
    expect(o?.paymentStatus).toBe('completed');
    expect(Number(o?.total)).toBe(Number(p!.digitalPrice));
    expect(await db.downloadGrant.count({ where: { userId: u.id, productId: p!.id } })).toBe(1);
    await open(page, watch, '/account?tab=downloads');
    await expect(page.locator('#dlList').getByText(p!.name).first()).toBeVisible();
    await open(page, watch, '/account?tab=orders');
    await expect(page.getByText(String(orderId)).first()).toBeVisible();
    // the cart is empty after payment
    const cart = await (await page.request.get('/api/cart')).json();
    expect(cart.count).toBe(0);
    clean(watch, 'digital purchase');
  });

  test('מוצר פיזי עם מלאי: הכמות יורדת פעם אחת, ובאפס המוצר נחסם', async ({ page }) => {
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: null, bothPrice: null, price: { not: null }, variantsJson: '', quantity: null }, orderBy: { id: 'desc' } });
    await db.product.update({ where: { id: p!.id }, data: { quantity: 1 } });
    try {
      await newCustomer(page);
      const r = await page.request.post('/api/cart', { data: { id: p!.id, mode: priceOptions(p)[0].key, qty: 1 } });
      expect(r.status()).toBe(200);
      await page.goto('/checkout');
      await fillCheckout(page);
      const orderId = await payTest(page);
      expect((await db.product.findUnique({ where: { id: p!.id } }))?.quantity).toBe(0);
      // a second approve of the same order does not decrement again
      await page.request.post('/api/pay', { form: { order: String(orderId), action: 'approve' } });
      expect((await db.product.findUnique({ where: { id: p!.id } }))?.quantity).toBe(0);
      const again = await page.request.post('/api/cart', { data: { id: p!.id, mode: priceOptions(p)[0].key, qty: 1 } });
      expect(again.status()).toBe(409);
    } finally {
      await db.product.update({ where: { id: p!.id }, data: { quantity: p!.quantity } });
    }
  });

  test('קופון אחוזים מוריד את הסכום בסל ובהזמנה', async ({ page }) => {
    const code = 'E2E' + Date.now();
    await db.coupon.create({ data: { code, kind: 'percent', amount: 10, active: true } });
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { gte: 20 }, variantsJson: '' } });
    await newCustomer(page);
    await page.request.post('/api/cart', { data: { id: p!.id, mode: 'digital', qty: 1 } });
    await page.goto('/cart?coupon=' + code);
    await expect(page.locator('.disc')).toContainText(code);
    await page.goto('/checkout?coupon=' + code);
    await fillCheckout(page);
    const orderId = await payTest(page);
    const o = await db.order.findUnique({ where: { id: orderId } });
    expect(Number(o!.discount)).toBeCloseTo(Number(p!.digitalPrice) * 0.1, 1);
    expect(o!.couponCode).toBe(code);
  });

  test('סל: עדכון כמות והסרה', async ({ page, watch }) => {
    const p = await db.product.findFirst({ where: { status: 1, price: { not: null }, digitalPrice: null, bothPrice: null, variantsJson: '', OR: [{ quantity: null }, { quantity: { gt: 5 } }] } });
    await page.request.post('/api/cart', { data: { id: p!.id, mode: priceOptions(p)[0].key, qty: 1 } });
    await open(page, watch, '/cart');
    const plus = page.locator('[data-id="' + p!.id + '"]').locator('button, [data-set]').filter({ hasText: '+' }).first();
    if (await plus.count()) {
      await Promise.all([page.waitForResponse((r) => r.url().includes('/api/cart')), plus.click()]);
      expect((await (await page.request.get('/api/cart')).json()).count).toBe(2);
    }
    const del = await page.request.delete('/api/cart', { data: { id: p!.id, mode: priceOptions(p)[0].key } });
    expect(del.ok()).toBe(true);
    expect((await (await page.request.get('/api/cart')).json()).count).toBe(0);
    clean(watch, 'cart');
  });

  test('קופה בלי התחברות נפתחת, עם אפשרות להתחבר', async ({ page }) => {
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { not: null }, variantsJson: '' } });
    await page.request.post('/api/cart', { data: { id: p!.id, mode: 'digital', qty: 1 } });
    await page.goto('/checkout');
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.locator('.gt-guest')).toBeVisible();
    await expect(page.locator('input[name="email"]').first()).toHaveValue('');
  });
});

test.describe('אמצעי תשלום', () => {
  test('כרטיסי בחירה, טקסט הכפתור לפי השיטה, והעברה בנקאית/טלפון מציגים הוראות', async ({ page, watch }) => {
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { not: null }, variantsJson: '' }, orderBy: { id: 'asc' } });
    await newCustomer(page);
    for (const [m, text] of [['3', 'העברה בנקאית'], ['1', 'תשלום בטלפון']] as const) {
      await open(page, watch, productUrl(p!.urlPath));
      const btn = page.locator('.pp-addbtn[data-mode="digital"]').first().or(page.locator('#ppAdd'));
      await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/cart') && r.status() === 200), btn.first().click()]);
      await open(page, watch, '/checkout');
      const opts = page.locator('.gt-pay-opt');
      expect(await opts.count()).toBeGreaterThanOrEqual(3);
      await expect(page.locator('#pm5')).toBeChecked();
      await expect(page.locator('[data-gt-pay-submit]')).toHaveText('להמשך לתשלום מאובטח');
      await page.locator(`label[for="pm${m}"]`).click();
      await expect(page.locator(`#pm${m}`)).toBeChecked();
      await expect(page.locator('[data-gt-pay-submit]')).toContainText(text);
      await fillCheckout(page);
      await Promise.all([page.waitForURL(/\/pay\/\d+/), page.locator('[data-gt-pay-submit]').click()]);
      const id = +page.url().match(/\/pay\/(\d+)/)![1];
      const o = await db.order.findUnique({ where: { id } });
      expect(o?.paymentMethod).toBe(+m); expect(o?.paymentStatus).toBe('pending');
      await expect(page.locator('h1')).toContainText('ההזמנה התקבלה');
      await expect(page.locator('.gt-paybox h5').first()).toContainText(text);
      if (m === '3') await expect(page.locator('.gt-bank')).toContainText('חשבון');
      await page.request.post('/api/cart', { data: { action: 'clear' } }).catch(() => null);
    }
    clean(watch, 'payment methods');
  });
});

test('הזמנה של הורדה בלבד מקבלת סטטוס "הרכישה הדיגיטלית הושלמה!" אחרי התשלום', async () => {
  const { completeOrder } = await import('../../lib/orders');
  const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { not: null } }, select: { id: true, name: true } });
  const u = await db.user.findFirst({ select: { id: true } });
  const o = await db.order.create({ data: { userId: u!.id, total: 1, paymentStatus: 'pending', userStatusId: 1, isTest: true, items: { create: [{ productId: p!.id, name: p!.name, price: 1, quantity: 1, mode: 'digital' }] } } as any });
  await completeOrder(o.id, 'e2e');
  const row = await db.order.findUnique({ where: { id: o.id }, select: { userStatusId: true } });
  const t = await db.orderStatus.findUnique({ where: { id: row!.userStatusId! }, select: { title: true } });
  expect(t?.title).toContain('הרכישה הדיגיטלית הושלמה');
  await db.downloadGrant.deleteMany({ where: { orderId: o.id } }); await db.orderItem.deleteMany({ where: { orderId: o.id } }); await db.order.delete({ where: { id: o.id } });
});
