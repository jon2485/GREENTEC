import { test, expect, Page } from '@playwright/test';
import { db } from './helpers';

const fix = (page: Page, list: string[]) => page.evaluate((l) => l.map((d) => (window as any).gtMailFix('dana.c@' + d)), list);
const box = (page: Page) => page.locator('[data-gt-mailfix]');

test.describe('כתובת מייל עם טעות הקלדה', () => {
  test('אילו כתובות מקבלות הצעה', async ({ page }) => {
    await page.goto('/signup');
    const gmail = ['gmaii.com', 'gmial.com', 'gamil.com', 'gmai.com', 'gmil.com', 'gmal.com', 'gnail.com', 'gmaill.com', 'gmail.con', 'gmail.co.il', 'gmail.cm', 'gmail.om', 'gmail.comm', 'gail.com', 'gmail.co', 'gmail', 'gmail,com', 'gamil.con', 'GMAIL.CON'];
    expect(await fix(page, gmail)).toEqual(gmail.map(() => 'dana.c@gmail.com'));
    expect(await fix(page, ['walla.co.li', 'wala.co.il', 'walla.con', 'yaho.com', 'hotmial.con', 'outlok.com', 'iclud.com', 'office.con', 'office.co.li'])).toEqual(['walla.co.il', 'walla.co.il', 'walla.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'office.com', 'office.co.il'].map((d) => 'dana.c@' + d));
    const good = ['gmail.com', 'Gmail.com', 'walla.com', 'walla.co.il', 'yahoo.com', 'hotmail.com', 'hotmail.co.il', 'outlook.com', 'outlook.co.il', 'icloud.com', 'live.com', 'mail.com', 'email.com', 'ymail.com', 'okmail.co.il', 'greentec.co.il', 'neto.net.il', 'enativ.com', 'etrog.net.il', 'haredi.co.il', 'bezeqint.net', '013.net', '012.net.il', 'mail.tau.ac.il', 'gmx.net', 'yahoo.co.uk', 'hotmail.fr', 'live.co.uk', 'aol.com', 'mac.com', 'proton.me', 'gmach.co.il', 'chabad.org', 'mail.ru'];
    expect((await fix(page, good)).filter(Boolean)).toEqual([]);
    expect(await page.evaluate(() => ['', 'abc', 'a@', 'a b@gmail.con', null].map((x) => (window as any).gtMailFix(x)))).toEqual(['', '', '', '', '']);
  });

  test('קופה: הצעה, תיקון, "הכתובת שלי נכונה", ועצירה אחת לפני התשלום', async ({ page }) => {
    const p = await db.product.findFirst({ where: { status: 1, onlyDigital: true, digitalPrice: { gt: 0 }, NOT: { digitalFile: '' } } }); expect(p).toBeTruthy();
    const mail = `e2e-fix-${Date.now()}`;
    try {
      await page.goto('/'); expect((await page.request.post('/api/cart', { data: { id: p!.id, mode: 'digital', qty: 1 } })).ok()).toBeTruthy();
      await page.goto('/checkout'); await expect(box(page)).toBeHidden(); const inp = page.locator('form[action="/api/checkout"] input[name=email]');
      await inp.fill(`${mail}@gamil.com`); await page.locator('[name=phone]').click();
      await expect(box(page)).toContainText('התכוונת ל־'); await expect(box(page).locator('bdi')).toHaveText(`${mail}@gmail.com`); await expect(inp).toHaveValue(`${mail}@gamil.com`); // nothing changes by itself
      await box(page).getByRole('button', { name: 'כן, לתקן' }).click(); await expect(inp).toHaveValue(`${mail}@gmail.com`); await expect(box(page)).toHaveText('הכתובת תוקנה');
      await inp.fill(`${mail}@gmail.con`); await page.locator('[name=phone]').click(); await box(page).getByRole('button', { name: 'לא, הכתובת שלי נכונה' }).click(); await expect(box(page)).toBeHidden();
      await inp.focus(); await page.locator('[name=phone]').click(); await expect(box(page)).toBeHidden(); // answered: not asked again
      await inp.fill(`${mail}@test.con`); await page.locator('[name=firstName]').fill('בודק'); await page.locator('[name=phone]').fill('0500000000');
      const pay = page.locator('[data-gt-pay-submit]');
      await pay.click(); await expect(box(page)).toHaveClass(/is-stop/); await expect(page).toHaveURL(/\/checkout/); await expect(box(page)).toBeInViewport();
      expect(await db.order.count({ where: { email: `${mail}@test.con` } })).toBe(0);
      await Promise.all([page.waitForURL((u) => !/\/checkout/.test(u.pathname)), pay.click()]); // the second time always goes through
      expect(await db.order.count({ where: { email: `${mail}@test.con` } })).toBe(1);
    } finally { await db.order.deleteMany({ where: { email: { startsWith: mail } } }); await db.user.deleteMany({ where: { email: { startsWith: mail } } }); }
  });

  test('הרשמה: ההצעה בנייד לא רחבה מהמסך', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 760 }); await page.goto('/signup');
    await page.locator('#su-email').fill('a.very.long.name.of.a.customer.1234567890@gmial.com'); await page.locator('#su-phone').click();
    await expect(box(page)).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const b of await box(page).locator('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.locator('#su-email').fill('dana@gmail.com'); await page.locator('#su-phone').click(); await expect(box(page)).toBeHidden();
  });
});
