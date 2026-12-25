import { publicOrigin } from '@/lib/origin';
// /admin/adminAjax/{Module}/{action}/{id} – every admin save goes through here (JSON: {status, message, redirect?, reload?}).
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin, verifyPassword, setSession, clearSession, hashPassword, ADMIN_TYPES } from '@/lib/auth';
import { RESOURCES, resourceByModel, saveResource, deleteResource } from '@/lib/admin/resources';
import * as P from '@/lib/admin/products';
import * as O from '@/lib/admin/orders';
import * as C from '@/lib/admin/content';
import { statusLine } from '@/lib/admin/legacyImport';
import { importUsers, importOrders, importCarts, importSupplierPaid } from '@/lib/legacyPersonal';
import { startImageMigration, imageStatus } from '@/lib/imageMigration';
import { importLegacyAdmin, loadLegacyAdmin, SECTION_LABELS } from '@/scripts/import-legacy-admin.mjs';
import { MIGRATE_ORIGINS } from '@/lib/migrate';
import { storageReady, signedUpload, signedDownload, multipartStart, multipartPartUrls, multipartComplete, multipartAbort, setBucketCors, safeKeyPart } from '@/lib/storage';

export const dynamic = 'force-dynamic';
type R = { status: 'success' | 'error'; message?: string; redirect?: string; reload?: boolean; [k: string]: any };
const ok = (message = 'נשמר', extra: any = {}): R => ({ status: 'success', message, ...extra });
const err = (message: string): R => ({ status: 'error', message });

async function handle(mod: string, action: string, id: number, f: FormData, url: URL, user: any): Promise<R> {
  const k = `${mod}/${action}`;
  switch (k) {
    // products
    case 'products/create_quickly': case 'ProductsSets/create': {
      const name = String(f.get('name') || '').trim(); if (!name) return err('שם חובה');
      const cat = Number(f.get('categoryId')) || null;
      const c = cat ? await db.category.findUnique({ where: { id: cat } }) : null;
      let path = `/${c?.url ? c.url.replace(/^\/+/, '') + '/' : ''}${name.replace(/[\s/]+/g, '-').replace(/[?#%"<>]/g, '')}`;
      if (await db.product.findUnique({ where: { urlPath: path } })) path += '-' + Date.now().toString(36);
      const p = await db.product.create({ data: { name, urlPath: path, status: 0, isSet: mod === 'ProductsSets', categories: cat ? { create: { categoryId: cat, primary: true } } : undefined } });
      return ok('נוצר', { redirect: mod === 'ProductsSets' ? `/admin?am=ProductsSets&ac=manage_rels&id=${p.id}` : `/admin?am=products&ac=edit&id=${p.id}` });
    }
    case 'products/save': return P.productSave(id, f) as Promise<R>;
    case 'products/inline': {
      const field = String(f.get('field')); const v = String(f.get('value'));
      const data: any = field === 'sort' ? { sort: Math.trunc(+v || 0) } : field === 'quantity' ? { quantity: v === '' ? null : Math.trunc(+v) } : field === 'showHome' ? { showHome: v === '1' } : field === 'price' ? { price: v === '' ? null : +v } : null;
      if (!data) return err('שדה לא מוכר'); await db.product.update({ where: { id }, data }); return ok('עודכן');
    }
    case 'products/add_stock': return (await import('@/lib/admin/stock')).addStock(f) as Promise<R>;
    case 'ProductVariations/combo_qty': return P.comboQty(id, String(url.searchParams.get('k') || ''), String(f.get('value') ?? '')) as Promise<R>;
    case 'products/trash': await db.product.update({ where: { id }, data: { status: -1 } }); return ok('הועבר לסל המחזור', { redirect: '/admin?am=products&ac=recycle_bin' });
    case 'products/restore': await db.product.update({ where: { id }, data: { status: 0 } }); return ok('שוחזר (לא מפורסם)', { reload: true });
    case 'products/save_cat': return P.categorySave(url.pathname.endsWith('/new') ? null : id, f) as Promise<R>;
    case 'products/delete_cat': {
      if (await db.category.count({ where: { parentId: id } })) return err('לקטגוריה יש קטגוריות משנה. יש להעביר או למחוק אותן קודם.');
      await db.category.delete({ where: { id } }); return ok('הוסר', { reload: true });
    }
    case 'products/save_cat_items': return P.categoryItemsSave(id, f) as Promise<R>;
    case 'products/bulk_price_save': return P.bulkPriceSave(f) as Promise<R>;
    case 'products/import_csv': return P.importCsv(f) as Promise<R>;
    case 'products/lookup': {
      const q = String(url.searchParams.get('q') || '').trim(); if (!q) return ok('', { items: [] });
      const items = await db.product.findMany({ where: { status: { gte: 0 }, OR: [...(/^\d+$/.test(q) ? [{ id: +q }] : []), { name: { contains: q, mode: 'insensitive' as const } }, { sku: q }] }, select: { id: true, name: true, mainImage: true }, take: 15, orderBy: { id: 'desc' } });
      return ok('', { items });
    }
    case 'ProductSuppliers/save_items': return P.supplierItemsSave(id, f) as Promise<R>;
    case 'ProductsSets/save_rels': return P.setRelsSave(id, f) as Promise<R>;
    case 'ProductProperties/save_list': return P.propListSave(id, f) as Promise<R>;
    case 'ProductProperties/delete_list': await db.propertyList.delete({ where: { id } }); return ok('הוסר', { reload: true });
    // uploads (browser → bucket)
    case 'storage/presign': {
      if (!storageReady()) return err('אחסון הקבצים (Bucket) לא הוגדר במשתני הסביבה');
      const name = safeKeyPart(String(f.get('name') || 'file')); const folder = String(f.get('folder') || 'media/misc').replace(/[^\w/\-]/g, '').replace(/^\/+|\.\./g, '');
      const pid = Number(f.get('product')) || 0; const kind = String(f.get('kind') || 'media');
      const key = kind === 'digital' ? `products/${pid}/${name}` : kind === 'sample' ? `products/${pid}/sample/${name}` : `${folder.startsWith('media/') ? folder : 'media/' + folder}/${Date.now().toString(36)}-${name}`;
      const type = String(f.get('type') || 'application/octet-stream'); const size = Number(f.get('size') || 0);
      if (size > 64 * 1024 * 1024) {
        const partSize = Math.max(16 * 1024 * 1024, Math.ceil(size / 9000));
        const parts = Math.ceil(size / partSize); const uploadId = await multipartStart(key, type);
        return ok('', { key, multipart: true, uploadId, partSize, parts, urls: await multipartPartUrls(key, uploadId, 1, Math.min(parts, 200)) });
      }
      return ok('', { key, url: await signedUpload(key, type), publicUrl: key.startsWith('media/') ? '/' + key : '' });
    }
    case 'storage/parts': return ok('', { urls: await multipartPartUrls(String(f.get('key')), String(f.get('uploadId')), Number(f.get('from')), Math.min(200, Number(f.get('count')))) });
    case 'storage/complete': await multipartComplete(String(f.get('key')), String(f.get('uploadId')), JSON.parse(String(f.get('parts')))); return ok('הקובץ הועלה');
    case 'storage/abort': await multipartAbort(String(f.get('key')), String(f.get('uploadId'))).catch(() => {}); return ok('בוטל');
    case 'storage/cors': {
      const origins = [process.env.SITE_URL, url.origin, ...MIGRATE_ORIGINS].filter(Boolean) as string[];
      await setBucketCors([...new Set(origins)]); return ok('הוגדר CORS לדליים עבור: ' + [...new Set(origins)].join(', '));
    }
    // orders
    case 'orders/save_status_order': return O.statusReorderSave(f) as Promise<R>;
    // הזמנות ספק → סטטוס (same endpoint name as the legacy admin)
    case 'ProductUserSuppliers/update_order_item_status': { const itemId = Number(f.get('item_id')) || id; if (!itemId) return err('חסר מזהה'); await db.orderItem.update({ where: { id: itemId }, data: { supplierStatus: true } }); return ok('הסטטוס עודכן', { item_id: itemId }); }
    case 'orders/bulk_status': return O.bulkStatus(f) as Promise<R>;
    case 'orders/save_payment': return O.orderSavePayment(id, f) as Promise<R>;
    case 'orders/save_customer': return O.orderSaveCustomer(id, f) as Promise<R>;
    case 'orders/save_items': return O.orderSaveItems(id, f) as Promise<R>;
    case 'orders/customer': return O.customerCard(id) as Promise<R>;
    case 'orders/phone_done': return (await import('@/lib/admin/phoneOrders')).phoneDone(id, String(user?.name || '')) as Promise<R>;
    case 'orders/vendor_hide': { const itemId = Number(f.get('item_id')) || id; if (!itemId) return err('חסר מזהה'); const on = f.get('on') === '1'; await db.orderItem.update({ where: { id: itemId }, data: { vendorHidden: on } }); return ok(on ? 'השורה לא תוצג לאמן' : 'השורה תוצג לאמן', { item_id: itemId }); }
    // user card → הזמנות ספק: "לא להציג לספק" / "להציג שוב" on a whole order (only this supplier's lines in it)
    case 'orders/vendor_hide_order': { const uid = Number(f.get('user_id')); if (!id || !uid) return err('חסר מזהה'); const on = f.get('on') === '1'; const n = await (await import('@/lib/vendors')).hideVendorOrder(uid, id, on); if (!n) return err('לא נמצאו מוצרים של הספק בהזמנה הזאת'); return ok((on ? 'ההזמנה לא תוצג לספק' : 'ההזמנה תוצג שוב לספק') + (n > 1 ? ` (${n} מוצרים)` : ''), { lines: n }); }
    case 'orders/send_tracking': return (await import('@/lib/admin/tracking')).sendTracking(id, f) as Promise<R>;
    case 'orders/free_tracking': return (await import('@/lib/admin/tracking')).sendFreeTracking(f) as Promise<R>;
    case 'orders/invoice': { const r = await (await import('@/lib/greenInvoice')).issueInvoice(id, { force: f.get('force') === '1' }); return r.ok ? ok(r.message, { reload: true }) : err(r.message); }
    case 'orders/add_memo': { const t = String(f.get('text') || '').trim(); if (!t) return err('הערה ריקה'); await db.orderMemo.create({ data: { orderId: id, text: t } }); const sent = f.get('notify') === '1' ? await (await import('@/lib/orderMail')).mailMemo(id, t) : false; return ok('ההערה נוספה' + (sent ? ' ונשלחה ללקוח במייל' : f.get('notify') === '1' ? ' (המייל לא נשלח)' : ''), { reload: true }); }
    case 'orders/delete': await db.order.update({ where: { id }, data: { deleted: true } }); return ok('ההזמנה הועברה להזמנות שנמחקו', { redirect: '/admin?am=orders&ac=deleted_list' });
    case 'orders/restore': await db.order.update({ where: { id }, data: { deleted: false } }); return ok('ההזמנה שוחזרה', { reload: true });
    case 'orders/remove_cart': await db.abandonedCart.delete({ where: { id } }); return ok('הוסר', { reload: true });
    // users
    case 'user/save': return O.userSave(id, f) as Promise<R>;
    case 'user/add_credit': { const amount = Number(f.get('amount')); if (!amount) return err('סכום חובה'); await db.credit.create({ data: { userId: id, amount, orderId: Number(f.get('orderId')) || null, note: String(f.get('note') || '') } }); return ok('הזיכוי נוסף', { reload: true }); }
    case 'user/add_grant': { for (const pid of P.ids(f.get('products'))) await db.downloadGrant.upsert({ where: { userId_productId: { userId: id, productId: pid } }, create: { userId: id, productId: pid }, update: {} }); return ok('ההרשאה ניתנה', { reload: true }); }
    case 'user/remove_grant': await db.downloadGrant.delete({ where: { id } }); return ok('ההרשאה בוטלה', { reload: true });
    case 'packs/open': return (await import('@/lib/admin/packs')).packsOpenSave(id) as Promise<R>;
    case 'packs/trace': return (await import('@/lib/admin/packs')).packsTrace(f) as Promise<R>;
    case 'orders/send_files': { const { mailOrderConfirmation } = await import('@/lib/orderMail'); const ok = await mailOrderConfirmation(id); return (ok ? { status: 'success', message: 'נשלח ללקוח מייל עם הקישור להורדות' } : { status: 'error', message: 'המייל לא נשלח (בדקו שיש ללקוח מייל ושהדיוור מוגדר)' }) as R; }
    case 'albums/save_configs': return (await import('@/lib/admin/content')).albumConfigsSave(id, f) as Promise<R>;
    case 'seo/nf_redirect': return (await import('@/lib/admin/notFound')).notFoundRedirect(id, f) as Promise<R>;
    case 'seo/nf_ignore': return (await import('@/lib/admin/notFound')).notFoundIgnore(id) as Promise<R>;
    case 'coupons/bulk': {
      const n = Math.min(2000, Math.max(1, Math.trunc(+String(f.get('quantity') || 0)))); const len = Math.min(20, Math.max(4, Math.trunc(+String(f.get('length') || 8))));
      const pre = String(f.get('pre') || '').trim().toUpperCase(); const kind = ['percent', 'amount', 'free_shipping'].includes(String(f.get('kind'))) ? String(f.get('kind')) : 'percent';
      const amount = Number(f.get('amount') || 0); const exp = String(f.get('expiry') || ''); const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const { randomInt } = await import('node:crypto'); const codes = new Set<string>();
      while (codes.size < n) codes.add(pre + Array.from({ length: len }, () => ABC[randomInt(ABC.length)]).join(''));
      const r = await db.coupon.createMany({ data: [...codes].map((code) => ({ code, kind, amount, maxUses: 1, active: true, ...(exp ? { expiresAt: new Date(exp + 'T23:59:59+02:00') } : {}) })), skipDuplicates: true });
      return ok(`נוצרו ${r.count} קודים`, { reload: true });
    }
    case 'admin/profile': {
      const name = f.has('firstName') ? `${String(f.get('firstName') || '').trim()} ${String(f.get('lastName') || '').trim()}`.trim() : String(f.get('name') || '');
      const data: any = { name, email: String(f.get('email') || user.email).trim().toLowerCase(), ...(f.has('avatar') ? { avatar: String(f.get('avatar') || '') } : {}) };
      const pw = String(f.get('password') || '');
      if (pw) {
        if (pw.length < 8) return err('סיסמה – לפחות 8 תווים');
        if (f.has('password2') && pw !== String(f.get('password2') || '')) return err('הסיסמה החדשה ואימות הסיסמה אינם זהים');
        if (user.passwordHash && !verifyPassword(String(f.get('oldPassword') || ''), user.passwordHash)) return err('הסיסמה העדכנית שגויה');
        data.passwordHash = hashPassword(pw);
      }
      if (data.email !== user.email && (await db.user.findUnique({ where: { email: data.email } }))) return err('כתובת המייל כבר רשומה למשתמש אחר');
      await db.user.update({ where: { id: user.id }, data }); return ok('הפרופיל עודכן');
    }
    // content / system
    case 'configs/save_settings': return C.settingsSave(String(url.searchParams.get('screen') || ''), f) as Promise<R>;
    case 'googleAnalytics/event_add': return C.gaEventAdd(f) as Promise<R>;
    case 'googleAnalytics/event_delete': return C.gaEventDelete(Number(url.pathname.split('/').pop())) as Promise<R>;
    case 'dashboard/event_add': return C.calendarAdd(f) as Promise<R>;
    case 'dashboard/event_delete': return C.calendarDelete(url.pathname.split('/').pop() || '') as Promise<R>;
    case 'design/save_home': return C.designHomeSave(f) as Promise<R>;
    case 'menus/create': { const max = (await db.menu.aggregate({ _max: { id: true } }))._max.id || 0; const m = await db.menu.create({ data: { id: max + 1, title: String(f.get('title') || 'תפריט') } }); return ok('נוצר', { redirect: `/admin?am=menus&ac=items&id=${m.id}` }); }
    case 'menus/delete': await db.menu.delete({ where: { id } }); return ok('הוסר', { reload: true });
    case 'menus/save_items': return C.menuItemsSave(id, f) as Promise<R>;
    case 'albums/create': { const max = (await db.album.aggregate({ _max: { id: true } }))._max.id || 0; const a = await db.album.create({ data: { id: max + 1, title: String(f.get('title') || 'גלריה'), description: String(f.get('description') || '') } }); return ok('נוצר', { redirect: `/admin?am=albums&ac=images&id=${a.id}` }); }
    case 'albums/delete': await db.album.delete({ where: { id } }); return ok('הוסר', { reload: true });
    case 'albums/save_images': return C.albumImagesSave(id, f) as Promise<R>;
    case 'shipping/save_countries': return C.countriesSave(f) as Promise<R>;
    // legacy migration (docs/MIGRATION.md)
    case 'legacy/import_admin': {
      const rep = await importLegacyAdmin(db, loadLegacyAdmin());
      const e = (s: any) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const html = `<div class="table-responsive"><table class="table table-sm adm-table"><thead><tr><th>חלק</th><th>נוצרו</th><th>עודכנו</th><th>דולגו</th><th>נכשלו</th><th>הערות</th></tr></thead><tbody>${Object.entries(rep).map(([k, s]: any) => `<tr><td>${e((SECTION_LABELS as any)[k] || k)}</td><td>${s.created}</td><td>${s.updated}</td><td>${s.skipped}</td><td>${s.failed}</td><td class="small">${s.notes.map(e).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`;
      return ok('הייבוא הסתיים', { html });
    }
    case 'legacy/images_start': { await startImageMigration(); return ok('העתקת התמונות התחילה ברקע', { reload: true }); }
    case 'legacy/images_status': return ok('', { line: statusLine(await imageStatus()) });
    case 'legacy/batch': {
      const kind = String(f.get('kind')); const dry = f.get('dry') === '1';
      let recs: any[]; try { recs = JSON.parse(String(f.get('records') || '[]')); } catch { return err('JSON לא תקין'); }
      if (!Array.isArray(recs) || recs.length > 1000) return err('חבילה לא תקינה');
      const res = kind === 'users' ? await importUsers(recs, dry) : kind === 'orders' ? await importOrders(recs, dry) : kind === 'carts' ? await importCarts(recs[0], dry) : kind === 'supplierPaid' ? await importSupplierPaid(recs, dry) : null;
      if (!res) return err('סוג לא מוכר');
      return ok('', res);
    }
  }
  // generic resources: {am}/save_{model}/{id}, {am}/delete_{model}/{id}
  const m = action.match(/^(save|delete)_(\w+)$/);
  if (m) {
    const r = RESOURCES.find((x) => x.am === mod && x.model === m[2] && x.fields.length) || resourceByModel(m[2]);
    if (!r) return err('מודול לא מוכר');
    if (m[1] === 'save') return saveResource(r, id, f) as Promise<R>;
    if (!r.deletable) return err('לא ניתן למחוק');
    return deleteResource(r, id) as Promise<R>;
  }
  return err(`פעולה לא מוכרת: ${k}`);
}

function sameOrigin(req: Request) {
  const o = req.headers.get('origin'); if (!o) return true;
  try { const host = req.headers.get('x-forwarded-host') || req.headers.get('host'); return new URL(o).host === host; } catch { return false; }
}

export async function POST(req: Request, { params }: { params: Promise<{ p: string[] }> }) {
  const [mod = '', action = '', rawId = '0'] = (await params).p; const id = Number(rawId) || 0; const url = new URL(req.url);
  if (!sameOrigin(req)) return NextResponse.json(err('בקשה ממקור לא מורשה'), { status: 403 });
  const f = await req.formData().catch(() => new FormData());
  if (mod === 'admin' && action === 'login') {
    const email = String(f.get('email') || '').trim().toLowerCase();
    const u = await db.user.findUnique({ where: { email } });
    if (!u || !u.active || !ADMIN_TYPES.includes(u.type) || !verifyPassword(String(f.get('password') || ''), u.passwordHash)) return NextResponse.json(err('פרטי ההתחברות שגויים או שאין הרשאת ניהול'));
    await setSession(u.id); await db.user.update({ where: { id: u.id }, data: { lastSeen: new Date() } });
    return NextResponse.json(ok('ברוך הבא', { redirect: '/admin' }));
  }
  const user = await requireAdmin();
  if (!user) return NextResponse.json(err('נדרשת התחברות מחדש'), { status: 401 });
  try { return NextResponse.json(await handle(mod, action, id, f, url, user)); }
  catch (e: any) {
    console.error('[adminAjax]', mod, action, id, e);
    const msg = e?.code === 'P2002' ? 'ערך כפול – הרשומה כבר קיימת' : e?.code === 'P2003' ? 'הרשומה מקושרת לנתונים אחרים ולא ניתן למחוק אותה' : e instanceof SyntaxError ? 'JSON לא תקין' : 'שגיאה: ' + (e?.message || e);
    return NextResponse.json(err(msg));
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ p: string[] }> }) {
  const [mod = '', action = '', rawId = '0'] = (await params).p; const id = Number(rawId) || 0; const url = new URL(req.url);
  if (mod === 'admin' && action === 'logout') { await clearSession(); return NextResponse.redirect(new URL('/admin', publicOrigin(req))); }
  const user = await requireAdmin();
  if (!user) return NextResponse.json(err('נדרשת התחברות'), { status: 401 });
  // "תשלום בטלפון" orders waiting for a call – asked every minute by every open admin screen
  if (k(mod, action) === 'orders/phone_alert') return NextResponse.json(ok('', await (await import('@/lib/admin/phoneOrders')).phoneAlert()));
  if (k(mod, action) === 'orders/free_tracking_list') return NextResponse.json(await (await import('@/lib/admin/tracking')).freeTrackingList());
  // while typing: the same list screen with the typed filters (only the lists that ask for it), and the top bar search
  if (k(mod, action) === 'search/list') {
    const sp = Object.fromEntries(url.searchParams); const am = sp.am || '', ac = sp.ac || '';
    if (!['orders/manage', 'orders/deleted_list', 'user/manage'].includes(`${am}/${ac}`)) return NextResponse.json(err('מסך לא מוכר'), { status: 400 });
    return NextResponse.json(ok('', { html: await (await import('@/lib/admin/screen')).screen(am, ac, 0, sp, user) }));
  }
  if (k(mod, action) === 'search/top') return NextResponse.json(ok('', { html: await (await import('@/lib/admin/personSearch')).liveSearch(url.searchParams.get('q') || '') }));
  if (k(mod, action) === 'products/lookup') return NextResponse.json(await handle(mod, action, id, new FormData(), url, user));
  if (k(mod, action) === 'media/list') { // "בחירה": images already in the bucket
    if (!storageReady()) return NextResponse.json({ items: [] });
    const { listImages } = await import('@/lib/storage'); return NextResponse.json({ items: await listImages().catch(() => []) });
  }
  if (k(mod, action) === 'products/file') {
    const p = await db.product.findUnique({ where: { id } }); const field = url.searchParams.get('f') === 'sampleFile' ? 'sampleFile' : 'digitalFile';
    const key = p?.[field] || ''; if (!key || key.startsWith('http')) return new NextResponse('אין קובץ', { status: 404 });
    if (!storageReady()) return new NextResponse('אחסון לא הוגדר', { status: 503 });
    return NextResponse.redirect(await signedDownload(key, key.split('/').pop() || 'file'));
  }
  const csvOut = (body: string, name: string) => new NextResponse(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` } });
  const q = (key: string) => url.searchParams.getAll(key).join(',');
  if (k(mod, action) === 'ProductsDigitalDownloads/export') {
    const sp = { ...Object.fromEntries(url.searchParams), vendor: q('vendor') };
    if (url.searchParams.get('format') === 'print') return new NextResponse(await O.reportDigital(sp, 'print'), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    return csvOut(await O.reportDigital(sp, 'csv'), 'digital-files.csv');
  }
  const cell = (x: any) => `"${String(x ?? '').replace(/"/g, '""')}"`;
  const day = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : '');
  if (k(mod, action) === 'user/orders_export') {
    const rows = await O.userOrdersRows(Object.fromEntries(url.searchParams));
    return csvOut('\ufeffID,משתמש,מייל,הרשמה,גלישה אחרונה,הזמנות,הזמנה אחרונה\n' + rows.map((u) => [u.id, u.name, u.email, day(u.createdAt), day(u.lastSeen), u._count.orders, day(u.orders[0]?.createdAt)].map(cell).join(',')).join('\n'), 'user-orders.csv');
  }
  if (k(mod, action) === 'user/export') {
    const sp = Object.fromEntries(url.searchParams); const where: any = {};
    if (sp.uid) where.id = +sp.uid; if (sp.email) where.email = { contains: sp.email, mode: 'insensitive' }; if (sp.name) where.name = { contains: sp.name, mode: 'insensitive' }; if (sp.phone) where.phone = { contains: sp.phone }; if (sp.type) where.type = +sp.type;
    const rows = await db.user.findMany({ where, orderBy: { id: 'asc' } });
    return csvOut('\ufeffID,שם משתמש (כתובת מייל),שם מלא,טלפון,פעיל,last active,תאריך הרשמה\n' + rows.map((u) => [u.id, u.email, u.name, u.phone, u.active ? 1 : 0, day(u.lastSeen), day(u.createdAt)].map(cell).join(',')).join('\n'), 'users.csv');
  }
  return NextResponse.json(err('GET לא נתמך'), { status: 405 });
}
const k = (a: string, b: string) => `${a}/${b}`;
