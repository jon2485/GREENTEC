import { test, expect } from '@playwright/test';
import { MENU } from '../../lib/admin/menu';
import { loginAdmin, db } from './helpers';

// Admin on a phone: no screen is wider than the phone, tables become cards (no sideways scrolling), all product tabs visible.
const ITEMS = MENU.flatMap((g) => g.items.map((i) => ({ am: i.am, ac: i.ac, title: i.title, id: 0 as number | undefined })));
test('ניהול בסלולר: אף מסך לא רחב מהטלפון @mobile', async ({ page }) => {
  test.setTimeout(600_000);
  await loginAdmin(page);
  const prod = await db.product.findFirst({ where: { isSet: false }, orderBy: { id: 'desc' } });
  const ord = await db.order.findFirst({ orderBy: { id: 'desc' } });
  const usr = await db.user.findFirst({ where: { type: 50 } });
  const extra = [
    { am: 'products', ac: 'edit', title: 'עריכת מוצר', id: prod?.id },
    { am: 'orders', ac: 'view', title: 'צפייה בהזמנה', id: ord?.id },
    { am: 'user', ac: 'edit_user', title: 'כרטיס משתמש', id: usr?.id },
  ];
  const bad: string[] = [];
  for (const it of [...ITEMS, ...extra]) {
    await page.goto(`/admin?am=${it.am}&ac=${it.ac}${it.id ? '&id=' + it.id : ''}`);
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      let over = 0;
      document.querySelectorAll('body *').forEach((el) => {
        if (el.closest('.adm-side,.modal')) return;
        const b = el.getBoundingClientRect();
        if (b.width && (b.left < -2 || b.right > vw + 2)) over++;
      });
      const wide = [...document.querySelectorAll('.table-responsive > .adm-table')].filter((t) => t.getBoundingClientRect().width > t.parentElement!.clientWidth + 2 || [...t.querySelectorAll('tbody td')].some((c) => c.scrollWidth > c.clientWidth + 2)).length;
      return { doc: document.documentElement.scrollWidth - vw, over, wide };
    });
    if (r.doc > 2 || r.over || r.wide) bad.push(`${it.title}: ${JSON.stringify(r)}`);
  }
  expect(bad).toEqual([]);
  await page.goto(`/admin?am=products&ac=edit&id=${prod!.id}`);
  for (const t of await page.locator('.adm-tabs .nav-link').all()) await expect(t).toBeInViewport();
});
