// Settings screens, menus, galleries, homepage design, countries, dashboard.
import { expressIds, expressTag } from './express';
import { orderPerson, userPerson } from './personSearch';
import { db } from '@/lib/db';
import { A, AJ, esc, card, table, btn, actBtn, form, fText, fArea, fBool, fSelect, fImage, badge, dt, shekel, tabs as tabsHtml, type Opt } from './ui';
import { catOpts } from './products';
import { soldCard } from './stock';
import { vendorSeen, vendorUnseen } from '@/lib/vendors';
import { parseGaEvents, serializeGaEvents, GA_TYPES, type GaEvent } from '@/lib/gaEvents';
import { HOME_DEFAULTS, type HomeDesign, TOPBAR_DEFAULT } from '@/lib/homeDesign';

type SField = { key: string; label: string; type?: 'text' | 'textarea' | 'bool' | 'image' | 'int'; help?: string };
export const SETTINGS: Record<string, { title: string; fields: SField[]; note?: string; tab?: string }> = {
  'configs/system': { title: 'הגדרות מערכת', fields: [{ key: 'site_name', label: 'שם האתר' }, { key: 'logo', label: 'לוגו', type: 'image' }, { key: 'phone1', label: 'טלפון' }, { key: 'phone2', label: 'phone_2' }, { key: 'whatsapp', label: 'whatsapp', help: 'מספר בינלאומי, לדוגמה 9725...' }, { key: 'email', label: 'מייל שירות' }, { key: 'orders_email', label: 'מייל לעדכון על הזמנות חדשות', help: 'אפשר כמה כתובות מופרדות בפסיק. ריק = מייל השירות (או sales@greentec.co.il)' }, { key: 'hours', label: 'שעות פעילות' }, { key: 'free_shipping_from', label: 'משלוח חינם מעל (₪)', type: 'int' }] },
  'configs/headers': { title: 'headers', note: 'קודי מעקב (למשל GTM). landing נטען בכל הדפים, order_success בדף התודה אחרי תשלום.', fields: [{ key: 'header_landing', label: 'landing', type: 'textarea', help: 'נטען בכל הדפים' }, { key: 'header_order_success', label: 'order_success', type: 'textarea', help: 'נטען בדף התודה אחרי תשלום' }] },
  'seo/configs': { title: 'הגדרות', tab: 'כללי', fields: [{ key: 'google_site_verification', label: 'Google Site Verification' }] },
  'pages/homepage': { title: 'ניהול עמוד הבית', tab: 'כללי', fields: [{ key: 'home_title', label: 'כותרת עמוד הבית' }, { key: 'home_keywords', label: 'מילות מפתח' }, { key: 'home_description', label: 'תיאור', type: 'textarea' }, { key: 'home_fb_icon', label: 'hpp_homepage_fb_icon', type: 'image' }, { key: 'home_articles_count', label: 'מספר מאמרים מוצגים', type: 'int' }] },
  'GoogleShopping/manage': { title: 'google shopping', note: 'פיד המוצרים: /GoogleShopping/feed/1 (הכתובת של המערכת הישנה, כך שאין צורך לשנות דבר ב־Merchant Center) וגם /feeds/google-shopping.xml. בפיד רק מוצרים פיזיים: גוגל שופינג לא מקבל מוצרים להורדה.', fields: [{ key: 'gs_enabled', label: 'פיד פעיל', type: 'bool' }, { key: 'gs_campaign', label: 'שיוך לקמפיין' }, { key: 'gs_categories', label: 'התאמות – מזהי קטגוריות (בפסיקים, ריק = הכל)' }, { key: 'gs_exclude', label: 'להוציא מן הכלל – מזהי מוצרים (בפסיקים)', type: 'textarea' }] },
  'discounts/manage_general': { title: 'הנחות כלליות', fields: [{ key: 'general_discount_name', label: 'שם' }, { key: 'general_discount_pct', label: 'אחוז הנחה על כל האתר (ריק = ללא)', type: 'int' }] },
};
export async function settingsScreen(key: string) {
  const s = SETTINGS[key]; const vals = Object.fromEntries((await db.setting.findMany({ where: { key: { in: s.fields.map((f) => f.key) } } })).map((r) => [r.key, r.value]));
  const inner = (s.note ? `<div class="adm-note mb-3">${s.note}</div>` : '') + s.fields.map((f) => {
    const v = vals[f.key] ?? '';
    if (f.type === 'textarea') return fArea(f.key, f.label, v, 6);
    if (f.type === 'bool') return fBool(f.key, f.label, v === '1');
    if (f.type === 'image') return fImage(f.key, f.label, v, 'media/settings');
    if (f.type === 'int') return fText(f.key, f.label, v, 'number');
    return fText(f.key, f.label, v) + (f.help ? `<div class="form-text mt-n2 mb-3">${f.help}</div>` : '');
  }).join('');
  return card(s.title, form(AJ('configs', 'save_settings') + '?screen=' + encodeURIComponent(key), s.tab ? tabsHtml('set', [['general', s.tab, inner]]) : inner));
}
export async function settingsSave(screen: string, f: FormData) {
  const s = SETTINGS[screen]; if (!s) return { status: 'error', message: 'מסך לא מוכר' };
  for (const fl of s.fields) { if (!f.has(fl.key)) continue; const vals = f.getAll(fl.key).map(String); const value = fl.type === 'bool' ? (vals.includes('1') ? '1' : '0') : vals[vals.length - 1].trim(); await db.setting.upsert({ where: { key: fl.key }, create: { key: fl.key, value }, update: { value } }); }
  return { status: 'success', message: 'ההגדרות נשמרו' };
}

// ---------- A31 תפריטים ----------
const ITEM_TYPES: Opt[] = [['page', 'עמוד'], ['link', 'קישור חיצוני'], ['article', 'מאמר'], ['product', 'מוצר'], ['category', 'קטגוריית מוצרים'], ['supplier', 'יצרן']];
export async function menusManage() {
  const menus = await db.menu.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { items: true } } } });
  return card('ניהול תפריטים', table(['ID', 'שם', 'פריטים', 'פעולות'], menus.map((m) => [String(m.id), esc(m.title), String(m._count.items), `<div class="d-flex gap-1">${btn(A('menus', 'items', { id: m.id }) + '#menu-name', 'עריכה', 'btn-light-primary')}${btn(A('menus', 'items', { id: m.id }), 'פריטים', 'btn-light')}${actBtn(AJ('menus', 'delete', m.id), 'הסרה', 'להסיר את התפריט וכל הפריטים?')}</div>`])) +
    `<form data-ajax action="${AJ('menus', 'create')}" class="d-flex gap-2 mt-3"><input class="form-control form-control-sm" style="max-width:260px" name="title" placeholder="שם תפריט חדש" required><button class="btn btn-sm btn-success">+ הוספה</button></form>`);
}
export async function menuItems(id: number) {
  const m = await db.menu.findUnique({ where: { id }, include: { items: { orderBy: [{ sort: 'asc' }, { id: 'asc' }] } } }); if (!m) return card('תפריט', 'לא נמצא');
  const parents: Opt[] = [['', '— ראשי —'], ...m.items.filter((i) => !i.parentId).map((i) => [i.id, i.title] as Opt)];
  const row = (i: any) => `<tr data-row><td class="adm-drag">☰<input type="hidden" name="i_id" value="${i.id ?? ''}"></td><td><select class="form-select form-select-sm" name="i_type">${ITEM_TYPES.map(([k, l]) => `<option value="${k}"${i.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select></td><td><input class="form-control form-control-sm" name="i_title" value="${esc(i.title)}" placeholder="שם"></td><td><input class="form-control form-control-sm" name="i_link" value="${esc(i.link)}" placeholder="/קישור"></td><td><input class="form-control form-control-sm" name="i_cid" value="${i.contentId ?? ''}" placeholder="מזהה תוכן" style="width:90px" type="number"></td><td><input class="form-control form-control-sm" name="i_image" value="${esc(i.image)}" placeholder="תמונה" dir="ltr"></td><td><select class="form-select form-select-sm" name="i_parent">${parents.filter(([k]) => String(k) !== String(i.id)).map(([k, l]) => `<option value="${k}"${String(k) === String(i.parentId ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></td><td><button type="button" class="btn btn-sm btn-light" data-move="up">▲</button><button type="button" class="btn btn-sm btn-light" data-move="down">▼</button><button type="button" class="btn btn-sm btn-light-danger" data-remove-row>×</button></td></tr>`;
  return card(`פריטי תפריט · ${esc(m.title)}`, `<form data-ajax action="${AJ('menus', 'save_items', id)}"><div id="menu-name" class="row"><div class="col-md-8">${fText('title', 'שם', m.title)}</div><div class="col-md-4">${fSelect('active', 'סטטוס', (m as any).active === false ? '0' : '1', [['1', 'פעיל'], ['0', 'לא פעיל']])}</div></div><div class="table-responsive"><table class="table align-middle adm-table"><thead><tr><th></th><th>סוג</th><th>שם</th><th>קישור</th><th>מזהה</th><th>תמונה</th><th>הורה</th><th></th></tr></thead><tbody data-rows="mi" data-sortable>${m.items.map(row).join('')}</tbody></table></div><template data-tpl="mi">${row({ id: '', type: 'link', title: '', link: '', contentId: '', image: '', parentId: '' })}</template><button type="button" class="btn btn-sm btn-light" data-add-row="mi">+ פריט</button><div class="adm-savebar"><button class="btn btn-primary px-4">שמירה</button></div></form>`, btn(A('menus', 'manage'), 'חזרה', 'btn-light'));
}
export async function menuItemsSave(id: number, f: FormData) {
  const g = (k: string) => f.getAll(k).map(String);
  const iid = g('i_id'), ty = g('i_type'), ti = g('i_title'), li = g('i_link'), ci = g('i_cid'), im = g('i_image'), pa = g('i_parent');
  await db.$transaction(async (tx) => {
    await tx.menu.update({ where: { id }, data: { title: String(f.get('title') || ''), ...(f.has('active') ? { active: String(f.get('active')) !== '0' } : {}) } });
    const keep = iid.filter(Boolean).map(Number);
    await tx.menuItem.deleteMany({ where: { menuId: id, id: { notIn: keep.length ? keep : [0] } } });
    for (let i = 0; i < ti.length; i++) {
      if (!ti[i].trim()) continue;
      const data = { type: ty[i], title: ti[i].trim(), link: li[i] || '', contentId: ci[i] ? +ci[i] : null, image: im[i] || '', parentId: pa[i] ? +pa[i] : null, sort: i };
      if (iid[i]) await tx.menuItem.update({ where: { id: +iid[i] }, data }); else await tx.menuItem.create({ data: { ...data, menuId: id } });
    }
  });
  return { status: 'success', message: 'התפריט נשמר', reload: true };
}

// ---------- A32 גלריות ----------
export async function albumsManage() {
  const albums = await db.album.findMany({ orderBy: { id: 'asc' }, include: { _count: { select: { images: true } } } });
  return card('ניהול גלריות', table(['ID', 'שם', 'תמונות', 'מידות', 'פעולות'], albums.map((a) => [String(a.id), esc(a.title), String(a._count.images), `${a.imageWidth}×${a.imageHeight}`, `<div class="d-flex gap-1">${btn(A('albums', 'images', { id: a.id }), 'ניהול תמונות', 'btn-light-primary')}${btn(A('albums', 'album_configs', { id: a.id }), 'הגדרות', 'btn-light')}${actBtn(AJ('albums', 'delete', a.id), 'הסרה', 'להסיר את הגלריה?')}</div>`])) +
    `<form data-ajax action="${AJ('albums', 'create')}" class="d-flex gap-2 mt-3"><input class="form-control form-control-sm" style="max-width:260px" name="title" placeholder="שם גלריה חדשה" required><button class="btn btn-sm btn-success">+ הוספה</button></form>`);
}
/** "הוספת גלריה" (legacy menu item): name, then the images screen */
export async function albumConfigs(id: number) {
  const a = await db.album.findUnique({ where: { id } }); if (!a) return card('הגדרות גלריה', 'לא נמצא');
  return card(`הגדרות · ${esc(a.title)}`, form(AJ('albums', 'save_configs', id), fText('imageWidth', 'רוחב תמונה', a.imageWidth, 'number') + fText('imageHeight', 'גובה תמונה', a.imageHeight, 'number') + fText('thumbPrec', 'יחס תמונה מזערית', a.thumbPrec, 'number')));
}
export async function albumConfigsSave(id: number, f: FormData) {
  const n = (k: string, d: number) => Math.max(1, Math.trunc(+String(f.get(k) ?? '') || d));
  await db.album.update({ where: { id }, data: { imageWidth: n('imageWidth', 1900), imageHeight: n('imageHeight', 893), thumbPrec: n('thumbPrec', 5) } });
  return { status: 'success', message: 'נשמר' };
}
export const albumCreate = () => card('הוספת גלריה', `<form data-ajax action="${AJ('albums', 'create')}">${fText('title', 'שם *', '', 'text', 'required')}${fArea('description', 'תיאור:', '', 3)}<button class="btn btn-primary">שמירה</button></form>`);
export async function albumImages(id: number) {
  const a = await db.album.findUnique({ where: { id }, include: { images: { orderBy: { sort: 'asc' } } } }); if (!a) return card('גלריה', 'לא נמצא');
  const folder = `media/albums/${id}`;
  const row = (i: any) => `<div class="border rounded p-2 mb-2" data-row><div class="row g-2 align-items-center"><div class="col-auto">${i.image ? `<img src="${esc(i.image)}" class="adm-thumb" alt="">` : ''}</div><div class="col-md-4"><input class="form-control form-control-sm mb-1" name="im_image" value="${esc(i.image)}" placeholder="תמונה (URL)" dir="ltr"><input class="form-control form-control-sm" name="im_mobile" value="${esc(i.mobileImage)}" placeholder="תמונה למובייל (URL)" dir="ltr"></div><div class="col-md-3"><input class="form-control form-control-sm mb-1" name="im_label" value="${esc(i.label)}" placeholder="תווית (כותרת משנה)"><input class="form-control form-control-sm" name="im_desc" value="${esc(i.description)}" placeholder="תיאור (כותרת)"></div><div class="col-md-2"><input class="form-control form-control-sm mb-1" name="im_link" value="${esc(i.link)}" placeholder="קישור"><select class="form-select form-select-sm" name="im_active"><option value="1">פעיל</option><option value="0"${i.active === false ? ' selected' : ''}>מוסתר</option></select></div><div class="col-auto"><button type="button" class="btn btn-sm btn-light" data-move="up">▲</button><button type="button" class="btn btn-sm btn-light" data-move="down">▼</button><button type="button" class="btn btn-sm btn-light-danger" data-remove-row>×</button></div></div></div>`;
  return card(`ניהול תמונות · ${esc(a.title)}`, `<form data-ajax action="${AJ('albums', 'save_images', id)}">${fText('title', 'שם הגלריה', a.title)}${fArea('description', 'תיאור', a.description, 2)}<div class="row"><div class="col-md-3">${fText('imageWidth', 'רוחב', a.imageWidth, 'number')}</div><div class="col-md-3">${fText('imageHeight', 'גובה', a.imageHeight, 'number')}</div><div class="col-md-3">${fText('thumbPrec', 'יחס תמונה מזערית', a.thumbPrec, 'number')}</div></div><div data-rows="ai">${a.images.map(row).join('')}</div><template data-tpl="ai">${row({ image: '', mobileImage: '', label: '', description: '', link: '', active: true })}</template><div class="d-flex gap-2"><button type="button" class="btn btn-sm btn-light" data-add-row="ai">+ תמונה (כתובת)</button><label class="btn btn-sm btn-light border mb-0">העלאת תמונות<input type="file" accept="image/*" multiple hidden data-upload-gallery="ai" data-folder="${folder}" data-gallery-field="im_image"></label></div><div class="adm-savebar"><button class="btn btn-primary px-4">שמירה</button></div></form>`, btn(A('albums', 'manage'), 'חזרה', 'btn-light'));
}
export async function albumImagesSave(id: number, f: FormData) {
  const g = (k: string) => f.getAll(k).map(String);
  const im = g('im_image'), mo = g('im_mobile'), la = g('im_label'), de = g('im_desc'), li = g('im_link'), ac = g('im_active');
  await db.$transaction([
    db.album.update({ where: { id }, data: { title: String(f.get('title') || ''), description: String(f.get('description') ?? ''), imageWidth: +String(f.get('imageWidth')) || 1900, imageHeight: +String(f.get('imageHeight')) || 893, thumbPrec: +String(f.get('thumbPrec')) || 5 } }),
    db.albumImage.deleteMany({ where: { albumId: id } }),
    db.albumImage.createMany({ data: im.map((u, i) => ({ albumId: id, image: u.trim(), mobileImage: mo[i] || '', label: la[i] || '', description: de[i] || '', link: li[i] || '', sort: i, active: ac[i] !== '0' })).filter((x) => x.image) }),
  ]);
  return { status: 'success', message: 'הגלריה נשמרה', reload: true };
}

// ---------- עיצוב דף הבית (שיפור שסוכם) ----------
export async function designHome() {
  const row = await db.setting.findUnique({ where: { key: 'home_design' } });
  let d: HomeDesign = HOME_DEFAULTS; try { if (row?.value) d = { ...HOME_DEFAULTS, ...JSON.parse(row.value) }; } catch {}
  const [cats, albums] = await Promise.all([catOpts(), db.album.findMany({ orderBy: { id: 'asc' } })]);
  const secs = HOME_DEFAULTS.sections.map((def) => ({ ...def, ...(d.sections.find((s) => s.token === def.token) || {}) }));
  const sec = secs.map((s) => `<div class="border rounded p-3 mb-3"><h6 class="mb-3">${esc(s.label)} <code>${s.token}</code></h6><input type="hidden" name="s_token" value="${s.token}"><div class="row"><div class="col-md-3">${fText('s_title', 'כותרת', s.title)}</div><div class="col-md-2">${fText('s_count', 'מספר פריטים', s.count, 'number')}</div><div class="col-md-3">${fText('s_link', 'קישור "לכל..."', s.link)}</div><div class="col-md-2">${fSelect('s_on', 'מוצג', s.enabled === false ? '0' : '1', [['1', 'כן'], ['0', 'לא']])}</div></div>
    <label class="form-label">קטגוריות שמזינות את האזור</label><select class="form-select" name="s_cats_${s.token}" multiple size="6">${cats.map(([k, l]) => `<option value="${k}"${s.categoryIds.includes(+k) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><div class="form-text">Ctrl/Cmd + לחיצה לבחירה מרובה. מוצרים שסומנו "הצג בדף הבית" מוצגים ראשונים.</div></div>`).join('');
  const hero = fSelect('heroAlbum', 'סליידר עליון (Hero)', d.heroAlbum ?? '', [['', 'ברירת מחדל מהעיצוב המאושר'], ...albums.map((a) => [a.id, `גלריה: ${a.title}`] as Opt)]) +
    `<div class="form-text mt-n2 mb-3">כשנבחרת גלריה, כל תמונה פעילה בה הופכת לשקופית: התווית = כותרת משנה, התיאור = כותרת, הקישור = כפתור. ${btn(A('albums', 'images', { id: d.heroAlbum || 1 }), 'עריכת תמונות הגלריה', 'btn-light')}</div>` + fText('heroButton', 'טקסט כפתור בשקופית', d.heroButton);
  const tb = (await db.setting.findUnique({ where: { key: 'topbar_messages' } }))?.value ?? TOPBAR_DEFAULT;
  const topbar = `<div class="mb-3"><label class="form-label" for="topbar">הודעות ופרסומות בפס העליון</label><textarea class="form-control" id="topbar" name="topbar" rows="4" dir="rtl">${esc(tb)}</textarea><div class="form-text">שורה לכל הודעה. ההודעות מתחלפות אוטומטית. לקישור: <code>טקסט | /כתובת</code>. השארת השדה ריק מציגה במקום ההודעות את באנר GreenShow לכל רוחב הפס.</div></div>`;
  return card('עיצוב דף הבית', form(AJ('design', 'save_home'), `<h5>פס עליון</h5>${topbar}<h5 class="mt-4">סליידר</h5>${hero}<h5 class="mt-4">אזורי דף הבית</h5>${sec}<p class="small">התפריט העליון מנוהל ב־${btn(A('menus', 'items', { id: 1 }), 'תפריטים → עליון', 'btn-light')}</p>`), btn('/', 'צפייה בדף הבית', 'btn-light'));
}
export async function designHomeSave(f: FormData) {
  const tok = f.getAll('s_token').map(String), ti = f.getAll('s_title').map(String), co = f.getAll('s_count').map(String), li = f.getAll('s_link').map(String), on = f.getAll('s_on').map(String);
  const d: HomeDesign = { heroAlbum: f.get('heroAlbum') ? +String(f.get('heroAlbum')) : null, heroButton: String(f.get('heroButton') || ''),
    sections: tok.map((t, i) => { const def = HOME_DEFAULTS.sections.find((s) => s.token === t)!; return { ...def, title: ti[i] || def.title, count: Math.min(40, Math.max(1, +co[i] || def.count)), link: li[i] || '', enabled: on[i] !== '0', categoryIds: f.getAll('s_cats_' + t).map(Number).filter((n) => !isNaN(n)) }; }) };
  await db.setting.upsert({ where: { key: 'home_design' }, create: { key: 'home_design', value: JSON.stringify(d) }, update: { value: JSON.stringify(d) } });
  const tb = String(f.get('topbar') ?? '').replace(/\r/g, '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 12).join('\n');
  await db.setting.upsert({ where: { key: 'topbar_messages' }, create: { key: 'topbar_messages', value: tb }, update: { value: tb } });
  return { status: 'success', message: 'דף הבית עודכן' };
}

// ---------- A36 רשימת ארצות ----------
export async function countries() {
  const rows = await db.country.findMany({ orderBy: { name: 'asc' } });
  return card(`רשימת ארצות (${rows.length})`, `<form data-ajax action="${AJ('shipping', 'save_countries')}"><label class="form-check mb-2"><input type="checkbox" class="form-check-input" data-check-all="active"> <b>בחר הכל</b></label><div class="adm-checklist adm-checklist-wide">${rows.map((c) => `<label class="form-check"><input type="hidden" name="cid" value="${c.id}"><input class="form-check-input" type="checkbox" name="active" value="${c.id}"${c.active ? ' checked' : ''}> ${esc(c.name)}</label>`).join('')}</div>${fArea('add', 'הוספת ארצות (שורה לכל ארץ)', '', 3)}<div class="adm-savebar"><button class="btn btn-primary">שמירה</button></div></form>`);
}
export async function countriesSave(f: FormData) {
  const act = new Set(f.getAll('active').map(Number)); const all = f.getAll('cid').map(Number);
  await db.country.updateMany({ where: { id: { in: all.filter((i) => act.has(i)) } }, data: { active: true } });
  await db.country.updateMany({ where: { id: { in: all.filter((i) => !act.has(i)) } }, data: { active: false } });
  const add = String(f.get('add') || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (add.length) await db.country.createMany({ data: add.map((name) => ({ name, active: true })) });
  return { status: 'success', message: 'נשמר', reload: !!add.length };
}

// ---------- לוח בקרה ----------
// Same tabs as the legacy dashboard: הכנסות בחודש האחרון · הזמנות אחרונות שהסתיימו · נצפו לאחרונה, plus the admin calendar.
type CalEvent = { id: string; title: string; start: string };
type Recent = { t: string; label: string; url: string };
const jget = async <T,>(key: string, def: T): Promise<T> => { const v = (await db.setting.findUnique({ where: { key } }))?.value; try { return v ? JSON.parse(v) : def; } catch { return def; } };
const jset = (key: string, v: any) => db.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
/** "נצפו לאחרונה": the admin screens a user opened (product, category, order), newest first, 50 kept. */
export async function trackRecent(userId: number, label: string, url: string) {
  const key = `admin_recent_${userId}`; const list = await jget<Recent[]>(key, []);
  await jset(key, [{ t: new Date().toISOString(), label, url }, ...list.filter((r) => r.url !== url)].slice(0, 50));
}
export async function calendarAdd(f: FormData) {
  const title = String(f.get('title') || '').trim(); const start = String(f.get('start') || '').trim();
  if (!title || !start) return { status: 'error' as const, message: 'כותרת ותאריך חובה' };
  const list = await jget<CalEvent[]>('admin_calendar', []);
  await jset('admin_calendar', [...list, { id: Date.now().toString(36), title, start }]);
  return { status: 'success' as const, message: 'האירוע נוסף', reload: true };
}
export async function calendarDelete(id: string) {
  await jset('admin_calendar', (await jget<CalEvent[]>('admin_calendar', [])).filter((e) => e.id !== id));
  return { status: 'success' as const, message: 'הוסר', reload: true };
}
// dashboard card (owner 2026-12-21): which suppliers came to the site and when they looked at their sales
async function vendorActivityCard() {
  const since = new Date(Date.now() - 30 * 864e5);
  const ids = (await db.product.findMany({ where: { vendorUserId: { not: null } }, distinct: ['vendorUserId'], select: { vendorUserId: true } })).map((p) => p.vendorUserId as number);
  if (!ids.length) return '';
  const [users, seen, views30, recent] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }),
    vendorSeen(ids),
    db.userActivity.groupBy({ by: ['userId'], where: { userId: { in: ids }, kind: 'sales', at: { gte: since } }, _count: { _all: true } }),
    db.userActivity.findMany({ where: { userId: { in: ids } }, orderBy: { at: 'desc' }, take: 15 }),
  ]);
  const unseen = await vendorUnseen(seen);
  const rows = users.map((u) => ({ u, ...seen.get(u.id)!, views: views30.find((v) => v.userId === u.id)?._count._all || 0, unseen: unseen ? unseen.get(u.id)?.orders || 0 : null }));
  rows.sort((a, b) => (+(b.sales || 0) - +(a.sales || 0)) || (+(b.login || 0) - +(a.login || 0)));
  const name = (u: { id: number; name: string; email: string }) => `<a href="${A('user', 'edit_user', { id: u.id })}#supplier">${esc(u.name || u.email)}</a>`;
  const day = (d: Date) => Date.parse(d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })); // calendar days in Israel
  const ago = (d: Date | null, none: string) => { if (!d) return `<span class="vact-never">${none}</span>`; const days = Math.round((day(new Date()) - day(d)) / 864e5); return `${dt(d)}${days === 0 ? ' ' + badge('היום', 'success') : days <= 7 ? ` <small class="text-muted">(${days === 1 ? 'אתמול' : days === 2 ? 'לפני יומיים' : `לפני ${days} ימים`})</small>` : ''}`; };
  // the number is the link: his sales list, only the orders he has not seen (userEdit, sp_unseen)
  const SINCE = { sales: '', login: 'מאז הכניסה האחרונה', log: 'מאז 21.12.2026', none: 'מאז שהאתר עלה' };
  const fresh = (r: (typeof rows)[number]) => r.unseen === null ? '–' : r.unseen ? `<a class="vact-unseen" href="${A('user', 'edit_user', { id: r.u.id, sp_unseen: 1 })}#supplier" aria-label="${r.unseen} הזמנות ש${esc(r.u.name || r.u.email)} עוד לא ראה – לצפייה"><b>${r.unseen.toLocaleString('he-IL')}</b><span>לצפייה</span></a>${SINCE[r.why] ? `<small class="vact-since">${SINCE[r.why]}</small>` : ''}` : '0';
  const t = table(['ספק', 'כניסה אחרונה לאתר', 'צפייה אחרונה במכירות', 'צפיות ב־30 יום', 'הזמנות שעוד לא ראה'], rows.map((r) => [name(r.u), ago(r.login, 'עוד לא נכנס'), ago(r.sales, 'לא נרשמה'), String(r.views), fresh(r)]));
  const KIND: Record<string, string> = { login: 'התחבר לאתר', visit: 'נכנס לאזור האישי', sales: 'צפה ב"רכישות למוצרים שלי"' };
  const feed = recent.length ? `<ul class="list-unstyled m-0">${recent.map((e) => { const u = users.find((x) => x.id === e.userId); return `<li class="vact-ev"><span class="vact-when">${dt(e.at)}</span> · ${u ? name(u) : '#' + e.userId} – ${KIND[e.kind] || e.kind}</li>`; }).join('')}</ul>` : '<p class="text-muted m-0">עוד לא נרשמה פעילות של ספקים. הרישום התחיל ב־21.12.2026.</p>';
  return card('הספקים – כניסות וצפייה במכירות', '<div class="adm-vact">' + tabsHtml('vact', [['vlist', 'לפי ספק', t + '<p class="small text-muted mt-2 mb-0">הכניסות וההזמנות נספרות מ־17.12.2026, יום עליית האתר. "כניסה אחרונה" כוללת גם ספק שנשאר מחובר ופתח את האזור האישי. הצפיות במכירות נרשמות מ־21.12.2026. לחיצה על המספר פותחת את ההזמנות שהספק עוד לא ראה.</p>'], ['vfeed', 'פעילות אחרונה', feed]]) + '</div>');
}

export async function dashboard(user?: { id: number }, sp: Record<string, string> = {}) {
  const since = new Date(Date.now() - 30 * 864e5);
  const [products, digital, missing, orders30, paid30, users, finished, paidList, recent, events] = await Promise.all([
    db.product.count({ where: { status: 1 } }), db.product.count({ where: { status: 1, NOT: { digitalFile: '' } } }), db.product.count({ where: { status: 1, digitalPrice: { not: null }, digitalFile: '' } }),
    db.order.count({ where: { createdAt: { gte: since }, deleted: false } }), db.order.aggregate({ where: { createdAt: { gte: since }, paymentStatus: 'completed', deleted: false }, _sum: { total: true } }),
    db.user.count(), db.order.findMany({ where: { deleted: false, paymentStatus: 'completed' }, orderBy: [{ paidAt: 'desc' }, { id: 'desc' }], take: 30 }),
    db.order.findMany({ where: { deleted: false, paymentStatus: 'completed', paidAt: { gte: since } }, select: { paidAt: true, total: true } }),
    user ? jget<Recent[]>(`admin_recent_${user.id}`, []) : Promise.resolve([] as Recent[]), jget<CalEvent[]>('admin_calendar', []),
  ]);
  // template-style stat tiles: big number, label, line icon and a thin coloured bar (today against the 30-day daily average)
  const tile = (n: string, l: string, href: string, icon = 'chart', pct = 0, color = 'lime') => `<div class="col-6 col-xl-3"><a class="adm-tile t-${color}" href="${href}"><i class="adm-tile-i icon-${icon}" aria-hidden="true"></i><div class="adm-tile-n">${n}</div><div class="adm-tile-l">${l}</div><div class="adm-tile-bar ${color}"><span style="width:${Math.max(3, Math.min(100, Math.round(pct)))}%"></span></div></a></div>`;
  // revenue per day, last 30 days (Israel time)
  const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const days: { k: string; sum: number; n: number }[] = [];
  for (let i = 29; i >= 0; i--) days.push({ k: dayKey(new Date(Date.now() - i * 864e5)), sum: 0, n: 0 });
  for (const o of paidList) { const d = days.find((x) => x.k === dayKey(o.paidAt!)); if (d) { d.sum += Number(o.total); d.n++; } }
  const max = Math.max(1, ...days.map((d) => d.sum)); const tot = days.reduce((a, d) => a + d.sum, 0);
  const chart = `<p class="mb-2">סה״כ ב־30 הימים האחרונים: <b>${shekel(tot)}</b> · ${days.reduce((a, d) => a + d.n, 0)} הזמנות ששולמו</p>
<div class="adm-bars" role="img" aria-label="הכנסות לפי יום, 30 הימים האחרונים">${days.map((d) => `<div class="adm-bar" title="${d.k.split('-').reverse().join('/')} · ${shekel(d.sum) || '₪0'} · ${d.n} הזמנות"><span style="height:${Math.round((d.sum / max) * 100)}%"></span><em>${d.k.slice(8)}</em></div>`).join('')}</div>`;
  const exp = await expressIds();
  const finishedT = table(['מספר הזמנה', 'שם מלא', 'תאריך יצירה', 'תאריך תשלום', 'סה"כ לתשלום'], finished.map((o) => [`<a href="${A('orders', 'view', { id: o.id })}">${esc(o.orderNumber || String(o.id))}</a>${expressTag(exp, o)}`, esc(o.firstName + ' ' + o.lastName), dt(o.createdAt), dt(o.paidAt), shekel(o.total)]));
  const recentT = recent.length ? table(['תאריך', ''], recent.map((r) => [dt(new Date(r.t)), `<a href="${esc(r.url)}">${esc(r.label)}</a>`])) : '<p class="text-muted m-0">עוד לא נצפו מסכים.</p>';
  // calendar: month grid (Sunday first), ?cal=YYYY-MM to move between months
  const now = new Date(); const [cy, cm] = (sp.cal && /^\d{4}-\d{2}$/.test(sp.cal) ? sp.cal.split('-').map(Number) : [now.getFullYear(), now.getMonth() + 1]);
  const first = new Date(Date.UTC(cy, cm - 1, 1)); const daysIn = new Date(Date.UTC(cy, cm, 0)).getUTCDate(); const lead = first.getUTCDay();
  const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
  const prev = cm === 1 ? ym(cy - 1, 12) : ym(cy, cm - 1), next = cm === 12 ? ym(cy + 1, 1) : ym(cy, cm + 1);
  const today = dayKey(now); const cells: string[] = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="adm-cal-day is-out"></div>');
  for (let d = 1; d <= daysIn; d++) {
    const k = `${ym(cy, cm)}-${String(d).padStart(2, '0')}`;
    const evs = events.filter((e) => e.start.slice(0, 10) === k).sort((a, b) => a.start.localeCompare(b.start));
    cells.push(`<div class="adm-cal-day${k === today ? ' is-today' : ''}"><b>${d}</b>${evs.map((e) => `<div class="adm-cal-ev"><span>${e.start.length > 10 ? esc(e.start.slice(11, 16)) + ' ' : ''}${esc(e.title)}</span>${actBtn(AJ('dashboard', 'event_delete', e.id), '×', 'למחוק את האירוע?', 'btn-link p-0')}</div>`).join('')}</div>`);
  }
  const monthName = first.toLocaleDateString('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const calendar = `<div class="d-flex align-items-center gap-2 mb-2"><a class="btn btn-sm btn-light" href="/admin?cal=${prev}" aria-label="החודש הקודם">›</a><b>${monthName}</b><a class="btn btn-sm btn-light" href="/admin?cal=${next}" aria-label="החודש הבא">‹</a></div>
<div class="adm-cal">${['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((x) => `<div class="adm-cal-h">${x}</div>`).join('')}${cells.join('')}</div>
<form data-ajax action="${AJ('dashboard', 'event_add')}" class="row g-2 align-items-end mt-3"><div class="col-12 col-md-6">${fText('title', 'כותרת:', '')}</div><div class="col-8 col-md-4">${fText('start', 'תאריך:', '', 'datetime-local')}</div><div class="col-4 col-md-2 mb-3"><button class="btn btn-primary w-100">הוספת אירוע</button></div></form>`;
  // today (Israel time)
  const tz = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' })); const off = tz.getTime() - Date.now();
  const dayStart = new Date(new Date(tz.getFullYear(), tz.getMonth(), tz.getDate()).getTime() - off);
  const [ordToday, paidToday, pending, pending30, outStock, tracked, dlToday, dl30] = await Promise.all([
    db.order.count({ where: { createdAt: { gte: dayStart }, deleted: false } }),
    db.order.aggregate({ where: { paidAt: { gte: dayStart }, paymentStatus: 'completed', deleted: false }, _sum: { total: true }, _count: true }),
    db.order.count({ where: { paymentStatus: 'pending', deleted: false, createdAt: { gte: since } } }),
    db.order.count({ where: { deleted: false, createdAt: { gte: since } } }),
    db.product.count({ where: { status: 1, quantity: { lte: 0 } } }), db.product.count({ where: { status: 1, quantity: { not: null } } }),
    db.downloadLog.count({ where: { createdAt: { gte: dayStart } } }), db.downloadLog.count({ where: { createdAt: { gte: since } } }),
  ]);
  const avgOrders = orders30 / 30, avgRev = tot / 30, avgDl = dl30 / 30;
  const todayRev = Number(paidToday._sum.total || 0);
  return `<div class="row g-3 mb-4">${tile(ordToday.toLocaleString('he-IL'), 'הזמנות היום', A('orders', 'manage', { from: dayKey(new Date()) }), 'basket-loaded', avgOrders ? (ordToday / avgOrders) * 50 : 0, 'lime')}${tile(shekel(todayRev) || '₪0', `הכנסות היום · ${paidToday._count} שולמו`, A('orders', 'manage', { ps: 'completed', from: dayKey(new Date()) }), 'wallet', avgRev ? (todayRev / avgRev) * 50 : 0, 'blue')}${tile(pending.toLocaleString('he-IL'), 'ממתינות לתשלום (30 יום)', A('orders', 'manage', { ps: 'pending' }), 'clock', pending30 ? (pending / pending30) * 100 : 0, 'yellow')}${tile(dlToday.toLocaleString('he-IL'), 'הורדות היום', A('ProductsDigitalDownloads', 'pdd_statistics'), 'cloud-download', avgDl ? (dlToday / avgDl) * 50 : 0, 'purple')}</div>
<div class="row g-3 mb-4">${tile(shekel(paid30._sum.total || 0), 'מחזור ששולם ב־30 יום', A('orders', 'statistics'), 'graph', 100, 'lime')}${tile(orders30.toLocaleString('he-IL'), 'הזמנות ב־30 יום', A('orders', 'manage'), 'list', 100, 'blue')}${tile(outStock.toLocaleString('he-IL'), 'אזלו מהמלאי', A('products', 'inventory'), 'exclamation', tracked ? (outStock / tracked) * 100 : 0, 'red')}${tile(products.toLocaleString('he-IL'), `מוצרים מפורסמים · ${users.toLocaleString('he-IL')} משתמשים`, A('products', 'manage'), 'bag', 100, 'teal')}</div>` +
    (await soldCard()) + (await vendorActivityCard()) +
    card('', tabsHtml('dash', [['revenue', 'הכנסות בחודש האחרון', chart], ['finished', 'הזמנות אחרונות שהסתיימו', finishedT], ['recent', 'נצפו לאחרונה', recentT]])) +
    card('לוח שנה', calendar) +
    card('קבצים דיגיטליים', `<p class="mb-1">מוצרים עם קובץ דיגיטלי: <b>${digital.toLocaleString('he-IL')}</b></p><p class="mb-0">מוצרים עם מחיר הורדה בלי קובץ: <b>${missing.toLocaleString('he-IL')}</b> ${btn(A('products', 'manage', { digital: '0' }), 'הצגה', 'btn-light')}</p>`);
}
export const shutdownScreen = () => card('כיבוי האתר', '<div class="alert alert-warning m-0">המסך הזה לא נבנה בכוונה. לפי ההנחיות, "כיבוי האתר" ייבנה רק באישור מפורש של בעל האתר.</div>');
export const googleSearches = async () => { const v = (await db.setting.findUnique({ where: { key: 'gsc_report' } }))?.value; return card('שאילתות חיפוש בגוגל - 60 ימים אחרונים', v ? v : '<div class="adm-note">הדוח נשען על Google Search Console (60 יום). החיבור ל־Search Console API יוגדר בהמשך, עם הרשאה מחשבון הגוגל של האתר. עד אז אפשר לצפות בנתונים ישירות ב־Search Console.</div>'); };
export async function manageImages() {
  return card('ניהול תמונות', `<p>העלאת תמונה לאחסון וקבלת כתובת לשימוש בתוכן (עמודים, מאמרים, קוביות).</p>${fImage('tmp_image', 'תמונה', '', 'media/content')}<div class="form-text">אחרי ההעלאה הכתובת מופיעה בשדה – העתיקו אותה לתוכן.</div>`) + card('הפעלת העלאות לאחסון', `<p>לפני העלאת הקבצים הראשונה יש ללחוץ פעם אחת על הכפתור. הוא מאפשר לדפדפן להעלות קבצים ישירות לאחסון (Bucket).</p><button type="button" class="btn btn-primary" data-act="${AJ('storage', 'cors')}">הפעלת העלאות לאחסון</button>`);
}

// ---------- google analytics events (same table as the legacy screen) ----------
export async function gaEventsScreen() {
  const list = parseGaEvents((await db.setting.findUnique({ where: { key: 'ga_events' } }))?.value);
  const typeName = (t: string) => GA_TYPES.find(([k]) => k === t)?.[1] || t;
  const inp = (n: string, ph = '', type = 'text') => `<input class="form-control form-control-sm" name="${n}" type="${type}" placeholder="${ph}" aria-label="${ph || n}">`;
  const add = [inp('pid', 'מזהה מוצר (ריק = כל המוצרים)', 'number'), `<select class="form-select form-select-sm" name="type" aria-label="סוג">${GA_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`, inp('category', 'Category'), inp('action', 'Action'), inp('label', 'Label'), inp('value', 'Value'), '<button class="btn btn-sm btn-primary">הוספה</button>'];
  const rows = list.map((e, i) => [e.pid ? `<a href="${A('products', 'edit', { id: e.pid })}">${esc(e.pid)}</a>` : '', esc(typeName(e.type)), esc(e.category), esc(e.action), esc(e.label), esc(e.value), actBtn(AJ('googleAnalytics', 'event_delete', i), 'הסרה', 'להסיר את האירוע?')]);
  return card('google analytics events', `<form data-ajax action="${AJ('googleAnalytics', 'event_add')}">${table(['', 'סוג', 'Category', 'Action', 'Label', 'Value', 'פעולות'], [add, ...rows])}</form>
<div class="adm-note mt-2">האירועים נשלחים ל־Google Tag Manager (dataLayer) ול־gtag באתר החי בלבד: "רכישה" בדף התודה אחרי תשלום, "סל קניות" בהוספה לסל. שורה בלי מזהה מוצר חלה על כל המוצרים.</div>`);
}
export async function gaEventAdd(f: FormData) {
  const g = (k: string) => String(f.get(k) || '').trim();
  if (!g('action') && !g('category')) return { status: 'error' as const, message: 'Category או Action חובה' };
  const list = parseGaEvents((await db.setting.findUnique({ where: { key: 'ga_events' } }))?.value);
  list.push({ type: g('type') === 'cart' ? 'cart' : 'purchase', pid: g('pid').replace(/\D/g, ''), category: g('category'), action: g('action'), label: g('label'), value: g('value') } as GaEvent);
  const value = serializeGaEvents(list);
  await db.setting.upsert({ where: { key: 'ga_events' }, update: { value }, create: { key: 'ga_events', value } });
  return { status: 'success' as const, message: 'נוסף', reload: true };
}
export async function gaEventDelete(i: number) {
  const list = parseGaEvents((await db.setting.findUnique({ where: { key: 'ga_events' } }))?.value); list.splice(i, 1);
  const value = serializeGaEvents(list);
  await db.setting.upsert({ where: { key: 'ga_events' }, update: { value }, create: { key: 'ga_events', value } });
  return { status: 'success' as const, message: 'הוסר', reload: true };
}

// top-bar search: orders (number / name / e-mail / phone), products (id / name / מק"ט), users
export async function findAll(q: string) {
  q = q.trim();
  if (!q) return card('חיפוש', '<p class="text-muted m-0">הקלידו מספר הזמנה, שם מוצר, מייל או טלפון בתיבת החיפוש למעלה.</p>');
  const n = /^\d+$/.test(q) ? Number(q) : 0;
  const ci = { contains: q, mode: 'insensitive' as const };
  const [orders, products, users] = await Promise.all([
    db.order.findMany({ where: { OR: [...(n && n < 2147483647 ? [{ id: n }] : []), { orderNumber: { contains: q } }, { AND: orderPerson(q) }] }, orderBy: { id: 'desc' }, take: 20 }),
    db.product.findMany({ where: { OR: [...(n && n < 2147483647 ? [{ id: n }] : []), { name: ci }, { sku: ci }] }, orderBy: { id: 'desc' }, take: 20, select: { id: true, name: true, sku: true, status: true } }),
    db.user.findMany({ where: { OR: [...(n && n < 2147483647 ? [{ id: n }] : []), { AND: userPerson(q) }] }, orderBy: { id: 'desc' }, take: 20, select: { id: true, name: true, email: true, phone: true } }),
  ]);
  const exp = await expressIds();
  return card(`הזמנות (${orders.length})`, table(['מספר הזמנה', 'שם מלא', 'תאריך', 'סה"כ', 'תשלום'], orders.map((o) => [`<a href="${A('orders', 'view', { id: o.id })}">${esc(o.orderNumber || String(o.id))}</a>${expressTag(exp, o)}`, esc(`${o.firstName} ${o.lastName}`), dt(o.createdAt), shekel(o.total), esc(o.paymentStatus)])), btn(A('orders', 'manage', { name: q }), 'בניהול הזמנות', 'btn-light')) +
    card(`מוצרים (${products.length})`, table(['ID', 'שם המוצר', 'מק"ט', 'מצב'], products.map((p) => [String(p.id), `<a href="${A('products', 'edit', { id: p.id })}">${esc(p.name)}</a>`, esc(p.sku), p.status === 1 ? 'פעיל' : 'לא פעיל'])), btn(A('products', 'manage', { name: q }), 'בניהול מוצרים', 'btn-light')) +
    card(`משתמשים (${users.length})`, table(['ID', 'שם', 'מייל', 'טלפון'], users.map((u) => [String(u.id), `<a href="${A('user', 'edit_user', { id: u.id })}">${esc(u.name || '—')}</a>`, `<span dir="ltr">${esc(u.email)}</span>`, `<span dir="ltr">${esc(u.phone)}</span>`])));
}
