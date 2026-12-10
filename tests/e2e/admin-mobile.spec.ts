import { test, expect } from '@playwright/test';
import { MENU } from '../../lib/admin/menu';
import { loginAdmin, db } from './helpers';

// Admin at every size (phone 390, tablet 820, desktop 1440): no screen is wider than the window, list tables become cards on
// phones/tablets (no sideways scrolling), all product tabs visible, the off-canvas menu and bottom bar work.
const ITEMS = MENU.flatMap((g) => g.items.map((i) => ({ am: i.am, ac: i.ac, title: i.title, id: 0 as number | undefined })));
test('ניהול בכל גודל מסך: אף מסך לא רחב מהחלון @mobile', async ({ page }) => {
  test.setTimeout(900_000);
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
  for (const w of [390, 820, 1440]) {
  await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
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
    if (r.doc > 2 || r.over || (w < 992 && r.wide)) bad.push(`${w}px ${it.title}: ${JSON.stringify(r)}`);
  }
  }
  expect(bad).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/admin?am=products&ac=edit&id=${prod!.id}`);
  for (const t of await page.locator('.adm-tabs .nav-link').all()) await expect(t).toBeInViewport();
  // phone: bottom bar visible, ☰ opens the drawer, the backdrop closes it
  await page.goto('/admin?am=orders&ac=manage');
  await expect(page.locator('.adm-bottom')).toBeVisible();
  await expect(page.locator('#admSide')).not.toBeInViewport();
  await page.locator('.adm-top [data-side-toggle]').click();
  await expect(page.locator('#admSide')).toBeInViewport();
  await expect(page.locator('#admSide a[href$="am=orders&ac=manage"]')).toBeVisible();
  await page.locator('.adm-backdrop').click({ position: { x: 20, y: 400 } });
  await expect(page.locator('#admSide')).not.toBeInViewport();
  // filters fold behind one button on a phone
  await expect(page.locator('.adm-filters')).toBeHidden();
  await page.locator('[data-filter-toggle]').click();
  await expect(page.locator('.adm-filters')).toBeVisible();
  // desktop: menu always visible, no bottom bar; ☰ shrinks the menu to icons
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/admin');
  await expect(page.locator('#admSide')).toBeInViewport();
  await expect(page.locator('.adm-bottom')).toBeHidden();
  await page.locator('.adm-top [data-side-toggle]').click();
  await expect(page.locator('#admShell')).toHaveClass(/small/);
  await page.locator('.adm-top [data-side-toggle]').click();
});
