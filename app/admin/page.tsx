// /admin?am={module}&ac={action}&id={id} – same URL scheme as the UPME admin.
import { requireAdmin } from '@/lib/auth';
import { db } from '@/lib/db';
import { MENU, findMenu } from '@/lib/admin/menu';
import { esc, A, card } from '@/lib/admin/ui';
import * as P from '@/lib/admin/products';
import * as C from '@/lib/admin/content';
import { screen } from '@/lib/admin/screen';
import { phoneAlert } from '@/lib/admin/phoneOrders';
import { readFileSync } from 'fs';
import { join } from 'path';

// the storefront's light-on-dark logo (lime icon + white wordmark) for the dark brand block
const LOGO = readFileSync(join(process.cwd(), 'components', 'logo-h.svg'), 'utf8').replace('class="gt-logo-svg"', 'class="adm-logo-svg"');
// the icon alone (same SVG, viewBox on the icon) for the compact sidebar
const MINI = LOGO.replace('class="adm-logo-svg"', 'class="adm-brand-mini" aria-hidden="true"').replace('viewBox="0 0 180 54"', 'viewBox="112 0 68 54"').replace(' role="img"', '');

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

function sidebar(am: string, ac: string, phones: number) {
  return MENU.map((g) => {
    const ic = `<i class="icon-${g.icon}" aria-hidden="true"></i>`;
    if (g.href) return `<div class="adm-nav-group"><a href="${g.href}" class="adm-nav-head${am === 'dashboard' ? ' active' : ''}">${ic}<span>${g.group}</span></a></div>`;
    const cur = g.items.some((i) => i.am === am && i.ac === ac) || (g.group === 'מוצרים' && ['products', 'ProductsSets', 'ProductSuppliers', 'ProductProperties', 'ProductVariations'].includes(am)) || (g.group === 'הזמנות' && am === 'orders' && !['user_order_fields', 'statistics'].includes(ac));
    return `<div class="adm-nav-group${cur ? ' open current' : ''}"><button type="button" class="adm-nav-head" data-nav-toggle aria-expanded="${cur}">${ic}<span>${g.group}</span>${g.group === 'הזמנות' ? `<em class="adm-phone-n" data-phone-n${phones ? '' : ' hidden'}>${phones}</em>` : ''}<i class="adm-arrow icon-arrow-left" aria-hidden="true"></i></button><ul><li class="adm-fly-title" aria-hidden="true">${g.group}</li>${g.items.map((i) => `<li><a href="${A(i.am, i.ac)}"${i.am === am && i.ac === ac ? ' class="active" aria-current="page"' : ''}>${esc(i.title)}</a></li>`).join('')}</ul></div>`;
  }).join('');
}
const groupOf = (am: string, ac: string) => MENU.find((g) => g.items.some((i) => i.am === am && i.ac === ac)) || MENU.find((g) => g.items.some((i) => i.am === am && i.ac === 'manage')) || MENU.find((g) => g.items.some((i) => i.am === am));
// screens that open from a list (not in the menu): their own title, under the list in the breadcrumb
const SUB: Record<string, string> = {
  'products/edit': 'עריכת מוצר', 'products/edit_cat': 'עריכת קטגוריה', 'products/cat_items': 'מוצרים בקטגוריה', 'orders/view': 'פרטי הזמנה', 'orders/customer_view': 'צפייה כלקוח',
  'user/edit_user': 'כרטיס משתמש', 'ProductsSets/edit': 'עריכת סט', 'ProductSuppliers/edit': 'עריכת ספק', 'articles/edit': 'עריכת מאמר', 'pages/edit': 'עריכת עמוד',
  'coupons/edit': 'עריכת קופון', 'shipping/edit': 'עריכת משלוח', 'labels/edit': 'עריכת תווית', 'blocks/edit': 'עריכת קוביית תוכן', 'albums/edit': 'עריכת גלריה',
  'campaigns/edit': 'עריכת קמפיין', 'pages/manage_page': 'עריכת עמוד', 'articles/manage_article': 'עריכת מאמר', 'labels/manage_label': 'עריכת תווית', 'coupons/manage_coupon': 'עריכת קופון',
  'shipping/manage_shipping': 'עריכת משלוח', 'discounts/manage_discount': 'עריכת הנחה', 'blocks/manage_block': 'עריכת קוביית תוכן', 'orders/edit_user_order_status': 'עריכת סטטוס',
  'ProductSuppliers/manage_supplier': 'עריכת יצרן', 'albums/album_configs': 'הגדרות גלריה', 'menus/items': 'פריטי תפריט', 'discounts/edit': 'עריכת הנחה', 'faq/edit': 'עריכת שאלה', 'menus/edit': 'עריכת תפריט', 'PermanentRedirect/edit': 'עריכת הפניה',
};

const loginHtml = `<div class="adm-login"><form data-ajax action="/admin/adminAjax/admin/login" class="adm-login-box"><div class="adm-login-brand">${LOGO}</div><h1 class="h5 text-center mb-1">כניסה לממשק הניהול</h1><p class="text-center text-muted small mb-4">גרינטק · מערכת ניהול</p><div class="mb-3"><label class="form-label">מייל</label><input class="form-control" type="email" name="email" required autocomplete="username"></div><div class="mb-3"><label class="form-label">סיסמה</label><input class="form-control" type="password" name="password" required autocomplete="current-password"></div><button class="btn btn-primary w-100">כניסה</button></form></div>`;

export default async function Admin({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  const user = await requireAdmin();
  if (!user) return <div dangerouslySetInnerHTML={{ __html: loginHtml }} />;
  P.runDueTasks().catch(() => {});
  const am = sp.am || 'dashboard', ac = sp.ac || 'index', id = Number(sp.id || 0);
  let body: string;
  try { body = await screen(am, ac, id, sp, user); } catch (e: any) { console.error('[admin]', am, ac, e); body = card('שגיאה', `<pre class="small" dir="ltr">${esc(e?.message || e)}</pre>`); }
  await recent(user.id, am, ac, id).catch(() => {});
  const phone = await phoneAlert().catch((e) => { console.error('[admin] phone orders', e); return { count: 0, last: 0, html: '' }; });
  const exact = findMenu(am, ac), parent = exact ? null : (findMenu(am, 'manage') || findMenu(am, 'list'));
  const title = exact?.title || SUB[`${am}/${ac}`] || parent?.title || (am === 'admin' && ac === 'profile' ? 'הפרופיל שלי' : am === 'dashboard' ? (ac === 'find' ? 'חיפוש' : 'לוח בקרה') : '');
  const g = am === 'dashboard' ? null : groupOf(am, ac);
  const name = user.name || user.email;
  const initial = esc((name.trim()[0] || 'G').toUpperCase());
  const crumbs = `<ol class="adm-crumbs"><li><a href="/admin">ראשי</a></li>${g ? `<li>${esc(g.group)}</li>` : ''}${parent && parent.title !== title ? `<li><a href="${A(parent.am, parent.ac)}">${esc(parent.title)}</a></li>` : ''}${title && am !== 'dashboard' ? `<li>${esc(title)}</li>` : ''}</ol>`;
  const bottom = ([['orders', 'manage', 'basket-loaded', 'הזמנות'], ['products', 'manage', 'bag', 'מוצרים'], ['user', 'manage', 'people', 'לקוחות']] as const)
    .map(([m, c, i, l]) => `<a href="${A(m, c)}"${am === m && ac === c ? ' class="active"' : ''}><i class="icon-${i}"></i><span>${l}</span>${m === 'orders' ? `<em class="adm-phone-n" data-phone-n${phone.count ? '' : ' hidden'}>${phone.count}</em>` : ''}</a>`).join('') +
    `<a href="${A('products', 'manage')}#add" class="adm-bottom-add"><i class="icon-plus"></i><span>הוספת מוצר</span></a><button type="button" data-side-toggle><i class="icon-menu"></i><span>עוד</span></button>`;
  const html = `<div class="adm-shell" id="admShell">
  <aside class="adm-side" id="admSide" aria-label="תפריט ניהול">
    <div class="adm-brand"><a href="/admin" aria-label="גרינטק – ניהול">${LOGO}${MINI}</a><button type="button" class="adm-side-close" data-side-close aria-label="סגירת התפריט"><i class="icon-close"></i></button></div>
    <div class="adm-profile"><span class="adm-avatar">${initial}</span><b>${esc(name)}</b><small>${user.type === 99 ? 'מנהל ראשי' : 'מנהל'}</small></div>
    <div class="adm-navsearch"><i class="icon-magnifier" aria-hidden="true"></i><input type="search" placeholder="איפה זה? חיפוש מסך…" aria-label="חיפוש מסך בתפריט" data-nav-filter></div>
    <nav class="adm-nav">${sidebar(am, ac, phone.count)}<p class="adm-nav-none" hidden>לא נמצא מסך בשם הזה</p></nav>
  </aside>
  <div class="adm-backdrop" data-side-close></div>
  <div class="adm-main">
    <header class="adm-top">
      <button type="button" class="adm-icon-btn" data-side-toggle aria-label="תפריט"><i class="icon-menu"></i></button>
      <a href="/admin" class="adm-top-logo" aria-label="גרינטק – ניהול">${LOGO}</a>
      <nav class="adm-quick"><a href="${A('orders', 'manage')}"><i class="icon-basket-loaded"></i> הזמנות</a><a href="${A('products', 'manage')}"><i class="icon-bag"></i> מוצרים</a><a href="${A('user', 'manage')}"><i class="icon-people"></i> משתמשים</a></nav>
      <form class="adm-search" action="/admin" role="search"><input type="hidden" name="am" value="dashboard"><input type="hidden" name="ac" value="find"><i class="icon-magnifier"></i><input type="search" name="q" value="${am === 'dashboard' && ac === 'find' ? esc(sp.q || '') : ''}" placeholder="חיפוש הזמנה, מוצר או לקוח" aria-label="חיפוש"></form>
      <button type="button" class="adm-icon-btn adm-search-btn" data-search-toggle aria-label="חיפוש"><i class="icon-magnifier"></i></button>
      <a href="/" target="_blank" class="adm-icon-btn adm-site-link" title="צפייה באתר" aria-label="צפייה באתר"><i class="icon-screen-desktop"></i></a>
      <div class="adm-usermenu"><button type="button" data-usermenu aria-expanded="false"><span class="adm-avatar sm">${initial}</span><span class="adm-username">${esc(name)}</span><i class="icon-arrow-down"></i></button><div class="adm-usermenu-list" hidden><a href="${A('admin', 'profile')}"><i class="icon-user"></i> הפרופיל שלי</a><a href="/" target="_blank"><i class="icon-screen-desktop"></i> צפייה באתר</a><a href="/admin/adminAjax/admin/logout"><i class="icon-logout"></i> התנתקות</a></div></div>
    </header>
    <div class="adm-pagehead"><h1><i class="icon-${g?.icon || (am === 'dashboard' ? 'home' : 'doc')}" aria-hidden="true"></i><span>${title ? esc(title) : 'מערכת ניהול'}</span></h1>${crumbs}</div>
    <div id="admPhone"${am === 'dashboard' || (am === 'orders' && ac === 'manage') ? '' : ' class="mini"'} data-count="${phone.count}" data-last="${phone.last}">${phone.html}</div>
    <main class="adm-content">${body}</main>
  </div>
  <nav class="adm-bottom" aria-label="קיצורי דרך">${bottom}</nav>
</div><div class="adm-toast" id="admToast" role="status" aria-live="polite"></div>`;
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
