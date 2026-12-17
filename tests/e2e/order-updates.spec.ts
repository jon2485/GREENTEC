import { test, expect, db, open, clean, newCustomer, loginAdmin } from './helpers';
import { trackingHref } from '../../lib/orderMail';
import { stagingAllowed } from '../../lib/mail';

test.describe('עדכונים ללקוח על ההזמנה', () => {
  test('קישור מעקב: כתובת מלאה או מספר דואר ישראל', () => {
    expect(trackingHref('https://example.com/t/1')).toBe('https://example.com/t/1');
    expect(trackingHref('RR123456789IL')).toContain('itemcode=RR123456789IL');
    expect(trackingHref('')).toBe('');
  });

  test('אתר בדיקה: מייל רק לכתובות של גרינטק', () => {
    const prev = process.env.STAGING; process.env.STAGING = '1';
    try {
      expect(stagingAllowed('jon@greentec.co.il')).toBe(true);
      expect(stagingAllowed('customer@gmail.com')).toBe(false);
    } finally { process.env.STAGING = prev; }
    expect(stagingAllowed('customer@gmail.com')).toBe(process.env.STAGING !== '1');
  });

  test('הלקוח רואה סטטוס, הודעת סטטוס וקישור מעקב באזור האישי', async ({ page, watch }) => {
    const u = await newCustomer(page);
    const st = await db.orderStatus.findFirst({ where: { NOT: { message: '' } } });
    const o = await db.order.create({ data: { userId: u.id, paymentStatus: 'completed', paidAt: new Date(), userStatusId: st?.id ?? null, total: 20, email: 'e2e-track@test.local', firstName: 'בדיקה', trackingCode: 'RR123456789IL', isTest: true } });
    await open(page, watch, '/account?tab=orders');
    await expect(page.locator(`a[href*="itemcode=RR123456789IL"]`).first()).toBeVisible();
    await open(page, watch, `/account?tab=orders&order=${o.id}`);
    await expect(page.locator('a.go-track', { hasText: 'מעקב הזמנה' })).toBeVisible(); // order page (lib/orderView.ts)
    if (st) await expect(page.locator('.gt-status-msg')).toBeVisible();
    await db.order.delete({ where: { id: o.id } });
    clean(watch, 'order tracking');
  });

  test('ניהול: שמירת קישור מעקב והערה עם "לשלוח ללקוח"', async ({ page }) => {
    await loginAdmin(page);
    const o = await db.order.create({ data: { paymentStatus: 'completed', total: 20, email: 'e2e-admin-track@test.local', isTest: true } });
    await page.goto(`/admin?am=orders&ac=view&id=${o.id}`);
    await page.locator('input[name="trackingCode"]').fill('RR987654321IL');
    const form = page.locator('form', { has: page.locator('input[name="trackingCode"]') });
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().includes('save_customer')), form.locator('button').last().click()]);
    expect((await r.json()).status).toBe('success');
    expect((await db.order.findUnique({ where: { id: o.id } }))?.trackingCode).toBe('RR987654321IL');
    await expect(page.locator('input[name="notify"]')).toHaveCount(1);
    await db.order.delete({ where: { id: o.id } });
  });
});
