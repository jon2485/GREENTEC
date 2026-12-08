// /admin?am={module}&ac={action}&id={id} – same URL scheme as the UPME admin.
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { MENU, findMenu } from '@/lib/admin/menu';
import { esc, A, card } from '@/lib/admin/ui';
import * as P from '@/lib/admin/products';
import * as C from '@/lib/admin/content';
import { screen } from '@/lib/admin/screen';

export const dynamic = 'force-dynamic';

// "נצפו לאחרונה" on the dashboard, as in the legacy admin: products, categories and orders the admin opened
async function recent(userId: number, am: string, ac: string, id: number) {
  if (!id) return;
  let label = '';
  if (am === 'products' && ac === 'edit') label = 'מוצר: ' + ((await db.product.findUnique({ where: { id }, select: { name: true } }))?.name || id);
  else if (am === 'products' && ac === 'edit_cat') label = 'קטגוריה: ' + ((await db.category.findUnique({ where: { id }, select: { name: true } }))?.name || id);
  else if (am === 'orders' && ac === 'view') label = 'הזמנה: ' + ((await db.order.findUnique({ where: { id }, select: { orderNumber: true } }))?.orderNumber || id);
  else return;
  await C.trackRecent(userId, label, `/admin?am=${am}&ac=${ac}&id=${id}`);
}

function sidebar(am: string, ac: string) {
  return MENU.map((g) => {
    if (g.href) return `<div class="adm-nav-group"><a href="${g.href}" class="adm-nav-head adm-nav-link${am === 'dashboard' ? ' active' : ''}"><span>${g.icon}</span> ${g.group}</a></div>`;
    const open = g.items.some((i) => i.am === am && i.ac === ac) || (g.group === 'מוצרים' && ['products', 'ProductsSets', 'ProductSuppliers', 'ProductProperties', 'ProductVariations'].includes(am)) || (g.group === 'הזמנות' && am === 'orders' && !['user_order_fields', 'statistics'].includes(ac));
    return `<div class="adm-nav-group${open ? ' open' : ''}"><button type="button" class="adm-nav-head" data-nav-toggle><span>${g.icon}</span> ${g.group}</button><ul>${g.items.map((i) => `<li><a href="${A(i.am, i.ac)}" class="${i.am === am && i.ac === ac ? 'active' : ''}">${esc(i.title)}</a></li>`).join('')}</ul></div>`;
  }).join('');
}

const loginHtml = `<div class="adm-login"><form data-ajax action="/admin/adminAjax/admin/login" class="card p-4 shadow-sm"><img src="/t/assets/images/logo-v.png" alt="גרינטק" class="mx-auto mb-3" style="height:64px"><h1 class="h5 text-center mb-3">כניסה לממשק הניהול</h1><div class="mb-3"><label class="form-label">מייל</label><input class="form-control" type="email" name="email" required autocomplete="username"></div><div class="mb-3"><label class="form-label">סיסמה</label><input class="form-control" type="password" name="password" required autocomplete="current-password"></div><button class="btn btn-primary w-100">כניסה</button></form></div>`;

export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireAdmin();
  if (!user) return <div dangerouslySetInnerHTML={{ __html: loginHtml }} />;
  P.runDueTasks().catch(() => {});
  const am = sp.am || 'dashboard', ac = sp.ac || 'index', id = Number(sp.id || 0);
  let body: string;
  try { body = await screen(am, ac, id, sp, user); } catch (e: any) { console.error('[admin]', am, ac, e); body = card('שגיאה', `<pre class="small" dir="ltr">${esc(e?.message || e)}</pre>`); }
  await recent(user.id, am, ac, id).catch(() => {});
  const title = findMenu(am, ac)?.title || findMenu(am, 'manage')?.title || (am === 'admin' && ac === 'profile' ? 'הפרופיל שלי' : '');
  const html = `<div class="adm-shell"><aside class="adm-side" id="admSide"><a href="/admin" class="adm-brand"><img src="/t/assets/images/logo-v.png" alt=""> <span>GREENTEC</span></a><nav>${sidebar(am, ac)}</nav></aside>
  <div class="adm-main"><header class="adm-top"><button type="button" class="btn btn-sm btn-light d-lg-none" data-side-toggle>☰</button><div class="adm-crumb">${title ? esc(title) : 'מערכת ניהול'}</div><nav class="adm-quick d-none d-xl-flex gap-1"><a href="${A('products', 'manage')}">ניהול מוצרים</a><a href="${A('user', 'manage')}">ניהול משתמשים</a><a href="${A('orders', 'manage')}">ניהול הזמנות</a></nav><div class="ms-auto dropdown adm-usermenu"><button type="button" class="btn btn-sm btn-light" data-usermenu aria-expanded="false">${esc(user.name || user.email)} ▾</button><div class="adm-usermenu-list" hidden><a href="${A('admin', 'profile')}">הפרופיל שלי</a><a href="/" target="_blank">צפייה באתר</a><a href="/admin/adminAjax/admin/logout">התנתקות</a></div></div></header>
  <main class="adm-content">${body}</main></div></div><div class="adm-toast" id="admToast"></div>`;
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
