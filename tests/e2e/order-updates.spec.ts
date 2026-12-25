import { test, expect, db, open, clean, newCustomer, loginAdmin } from './helpers';
import { trackingHref } from '../../lib/orderMail';
import { stagingAllowed } from '../../lib/mail';
import { extractLink, trackingLink } from '../../lib/admin/tracking';
import { shipTerms, trackingMailHtml } from '../../lib/trackingMail';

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
    await page.locator('input[name="trackingCode"]').fill('987654321');
    const form = page.locator('form', { has: page.locator('input[name="trackingCode"]') });
    const [no] = await Promise.all([page.waitForResponse((x) => x.url().includes('send_tracking')), form.locator('button').last().click()]);
    expect((await no.json()).status).toBe('error'); // not a link and not a post item number
    await page.locator('input[name="trackingCode"]').fill('RR987654321IL');
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().includes('send_tracking')), form.locator('button').last().click()]);
    expect((await r.json()).status).toBe('success');
    expect((await db.order.findUnique({ where: { id: o.id } }))?.trackingCode).toBe('https://doar.israelpost.co.il/deliverytracking?itemcode=RR987654321IL');
    await expect(page.locator('input[name="notify"]')).toHaveCount(1);
    await db.order.delete({ where: { id: o.id } });
  });

  test('הקישור מתוך מה שהודבק', () => {
    expect(extractLink('https://a.co.il/t?x=1&y=2')).toBe('https://a.co.il/t?x=1&y=2');
    expect(extractLink('שלום, החבילה שלך בדרך: https://trk.example.com/ab12. יום טוב')).toBe('https://trk.example.com/ab12');
    expect(extractLink('\u200fhttps://trk.example.com/ab12\u200f')).toBe('https://trk.example.com/ab12');
    expect(extractLink('trk.example.com/ab12')).toBe('https://trk.example.com/ab12');
    for (const bad of ['', 'RR123456789IL', 'javascript:alert(1)', 'https://localhost', 'המשלוח יצא', 'https://user:pw@evil.example.com/x']) expect(extractLink(bad)).toBe('');
  });

  test('מייל המעקב: תנאי המשלוח לפי השיטה, ובלי מוצרי הורדה', () => {
    expect(shipTerms('דואר רשום - ישראל, 5 עד 10 ימי עסקים ', 'ישראל')).toMatchObject({ kind: 'mail', days: '5 עד 10' });
    expect(shipTerms('דואר אקספרס (שליחים) 3-6 ימי עסקים (לישובים הכלולים בשירות)', 'IL')).toMatchObject({ kind: 'express', days: '3 עד 6' });
    expect(shipTerms('דואר רשום - עולמי (לפי משקל הפריטים)', 'US')).toMatchObject({ kind: 'world', days: '' });
    const REG = 'דואר רשום - ישראל, 5 עד 10 ימי עסקים', EXP = 'דואר אקספרס (שליחים) 3-6 ימי עסקים';
    // the parcel went another way than the order says: the shipment number decides, and the days of the other method are left out
    expect(shipTerms(REG, 'ישראל', '07015240999IL')).toMatchObject({ kind: 'express', days: '', title: 'דואר אקספרס, עם שליח' });
    expect(shipTerms(EXP, 'ישראל', 'RK123456789IL')).toMatchObject({ kind: 'mail', days: '', title: 'דואר רשום מהיר' });
    expect(shipTerms(EXP, 'IL', '07015240999IL')).toMatchObject({ kind: 'express', days: '3 עד 6' });
    expect(shipTerms(REG, 'IL', 'RK123456789IL')).toMatchObject({ kind: 'mail', days: '', title: 'דואר רשום מהיר' }); // faster than the registered mail that was ordered
    expect(shipTerms(REG, 'IL', 'RR123456789IL')).toMatchObject({ kind: 'mail', days: '5 עד 10', title: 'דואר רשום' });
    for (const [n, c, i] of [['דואר רשום - עולמי', 'US', 'RR123456789IL'], ['איסוף עצמי מהמחסן', 'IL', '07015240999IL']]) expect(shipTerms(n, c, i).kind).toBe(shipTerms(n, c).kind);
    expect(shipTerms(REG, 'IL', 'https://trk.example.com/1')).toMatchObject({ kind: 'mail', days: '5 עד 10' });
    const base = { num: '1<2', firstName: 'א"ב', link: 'https://doar.israelpost.co.il/deliverytracking?itemcode=07015240999IL', items: [{ name: 'דיסק & ספר', quantity: 2 }], orderUrl: 'https://x.test/o', address: 'יפו', houseNumber: '1', city: 'ירושלים', phone: '0501234567' };
    const ex = trackingMailHtml({ ...base, method: 'דואר אקספרס (שליחים) 3-6 ימי עסקים' });
    for (const t of ['07015240999IL', '3 עד 6 ימי עסקים', 'חשוב להיות זמינים בטלפון', '0501234567', 'יפו 1, ירושלים', 'דיסק &amp; ספר', '1&lt;2', 'href="https://doar.israelpost.co.il/deliverytracking?itemcode=07015240999IL"']) expect(ex.html).toContain(t);
    expect(ex.text).toContain('3 עד 6 ימי עסקים');
    const none = trackingMailHtml({ ...base, method: '' }); expect(none.html).not.toContain('איפה מקבלים'); expect(none.html).not.toContain('0501234567');
  });

  test('מספר משלוח של דואר ישראל הופך לקישור', () => {
    const P = 'https://doar.israelpost.co.il/deliverytracking?itemcode=';
    for (const ok of ['RR123456789IL', ' rr 123 456 789 il ', 'RR-123456789-IL', '\u200fRR123456789IL', 'מספר המשלוח: RR123456789IL. תודה', 'https://doar.israelpost.co.il/deliverytracking RR123456789IL']) expect(trackingLink(ok)).toBe(P + 'RR123456789IL');
    expect(trackingLink('01123456789IL')).toBe(P + '01123456789IL');
    // a full link stays exactly as pasted
    for (const l of ['https://doar.israelpost.co.il/en/deliverytracking?itemcode=RR123456789IL', 'https://mypost.israelpost.co.il/itemtrace?itemcode=RR123456789IL', 'https://trk.example.com/RR123456789IL']) expect(trackingLink(l)).toBe(l);
    for (const bad of ['', '123456789', 'RR12345678IL', 'XRR123456789IL', 'https://doar.israelpost.co.il/deliverytracking', 'https://doar.israelpost.co.il/deliverytracking?itemcode=']) expect(trackingLink(bad)).toBe('');
  });

  test('רשימת ההזמנות: קישור מעקב, "עוד לא נשלחו" ומצב ההזמנה', async ({ page }) => {
    test.setTimeout(90_000); await page.setViewportSize({ width: 1440, height: 900 });
    const tag = 'E2E-T' + Date.now(); const ship = await db.shippingMethod.findFirst({ where: { NOT: { name: { contains: 'איסוף' } } } });
    const mk = (n: string, x: any = {}, mode = 'physical') => db.order.create({ data: { orderNumber: `${tag}-${n}`, firstName: 'בודק', lastName: tag, email: 'e2e-t@test.local', paymentStatus: 'completed', paidAt: new Date(), total: 20, shippingMethodId: ship?.id ?? null, ...x, items: { create: [{ name: 'דיסק', mode, quantity: 1, price: 20 }] } } });
    const a = await mk('a'); await mk('digital', {}, 'digital'); await mk('unpaid', { paymentStatus: 'pending' }); await mk('old', { legacy: true });
    try {
      await loginAdmin(page); await page.goto(`/admin?am=orders&ac=manage&kind=tosend&name=${tag}`);
      const t = page.locator('.adm-table tbody'); await expect(t.locator('tr', { hasText: tag })).toHaveCount(1); await expect(t).toContainText(`${tag}-a`);
      await t.locator('[data-track]').click(); const dlg = page.locator('.trk-dlg'); await expect(dlg).toContainText('e2e-t@test.local');
      await dlg.locator('textarea').fill('123456789012'); await dlg.locator('button.btn-primary').click(); await expect(dlg.locator('.trk-err')).toContainText('לא נמצא כאן קישור או מספר');
      await dlg.locator('textarea').fill('01123456789il'); await expect(dlg.locator('a.btn')).toHaveAttribute('href', 'https://doar.israelpost.co.il/deliverytracking?itemcode=01123456789IL');
      await dlg.locator('textarea').fill('החבילה בדרך https://trk.example.com/zz9.'); await expect(dlg.locator('a.btn')).toHaveAttribute('href', 'https://trk.example.com/zz9');
      await dlg.locator('button.btn-primary').click(); await expect(dlg).toHaveCount(0);
      await expect(t.locator('tr', { hasText: `${tag}-a` })).toHaveCount(0);          // left the "not sent yet" list by itself
      const o = await db.order.findUnique({ where: { id: a.id } }); expect(o?.trackingCode).toBe('https://trk.example.com/zz9');
      expect((await db.orderStatus.findUnique({ where: { id: o!.userStatusId! } }))?.title).toContain('החבילה נשלחה');
      await page.goto(`/admin?am=orders&ac=manage&name=${tag}`); await expect(t.locator('tr', { hasText: tag })).toHaveCount(4); await expect(t.locator('[data-track]')).toHaveText(['קישור נשלח']);
    } finally { await db.order.deleteMany({ where: { orderNumber: { startsWith: tag } } }); }
  });
});
