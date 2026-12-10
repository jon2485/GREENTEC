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
    test.skip(test.info().project.name !== 'desktop', 'changes a shared product – run once, not in parallel on both projects');
    // a download in the cart (never limited by stock, so other tests changing quantities can't empty it)
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { gt: 0 }, variantsJson: '' }, orderBy: { id: 'asc' } });
    const offer = await db.product.findFirst({ where: { status: 1, id: { not: p!.id }, variantsJson: '', OR: [{ quantity: null }, { quantity: { gt: 0 } }] }, orderBy: { id: 'asc' }, skip: 7 }); // in stock (a sold-out item is never offered); an old catalog item, not one other tests create
    const before = { ...offer! };
    try {
      await loginAdmin(page);
      await page.goto(`/admin?am=products&ac=edit&id=${offer!.id}`);
      for (const t of ['רוחב הפריט', 'אורך הפריט', 'מידה', 'כמות באריזה גדולה', 'כמות באריזה קטנה', 'מוצג כשסכום הסל מעל']) await expect(page.locator('body')).toContainText(t);
      await db.product.update({ where: { id: offer!.id }, data: { checkoutProduct: true, checkoutCartSum: 1, checkoutPrice: 9.9 } });
      const ctx = await browser.newContext(); const c = await ctx.newPage();
      await newCustomer(c);
      expect((await c.request.post('/api/cart', { data: { id: p!.id, mode: 'digital' } })).ok()).toBe(true);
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

test.describe('וריאציות – העורך כותב את מה שמוצג באתר', () => {
  test('שמירה בלי שינוי לא נוגעת, שינוי מלאי ותוספת ערך נשמרים', async ({ page }) => {
    const p = await db.product.findFirst({ where: { status: 1, variantsJson: '', digitalPrice: null, price: { not: null } }, orderBy: { id: 'desc' } });
    const before = { variantsJson: p!.variantsJson, hasVariants: (p as any).hasVariants };
    const v0 = { groups: [{ id: 901, name: 'מידה', options: [{ id: 902, label: 'S' }, { id: 903, label: 'M' }] }], combos: { '.902.': { price: 50, qty: 2 } }, props: [{ id: 910, name: 'אריזת מתנה', options: [{ id: 911, label: 'כן', price: 5 }] }] };
    await db.product.update({ where: { id: p!.id }, data: { variantsJson: JSON.stringify(v0), hasVariants: true } });
    try {
      await loginAdmin(page);
      await page.goto(`/admin?am=products&ac=edit&id=${p!.id}`);
      const save = async () => { await Promise.all([page.waitForResponse((r) => r.url().includes('/adminAjax/products/save/')), page.locator('form[action*="/products/save/"] [type="submit"]').first().click()]); };
      await save();
      expect(JSON.parse((await db.product.findUnique({ where: { id: p!.id } }))!.variantsJson)).toEqual(v0); // M stays not for sale
      await page.locator('[data-tab], .nav-link', { hasText: 'וריאציות' }).first().click();
      await page.locator('input[name="vx_c_qty"]').first().fill('0');
      const ta = page.locator('textarea[name="vx_g_opts"]').first(); await ta.fill((await ta.inputValue()) + '\nL');
      await save();
      const v1 = JSON.parse((await db.product.findUnique({ where: { id: p!.id } }))!.variantsJson);
      expect(v1.combos['.902.']).toEqual({ price: 50, qty: 0 });
      expect(v1.combos['.903.']).toBeUndefined();
      const L = v1.groups[0].options.find((o: any) => o.label === 'L'); expect(L).toBeTruthy();
      expect(v1.combos[`.${L.id}.`]).toEqual({ price: null, qty: null });
      expect(v1.props).toEqual(v0.props);
    } finally { await db.product.update({ where: { id: p!.id }, data: before as any }); }
  });

  test('מלאי וריאציות: רשימת השילובים שאזלו, עריכת כמות במקום', async ({ page }) => {
    const p = await db.product.findFirst({ where: { status: 1, variantsJson: '' }, orderBy: { id: 'desc' }, skip: 1 });
    const before = p!.variantsJson;
    await db.product.update({ where: { id: p!.id }, data: { variantsJson: JSON.stringify({ groups: [{ id: 1, name: 'צבע', options: [{ id: 2, label: 'ירוק' }] }], combos: { '.2.': { price: null, qty: 0 } }, props: [] }) } });
    try {
      await loginAdmin(page);
      await page.goto('/admin?am=ProductVariations&ac=inventory_v');
      const row = page.locator('tr', { hasText: p!.name }).filter({ hasText: 'צבע: ירוק' });
      await expect(row).toHaveCount(1);
      const inp = row.locator('input[data-inline]');
      await Promise.all([page.waitForResponse((r) => r.url().includes('combo_qty')), inp.fill('4').then(() => inp.blur())]);
      await expect.poll(async () => JSON.parse((await db.product.findUnique({ where: { id: p!.id } }))!.variantsJson).combos['.2.'].qty).toBe(4);
    } finally { await db.product.update({ where: { id: p!.id }, data: { variantsJson: before } }); }
  });
});

test.describe('דפים שלא נמצאו (404)', () => {
  test('כתובת חסרה נרשמת ביומן, והוספת הפניה מהיומן מעבירה אליה בהפניה קבועה', async ({ page, request }) => {
    const missing = '/בדיקת-404-' + Date.now();
    const r = await request.get(encodeURI(missing), { headers: { 'User-Agent': 'Mozilla/5.0 test', Referer: 'https://example.com/x' } });
    expect(r.status()).toBe(404);
    await loginAdmin(page);
    await page.goto('/admin?am=seo&ac=not_found'); // flushes the in-memory buffer
    const row = await db.notFoundLog.findUnique({ where: { path: missing } });
    expect(row?.hits).toBe(1); expect(row?.referer).toContain('example.com');
    await expect(page.locator('body')).toContainText(missing);
    const fd = new URLSearchParams({ to: '/articles' });
    const res = await page.request.post(`/admin/adminAjax/seo/nf_redirect/${row!.id}`, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, data: fd.toString() });
    expect((await res.json()).status).toBe('success');
    expect(await db.notFoundLog.findUnique({ where: { path: missing } })).toBeNull();
    const red = await request.get(encodeURI(missing), { maxRedirects: 0 });
    expect([301, 308]).toContain(red.status());
    expect(decodeURI(red.headers()['location'] || '')).toContain('/articles');
    await db.redirect.deleteMany({ where: { from: missing } });
  });

  test('ניסיונות פריצה (wp-login, .env) לא נרשמים', async ({ page, request }) => {
    await request.get('/wp-login.php'); await request.get('/.env');
    await loginAdmin(page); await page.goto('/admin?am=seo&ac=not_found');
    expect(await db.notFoundLog.count({ where: { path: { in: ['/wp-login.php', '/.env'] } } })).toBe(0);
  });
});

test('ניהול הזמנות: חיפוש לפי עיר הלקוח (גם "תל אביב" מוצא "תל-אביב")', async ({ page }) => {
  const tag = 'עירבדיקה' + Date.now();
  const a = await db.order.create({ data: { paymentStatus: 'pending', total: 5, email: 'city-a@test.local', firstName: 'א', city: `${tag}-צפון`, isTest: true } });
  const b = await db.order.create({ data: { paymentStatus: 'pending', total: 5, email: 'city-b@test.local', firstName: 'ב', city: 'עיר אחרת', isTest: true } });
  await loginAdmin(page);
  await page.goto(`/admin?am=orders&ac=manage&city=${encodeURIComponent(tag + ' צפון')}`);
  await expect(page.locator(`a[href$="am=orders&ac=view&id=${a.id}"]`).first()).toBeAttached();
  await expect(page.locator(`a[href$="am=orders&ac=view&id=${b.id}"]`)).toHaveCount(0);
  await expect(page.locator('input[name="city"]')).toHaveValue(tag + ' צפון');
  expect(await page.locator('#admCities option').count()).toBeGreaterThan(0);
  await db.order.deleteMany({ where: { id: { in: [a.id, b.id] } } });
});

test('חיפוש מסך בתפריט: "קופון" (אות סופית) מוצא את "ניהול קופונים", Enter פותח אותו', async ({ page }) => {
  await loginAdmin(page);
  await page.goto('/admin');
  await page.fill('[data-nav-filter]', 'קופון');
  await expect(page.locator('.adm-nav a', { hasText: 'ניהול קופונים' })).toBeVisible();
  await expect(page.locator('.adm-nav a', { hasText: 'ניהול הזמנות' })).toBeHidden();
  await page.locator('[data-nav-filter]').press('Enter');
  await expect(page).toHaveURL(/am=coupons&ac=manage/);
  // every button gets an icon by what it does
  await expect(page.locator('.adm-card .btn-success i.icon-plus').first()).toBeVisible();
});

test.describe('מבנה זהה לניהול הישן', () => {
  test('צפייה בהזמנה: כרטיסיות פרטים · מוצרים · הערות הזמנה · מידע · זיכויים · קבצים', async ({ page }) => {
    const o = await db.order.findFirst({ where: { items: { some: {} } }, orderBy: { id: 'desc' } });
    await loginAdmin(page); await page.goto(`/admin?am=orders&ac=view&id=${o!.id}`);
    const tabs = (await page.locator('.adm-tabs .nav-link').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim());
    expect(tabs).toEqual(['פרטים', 'מוצרים', 'הערות הזמנה', 'מידע', 'זיכויים', 'קבצים']);
    for (const t of ['פרטי הזמנה', 'פרטי תשלום', 'פרטי לקוח', 'פרטי משלוח', 'הערות לקוח']) await expect(page.locator('#ord-details .card-title', { hasText: t }).first()).toBeVisible();
    await page.locator('.adm-tabs [data-tab-key="items"]').click();
    await expect(page.locator('#ord-items thead')).toContainText('תמונה');
    await expect(page.locator('#ord-items')).toContainText('סכום ביניים');
    await page.goto(`/admin?am=orders&ac=view&id=${o!.id}#info`);
    await expect(page.locator('#ord-info')).toBeVisible();
    await expect(page.locator('#ord-info .card-title', { hasText: 'OS' })).toBeVisible();
  });

  test('כרטיס משתמש: כרטיסיות חשבון אישי · הזמנות · זיכויים · sms', async ({ page }) => {
    const u = await db.user.findFirst({ where: { type: 0 }, orderBy: { id: 'desc' } });
    await loginAdmin(page); await page.goto(`/admin?am=user&ac=edit_user&id=${u!.id}`);
    const tabs = (await page.locator('.adm-tabs .nav-link').allInnerTexts()).map((t) => t.replace(/\d+/g, '').trim());
    expect(tabs.slice(0, 3)).toEqual(['חשבון אישי', 'הזמנות', 'זיכויים']);
    expect(tabs).toContain('sms');
    await expect(page.locator('#usr-account label', { hasText: 'שם משתמש (כתובת מייל)' })).toBeVisible();
  });

  test('גלריה → הגדרות: רוחב, גובה ויחס תמונה מזערית נשמרים', async ({ page }) => {
    const a = await db.album.findFirst({ orderBy: { id: 'asc' } });
    await loginAdmin(page); await page.goto('/admin?am=albums&ac=manage');
    await page.locator(`a[href$="am=albums&ac=album_configs&id=${a!.id}"]`).click();
    await page.fill('input[name="thumbPrec"]', String(a!.thumbPrec + 1));
    await page.locator('.adm-savebar button').click();
    await expect.poll(async () => (await db.album.findUnique({ where: { id: a!.id } }))!.thumbPrec).toBe(a!.thumbPrec + 1);
    await db.album.update({ where: { id: a!.id }, data: { thumbPrec: a!.thumbPrec } });
  });

  test('סטטיסטיקת מוצרים: 90 ימים אחרונים, צפייה והוספה לסל נספרות', async ({ page, request }) => {
    const p = await db.product.findFirst({ where: { status: 1, digitalPrice: { gt: 0 }, variantsJson: '' }, orderBy: { id: 'desc' } });
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
    const before = await db.productStatDay.findUnique({ where: { productId_day: { productId: p!.id, day } } });
    await page.goto('/' + p!.urlPath.replace(/^\/+/, ''));
    await page.request.post('/api/cart', { data: { id: p!.id, mode: 'digital' } });
    await expect.poll(async () => { const r = await db.productStatDay.findUnique({ where: { productId_day: { productId: p!.id, day } } }); return [(r?.views || 0) - (before?.views || 0), (r?.carts || 0) - (before?.carts || 0)]; }).toEqual([1, 1]);
    await loginAdmin(page); await page.goto('/admin?am=userwatch&ac=products_statistics');
    await expect(page.locator('.adm-content')).toContainText('90 ימים אחרונים');
    await expect(page.locator('.adm-content')).toContainText(p!.name);
    void request;
  });
});

test('כתובות העריכה של המערכת הישנה נפתחות (manage_page, manage_coupon, manage_shipping …)', async ({ page }) => {
  await loginAdmin(page);
  const first = async (m: string) => ((await (db as any)[m].findFirst({ orderBy: { id: 'asc' } })) || { id: 0 }).id;
  const urls: [string, string, number][] = [['pages', 'manage_page', await first('page')], ['articles', 'manage_article', await first('article')], ['labels', 'manage_label', await first('label')],
    ['shipping', 'manage_shipping', await first('shippingMethod')], ['discounts', 'manage_discount', await first('discount')], ['blocks', 'manage_block', await first('block')],
    ['orders', 'edit_user_order_status', await first('orderStatus')], ['ProductSuppliers', 'manage_supplier', await first('supplier')], ['menus', 'manage_menu', await first('menu')]];
  for (const [am, ac, id] of urls) {
    if (!id) continue;
    await page.goto(`/admin?am=${am}&ac=${ac}&id=${id}`);
    await expect(page.locator('form[data-ajax]').first(), `${am}/${ac}`).toBeVisible();
    await expect(page.locator('body')).not.toContainText('המסך לא נמצא');
  }
  // and the lists link to them
  await page.goto('/admin?am=pages&ac=manage');
  await expect(page.locator('a[href*="ac=manage_page"]').first()).toBeVisible();
});

test('שדה תמונה: "בחירה" פותח את רשימת התמונות שהועלו, "הסרה" מנקה את השדה', async ({ page }) => {
  await loginAdmin(page); await page.goto('/admin?am=configs&ac=system');
  const box = page.locator('input[name="logo"]').locator('xpath=ancestor::div[contains(@class,"mb-3")][1]');
  await box.locator('[data-pick-image]').click();
  await expect(page.locator('.adm-picker-box')).toBeVisible();
  await page.locator('.adm-picker-box [data-close]').click();
  await expect(page.locator('.adm-picker-ov')).toHaveCount(0);
  const logo = page.locator('input[name="logo"]');
  if (await logo.inputValue()) { await logo.locator('xpath=ancestor::div[contains(@class,"mb-3")][1]').locator('[data-clear-field]').click(); await expect(logo).toHaveValue(''); }
});

test('מוצרים: סינון "חסר – היה באתר הישן" מציג רק מוצרים בלי קובץ', async ({ page }) => {
  await loginAdmin(page); await page.goto('/admin?am=products&ac=manage&digital=2');
  await expect(page.locator('select[name="digital"]')).toHaveValue('2');
  const ids = await page.locator('table tbody tr td:first-child').allInnerTexts();
  const nums = ids.map((x) => +x.replace(/\D/g, '')).filter(Boolean).slice(0, 20);
  if (nums.length) expect(await db.product.count({ where: { id: { in: nums }, NOT: { digitalFile: '' } } })).toBe(0);
});
