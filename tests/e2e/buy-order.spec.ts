// owner 2026-12-24: on every product the buy buttons come before the text, which stays complete on the page
import { test, expect, db, open, clean, productUrl } from './helpers';

test('כפתורי הקנייה מעל המלל, במחשב ובנייד', async ({ page, watch }) => {
  test.setTimeout(120_000);
  const tag = 'e2e-order-' + Date.now(); const END = 'סוף התיאור המלא';
  const content = `<p>${'תיאור ארוך של האלבום. '.repeat(60)}</p><h3>רשימת השירים</h3><ol>${Array.from({ length: 12 }, (_, i) => `<li>שיר ${i + 1}</li>`).join('')}</ol><p>${END}</p>`;
  const variantsJson = JSON.stringify({ groups: [{ id: 1, name: 'מידה', options: [{ id: 11, label: 'קטן' }, { id: 12, label: 'גדול' }] }], props: [], combos: { '.11.': { price: 80, qty: 5 }, '.12.': { price: 90, qty: 5 } } });
  const kinds: [string, any][] = [['two', { digitalPrice: 45, bothPrice: 70, price: 45 }], ['one', { price: 60 }], ['sizes', { price: 80, variantsJson }], ['out', { price: 50, quantity: 0 }], ['short', { price: 50, content: '' }]];
  // variantsJson '{}' = no choices; the parallel tests pick products with '' and so never take these
  const made: { id: number; urlPath: string; k: string }[] = [];
  try {
    for (const [k, x] of kinds) { const p = await db.product.create({ data: { name: `בדיקת סדר ${k}`, urlPath: `/${tag}-${k}`, status: 1, content, variantsJson: '{}', ...x } }); made.push({ id: p.id, urlPath: p.urlPath, k }); }
    for (const [w, h] of [[1360, 900], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const p of made) {
        await open(page, watch, productUrl(p.urlPath));
        const r = await page.evaluate(() => { const t = (s: string) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; }; const b = t('.pp-buy') || t('.pp-info .gt-flash'), d = t('.pp-descfull'), v = t('.pp-vars'); return { price: t('.pp-price')!.bottom, buyTop: b!.top, buyBottom: b!.bottom, desc: d ? d.top : null, vars: v ? v.bottom : null, wide: document.documentElement.scrollWidth - innerWidth }; });
        expect(r.buyTop, p.k).toBeGreaterThanOrEqual(r.price - 1);
        expect(r.buyTop - r.price, `${p.k}: buttons right under the price`).toBeLessThan(p.k === 'sizes' ? 320 : 80);
        if (p.k === 'sizes') expect(r.vars!, p.k).toBeLessThanOrEqual(r.buyTop + 1); // the choice stays above the button
        if (p.k === 'short') expect(r.desc).toBeNull(); else { expect(r.desc!, p.k).toBeGreaterThanOrEqual(r.buyBottom - 1); await expect(page.locator('.pp-descfull')).toContainText(END); }
        expect(r.wide, p.k).toBeLessThanOrEqual(0);
      }
    }
    clean(watch, 'buy order');
  } finally { await db.product.deleteMany({ where: { id: { in: made.map((p) => p.id) } } }); }
});
