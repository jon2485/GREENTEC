import { mailStatusChange, mailTracking } from '../orderMail';
// Orders (A01–A04), users (A37–A40), reports (A41–A48).
import { israelDay } from '../tz';
import { db } from '@/lib/db';
import { grantForOrder, completeOrder } from '@/lib/orders';
import { hashPassword } from '@/lib/auth';
import { A, AJ, esc, card, table, btn, actBtn, form, fText, fArea, fBool, fSelect, fImage, tabs, filterBar, fcol, fcolSel, pager, badge, dt, shekel, num, type Opt } from './ui';
import { PAY_STATUS, PAY_METHODS, USER_TYPES } from './menu';
import { vendorUsers as listVendors, vendorSales, vendorSeen, vendorUnseen, vendorHiddenOrders, hasVendorProducts, VENDOR_TYPES, dmyhm } from '@/lib/vendors';
import { ids } from './products';
import { phoneWaiting, isPhoneWaiting, telLink, doneBtn } from './phoneOrders';
import { isExpress, expressIds, expressTag } from './express';
import { orderPerson, words } from './personSearch';
import { orderStockBtn, lineStock, popStock, recentSale, ranOut } from './stock';
import { SHIP_MODES, toSendWhere, trackBtn, trackCard, doneIds, pickupIds } from './tracking';

const payLabel = (s: string) => PAY_STATUS.find(([k]) => k === s)?.[1] || s;
const payColor: Record<string, string> = { completed: 'success', pending: 'warning', failed: 'danger', cancelled: 'secondary', refunded: 'dark', processing: 'info', 'on-hold': 'secondary' };
const methodLabel = (m: number) => PAY_METHODS.find(([k]) => k === m)?.[1] || String(m);
const str = (v: any) => String(v ?? '').trim();

// ---------- A01 ניהול הזמנות ----------
export async function ordersManage(sp: Record<string, string>, deleted = false) {
  const where: any = { deleted };
  if (sp.oid) where.id = +sp.oid;
  if (sp.onum) where.orderNumber = { contains: sp.onum };
  if (sp.name?.trim()) where.AND = orderPerson(sp.name); // every word, in any order: "משה כהן" is first + last name
  // עיר: ignores spaces/quotes typed differently ("תל אביב" finds "תל-אביב" too: dash and space are interchangeable)
  if (sp.city?.trim()) { const c = sp.city.trim(); const alt = c.includes('-') ? c.replace(/-/g, ' ') : c.replace(/ /g, '-'); where.AND = [...(where.AND || []), { OR: [{ city: { contains: c, mode: 'insensitive' } }, { city: { contains: alt, mode: 'insensitive' } }] }]; }
  if (sp.phone === 'wait') Object.assign(where, phoneWaiting()); // waiting for a call (alert box)
  if (sp.pm) where.paymentMethod = +sp.pm;
  if (sp.ship) where.shippingMethodId = +sp.ship;
  if (sp.ps) where.paymentStatus = sp.ps;
  if (sp.us) where.userStatusId = +sp.us;
  // סוג הזמנה (owner 2026-12-20): orders with something to ship vs download-only
  if (sp.kind === 'physical') where.items = { some: { mode: { in: SHIP_MODES } } };
  // "עוד לא נשלחו" (owner 2026-12-24): paid, something to ship, no tracking link yet
  const [allSt, allShips] = await Promise.all([db.orderStatus.findMany({ select: { id: true, title: true } }), db.shippingMethod.findMany({ select: { id: true, name: true } })]);
  const toSend = toSendWhere(allSt, allShips);
  if (sp.kind === 'tosend' && !deleted) where.AND = [...(where.AND || []), toSend];
  if (sp.kind === 'digital') where.items = { some: {}, none: { mode: { in: SHIP_MODES } } };
  if (sp.from || sp.to) where.createdAt = { ...(sp.from ? { gte: israelDay(sp.from) } : {}), ...(sp.to ? { lte: israelDay(sp.to, true) } : {}) };
  const per = 50; const page = Math.max(1, +sp.page || 1);
  const [rows, total, statuses, ships, cities] = await Promise.all([
    db.order.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * per, take: per, include: { memos: { select: { text: true } }, items: { orderBy: { id: 'asc' }, select: { name: true, quantity: true, mode: true, stockOut: true, productId: true, product: { select: { id: true, name: true, quantity: true, variantsJson: true } } } } } }), db.order.count({ where }), // newest first by date (test orders were renumbered 9,000,000+ and sat on top by id)
    db.orderStatus.findMany({ orderBy: [{ sort: 'asc' }, { id: 'asc' }] }), db.shippingMethod.findMany({ orderBy: { sort: 'asc' } }),
    // the most common cities, as suggestions while typing
    db.order.groupBy({ by: ['city'], where: { deleted, city: { not: '' } }, _count: { city: true }, orderBy: { _count: { city: 'desc' } }, take: 300 }),
  ]);
  const stOpts: Opt[] = statuses.map((s) => [s.id, s.title]);
  const filters = filterBar('orders', deleted ? 'deleted_list' : 'manage', fcol('oid', 'ID', sp.oid, 'number', 'col-6 col-md-1') + fcol('onum', 'מספר הזמנה', sp.onum) + fcol('name', 'שם מלא / מייל / טלפון', sp.name) +
    `<div class="col-6 col-md-2"><label class="form-label small mb-1">עיר</label><input class="form-control form-control-sm" name="city" value="${esc(sp.city || '')}" list="admCities" autocomplete="off"><datalist id="admCities">${[...new Set(cities.map((c) => c.city.trim()))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>` +
    fcolSel('pm', 'שיטת תשלום', sp.pm, PAY_METHODS) + fcolSel('ship', 'שיטת משלוח', sp.ship, ships.map((s) => [s.id, s.name])) + fcolSel('ps', 'מצב תשלום', sp.ps, PAY_STATUS) + fcolSel('us', 'מצב הזמנה', sp.us, stOpts) + fcolSel('kind', 'סוג הזמנה', sp.kind, [['physical', 'פיזיות (משלוח)'], ...(deleted ? [] : [['tosend', 'עוד לא נשלחו'] as Opt]), ['digital', 'דיגיטליות בלבד']]) +
    fcol('from', 'מתאריך', sp.from, 'date') + fcol('to', 'עד תאריך', sp.to, 'date'));
  const qs = Object.fromEntries(Object.entries(sp).filter(([k]) => !['page', 'am', 'ac'].includes(k)));
  const kindLink = (k: string, l: string) => { const q = { ...qs } as Record<string, string>; if (k) q.kind = k; else delete q.kind; return `<a class="btn btn-sm ${(sp.kind || '') === k ? 'btn-primary' : 'btn-light'}" href="${A('orders', deleted ? 'deleted_list' : 'manage', q)}">${l}</a>`; };
  const kinds = `<div class="d-flex gap-2 flex-wrap align-items-center mb-3"><span class="small text-muted">סוג הזמנה:</span>${kindLink('', 'הכל')}${kindLink('physical', 'פיזיות (משלוח)')}${deleted ? '' : kindLink('tosend', `עוד לא נשלחו (${(await db.order.count({ where: toSend })).toLocaleString('he-IL')})`)}${kindLink('digital', 'דיגיטליות בלבד')}${deleted ? '' : '<button type="button" class="btn btn-sm btn-light-primary trk-free" data-ico="1" data-track-free><i class="icon-paper-plane" aria-hidden="true"></i> שליחת מעקב בלי הזמנה</button>'}</div>`;
  // hover an order → the products in it (owner 2026-12-20)
  const MODE_HE: Record<string, string> = { digital: 'הורדה', physical: 'פיזי', both: 'פיזי + הורדה', link: 'פיזי', checkout: 'פיזי' };
  const itemsPop = (o: any) => esc(`<b>מוצרים בהזמנה #${esc(o.orderNumber || String(o.id))}</b>` + (o.items.length ? `<ul>${o.items.map((i: any) => `<li><span class="ord-pop-q">${i.quantity}×</span> ${esc(i.name)}${MODE_HE[i.mode] ? ` <small>(${MODE_HE[i.mode]})</small>` : ''}</li>`).join('')}</ul>` : '<div>אין מוצרים</div>'));
  const shipName = (id: number | null) => ships.find((s) => s.id === id)?.name || '';
  const exp = new Set(ships.filter((s) => isExpress(s.name)).map((s) => s.id)); // express courier: a bright tag and a coloured row
  const done = doneIds(statuses), pick = pickupIds(ships); const trk = (o: any) => trackBtn(o, done, pick);
  // "המלאי אזל" until the stock is filled again
  const outTag = (o: any) => { const x = o.items.filter((i: any) => ranOut(i, i.product) && (!i.product || i.product.quantity === 0)); return x.length ? ` <span data-stk-out="${x.map((i: any) => i.productId || 0).join(',')}">${badge('המלאי אזל', 'danger')}</span>` : ''; };
  // phones / tablets: one compact line per order (the full table stays on desktop)
  const compact = `<div class="ord-list d-lg-none">${rows.length ? rows.map((o) => { const st = statuses.find((x) => x.id === o.userStatusId)?.title || '';
    return `<div class="ord-row${o.paymentStatus === 'completed' ? '' : ' ord-unpaid'}">${deleted ? '' : `<input type="checkbox" class="form-check-input" name="sel" value="${o.id}" form="bulkForm" aria-label="בחירת הזמנה ${o.id}">`}<a class="ord-main" href="${A('orders', 'view', { id: o.id })}"><span class="ord-l1"><b>#${esc(o.orderNumber || String(o.id))}</b>${o.isTest ? ' ' + badge('בדיקה', 'info') : ''}<span class="ord-name cust-link" data-customer="${o.id}" role="button">${esc(`${o.firstName} ${o.lastName}`.trim())}</span><span class="ord-sum">${shekel(o.total)}</span></span><span class="ord-l2">${expressTag(exp, o)}<span>${dt(o.createdAt)}</span>${isPhoneWaiting(o) ? badge('להתקשר ללקוח', 'danger') : ''}${badge(payLabel(o.paymentStatus), payColor[o.paymentStatus] || 'secondary')}${outTag(o)}${st ? `<span class="ord-st">${esc(st)}</span>` : ''}</span></a>${deleted ? actBtn(AJ('orders', 'restore', o.id), 'שחזור', '', 'btn-light-primary') : ''}${trk(o) || orderStockBtn(o) ? `<div class="ord-btns">${trk(o)}${orderStockBtn(o)}</div>` : ''}</div>`; }).join('') : '<div class="text-center text-muted py-4">אין נתונים</div>'}</div>`;
  const list = compact + '<div class="d-none d-lg-block">' + table([deleted ? '' : '<input type="checkbox" class="form-check-input" data-check-all title="בחר הכל" aria-label="בחר הכל">', 'ID', 'מספר הזמנה', 'שם מלא', 'תאריך יצירה', 'סה"כ לתשלום', 'שיטת תשלום', 'משלוחים', 'מצב תשלום', 'מצב הזמנה', 'עיר', 'טלפון', 'פעולות'], rows.map((o) => [
    deleted ? '' : `<input type="checkbox" class="form-check-input" name="sel" value="${o.id}" form="bulkForm">`, `<a href="${A('orders', 'view', { id: o.id })}">${o.id}</a>`, `<a href="${A('orders', 'view', { id: o.id })}" data-items="${itemsPop(o)}">${esc(o.orderNumber || String(o.id))}</a>${o.isTest ? ' ' + badge('בדיקה', 'info') : ''}${outTag(o)}${isPhoneWaiting(o) ? ' ' + badge('להתקשר ללקוח', 'danger') : ''}${expressTag(exp, o)}`,
    `<a href="#" class="cust-link" data-customer="${o.id}" title="פרטי הלקוח וההזמנות הקודמות שלו">${esc(`${o.firstName} ${o.lastName}`.trim() || o.email || 'לקוח')}</a>`, dt(o.createdAt), shekel(o.total), methodLabel(o.paymentMethod), esc(shipName(o.shippingMethodId)) + (trk(o) || orderStockBtn(o) ? `<div class="d-flex flex-wrap gap-1 mt-1">${trk(o)}${orderStockBtn(o)}</div>` : ''),
    badge(payLabel(o.paymentStatus), payColor[o.paymentStatus] || 'secondary'), esc(statuses.find((s) => s.id === o.userStatusId)?.title || ''), esc(o.city), `<span dir="ltr">${esc(o.phone)}</span>`,
    `<div class="d-flex gap-1">${btn(A('orders', 'view', { id: o.id }), 'צפייה', 'btn-light-primary')}${o.userId ? btn(A('user', 'edit_user', { id: o.userId }), 'משתמש', 'btn-light') : ''}${deleted ? actBtn(AJ('orders', 'restore', o.id), 'שחזור', '', 'btn-light-primary') : ''}</div>`,
  ])) + '</div>' + pager(A('orders', deleted ? 'deleted_list' : 'manage', qs), page, Math.ceil(total / per), total);
  const bulk = deleted ? '' : `<form id="bulkForm" data-ajax action="${AJ('orders', 'bulk_status')}" class="d-flex gap-2 align-items-end mb-3 flex-wrap"><label class="form-check mb-1 me-2"><input type="checkbox" class="form-check-input" data-check-all="sel"> <span class="form-check-label">בחר הכל</span></label><div><label class="form-label small mb-1">שינוי סטטוס גורף למסומנים</label><select class="form-select form-select-sm" name="userStatusId"><option value="">— מצב הזמנה —</option>${stOpts.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div><div><select class="form-select form-select-sm" name="paymentStatus"><option value="">— מצב תשלום —</option>${PAY_STATUS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div><button class="btn btn-sm btn-primary">שינוי סטטוס</button></form>`;
  // data-live: these parts are replaced while a filter is being typed (admin.js)
  return card(deleted ? 'הזמנות שנמחקו' : 'ניהול הזמנות', `<div data-live>${kinds}</div>` + filters + bulk + `<div data-live>${list}</div>`);
}
export async function bulkStatus(f: FormData) {
  const sel = f.getAll('sel').map(Number); if (!sel.length) return { status: 'error', message: 'לא סומנו הזמנות' };
  const us = str(f.get('userStatusId')), ps = str(f.get('paymentStatus'));
  if (us) {
    const changed = await db.order.findMany({ where: { id: { in: sel }, NOT: { userStatusId: +us } }, select: { id: true } });
    await db.order.updateMany({ where: { id: { in: sel } }, data: { userStatusId: +us } });
    for (const c of changed) await mailStatusChange(c.id, +us);
  }
  if (ps) for (const id of sel) await setPayment(id, ps);
  return { status: 'success', message: `עודכנו ${sel.length} הזמנות`, reload: true };
}
async function setPayment(id: number, ps: string) {
  const o = await db.order.findUnique({ where: { id } }); if (!o) return;
  if (ps === 'completed' && o.paymentStatus !== 'completed') { await completeOrder(id, o.reference); return; }
  await db.order.update({ where: { id }, data: { paymentStatus: ps } });
  if (ps === 'completed') await grantForOrder(id);
}

// ---------- A02 פרטי הזמנה ----------
export async function orderView(id: number, viewer?: any) {
  const o = await db.order.findUnique({ where: { id }, include: { items: { orderBy: { id: 'asc' } }, memos: { orderBy: { id: 'desc' } }, user: { include: { credits: { orderBy: { id: 'desc' } } } }, grants: { include: { product: { select: { id: true, name: true } } } } } });
  if (!o) return card('פרטי הזמנה', 'ההזמנה לא נמצאה');
  const prods = new Map((await db.product.findMany({ where: { id: { in: o.items.map((i) => i.productId).filter(Boolean) as number[] } }, select: { id: true, name: true, mainImage: true, quantity: true, variantsJson: true } })).map((p) => [p.id, p]));
  const [statuses, ships, templates] = await Promise.all([db.orderStatus.findMany({ orderBy: [{ sort: 'asc' }, { id: 'asc' }] }), db.shippingMethod.findMany(), db.memoTemplate.findMany()]);
  const kv = (rows: [string, string][]) => `<table class="table table-sm adm-kv m-0">${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>`;
  // legacy lines sometimes hold the LINE total in price (qty 4 × ₪30 → price 120): don't multiply those again
  const lineTotal = (i: any) => (o.legacy && i.quantity > 1 && Math.abs(Number(i.price) - Number(i.origPrice) * i.quantity) < 0.01 ? Number(i.price) : Number(i.price) * i.quantity);
  const sub = o.items.reduce((s, i) => s + lineTotal(i), 0);
  const statusTitle = statuses.find((x) => x.id === o.userStatusId)?.title || '';
  const left = card('פרטי הזמנה', kv([['הזמנה #', esc(o.orderNumber || String(o.id))], ['תאריך הזמנה', dt(o.createdAt)], ['מצב תשלום', badge(payLabel(o.paymentStatus), payColor[o.paymentStatus])], ['מצב הזמנה', esc(statusTitle) || '—'], ['סה"כ לתשלום', shekel(o.total)], ['משלוחים', `${esc(ships.find((s) => s.id === o.shippingMethodId)?.name || '')} ${shekel(o.shippingPrice)}`], ...(o.couponCode ? [['קופון', esc(o.couponCode) + (Number(o.discount) ? ` (−${shekel(o.discount)})` : '')] as [string, string]] : [])])) +
    card('פרטי תשלום', form(AJ('orders', 'save_payment', id), `<div class="row"><div class="col-md-6">${fSelect('paymentStatus', 'מצב תשלום', o.paymentStatus, PAY_STATUS)}</div><div class="col-md-6">${fSelect('userStatusId', 'מצב הזמנה', o.userStatusId ?? '', [['', '—'], ...statuses.map((s) => [s.id, s.title] as Opt)])}</div><div class="col-md-6">${fSelect('paymentMethod', 'שיטת תשלום', o.paymentMethod, PAY_METHODS)}</div><div class="col-md-6">${fText('reference', 'אסמכתת התשלום', o.reference)}</div></div><div class="small text-muted mb-2">תאריך תשלום: ${dt(o.paidAt) || '—'}. מעבר ל"הסתיים" יוצר הרשאות הורדה לכל שורה דיגיטלית.</div>`, 'עדכון'));
  const { invoiceMode } = await import('@/lib/greenInvoice'); const im = invoiceMode();
  const invoice = card('חשבונית', o.invoiceNumber
    ? `<p class="m-0">חשבונית מס / קבלה <b dir="ltr">${esc(o.invoiceNumber)}</b>${o.invoiceUrl ? ` · <a href="${esc(o.invoiceUrl)}" target="_blank" rel="noopener">צפייה בחשבונית</a>` : ''}</p>`
    : `${o.invoiceError ? `<div class="small ${/^תצוגה מקדימה תקינה/.test(o.invoiceError) ? 'text-success' : 'text-danger'} mb-2">${esc(o.invoiceError)}</div>` : ''}<p class="small text-muted mb-2">${im === 'off' ? 'חשבונית ירוקה לא מחוברת.' : im === 'preview' ? 'מצב בדיקה: נבנית תצוגה מקדימה בלבד, לא מופקת חשבונית אמיתית.' : o.legacy ? 'הזמנה מהאתר הישן – החשבונית שלה הופקה שם.' : 'חשבונית מופקת אוטומטית אחרי התשלום.'}</p>${im !== 'off' && o.paymentStatus === 'completed' ? actBtn(AJ('orders', 'invoice', id), im === 'live' ? 'הפקת חשבונית עכשיו' : 'בדיקת חשבונית (תצוגה מקדימה)', im === 'live' ? 'להפיק חשבונית מס / קבלה אמיתית להזמנה הזו ולשלוח אותה ללקוח?' : '', 'btn-light-primary') : ''}${im !== 'off' ? ` <a class="btn btn-sm btn-light" target="_blank" href="/admin/invoice-preview/${id}">PDF לדוגמה</a>` : ''}`);
  const fld = (list: string[]) => `<div class="row">${list.map((x) => { const [k, l] = x.split(':'); return `<div class="col-md-6">${fText(k, l, (o as any)[k])}</div>`; }).join('')}</div>`;
  const right = form(AJ('orders', 'save_customer', id), card('פרטי לקוח', fld(['firstName:שם פרטי', 'lastName:שם משפחה', 'email:מייל', 'phone:טלפון']) + (o.userId ? `<p class="small mb-0">משתמש: <a href="${A('user', 'edit_user', { id: o.userId })}">#${o.userId} ${esc(o.user?.email || '')}</a></p>` : '<p class="small text-muted mb-0">הזמנת אורח</p>')) + card('פרטי משלוח', fld(['address:כתובת', 'houseNumber:מספר בית', 'apartment:דירה', 'floor:קומה', 'city:עיר', 'zip:מיקוד', 'country:ארץ'])), 'שמירת פרטים');
  // shipping label (owner 2026-12-20): ready to copy / print, in the owner's own layout
  const lblPhone = (v: string) => { let d = String(v || '').replace(/[^\d+]/g, ''); if (d.startsWith('+972')) d = '0' + d.slice(4); else if (d.startsWith('972') && d.length === 12) d = '0' + d.slice(3); return /^0\d{9}$/.test(d) ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}` : String(v || '').trim(); };
  // the address field often holds the whole address ("street, 3/47, city, Israel, zip") – keep only street + number, as in the template
  const lblNorm = (x: string) => x.replace(/[\s"'`׳״.-]+/g, '').toLowerCase();
  const lblDrop = new Set([o.city, o.zip, o.country, 'ישראל', 'Israel', 'IL'].filter(Boolean).map(lblNorm));
  const lblStreet0 = o.address.split(',').map((x) => x.trim()).filter((x) => x && !lblDrop.has(lblNorm(x)) && !(/^\d{5,7}$/.test(x.replace(/\s/g, ''))))
    .join(' ');
  const lblStreet = (await import('@/lib/format')).streetLine({ ...o, address: lblStreet0 });
  const lblText = ['לכבוד:', `${o.firstName} ${o.lastName}`.trim(), lblStreet, [o.city.trim(), o.zip.trim()].filter(Boolean).join(' , '), (o.country || 'ישראל').trim(), ...(o.phone ? [`נייד - ${lblPhone(o.phone)}`] : []), '', 'מאת:', 'גרינטק', 'תא דואר 592', 'נס ציונה , 7410402', 'ישראל', 'נייד - 050-8666-800'].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  const label = o.address.trim() || o.city.trim() ? card('תווית משלוח', `<pre id="ordLabel" class="adm-label" dir="rtl">${esc(lblText)}</pre><div class="d-flex gap-2"><button type="button" class="btn btn-sm btn-primary" data-copy="#ordLabel">העתקה</button><button type="button" class="btn btn-sm btn-light" data-print-label="#ordLabel">הדפסה</button></div>`) : '';
  const custNotes = card('הערות לקוח', o.notes ? `<div>${esc(o.notes).replace(/\n/g, '<br>')}</div>` : '<p class="text-muted small mb-0">אין הערות</p>');
  const itemRow = (i: any) => `<tr data-row><td>${i.productId && prods.get(i.productId)?.mainImage ? `<img src="${esc(prods.get(i.productId)!.mainImage)}" class="adm-thumb-sm" alt="" loading="lazy">` : ''}</td><td><input type="hidden" name="it_id" value="${i.id ?? ''}"><input type="hidden" name="it_pid" value="${i.productId ?? ''}">${i.productId ? `<a href="${A('products', 'edit', { id: i.productId })}">#${i.productId}</a>` : 'חופשי'}</td><td><textarea class="form-control form-control-sm adm-itname" name="it_name" rows="${Math.max(2, Math.ceil(String(i.name || '').length / 34))}">${esc(i.name)}</textarea>${ranOut(i, prods.get(i.productId)) ? `<div class="mt-1">${badge('המלאי אזל בעקבות הזמנה זו', 'danger')}</div>` : ''}${lineStock(i, prods.get(i.productId))}</td><td><input class="form-control form-control-sm" name="it_sku" value="${esc(i.sku)}" style="width:90px"></td><td><select class="form-select form-select-sm" name="it_mode" style="width:110px">${[['', '—'], ['digital', 'הורדה'], ['physical', 'פיזי'], ['both', 'פיזי+הורדה']].map(([k, l]) => `<option value="${k}"${i.mode === k ? ' selected' : ''}>${l}</option>`).join('')}</select></td><td><input type="number" class="form-control form-control-sm" name="it_qty" value="${i.quantity}" style="width:70px"></td><td><input type="number" step="0.01" class="form-control form-control-sm" name="it_orig" value="${Number(i.origPrice)}" style="width:90px"></td><td><input type="number" step="0.01" class="form-control form-control-sm" name="it_price" value="${Number(i.price)}" style="width:90px"></td><td><select class="form-select form-select-sm" name="it_exists" style="width:100px"><option value="1">קיים</option><option value="0"${i.exists ? '' : ' selected'}>לא קיים</option></select></td><td class="text-center">${i.id ? `<input type="checkbox" class="form-check-input" data-vendor-hide="${i.id}" aria-label="לא להציג לאמן" title="לא להציג לאמן: השורה לא תיכלל בדוח האמן ולא תופיע באזור האישי שלו"${i.vendorHidden ? ' checked' : ''}>` : ''}</td><td><button type="button" class="btn btn-sm btn-light-danger" data-remove-row>×</button></td></tr>`;
  const lines = card('סל קניות', `<form data-ajax action="${AJ('orders', 'save_items', id)}"><div class="table-responsive"><table class="table align-middle adm-table"><thead><tr><th>תמונה</th><th>מוצר</th><th>שם</th><th>מק"ט</th><th>סוג</th><th>כמות</th><th>מחיר מקורי</th><th>מחיר</th><th>סטטוס</th><th title="שורה מסומנת לא תיכלל בדוח האמן ולא תופיע באזור האישי שלו">לא להציג לאמן</th><th></th></tr></thead><tbody data-rows="items">${o.items.map(itemRow).join('')}</tbody></table></div>
    <template data-tpl="items">${itemRow({ id: '', productId: '', name: '', sku: '', mode: '', quantity: 1, origPrice: 0, price: 0, exists: true })}</template>
    <div class="d-flex gap-2 flex-wrap align-items-start"><button type="button" class="btn btn-sm btn-light" data-add-row="items">+ שורה חופשית</button><div style="min-width:320px" data-picker data-picker-single="additem"><input type="hidden" name="addProducts" value=""><div class="adm-chips"></div><input type="search" class="form-control form-control-sm" placeholder="+ הוספת מוצר (חיפוש)..." data-picker-q><div class="adm-picker-res list-group"></div></div></div>
    <div class="mt-3">${fBool('recalc', 'לחשב מחדש את סה״כ ההזמנה', false)}</div>${kv([['סכום ביניים', shekel(sub)], ['משלוחים', shekel(o.shippingPrice)], ...(Number(o.discount) ? [['הנחה', '−' + shekel(o.discount)] as [string, string]] : []), ['סה"כ לתשלום', `<b>${shekel(o.total)}</b>`]])}<div class="adm-savebar"><button class="btn btn-primary">שמירת שורות</button></div></form>`);
  const memos = card('הערות הזמנה', `<form data-ajax action="${AJ('orders', 'add_memo', id)}"><select class="form-select form-select-sm mb-2" data-memo-tpl><option value="">— תבנית —</option>${templates.map((t) => `<option value="${esc(t.template)}">${esc(t.name)}</option>`).join('')}</select>${fArea('text', 'הערה חדשה', '', 3)}<div class="form-check mb-2"><input class="form-check-input" type="checkbox" name="notify" value="1" id="memoNotify"><label class="form-check-label small" for="memoNotify">לשלוח את ההערה ללקוח במייל</label></div><button class="btn btn-sm btn-primary">הוספה</button></form><hr>${o.memos.map((m) => `<div class="adm-memo"><div class="small text-muted">${dt(m.createdAt)}</div><div>${esc(m.text).replace(/\n/g, '<br>')}</div></div>`).join('') || '<p class="text-muted small">אין הערות</p>'}`);
  const ua = String(o.userAgent || '');
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '—';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '—';
  const track = card('Client', kv([['IP', esc(o.ip)], ['דפדפן', browser], ['עמוד נחיתה', `<span dir="ltr">${esc(o.landingPage)}</span>`], ['אתר מפנה', `<span dir="ltr">${esc(o.referrer)}</span>`]])) + card('OS', kv([['מערכת הפעלה', os], ['User agent', `<span class="small" dir="ltr">${esc(ua)}</span>`]]));
  const credits = card('זיכויים', o.user?.credits?.length ? table(['תאריך', 'הוזן', 'הערה'], o.user.credits.map((c: any) => [dt(c.createdAt), shekel(c.amount), esc(c.note)])) : '<p class="text-muted small mb-0">אין זיכויים ללקוח</p>');
  const pack = await (await import('@/lib/packs')).packBlock(viewer, { orderId: id }); // the same button the customer gets (5+ albums)
  const files = card('קבצים', pack + (o.grants.length ? table(['מוצר', 'הרשאת הורדה מתאריך'], o.grants.map((g: any) => [g.product ? `<a href="${A('products', 'edit', { id: g.product.id })}">${esc(g.product.name)}</a>` : '#' + g.productId, dt(g.createdAt)])) : '<p class="text-muted small">אין קבצים להורדה בהזמנה הזו</p>') + (o.email && o.grants.length ? `<div class="mt-3">${actBtn(AJ('orders', 'send_files', id), 'שליחה', 'לשלוח ללקוח מייל עם הקישור להורדות?', 'btn-primary')}</div>` : ''));
  const tools = btn(A('orders', 'manage'), 'חזרה', 'btn-light') + btn(A('orders', 'customer_view', { id }), 'צפייה כלקוח', 'btn-light-primary') + (o.deleted ? actBtn(AJ('orders', 'restore', id), 'שחזור', '', 'btn-light-primary') : actBtn(AJ('orders', 'delete', id), 'הסרה', 'להעביר את ההזמנה להזמנות שנמחקו?'));
  // contact from the phone in one tap: call, WhatsApp (Israeli numbers → 972…), e-mail
  const ph = String(o.phone || '').replace(/[^\d+]/g, '');
  const wa = ph ? (ph.startsWith('+') ? ph.slice(1) : ph.startsWith('0') ? '972' + ph.slice(1) : ph) : '';
  const contact = (ph ? `<a class="btn btn-sm btn-light" href="tel:${esc(ph)}"><i class="icon-phone"></i> חיוג</a><a class="btn btn-sm btn-light" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener"><i class="icon-bubble"></i> וואטסאפ</a>` : '') + (o.email ? `<a class="btn btn-sm btn-light" href="mailto:${esc(o.email)}"><i class="icon-envelope"></i> מייל</a>` : '');
  const expressBox = isExpress(ships.find((s) => s.id === o.shippingMethodId)?.name) ? '<div class="adm-express-box" role="alert"><i class="icon-rocket" aria-hidden="true"></i><b>משלוח אקספרס</b><span>ההזמנה הזו נשלחת עם שליח</span></div>' : '';
  const phoneBox = isPhoneWaiting(o) ? `<div class="alert alert-danger d-flex gap-3 align-items-center flex-wrap mb-3" role="alert"><i class="icon-phone"></i><b class="me-auto">הלקוח בחר תשלום בטלפון וממתין לשיחה: <span dir="ltr">${esc(o.phone)}</span></b><span class="d-flex gap-2">${telLink(o.phone)}${doneBtn(o.id)}</span></div>` : '';
  const outs = o.items.filter((i) => ranOut(i, prods.get(i.productId || 0)));
  const stockAlert = outs.length ? `<div class="alert alert-danger d-flex gap-2 align-items-start mb-3" role="alert"><i class="icon-exclamation"></i><div><b>המלאי אזל בעקבות הזמנה זו</b><ul class="mb-0 mt-1 ps-0" style="list-style:none">${outs.map((i) => `<li>${i.productId ? `<a href="${A('products', 'edit', { id: i.productId })}">${esc(i.name)}</a>` : esc(i.name)} – הכמות במלאי ירדה ל־0${lineStock(i, prods.get(i.productId || 0))}</li>`).join('')}</ul></div></div>` : '';
  return `<div class="adm-orderhead"><h2 class="h4 m-0">הזמנה #${o.id} ${badge(payLabel(o.paymentStatus), payColor[o.paymentStatus])}</h2><div class="adm-orderhead-sub">${esc(`${o.firstName} ${o.lastName}`)} · ${shekel(o.total)} · ${dt(o.createdAt)}</div><div class="adm-orderhead-tools">${contact}${tools}</div></div>` + expressBox + phoneBox + stockAlert + tabs('ord', [
    ['details', 'פרטים', `<div class="row"><div class="col-lg-6">${left}${invoice}</div><div class="col-lg-6">${trackCard(o, pickupIds(ships))}${label}${right}${custNotes}</div></div>`],
    ['items', `מוצרים <span class="badge text-bg-light ms-1">${o.items.length}</span>`, lines],
    ['memos', 'הערות הזמנה', memos], ['info', 'מידע', track], ['credits', 'זיכויים', credits], ['files', 'קבצים', files],
  ]);
}
export async function orderSavePayment(id: number, f: FormData) {
  const before = await db.order.findUnique({ where: { id }, select: { userStatusId: true } });
  const newStatus = str(f.get('userStatusId')) ? +str(f.get('userStatusId')) : null;
  await db.order.update({ where: { id }, data: { userStatusId: str(f.get('userStatusId')) ? +str(f.get('userStatusId')) : null, paymentMethod: +str(f.get('paymentMethod')) || 5, reference: str(f.get('reference')) } });
  await setPayment(id, str(f.get('paymentStatus')));
  const mailed = newStatus && newStatus !== before?.userStatusId ? await mailStatusChange(id, newStatus) : false;
  return { status: 'success', message: 'ההזמנה עודכנה' + (mailed ? ' · נשלח מייל ללקוח' : ''), reload: true };
}
export async function orderSaveCustomer(id: number, f: FormData) {
  const data: any = {}; for (const k of ['firstName', 'lastName', 'email', 'phone', 'address', 'houseNumber', 'apartment', 'floor', 'city', 'zip', 'country']) data[k] = str(f.get(k));
  if (f.has('trackingCode')) data.trackingCode = str(f.get('trackingCode')); // the link has its own card now (tracking.ts)
  const before = await db.order.findUnique({ where: { id }, select: { trackingCode: true } });
  await db.order.update({ where: { id }, data });
  const mailed = data.trackingCode && data.trackingCode !== (before?.trackingCode || '') ? await mailTracking(id) : false;
  return { status: 'success', message: 'הפרטים נשמרו' + (mailed ? ' · קישור המעקב נשלח ללקוח במייל' : '') };
}
export async function orderSaveItems(id: number, f: FormData) {
  const g = (k: string) => f.getAll(k).map(String);
  const iid = g('it_id'), pid = g('it_pid'), nm = g('it_name'), sku = g('it_sku'), mode = g('it_mode'), qty = g('it_qty'), orig = g('it_orig'), pr = g('it_price'), ex = g('it_exists');
  const keep = iid.filter(Boolean).map(Number);
  const ops: any[] = [db.orderItem.deleteMany({ where: { orderId: id, id: { notIn: keep.length ? keep : [0] } } })];
  nm.forEach((n, i) => {
    const data = { name: n || 'שורה', sku: sku[i] || '', mode: mode[i] || '', modeLocked: true, quantity: Math.max(1, +qty[i] || 1), origPrice: +orig[i] || 0, price: +pr[i] || 0, exists: ex[i] !== '0', productId: pid[i] ? +pid[i] : null };
    ops.push(iid[i] ? db.orderItem.update({ where: { id: +iid[i] }, data }) : db.orderItem.create({ data: { ...data, orderId: id } }));
  });
  for (const p of await db.product.findMany({ where: { id: { in: ids(f.get('addProducts')) } } })) {
    const price = Number(p.digitalPrice ?? p.bothPrice ?? p.physicalPrice ?? p.newPrice ?? p.price ?? 0);
    ops.push(db.orderItem.create({ data: { orderId: id, productId: p.id, name: p.name, sku: p.sku, mode: p.digitalPrice != null ? 'digital' : 'physical', quantity: 1, origPrice: price, price } }));
  }
  await db.$transaction(ops);
  if (f.getAll('recalc').includes('1')) {
    const o = await db.order.findUnique({ where: { id }, include: { items: true } });
    if (o) await db.order.update({ where: { id }, data: { total: Math.max(0, o.items.filter((i) => i.exists).reduce((s, i) => s + (o.legacy && i.quantity > 1 && Math.abs(Number(i.price) - Number(i.origPrice) * i.quantity) < 0.01 ? Number(i.price) : Number(i.price) * i.quantity), 0) + Number(o.shippingPrice) - Number(o.discount)) } });
  }
  await grantForOrder(id);
  return { status: 'success', message: 'השורות נשמרו', reload: true };
}
export async function orderCustomerView(id: number, viewer?: any) {
  const o = await db.order.findUnique({ where: { id }, include: { items: { include: { product: { select: { id: true, name: true, mainImage: true, digitalFile: true, onlyDigital: true, bundleItems: { include: { product: { select: { id: true, name: true, digitalFile: true } } } } } } } } } });
  if (!o) return card('צפייה כלקוח', 'לא נמצא');
  // the same order page the customer sees (lib/orderView.ts)
  const { orderDetailHtml } = await import('@/lib/orderView');
  return card(`ההזמנה כפי שהלקוח רואה אותה · #${o.id}`, await orderDetailHtml(o as any, { viewer }), btn(A('orders', 'view', { id }), 'חזרה להזמנה', 'btn-light'));
}

export async function abandonedCarts() {
  const rows = await db.abandonedCart.findMany({ orderBy: { updatedAt: 'desc' }, take: 500 });
  const us = await db.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter((x): x is number => !!x) } }, select: { id: true, name: true } });
  return card(`עגלות נטושות (${rows.length})`, table(['id', 'מוצרים', 'שם', 'שם משתמש', 'תאריך', ''], rows.map((c) => { let items: any[] = []; try { items = JSON.parse(c.items); } catch {} return [String(c.id), items.map((x) => esc(x.name || x.id)).join('<br>'), c.userId ? `<a href="${A('user', 'edit_user', { id: c.userId })}">${esc(us.find((u) => u.id === c.userId)?.name || '#' + c.userId)}</a>` : '', `<span dir="ltr">${esc(c.email)}</span>`, dt(c.updatedAt), actBtn(AJ('orders', 'remove_cart', c.id), 'הסרה', 'לרוקן את העגלה?')]; })));
}

// ---------- משתמשים ----------
export async function usersManage(sp: Record<string, string>) {
  const where: any = {};
  if (sp.uid) where.id = +sp.uid; if (sp.email) where.email = { contains: sp.email, mode: 'insensitive' }; if (sp.name?.trim()) where.AND = words(sp.name).map((w) => ({ name: { contains: w, mode: 'insensitive' } })); if (sp.phone) where.phone = { contains: sp.phone }; if (sp.type) where.type = +sp.type;
  const per = 50; const page = Math.max(1, +sp.page || 1);
  const [rows, total] = await Promise.all([db.user.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * per, take: per }), db.user.count({ where })]);
  const qs = Object.fromEntries(Object.entries(sp).filter(([k]) => !['page', 'am', 'ac'].includes(k)));
  return card('ניהול משתמשים', filterBar('user', 'manage', fcol('uid', 'ID', sp.uid, 'number', 'col-4 col-md-1') + fcol('email', 'שם משתמש (כתובת מייל)', sp.email) + fcol('name', 'שם מלא', sp.name) + fcol('phone', 'טלפון', sp.phone) + fcolSel('type', 'סוג', sp.type, USER_TYPES)) + '<div data-live>' +
    table(['ID', 'שם משתמש (כתובת מייל)', 'שם מלא', 'טלפון', 'סוג', 'פעיל', 'last active', 'תאריך הרשמה', 'פעולות'], rows.map((u) => [String(u.id), `<span dir="ltr">${esc(u.email)}</span>`, esc(u.name), `<span dir="ltr">${esc(u.phone)}</span>`, esc(USER_TYPES.find(([k]) => k === u.type)?.[1] || u.type), u.active ? '✓' : '✗', dt(u.lastSeen), dt(u.createdAt, false), btn(A('user', 'edit_user', { id: u.id }), 'כרטיס', 'btn-light-primary')])) +
    pager(A('user', 'manage', qs), page, Math.ceil(total / per), total) + '</div>', btn(AJ('user', 'export') + '?' + new URLSearchParams(qs as any).toString(), 'ייצוא', 'btn-light') + ' ' + btn(A('admin', 'createUser'), 'הוספת משתמש'));
}
export async function userEdit(id: number, sp: Record<string, string> = {}) {
  const u = await db.user.findUnique({ where: { id }, include: { orders: { orderBy: { id: 'desc' }, take: 100 }, credits: { orderBy: { id: 'desc' } }, grants: { include: { product: { select: { id: true, name: true } } }, orderBy: { id: 'desc' } } } });
  if (!u) return card('כרטיס משתמש', 'לא נמצא');
  const exp = await expressIds();
  const bal = u.credits.reduce((s, c) => s + Number(c.amount), 0);
  const info = form(AJ('user', 'save', id), `<div class="row"><div class="col-md-6">${fText('email', 'שם משתמש (כתובת מייל)', u.email, 'email')}</div><div class="col-md-3">${fText('firstName', 'שם פרטי', String(u.name || '').trim().split(/\s+/)[0] || '')}</div><div class="col-md-3">${fText('lastName', 'שם משפחה', String(u.name || '').trim().split(/\s+/).slice(1).join(' '))}</div><div class="col-md-6">${fText('phone', 'טלפון', u.phone)}</div><div class="col-md-6">${fText('birthday', 'יום הולדת', u.birthday)}</div><div class="col-md-6">${fSelect('type', 'סוג משתמש', u.type, USER_TYPES)}</div><div class="col-md-6"><label class="form-label">קבוצות</label><input type="hidden" name="groupsSent" value="1"><label class="form-check"><input class="form-check-input" type="checkbox" name="grp" value="1"${String(u.groups || '').split(',').includes('1') ? ' checked' : ''}> משתמשים שרכשו</label></div></div>${fBool('active', 'פעיל', u.active)}${fArea('note', 'הערה', u.note, 3)}<div class="row"><div class="col-md-6">${fText('password', 'סיסמא חדשה (ריק = ללא שינוי)', '', 'password', 'autocomplete="new-password"')}</div><div class="col-md-6">${fText('password2', 'סיסמא חדשה (שוב)', '', 'password', 'autocomplete="new-password"')}</div></div>`);
  const stTitles = new Map((await db.orderStatus.findMany({ select: { id: true, title: true } })).map((x) => [x.id, x.title]));
  const orders = table(['מספר הזמנה', 'שם מלא', 'תאריך יצירה', 'סה"כ לתשלום', 'מצב תשלום', 'מצב הזמנה'], u.orders.map((o) => [`<a href="${A('orders', 'view', { id: o.id })}" dir="ltr">${esc(o.orderNumber || String(o.id))}</a>${expressTag(exp, o)}`, esc(`${o.firstName} ${o.lastName}`.trim()), dt(o.createdAt), shekel(o.total), badge(payLabel(o.paymentStatus), payColor[o.paymentStatus]), esc(stTitles.get(o.userStatusId as number) || '')]));
  const credits = `<p>יתרה: <b>${shekel(bal)}</b></p>` + table(['הזמנה', 'הוזן', 'כמות', 'כמות שנותרה', 'הערה'], (() => { let run = bal; return u.credits.map((c) => { const left = run; run -= Number(c.amount); return [c.orderId ? `<a href="${A('orders', 'view', { id: c.orderId })}">${c.orderId}</a>` : '', dt(c.createdAt), shekel(c.amount), shekel(left), esc(c.note)]; }); })()) +
    `<form data-ajax action="${AJ('user', 'add_credit', id)}" class="row g-2 align-items-end"><div class="col-md-3"><input type="number" step="0.01" class="form-control form-control-sm" name="amount" placeholder="סכום (שלילי = חיוב)" required></div><div class="col-md-2"><input type="number" class="form-control form-control-sm" name="orderId" placeholder="הזמנה"></div><div class="col-md-4"><input class="form-control form-control-sm" name="note" placeholder="הערה"></div><div class="col-auto"><button class="btn btn-sm btn-primary">הוספת זיכוי</button></div></form>`;
  const grants = table(['מוצר', 'הזמנה', 'תאריך', ''], u.grants.map((g) => [`<a href="${A('products', 'edit', { id: g.productId })}">${esc(g.product.name)}</a>`, g.orderId ? `<a href="${A('orders', 'view', { id: g.orderId })}">${g.orderId}</a>` : 'ידני', dt(g.createdAt, false), actBtn(AJ('user', 'remove_grant', g.id), 'ביטול', 'לבטל את הרשאת ההורדה?')])) +
    `<form data-ajax action="${AJ('user', 'add_grant', id)}"><div data-picker><input type="hidden" name="products" value=""><div class="adm-chips"></div><input type="search" class="form-control form-control-sm mt-2" placeholder="הענקת הורדה ידנית – חיפוש מוצר..." data-picker-q><div class="adm-picker-res list-group"></div></div><button class="btn btn-sm btn-primary mt-2">הענקת הרשאה</button></form>`;
  // "הזמנות ספק" – as in the legacy user card: every paid sale line of the products linked to this user
  let supplierTab: { total: number; html: string } | null = null;
  if (VENDOR_TYPES.includes(u.type) || (await hasVendorProducts(id))) {
    // sp_unseen=1: only the orders he has not seen yet (the number on the dashboard links here)
    const seenMap = await vendorSeen([id]); const seen = seenMap.get(id); const counted = await vendorUnseen(seenMap); const fresh = counted?.get(id) || { orders: 0, lines: 0 };
    const off = sp.sp_hidden === '1'; const offOrders = await vendorHiddenOrders(id); // sp_hidden=1: the orders marked "לא להציג לספק"
    const only = !off && sp.sp_unseen === '1' && !!seen;
    const vs = await vendorSales(id, { page: +sp.sp_page || 1, per: 200, from: sp.sp_from, to: sp.sp_to, after: only ? seen!.since : null, hidden: off });
    const first = vs.total - (vs.page - 1) * vs.per;
    const rows = vs.items.map((it, i) => [String(first - i), `<a href="${A('orders', 'view', { id: it.order.id })}" dir="ltr">${esc(it.order.orderNumber || String(it.order.id))}</a>`, `<span dir="ltr">${dmyhm(it.order.paidAt || it.order.createdAt)}</span>`, esc(it.name) + (it.order.isTest ? ' ' + badge('בדיקה', 'info') : ''), String(it.quantity), num(it.price),
      `<input type="checkbox" class="form-check-input" data-supplier-item="${it.id}" aria-label="שולם לספק" title="שולם לספק"${it.supplierStatus ? ' checked disabled' : ''}>`,
      // both states are in the page; admin.js switches every line of the order at once (admin.css .vs-cell)
      `<span class="vs-cell${it.vendorHidden ? ' is-off' : ''}" data-vs-order="${it.order.id}" data-vs-user="${id}"><button type="button" class="btn btn-sm btn-light vs-hide" data-ico="1" data-vs-set="1">לא להציג לספק</button><span class="vs-tag">לא מוצגת לספק</span><button type="button" class="btn btn-sm btn-light-primary vs-show" data-ico="1" data-vs-set="0">להציג שוב</button></span>`]);
    const qs = (p: number) => A('user', 'edit_user', { id, sp_page: p, sp_from: sp.sp_from || '', sp_to: sp.sp_to || '', ...(only ? { sp_unseen: 1 } : {}), ...(off ? { sp_hidden: 1 } : {}) }) + '#supplier';
    const nav = vs.pages > 1 ? `<div class="d-flex gap-2 align-items-center my-2">${vs.page > 1 ? `<a class="btn btn-sm btn-light" href="${qs(vs.page - 1)}">הקודם</a>` : ''}<span class="small">עמוד ${vs.page} מתוך ${vs.pages}</span>${vs.page < vs.pages ? `<a class="btn btn-sm btn-light" href="${qs(vs.page + 1)}">הבא</a>` : ''}</div>` : '';
    const filter = `<form method="get" action="/admin#supplier" class="row g-2 align-items-end mb-2"><input type="hidden" name="am" value="user"><input type="hidden" name="ac" value="edit_user"><input type="hidden" name="id" value="${id}"><div class="col-auto"><label class="form-label small mb-1">מתאריך</label><input type="date" class="form-control form-control-sm" name="sp_from" value="${esc(sp.sp_from || '')}"></div><div class="col-auto"><label class="form-label small mb-1">עד תאריך</label><input type="date" class="form-control form-control-sm" name="sp_to" value="${esc(sp.sp_to || '')}"></div><div class="col-auto"><button class="btn btn-sm btn-primary">סינון</button></div><div class="col-auto">${btn(A('ProductsDigitalDownloads', 'pdd_statistics', { vendor: id, from: sp.sp_from || '', to: sp.sp_to || '' }), 'דוח לפי תאריכים (PDF / Excel)', 'btn-light')}</div></form>`;
    const when = !seen ? '' : seen.why === 'sales' ? `הצפייה האחרונה שלו במכירות: <span dir="ltr">${dmyhm(seen.sales)}</span>` : seen.why === 'login' ? `לא נרשמה לו צפייה במכירות. נספר מאז הכניסה האחרונה שלו לאתר: <span dir="ltr">${dmyhm(seen.login)}</span>` : seen.why === 'log' ? 'הוא נכנס לאתר אבל לא פתח את המכירות. נספר מ־21.12.2026, תחילת הרישום' : 'הוא עוד לא נכנס לאתר. נספר מ־17.12.2026, יום עליית האתר';
    const N = (n: number, one: string, many: string) => (n === 1 ? one : `${n.toLocaleString('he-IL')} ${many}`);
    const card1 = (extra: Record<string, number>, label: string, cls: string) => btn(A('user', 'edit_user', { id, ...extra }) + '#supplier', label, cls);
    const allBtn = card1({}, 'כל ההזמנות שלו', 'btn-light');
    const offBtn = offOrders ? card1({ sp_hidden: 1 }, `הזמנות שלא מוצגות לספק (${offOrders.toLocaleString('he-IL')})`, 'btn-light') : '';
    const strip = (title: string, small: string, btns: string) => `<div class="adm-unseen"><div>${title}<div class="small">${small}</div></div><div class="d-flex flex-wrap gap-2">${btns}</div></div>`;
    // data-vs: these parts are refreshed from the server after a "לא להציג לספק" click (admin.js)
    const bar = off ? strip(`<b>${offOrders ? `${N(offOrders, 'הזמנה אחת', 'הזמנות')} שלא ${offOrders === 1 ? 'מוצגת' : 'מוצגות'} לספק` : 'אין הזמנות שמוסתרות מהספק'}</b>`, 'הן לא מופיעות באזור האישי שלו ולא בדוח, ולא נספרות בהזמנות שעוד לא ראה.', allBtn)
      : only ? strip(`<b>${!counted ? 'הזמנות שהספק עוד לא ראה' : fresh.orders ? `${N(fresh.orders, 'הזמנה אחת', 'הזמנות')} שהספק עוד לא ראה` : 'אין הזמנות שהספק עוד לא ראה'}</b>${fresh.lines > fresh.orders ? ` <span>(${fresh.lines.toLocaleString('he-IL')} שורות מוצר)</span>` : ''}`, when, allBtn + offBtn)
      : fresh.orders || offOrders ? `<div class="d-flex flex-wrap gap-2 mb-2">${fresh.orders ? card1({ sp_unseen: 1 }, `רק הזמנות שהספק עוד לא ראה (${fresh.orders.toLocaleString('he-IL')})`, 'btn-light-primary') : ''}${offBtn}</div>` : '';
    supplierTab = { total: vs.total, html: `<div data-vs="bar">${bar}</div><p class="fw-bold mb-2" data-vs="count">מכירות של המוצרים המקושרים למשתמש הזה (${vs.total.toLocaleString('he-IL')})</p>` + filter + `<p class="small text-muted mb-2"><span data-vs="qty">${vs.qty.toLocaleString('he-IL')}</span> יחידות. סימון "סטטוס" = ההזמנה שולמה לספק. הסימון נשמר מיד ואינו ניתן לביטול, כמו במערכת הישנה.</p>` + nav + table(['#', 'מספר הזמנה', 'תאריך תשלום', 'מוצר', 'כמות', 'מחיר', 'סטטוס', 'הצגה לספק'], rows) + nav };
  }
  // the legacy user card: tabs חשבון אישי · הזמנות · זיכויים · הזמנות ספק · sms (+ הרשאות הורדה of the new site).
  // A link ending in #supplier opens the supplier's sales directly (admin.js opens the tab named in the address).
  const sms = `<div class="adm-note mb-3">שליחת SMS תופעל בשלב מאוחר יותר, עם ספק SMS שיאושר על ידי הבעלים.</div>${fArea('content', 'תוכן', '', 3)}<button type="button" class="btn btn-primary" disabled>שליחה</button>`;
  return `<div class="d-flex justify-content-between mb-3"><h2 class="h4">כרטיס משתמש #${u.id} · ${esc(u.name || u.email)}</h2>${btn(A('user', 'manage'), 'חזרה', 'btn-light')}</div>` + card('', tabs('usr', [
    ['account', 'חשבון אישי', info],
    ['orders', `הזמנות <span class="badge text-bg-light ms-1">${u.orders.length}</span>`, orders],
    ['credits', 'זיכויים', credits],
    ...(supplierTab ? [['supplier', `הזמנות ספק <span class="badge text-bg-light ms-1" data-vs="badge">${supplierTab.total.toLocaleString('he-IL')}</span>`, supplierTab.html] as [string, string, string]] : []),
    ['sms', 'sms', sms],
    ['grants', `הרשאות הורדה <span class="badge text-bg-light ms-1">${u.grants.length}</span>`, grants],
  ]));
}
export async function userSave(id: number, f: FormData) {
  const email = str(f.get('email')).toLowerCase(); if (!email) return { status: 'error', message: 'מייל חובה' };
  const old = id ? await db.user.findUnique({ where: { id }, select: { name: true, groups: true } }) : null;
  let name = f.has('firstName') ? `${str(f.get('firstName'))} ${str(f.get('lastName'))}`.trim() : str(f.get('name'));
  if (old && name === String(old.name || '').trim().split(/\s+/).join(' ')) name = old.name; // no-op save keeps the stored spelling
  const otherGroups = String(old?.groups || '').split(',').map((x) => x.trim()).filter((x) => x && x !== '1');
  const groups = f.has('groupsSent') ? [...otherGroups, ...f.getAll('grp').map(String)].join(',') : str(f.get('groups'));
  const groupsOut = old && groups.split(',').sort().join(',') === String(old.groups || '').split(',').map((x) => x.trim()).filter(Boolean).sort().join(',') ? old.groups : groups;
  const data: any = { email, name, phone: str(f.get('phone')), birthday: str(f.get('birthday')), type: +str(f.get('type')) || 0, groups: groupsOut, note: str(f.get('note')), active: f.getAll('active').includes('1') };
  const pw = String(f.get('password') || ''); if (pw) { if (pw.length < 8) return { status: 'error', message: 'סיסמה – לפחות 8 תווים' }; if (f.has('password2') && pw !== String(f.get('password2') || '')) return { status: 'error', message: 'הסיסמה החדשה ואימות הסיסמה אינם זהים' }; data.passwordHash = hashPassword(pw); }
  if (await db.user.findFirst({ where: { email, NOT: id ? { id } : undefined } })) return { status: 'error', message: 'המייל כבר קיים במערכת' };
  if (id) { await db.user.update({ where: { id }, data }); return { status: 'success', message: 'נשמר' }; }
  if (!pw) return { status: 'error', message: 'יש להזין סיסמה' };
  const u = await db.user.create({ data }); return { status: 'success', message: 'המשתמש נוצר', redirect: A('user', 'edit_user', { id: u.id }) };
}
export const createUser = () => card('הוספת משתמש', form(AJ('user', 'save', 0), fText('email', 'שם משתמש (כתובת מייל)', '', 'email', 'required') + fText('password', 'סיסמא חדשה', '', 'password', 'required autocomplete="new-password"') + fSelect('type', 'סוג', 0, USER_TYPES) + `<div class="row"><div class="col-md-6">${fText('firstName', 'שם פרטי', '')}</div><div class="col-md-6">${fText('lastName', 'שם משפחה', '')}</div></div>` + '<input type="hidden" name="active" value="1">'));
export const profile = (u: any) => { // as the legacy "הפרופיל שלי": מידע אישי · שינוי סיסמא · תמונה
  const [first, ...rest] = String(u.name || '').trim().split(/\s+/);
  const personal = fText('email', 'שם משתמש (כתובת מייל)', u.email, 'email', 'required') + `<div class="row"><div class="col-md-6">${fText('firstName', 'שם פרטי', first || '')}</div><div class="col-md-6">${fText('lastName', 'שם משפחה', rest.join(' '))}</div></div>`;
  const pw = fText('oldPassword', 'סיסמא עדכנית', '', 'password', 'autocomplete="current-password"') + fText('password', 'סיסמא חדשה', '', 'password', 'autocomplete="new-password"') + fText('password2', 'סיסמא חדשה (שוב)', '', 'password', 'autocomplete="new-password"') + '<div class="form-text mt-n2 mb-3">להשארת הסיסמה הקיימת – להשאיר ריק.</div>';
  const img = fImage('avatar', 'תמונה', u.avatar || '', `media/admins/${u.id}`);
  return card('הפרופיל שלי', form(AJ('admin', 'profile'), tabs('prof', [['p1', 'מידע אישי', personal], ['p2', 'שינוי סיסמא', pw], ['p3', 'תמונה', img]])));
};

// ---------- דוחות ----------
// A46 – same as the legacy report: every PAID line of a digital album (download / album + download) of a manufacturer
// or a vendor user, by payment date – the basis for artists' royalties. "תצוגה" shows the lines; ticked lines are left out of the PDF / Excel.
export async function digitalSales(sp: Record<string, string>) {
  const vendors = String(sp.vendor || '').split(',').map(Number).filter((n) => n > 0);
  const pWhere: any = {}; if (+sp.sup) pWhere.suppliers = { some: { supplierId: +sp.sup } }; if (vendors.length) pWhere.vendorUserId = { in: vendors };
  const paid: any = {}; if (sp.from) paid.gte = israelDay(sp.from); if (sp.to) paid.lte = israelDay(sp.to, true);
  const ex = new Set(String(sp.ex || '').split(',').map(Number).filter((n) => n > 0));
  const items = await db.orderItem.findMany({
    where: { mode: { in: ['digital', 'both'] }, vendorHidden: false, order: { paymentStatus: 'completed', deleted: false, ...(process.env.STAGING === '1' ? {} : { isTest: false }), ...(sp.from || sp.to ? { paidAt: paid } : {}) }, ...(+sp.sup || vendors.length ? { product: pWhere } : {}) },
    include: { order: { select: { id: true, orderNumber: true, paidAt: true } }, product: { select: { id: true, sku: true } } }, orderBy: { order: { paidAt: 'asc' } }, take: 20000,
  });
  return items.map((i) => ({ line: i.id, name: i.name, id: i.productId || 0, sku: i.product?.sku || i.sku, qty: i.quantity, price: Number(i.price), paidAt: i.order.paidAt, order: i.order.orderNumber || String(i.order.id), orderId: i.order.id, excluded: ex.has(i.id) }));
}
export async function reportDigital(sp: Record<string, string>, fmt: '' | 'csv' | 'print' = '') {
  const rows = await digitalSales(sp);
  const keep = rows.filter((r) => !r.excluded);
  const d = (x: Date | null) => (x ? new Date(x).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }).replace(',', '') : '');
  const sum = keep.reduce((a, r) => a + r.price * r.qty, 0), qty = keep.reduce((a, r) => a + r.qty, 0);
  if (fmt === 'csv') return '\ufeffשם,id,מק"ט,כמות,מחיר,תאריך תשלום,מספר הזמנה\n' + keep.map((r) => [r.name, r.id, r.sku, r.qty, r.price.toFixed(2), d(r.paidAt), r.order].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n') + `\n"סה""כ",,,${qty},${sum.toFixed(2)},,`;
  const sup = +sp.sup ? (await db.supplier.findUnique({ where: { id: +sp.sup }, select: { name: true } }))?.name || '' : '';
  const head = `<tr><th>שם</th><th>id</th><th>מק"ט</th><th>כמות</th><th>מחיר</th><th>תאריך תשלום</th><th>מספר הזמנה</th></tr>`;
  const line = (r: any) => `<td>${esc(r.name)}</td><td>${r.id || ''}</td><td dir="ltr">${esc(r.sku)}</td><td>${r.qty}</td><td>${r.price.toFixed(2)}</td><td>${d(r.paidAt)}</td><td dir="ltr">${esc(r.order)}</td>`;
  if (fmt === 'print') return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>קבצים דיגיטליים${sup ? ' – ' + esc(sup) : ''}</title><style>body{font-family:Arial,sans-serif;margin:24px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccc;padding:5px 7px;text-align:right}th{background:#f2f2f2}h1{font-size:18px}</style></head><body onload="print()"><h1>קבצים דיגיטליים${sup ? ' – ' + esc(sup) : ''}</h1><p>${sp.from ? 'מתאריך ' + esc(sp.from) + ' ' : ''}${sp.to ? 'עד תאריך ' + esc(sp.to) : ''}</p><table><thead>${head}</thead><tbody>${keep.map((r) => '<tr>' + line(r) + '</tr>').join('')}<tr><th>סה"כ</th><th></th><th></th><th>${qty}</th><th>${sum.toFixed(2)}</th><th></th><th></th></tr></tbody></table></body></html>`;
  const [sups, vendorUsers] = await Promise.all([db.supplier.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }), listVendors()]);
  const vSel = new Set(String(sp.vendor || '').split(','));
  const show = sp.show === '1';
  const tbl = show ? `<div class="mb-2 small text-muted">${rows.length} שורות · סה"כ ${qty} יח' · ${shekel(sum)}. שורה מסומנת לא תיכלל בקובץ.</div><div class="table-responsive"><table class="table table-sm table-hover align-middle"><thead><tr><th><input type="checkbox" class="form-check-input" data-exclude-all title="סימון הכל"></th>${head.slice(4)}</thead><tbody>${rows.map((r) => `<tr><td><input type="checkbox" class="form-check-input" data-exclude-row value="${r.line}"${r.excluded ? ' checked' : ''}></td>${line(r).replace(`<td>${esc(r.name)}</td>`, `<td><a href="${A('orders', 'view', { id: r.orderId })}">${esc(r.name)}</a></td>`)}</tr>`).join('')}</tbody></table></div>` : '';
  const f = `<form method="get" action="${AJ('ProductsDigitalDownloads', 'export')}" target="_blank" data-digital-report>
<div class="row mb-3"><label class="col-md-2 col-form-label">מתאריך:</label><div class="col-md-4"><input type="date" class="form-control" name="from" value="${esc(sp.from || '')}"></div></div>
<div class="row mb-3"><label class="col-md-2 col-form-label">עד תאריך:</label><div class="col-md-4"><input type="date" class="form-control" name="to" value="${esc(sp.to || '')}"></div></div>
<div class="row mb-3"><label class="col-md-2 col-form-label">יצרן:</label><div class="col-md-4"><select class="form-select" name="sup"><option value="0">בחר</option>${sups.map((s) => `<option value="${s.id}"${+sp.sup === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div></div>
<div class="row mb-3"><label class="col-md-2 col-form-label">משתמש ספק:</label><div class="col-md-4"><select class="form-select" name="vendor" multiple size="4">${vendorUsers.map((v) => `<option value="${v.id}"${vSel.has(String(v.id)) ? ' selected' : ''}>${esc(v.name || v.email)}</option>`).join('')}</select></div></div>
<input type="hidden" name="ex" value="${esc(sp.ex || '')}"><hr><div class="text-center"><label class="form-check-label"><input type="checkbox" class="form-check-input" data-digital-show${show ? ' checked' : ''}> &nbsp;תצוגה</label></div>${tbl}<hr>
<div class="row"><div class="col-md-2"></div><div class="col-md-10 d-flex gap-2"><button class="btn btn-primary" name="format" value="print">Pdf</button><button class="btn btn-primary" name="format" value="csv">Excel</button></div></div></form>`;
  return card('קבצים דיגיטליים', f);
}
export async function reportSearches() {
  const rows = await db.searchLog.groupBy({ by: ['term'], where: { createdAt: { gte: new Date(Date.now() - 92 * 864e5) } }, _sum: { count: true }, _max: { createdAt: true }, orderBy: { _sum: { count: 'desc' } }, take: 2000 });
  return card('שאילתות חיפוש באתר - 3 חודשים אחרונים', table(['שם', 'כמות', 'חיפוש אחרון'], rows.map((r) => [esc(r.term), String(r._sum.count || 0), dt(r._max.createdAt)])));
}
export async function reportWishlist() {
  const rows = await db.wishlist.groupBy({ by: ['productId'], _count: { _all: true }, orderBy: { _count: { productId: 'desc' } }, take: 1000 });
  const ps = await db.product.findMany({ where: { id: { in: rows.map((r) => r.productId) } }, select: { id: true, name: true } });
  return card('רשימת משאלות', table(['מוצר', 'כמות'], rows.map((r) => [`<a href="${A('products', 'edit', { id: r.productId })}">${esc(ps.find((p) => p.id === r.productId)?.name || r.productId)}</a>`, String(r._count._all)])));
}
export async function reportOrderStats(sp: Record<string, string>) {
  const since = new Date(Date.now() - 92 * 864e5); // legacy: the best sellers of the last 3 months
  const rows = await db.orderItem.groupBy({ by: ['productId', 'name'], where: { order: { paymentStatus: 'completed', deleted: false, paidAt: { gte: since } } }, _sum: { quantity: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 300 });
  const [count, sum] = await Promise.all([db.order.count({ where: { paymentStatus: 'completed', deleted: false } }), db.order.aggregate({ where: { paymentStatus: 'completed', deleted: false }, _sum: { total: true } })]);
  return card('סטטיסטיקה', `<p>הזמנות ששולמו (סה"כ): <b>${count}</b> · מחזור: <b>${shekel(sum._sum.total || 0)}</b></p><h3 class="h6 mt-3">המוצרים הנמכרים ביותר (3 חודשים אחרונים)</h3>` + table(['שם', 'כמות'], rows.map((r) => [r.productId ? `<a href="${A('products', 'edit', { id: r.productId })}">${esc(r.name)}</a>` : esc(r.name), String(r._sum.quantity)])));
}
export async function reportProducts() {
  // as the legacy report: the last 90 days – views, added to cart, wishlist (per-day counters), orders and paid purchases
  const { daysAgo } = await import('@/lib/productStats');
  const from = daysAgo(89), since = new Date(Date.now() - 90 * 864e5);
  const days = await db.productStatDay.groupBy({ by: ['productId'], where: { day: { gte: from } }, _sum: { views: true, carts: true, wishes: true }, orderBy: { _sum: { views: 'desc' } }, take: 300 });
  const ids2 = days.map((s) => s.productId);
  const [ps, orders, paidLines] = await Promise.all([
    db.product.findMany({ where: { id: { in: ids2 } }, select: { id: true, name: true, sku: true } }),
    db.orderItem.groupBy({ by: ['productId'], where: { productId: { in: ids2 }, order: { createdAt: { gte: since }, deleted: false } }, _count: { _all: true } }),
    db.orderItem.findMany({ where: { productId: { in: ids2 }, order: { paymentStatus: 'completed', deleted: false, paidAt: { gte: since } } }, select: { productId: true, quantity: true, price: true } }),
  ]);
  const bought = new Map<number, { q: number; t: number }>();
  for (const l of paidLines) { const b = bought.get(l.productId!) || { q: 0, t: 0 }; b.q += l.quantity; b.t += Number(l.price) * l.quantity; bought.set(l.productId!, b); }
  return card('סטטיסטיקת מוצרים', '<h4 class="h6 mb-3">90 ימים אחרונים</h4>' + table(['שם המוצר', 'מק"ט', 'צפיות', 'סל קניות', 'רשימת משאלות', 'הזמנות', 'רכישות', 'סה"כ לתשלום'], days.map((s) => { const p = ps.find((x) => x.id === s.productId); const b = bought.get(s.productId); return [p ? `<a href="${A('products', 'edit', { id: p.id })}">${esc(p.name)}</a>` : String(s.productId), `<span dir="ltr">${esc(p?.sku || '')}</span>`, String(s._sum.views || 0), String(s._sum.carts || 0), String(s._sum.wishes || 0), String(orders.find((o) => o.productId === s.productId)?._count._all || 0), String(b?.q || 0), shekel(b?.t || 0)]; })));
}
// A42 – legacy filters: registration, last visit, number of orders, last order; export to Excel (CSV)
export async function userOrdersRows(sp: Record<string, string>) {
  const range = (a?: string, b?: string) => (a || b ? { ...(a ? { gte: israelDay(a) } : {}), ...(b ? { lte: israelDay(b, true) } : {}) } : undefined);
  const where: any = {}; const reg = range(sp.reg_from, sp.reg_to); if (reg) where.createdAt = reg; const seen = range(sp.seen_from, sp.seen_to); if (seen) where.lastSeen = seen;
  const users = await db.user.findMany({ where, orderBy: { id: 'desc' }, select: { id: true, name: true, email: true, createdAt: true, lastSeen: true, _count: { select: { orders: true } }, orders: { orderBy: { id: 'desc' }, take: 1, select: { createdAt: true } } } });
  const lo = range(sp.last_from, sp.last_to);
  return users.filter((u) => (sp.n_from === undefined || sp.n_from === '' || u._count.orders >= +sp.n_from) && (sp.n_to === undefined || sp.n_to === '' || u._count.orders <= +sp.n_to) &&
    (!lo || (u.orders[0] && (!lo.gte || u.orders[0].createdAt >= lo.gte) && (!lo.lte || u.orders[0].createdAt <= lo.lte))));
}
export async function reportUserOrders(sp: Record<string, string>) {
  const per = 100; const page = Math.max(1, +sp.page || 1);
  const all = await userOrdersRows(sp); const rows = all.slice((page - 1) * per, page * per);
  const qs = Object.fromEntries(Object.entries(sp).filter(([k, v]) => !['page', 'am', 'ac', 'pam'].includes(k) && v));
  const filters = filterBar('user', 'orders_reports', fcol('reg_from', 'הרשמה מתאריך', sp.reg_from, 'date') + fcol('reg_to', 'הרשמה עד', sp.reg_to, 'date') + fcol('seen_from', 'גלישה אחרונה מ', sp.seen_from, 'date') + fcol('seen_to', 'גלישה אחרונה עד', sp.seen_to, 'date') +
    fcol('n_from', 'הזמנות מ', sp.n_from, 'number', 'col-6 col-md-1') + fcol('n_to', 'הזמנות עד', sp.n_to, 'number', 'col-6 col-md-1') + fcol('last_from', 'הזמנה אחרונה מ', sp.last_from, 'date') + fcol('last_to', 'הזמנה אחרונה עד', sp.last_to, 'date'));
  return card('הזמנות משתמשים', filters + `<div class="mb-2">${btn(AJ('user', 'orders_export') + '?' + new URLSearchParams(qs as any).toString(), 'ייצוא', 'btn-light')} <span class="small text-muted">${all.length} משתמשים</span></div>` +
    table(['ID', 'משתמש', 'הרשמה', 'גלישה אחרונה', 'הזמנות', 'הזמנה אחרונה'], rows.map((u) => [String(u.id), `<a href="${A('user', 'edit_user', { id: u.id })}">${esc(u.name || u.email)}</a>`, dt(u.createdAt, false), dt(u.lastSeen), String(u._count.orders), dt(u.orders[0]?.createdAt, false)])) +
    pager(A('user', 'orders_reports', qs), page, Math.ceil(all.length / per), all.length));
}
export async function reportCampaigns(sp: Record<string, string> = {}) {
  const camps = await db.campaign.findMany(sp.id ? { where: { id: +sp.id } } : undefined);
  const rows: string[][] = [];
  for (const c of camps) { if (!c.code) continue; const os = await db.order.findMany({ where: { landingPage: { contains: c.code }, paymentStatus: 'completed' }, take: 200, orderBy: { id: 'desc' } }); for (const o of os) rows.push([esc(c.name), `<a href="${A('orders', 'view', { id: o.id })}">${o.id}</a>`, dt(o.paidAt), shekel(o.total)]); }
  return card('סטטיסטיקה', `<p class="small text-muted">הזמנות ששולמו שעמוד הנחיתה שלהן מכיל את קוד הקמפיין.</p>` + table(['קמפיינים', 'מספר הזמנה', 'תאריך תשלום', 'סה"כ לתשלום'], rows));
}

// ---------- סטטוס הזמנה: סידור מחדש ----------
export async function statusReorder() {
  const rows = await db.orderStatus.findMany({ orderBy: [{ sort: 'asc' }, { id: 'asc' }] });
  const tr = rows.map((s) => `<tr data-row><td class="adm-drag">☰</td><td>${s.id}<input type="hidden" name="sid" value="${s.id}"></td><td>${esc(s.title)}</td><td><button type="button" class="btn btn-sm btn-light" data-move="up" aria-label="למעלה">▲</button> <button type="button" class="btn btn-sm btn-light" data-move="down" aria-label="למטה">▼</button></td></tr>`).join('');
  return card('סטטוס הזמנה · סידור מחדש', `<p class="text-muted small">גררו או השתמשו בחיצים. הסדר קובע את סדר הסטטוסים בכל הרשימות.</p><form data-ajax action="${AJ('orders', 'save_status_order')}"><div class="table-responsive"><table class="table align-middle adm-table"><thead><tr><th></th><th>ID</th><th>שם</th><th>סדר</th></tr></thead><tbody data-rows="items" data-sortable>${tr}</tbody></table></div><div class="adm-savebar"><button class="btn btn-primary px-4">שמירת הסדר</button></div></form>`, btn(A('orders', 'user_order_status'), 'חזרה', 'btn-light'));
}
export async function statusReorderSave(f: FormData) {
  const order = f.getAll('sid').map(Number);
  await db.$transaction(order.map((id, i) => db.orderStatus.update({ where: { id }, data: { sort: i + 1 } })));
  return { status: 'success', message: 'הסדר נשמר' };
}

// orders list → click the customer's name (owner 2026-12-21): his details + every earlier order, in a popup.
// The same customer = the same account, or the same e-mail / phone on guest orders.
export async function customerCard(orderId: number) {
  const o = await db.order.findUnique({ where: { id: orderId }, include: { user: true } });
  if (!o) return { status: 'error', message: 'ההזמנה לא נמצאה' };
  const email = o.email.trim(), phone = o.phone.replace(/\D/g, '');
  const or: any[] = [];
  if (o.userId) or.push({ userId: o.userId });
  if (email) or.push({ email: { equals: email, mode: 'insensitive' } });
  if (phone.length >= 9) or.push({ phone: { contains: phone.slice(-9) } }, { phone: o.phone.trim() });
  const [orders, statuses] = await Promise.all([
    db.order.findMany({ where: { deleted: false, OR: or.length ? or : [{ id: o.id }] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100, include: { items: { orderBy: { id: 'asc' }, select: { name: true, quantity: true, mode: true, productId: true, product: { select: { id: true, name: true, quantity: true, variantsJson: true } } } } } }),
    db.orderStatus.findMany(),
  ]);
  const u = o.user || (email ? await db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } }) : null);
  const exp = await expressIds();
  const paid = orders.filter((x) => x.paymentStatus === 'completed' && !x.isTest);
  const sum = paid.reduce((a, x) => a + Number(x.total), 0);
  const MODE_HE: Record<string, string> = { digital: 'הורדה', physical: 'פיזי', both: 'פיזי + הורדה', link: 'פיזי', checkout: 'פיזי' };
  const addr = [[o.address, o.houseNumber].filter(Boolean).join(' '), o.apartment ? `דירה ${o.apartment}` : '', o.floor ? `קומה ${o.floor}` : '', o.city, o.zip, o.country && o.country !== 'ישראל' ? o.country : ''].filter(Boolean).join(', ');
  const row = (k: string, v: string) => v ? `<tr><th>${k}</th><td>${v}</td></tr>` : '';
  const tel = o.phone ? `<a href="tel:${esc(o.phone)}" dir="ltr">${esc(o.phone)}</a>` : '';
  const wa = phone ? ` <a class="ms-2" target="_blank" rel="noopener" href="https://wa.me/${phone.startsWith('0') ? '972' + phone.slice(1) : phone}">וואטסאפ</a>` : '';
  const details = `<table class="cust-tbl">${row('שם', esc(`${o.firstName} ${o.lastName}`.trim()))}${row('מייל', email ? `<a href="mailto:${esc(email)}" dir="ltr">${esc(email)}</a>` : '')}${row('טלפון', tel + wa)}${row('כתובת', esc(addr))}${u ? row('חשבון באתר', `<a href="${A('user', 'edit_user', { id: u.id })}">כרטיס משתמש #${u.id}</a> · ${esc(USER_TYPES.find(([k]) => k === u.type)?.[1] || String(u.type))} · נרשם ${dt(u.createdAt, false)}${u.lastSeen ? ` · פעיל לאחרונה ${dt(u.lastSeen, false)}` : ''}${u.note ? `<div class="small text-muted mt-1">הערה: ${esc(u.note)}</div>` : ''}`) : row('חשבון באתר', 'רכישה כאורח (ללא חשבון)')}</table>`;
  const stats = `<div class="cust-stats"><div><b>${orders.length}</b><span>הזמנות</span></div><div><b>${paid.length}</b><span>שולמו</span></div><div><b>${shekel(sum)}</b><span>סה"כ ששולם</span></div><div><b>${orders.length ? dt(orders[orders.length - 1].createdAt, false) : ''}</b><span>הזמנה ראשונה</span></div></div>`;
  const list = `<div class="cust-orders">${orders.map((x) => `<div class="cust-ord${x.id === o.id ? ' cur' : ''}"><div class="cust-ord-h"><a href="${A('orders', 'view', { id: x.id })}"><b>#${esc(x.orderNumber || String(x.id))}</b></a>${x.id === o.id ? ' <small>(ההזמנה הזו)</small>' : ''}${x.isTest ? ' ' + badge('בדיקה', 'info') : ''}${expressTag(exp, x)}<span>${dt(x.createdAt)}</span><span class="ms-auto"><b>${shekel(x.total)}</b></span>${badge(payLabel(x.paymentStatus), payColor[x.paymentStatus] || 'secondary')}${(() => { const st = statuses.find((t) => t.id === x.userStatusId)?.title; return st ? `<span class="cust-st">${esc(st)}</span>` : ''; })()}</div><ul>${x.items.map((i) => { const st = recentSale(x) ? popStock(i) : ''; return `<li${st ? ' class="has-stk"' : ''}><span><span class="ord-pop-q">${i.quantity}×</span> ${esc(i.name)}${MODE_HE[i.mode] ? ` <small>(${MODE_HE[i.mode]})</small>` : ''}</span>${st}</li>`; }).join('') || '<li>אין מוצרים</li>'}</ul></div>`).join('')}</div>`;
  return { status: 'success', message: '', html: `<h5 class="cust-title">${esc(`${o.firstName} ${o.lastName}`.trim() || email || 'לקוח')}</h5>${details}${stats}<h6 class="cust-sub">כל ההזמנות${orders.length >= 100 ? ' (100 האחרונות)' : ''}</h6>${list}` };
}
