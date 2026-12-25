// "שליחת מעקב בלי הזמנה" (owner 2026-12-25): a customer who ordered by phone gets the same tracking mail.
import { test, expect, db, loginAdmin } from './helpers';
import { trackingMailHtml } from '../../lib/trackingMail';

const POST = '/admin/adminAjax/orders/free_tracking';
test.describe('שליחת מעקב בלי הזמנה', () => {
  test('המייל בלי הזמנה: אין מספר הזמנה ואין קישור לעמוד הזמנה', () => {
    const base = { firstName: 'דנה <b>', link: 'https://doar.israelpost.co.il/deliverytracking?itemcode=07015240999IL', method: 'דואר אקספרס (שליחים) 3-6 ימי עסקים', country: 'IL', items: [{ name: 'דיסק & ספר', quantity: 1 }] };
    const m = trackingMailHtml(base); for (const t of ['שלום דנה &lt;b&gt;,', '07015240999IL', 'שליח מביא את החבילה עד הבית', 'השליח מתאם איתך את מסירת החבילה.', 'דיסק &amp; ספר']) expect(m.html).toContain(t);
    for (const t of ['הזמנה <b', 'בעמוד ההזמנה שלך', 'undefined', 'אם הטלפון או הכתובת']) expect(m.html).not.toContain(t); expect(m.text).toContain('החבילה שלך מגרינטק יצאה אליך.'); expect(m.text).not.toContain('undefined');
    const o = trackingMailHtml({ ...base, num: '77', orderUrl: 'https://x.test/o' }); expect(o.html).toContain('בעמוד ההזמנה שלך'); expect(o.html).toContain('>77</b>');
  });

  test('החלון: בדיקות, תצוגה מקדימה, אזהרה כשיש הזמנה שמחכה ומספר שכבר בשימוש', async ({ page }) => {
    test.setTimeout(90_000); const tag = 'e2e-free-' + Date.now(), mail = `${tag}@test.local`, L = 'https://doar.israelpost.co.il/deliverytracking?itemcode=';
    const digits = String(Date.now()).slice(-8), n1 = `RR${digits}1IL`, n2 = `RK${digits}2IL`, n3 = `RR${digits}3IL`;
    const ship = await db.shippingMethod.findFirst({ where: { NOT: { name: { contains: 'איסוף' } } } });
    const mk = (x: any) => db.order.create({ data: { orderNumber: `${tag}-${x.trackingCode ? 'used' : 'open'}`, firstName: 'בודק', lastName: 'טלפון', email: mail, paymentStatus: 'completed', paidAt: new Date(), total: 20, shippingMethodId: ship?.id ?? null, ...x, items: { create: [{ name: 'דיסק', mode: 'physical', quantity: 1, price: 20 }] } } });
    try {
      expect((await page.request.post(POST, { multipart: { trackingCode: n1, email: mail } })).status()).toBe(401); // admins only
      await loginAdmin(page); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/admin?am=orders&ac=manage');
      await page.locator('[data-track-free]').click(); const dlg = page.locator('.trk-dlg'); await expect(dlg).toBeVisible(); const er = dlg.locator('.trk-err'), go = dlg.locator('button.btn-primary');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await go.click(); await expect(er).toContainText('צריך להזין מספר משלוח');
      await dlg.locator('[name=name]').fill('דנה כהן'); await dlg.locator('[name=trackingCode]').fill(n2.toLowerCase()); await dlg.locator('[name=items]').fill('דיסק אחד\nספר <b>');
      await go.click(); await expect(er).toContainText('כתובת המייל אינה תקינה');
      await dlg.locator('[data-trf-see]').click(); const see = page.frameLocator('.trf-see iframe'); await expect(see.locator('body')).toContainText('שלום דנה כהן,'); await expect(see.locator('body')).toContainText('דואר רשום מהיר'); await expect(see.locator('body')).toContainText('ספר <b>');
      expect(await db.trackingMail.count({ where: { email: mail } })).toBe(0); // a preview sends nothing
      const used = await mk({ trackingCode: L + n3 }); await dlg.locator('[name=email]').fill(mail); await dlg.locator('[name=trackingCode]').fill(n3); await go.click();
      await expect(er).toContainText('כבר רשום בהזמנה'); await expect(er.locator('a')).toHaveAttribute('href', new RegExp(`id=${used.id}`)); await expect(go).toHaveText('לשלוח בכל זאת');
      const open = await mk({ legacy: true }); await dlg.locator('[name=trackingCode]').fill(n1); await expect(go).toHaveText('שליחה ללקוח'); await go.click(); // typing again asks again; old-site orders count too
      await expect(er).toContainText('שמחכה למספר משלוח'); await expect(er.locator('a')).toHaveAttribute('href', new RegExp(`id=${open.id}`));
      expect(await db.trackingMail.count({ where: { email: mail } })).toBe(0);
    } finally { await db.order.deleteMany({ where: { orderNumber: { startsWith: tag } } }); await db.trackingMail.deleteMany({ where: { email: mail } }); }
  });
});
