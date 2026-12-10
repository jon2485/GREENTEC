import { test, expect } from '@playwright/test';
import { MENU } from '../../lib/admin/menu';
import { loginAdmin, db } from './helpers';

// Every admin screen, in action: no browser errors, every tab opens its pane, every internal link / button that leads to
// another admin screen answers 200 without an error page, and every save form posts to a known adminAjax action.
// Destructive links (delete / logout / trash) are not followed.
const ITEMS = MENU.flatMap((g) => g.items);
const DESTRUCTIVE = /delete|remove|trash|logout|empty|restore_all|cancel|refund|login_as|shutdown/i;

test('כל המסכים: כרטיסיות נפתחות, קישורים וכפתורי מעבר עובדים, בלי שגיאות דפדפן', async ({ page }) => {
  test.setTimeout(1_200_000);
  await loginAdmin(page);
  const prod = await db.product.findFirst({ where: { isSet: false, status: 1 }, orderBy: { id: 'desc' } });
  const ord = await db.order.findFirst({ orderBy: { id: 'desc' } });
  const usr = await db.user.findFirst({ where: { type: 50 } });
  const screens = [...ITEMS.map((i) => ({ title: i.title, url: `/admin?am=${i.am}&ac=${i.ac}` })),
    { title: 'עריכת מוצר', url: `/admin?am=products&ac=edit&id=${prod!.id}` }, { title: 'הזמנה', url: `/admin?am=orders&ac=view&id=${ord!.id}` },
    { title: 'כרטיס משתמש', url: `/admin?am=user&ac=edit_user&id=${usr!.id}` }];
  const problems: string[] = [];
  const checked = new Set<string>();
  let jsErr: string[] = [];
  page.on('pageerror', (e) => jsErr.push(e.message.slice(0, 120)));
  for (const s of screens) {
    jsErr = [];
    const r = await page.goto(s.url);
    if (r?.status() !== 200) { problems.push(`${s.title}: HTTP ${r?.status()}`); continue; }
    // tabs
    const tabs = page.locator('.adm-tabs .nav-link');
    for (let i = 0; i < await tabs.count(); i++) {
      const t = tabs.nth(i); const target = await t.getAttribute('data-bs-target');
      await t.click();
      if (target && !(await page.locator(target).isVisible())) problems.push(`${s.title}: הכרטיסייה "${(await t.innerText()).trim()}" לא נפתחת`);
    }
    // save forms post to an adminAjax action
    const actions = await page.locator('form[data-ajax]').evaluateAll((fs) => fs.map((f) => f.getAttribute('action') || ''));
    for (const a of actions) if (!/^\/admin\/adminAjax\/[^/]+\/[^/]+/.test(a)) problems.push(`${s.title}: טופס בלי פעולת שמירה (${a || 'ריק'})`);
    // internal links and link-buttons
    const links = await page.locator('.adm-main a[href^="/admin"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    for (const h of [...new Set(links)].filter((h) => !h.startsWith('/admin/adminAjax') && !/^\/admin\/?(#.*)?$/.test(h) && !/[?&]p(age)?=\d/.test(h) && !/[?&]sort=/.test(h)).filter((h) => !DESTRUCTIVE.test(h)).slice(0, 25)) {
      const key = h.replace(/id=\d+/, 'id=N').replace(/#.*/, ''); if (checked.has(key)) continue; checked.add(key);
      const res = await page.request.get(h);
      const body = await res.text();
      if (res.status() >= 400 || /המסך לא נמצא|Application error|<h\d[^>]*>\s*שגיאה\s*</.test(body)) problems.push(`${s.title}: ${h} → ${res.status()}${/המסך לא נמצא/.test(body) ? ' (המסך לא נמצא)' : ''}`);
    }
    if (jsErr.length) problems.push(`${s.title}: שגיאת דפדפן – ${[...new Set(jsErr)].join(' | ')}`);
  }
  expect(problems, problems.join('\n')).toEqual([]);
});
