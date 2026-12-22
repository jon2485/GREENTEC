// Admin screen dispatch by am/ac (shared by app/admin/page.tsx and the temporary parity check).
import { esc, A, card } from '@/lib/admin/ui';
import { findResource, listScreen, editScreen } from '@/lib/admin/resources';
import * as P from '@/lib/admin/products';
import * as O from '@/lib/admin/orders';
import * as C from '@/lib/admin/content';
import { legacyImportScreen } from '@/lib/admin/legacyImport';
import { notFoundScreen } from '@/lib/admin/notFound';

// "קודים" (legacy coupon screen): create many one-time codes at once
const couponBulkForm = () => card('יצירת קודים בכמות', `<form data-ajax action="/admin/adminAjax/coupons/bulk"><div class="row g-2 align-items-end">
<div class="col-6 col-md-2"><label class="form-label">כמות</label><input class="form-control" type="number" name="quantity" min="1" max="2000" required></div>
<div class="col-6 col-md-2"><label class="form-label">אורך</label><input class="form-control" type="number" name="length" min="4" max="20" value="8" required></div>
<div class="col-6 col-md-2"><label class="form-label">תחילית</label><input class="form-control" name="pre" dir="ltr"></div>
<div class="col-6 col-md-2"><label class="form-label">סוג</label><select class="form-select" name="kind"><option value="percent">אחוזים מהסל</option><option value="amount">סכום קבוע (₪)</option><option value="free_shipping">משלוח חינם</option></select></div>
<div class="col-6 col-md-2"><label class="form-label">ערך</label><input class="form-control" type="number" step="0.01" name="amount"></div>
<div class="col-6 col-md-2"><label class="form-label">תפוגה</label><input class="form-control" type="date" name="expiry"></div>
</div><p class="form-text">כל קוד חד־פעמי (שימוש אחד). הקודים נוצרים פעילים ומופיעים ברשימה למעלה.</p><button class="btn btn-primary">יצירת קודים</button></form>`);

// the legacy edit addresses are the real ones (same URLs as UPME); the earlier "edit" names still open the same screens
const EDIT_ALIAS: Record<string, string> = {
  'labels/edit': 'labels/manage_label', 'coupons/edit': 'coupons/manage_coupon', 'discounts/edit': 'discounts/manage_discount', 'pages/edit': 'pages/manage_page',
  'articles/edit': 'articles/manage_article', 'blocks/edit': 'blocks/manage_block', 'orders/edit_status': 'orders/edit_user_order_status',
  'shipping/edit': 'shipping/manage_shipping', 'ProductSuppliers/edit_supplier': 'ProductSuppliers/manage_supplier', 'menus/manage_menu': 'menus/items',
};
export async function screen(am: string, ac: string, id: number, sp: Record<string, string>, user: any): Promise<string> {
  const al = EDIT_ALIAS[`${am}/${ac}`]; if (al) [am, ac] = al.split('/');
  const k = `${am}/${ac}`;
  switch (k) {
    case 'seo/not_found': return notFoundScreen(sp);
    case 'dashboard/find': return C.findAll(sp.q || '');
    case 'products/manage': return P.productsManage(sp);
    case 'products/edit': return P.productEdit(id);
    case 'products/manage_cat': return P.categoriesManage();
    case 'products/edit_cat': return P.categoryEdit(sp.id === 'new' ? null : id);
    case 'products/cat_items': return P.categoryItems(id);
    case 'products/inventory': return P.inventory(sp);
    case 'ProductVariations/inventory_v': return P.inventoryV(sp);
    case 'products/recycle_bin': return P.recycleBin();
    case 'products/bulk_price': return P.bulkPrice(sp);
    case 'products/importTools': return P.importTools();
    case 'ProductProperties/manage_prod_props_lists': return P.propLists();
    case 'ProductsSets/manage_sets': return P.setsManage(sp);
    case 'ProductsSets/manage_rels': return P.setRels(id);
    case 'ProductSuppliers/items': return P.supplierItems(id);
    case 'orders/manage': return O.ordersManage(sp);
    case 'orders/reorder_status': return O.statusReorder();
    case 'orders/deleted_list': return O.ordersManage(sp, true);
    case 'orders/view': return O.orderView(id, user);
    case 'orders/customer_view': return O.orderCustomerView(id, user);
    case 'ProductsDigitalDownloads/packs': return (await import('@/lib/admin/packs')).packsScreen();
    case 'orders/abandoned_carts': return O.abandonedCarts();
    case 'orders/statistics': return O.reportOrderStats(sp);
    case 'user/manage': return O.usersManage(sp);
    case 'user/edit_user': return O.userEdit(id, sp);
    case 'admin/createUser': return O.createUser();
    case 'admin/profile': return O.profile(user);
    case 'user/orders_reports': return O.reportUserOrders(sp);
    case 'search/reports': return O.reportSearches();
    case 'wishlist/w_statistics': return O.reportWishlist();
    case 'ProductsDigitalDownloads/pdd_statistics': return O.reportDigital(sp) as Promise<string>;
    case 'userwatch/products_statistics': return O.reportProducts();
    case 'campaigns/statistics': return O.reportCampaigns(sp);
    case 'reports/google_searches': return C.googleSearches();
    case 'menus/manage': return C.menusManage();
    case 'menus/items': return C.menuItems(id);
    case 'albums/manage': return C.albumsManage();
    case 'albums/images': return C.albumImages(id);
    case 'albums/album_configs': return C.albumConfigs(id);
    case 'design/homepage': return C.designHome();
    case 'shipping/countries_list': return C.countries();
    case 'configs/manage_images': return C.manageImages();
    case 'configs/shutdown_site': return C.shutdownScreen();
    case 'configs/legacy_import': return legacyImportScreen();
    case 'googleAnalytics/events': return C.gaEventsScreen();
    case 'dashboard/index': return C.dashboard(user, sp);
    case 'albums/create': return C.albumCreate();
    case 'ProductProperties/manage_prod_props': return P.propLists();
  }
  if (C.SETTINGS[k]) return C.settingsScreen(k);
  // legacy "הוספת עמוד / מאמר / תווית" menu items open the empty edit form
  const rc = ac === 'create' ? findResource(am, 'manage') : null;
  if (rc) return editScreen(rc, 0);
  const r = findResource(am, ac);
  if (r) {
    if (ac === r.ac) return (await listScreen(r, sp)) + (r.model === 'coupon' ? couponBulkForm() : '');
    let html = await editScreen(r, id);
    if (r.model === 'supplier' && id) html += `<div class="mb-4"><a class="btn btn-light-primary" href="${A('ProductSuppliers', 'items', { id })}">מוצרי היצרן · סידור ונעיצה</a></div>`;
    return html;
  }
  return card('המסך לא נמצא', `<p>אין מסך עבור <code>am=${esc(am)}&amp;ac=${esc(ac)}</code>.</p>`);
}

