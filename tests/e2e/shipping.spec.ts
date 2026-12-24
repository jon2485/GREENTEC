import { test, expect, db, open, clean, newCustomer, priceOptions } from './helpers';
import { methodPrice, offeredIn } from '../../lib/shipping';

test.describe('משלוחים כמו באתר הישן', () => {
  test('חוקי מחיר: מחיר קבוע, חינם מעל, לפי משקל, ארצות', () => {
    const reg = { price: 20, freeFrom: 150, weights: '[{"from":0,"upTo":0.05,"price":12},{"from":0.5,"upTo":2,"price":20}]', countries: 'IL' };
    expect(methodPrice(reg, 60, 0.1).price).toBe(20); // fixed price wins over the weight tiers (as the legacy orders show)
    expect(methodPrice(reg, 150, 0.1).price).toBe(20); // "מעל 150": exactly 150 pays (owner 2026-12-24)
    expect(methodPrice(reg, 150.1, 0.1).price).toBe(0); expect(methodPrice(reg, 151, 0.1).price).toBe(0);
    expect(methodPrice(reg, 0.1 + 0.2 + 149.7, 0.1).price).toBe(20); // sums of agorot are not exact in floating point
    const world = { price: 0, freeFrom: null, weights: '[{"from":0,"upTo":0.1,"price":60},{"from":0.1,"upTo":0.5,"price":80},{"from":2,"upTo":4,"price":250}]', countries: 'US,FR' };
    expect(methodPrice(world, 500, 0.09)).toMatchObject({ price: 60, byWeight: true });
    expect(methodPrice(world, 500, 0.3).price).toBe(80);
    expect(methodPrice(world, 500, 9).price).toBe(250); // above the last tier
    const pickup = { price: 0, freeFrom: 0, weights: '[]', countries: 'IL' };
    expect(methodPrice(pickup, 10, 1)).toMatchObject({ price: 0, freeFrom: null });
    expect(offeredIn(world, 'IL')).toBe(false);
    expect(offeredIn(reg, 'IL')).toBe(true);
    expect(offeredIn({ countries: 'ישראל' }, 'IL')).toBe(true);
  });

  test('קופה: ארץ, שיטות לפי ארץ, תוכן בלי תגיות HTML', async ({ page, watch }) => {
    const methods = await db.shippingMethod.findMany({ where: { active: true } });
    test.skip(!methods.some((m) => offeredIn(m, 'IL')), 'no Israeli shipping methods in this database');
    const prods = await db.product.findMany({ where: { status: 1, variantsJson: '', quantity: null }, take: 200, orderBy: { id: 'desc' } });
    const p = prods.find((x) => priceOptions(x).some((o) => o.key === 'physical'));
    test.skip(!p, 'no physical product');
    await newCustomer(page);
    const r = await page.request.post('/api/cart', { data: { id: p!.id, mode: 'physical', qty: 1 } });
    expect(r.ok()).toBeTruthy();
    await open(page, watch, '/checkout');
    await expect(page.locator('select[name="country"]')).toHaveValue('IL');
    const labels = await page.locator('label.gt-ship-row').allInnerTexts();
    const il = methods.filter((m) => offeredIn(m, 'IL'));
    expect(labels.length).toBe(il.length);
    for (const t of labels) expect(t).not.toMatch(/<\/?p>|<strong>/);
    const abroad = methods.find((m) => !offeredIn(m, 'IL'));
    if (abroad) for (const t of labels) expect(t).not.toContain(abroad.name.trim().slice(0, 15));
    clean(watch, 'checkout shipping');
  });
});
