// TEMPORARY (migration): the customers, orders, carts and "שולם לספק" ticks of the legacy site, sent in batches from the
// owner's own browser (logged in to the legacy admin) straight into the database – same code as the admin import screen
// (lib/legacyPersonal.ts), so nothing passes through files, logs or the repo. Protected by MIGRATION_TOKEN.
// POST {kind: users|orders|carts|supplierPaid, records: [...], dry?: bool} → {report, preview}. GET → counts for checking.
// Delete together with the other /api/migrate routes after the move to the new site.
import { db } from '@/lib/db';
import { json, preflight, tokenOk, tokenFrom, readBody, cors } from '@/lib/migrate';
import { NextResponse } from 'next/server';
import { importUsers, importOrders, importCarts, importSupplierPaid, importLineModes, importUsersGone, importOrdersGone } from '@/lib/legacyPersonal';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;
export const OPTIONS = preflight;

export async function POST(req: Request) {
  const body = await readBody(req);
  if (!tokenOk(tokenFrom(req, body))) return json(req, { error: 'unauthorized' }, 401);
  const kind = String(body?.kind || ''); const recs = body?.records; const dry = !!body?.dry;
  if (!Array.isArray(recs) || recs.length > 1000) return json(req, { error: 'bad batch' }, 400);
  if (kind === 'legacyProduct') { // a product added on the legacy site after the catalog copy: created with its legacy id (catalog data only)
    const out: any[] = [];
    for (const r of recs) {
      const id = +r.id; const urlPath = String(r.urlPath || '');
      if (!id || !urlPath.startsWith('/') || !r.name) { out.push({ id, error: 'bad record' }); continue; }
      if (await db.product.findUnique({ where: { id }, select: { id: true } })) { out.push({ id, error: 'id taken' }); continue; }
      if (await db.product.findFirst({ where: { urlPath }, select: { id: true } })) { out.push({ id, error: 'urlPath taken' }); continue; }
      if (dry) { out.push({ id, dry: true }); continue; }
      const num = (v: any) => (v === '' || v == null ? null : Number(v));
      await db.product.create({ data: {
        id, name: String(r.name), urlPath, content: String(r.content || ''), sku: String(r.sku || ''), status: num(r.status) ?? 1,
        quantity: num(r.quantity), price: num(r.price), newPrice: num(r.newPrice), weight: num(r.weight), releaseYear: num(r.releaseYear),
        attributes: JSON.stringify(r.attributes || {}), mainImage: String(r.mainImage || ''), metaTitle: String(r.metaTitle || ''),
        metaDescription: String(r.metaDescription || ''), metaKeywords: String(r.metaKeywords || ''), purchaseModes: String(r.purchaseModes || 'none'),
        robots: 'all', vendorLegacyId: num(r.vendorLegacyId),
        categories: { create: (r.categories || []).map((c: any) => ({ categoryId: +c })) },
        suppliers: { create: (r.suppliers || []).map((c: any) => ({ supplierId: +c })) },
        shortContent: String(r.shortContent || ''),
        images: { create: (r.images || []).map((u: any, i: number) => ({ url: String(u), sort: i })) },
      } as any });
      out.push({ id, created: true });
    }
    return json(req, { products: out });
  }
  if (kind === 'productCategory') { // owner-requested: add a product to more categories: [{productId, categoryId}] (adds only, never removes)
    const out: any[] = [];
    for (const r of recs) {
      const productId = +r.productId, categoryId = +r.categoryId;
      if (!(await db.category.findUnique({ where: { id: categoryId }, select: { id: true } }))) { out.push({ productId, categoryId, error: 'unknown category' }); continue; }
      const x = await db.productCategory.upsert({ where: { productId_categoryId: { productId, categoryId } }, update: {}, create: { productId, categoryId } }).then(() => ({ productId, categoryId, ok: true })).catch((e: any) => ({ productId, categoryId, error: String(e.message).slice(0, 80) }));
      out.push(x);
    }
    return json(req, { rows: out });
  }
  if (kind === 'supplierOrder') { // owner-requested order on an artist page: [{supplierId, productId, pinned?, sort?}]
    const out: any[] = [];
    for (const r of recs) { const data: any = {}; if ('pinned' in r) data.pinned = !!r.pinned; if ('sort' in r) data.sort = Math.trunc(Number(r.sort) || 0);
      const x = await db.productSupplier.update({ where: { productId_supplierId: { productId: +r.productId, supplierId: +r.supplierId } }, data, select: { productId: true, pinned: true, sort: true } }).catch((e: any) => ({ productId: r.productId, error: String(e.message).slice(0, 80) }));
      out.push(x); }
    return json(req, { rows: out });
  }
  if (kind === 'setting') { // owner-requested setting change (allow-listed keys only)
    const out: any[] = [];
    for (const r of recs) { const key = String(r.key || ''); if (!['orders_email', 'email'].includes(key)) { out.push({ key, error: 'not allowed' }); continue; }
      const value = String(r.value ?? '').trim(); if (value && !value.split(/\s*,\s*/).every((v) => /^[^\s@,]+@[^\s@,]+\.[a-z]{2,}$/i.test(v))) { out.push({ key, error: 'bad e-mail' }); continue; }
      await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } }); out.push({ key, ok: true }); }
    return json(req, { settings: out });
  }
  if (kind === 'productPrices') { // owner-requested price fix on a product made on the new site (ids ≥ 20000 only): the 3 prices + onlyDigital + description / meta description
    const out: any[] = []; const num = (v: any) => (v === null || v === '' ? null : Number.isFinite(+v) && +v >= 0 ? +v : undefined);
    for (const r of recs) {
      const id = +r.id; const onlyPrice = Object.keys(r).every((k) => ['id', 'price', 'newPrice', 'content', 'shortContent', 'metaDescription'].includes(k)); // price / description of any product (owner-requested, after go-live)
      if (!(id >= 20000) && !onlyPrice) { out.push({ id, error: 'only new-site products' }); continue; }
      const data: any = {}; for (const k of ['digitalPrice', 'physicalPrice', 'bothPrice', 'price', 'newPrice']) if (k in r) { const v = num(r[k]); if (v === undefined) { out.push({ id, error: 'bad ' + k }); continue; } data[k] = v; }
      if ('onlyDigital' in r) data.onlyDigital = !!r.onlyDigital;
      for (const k of ['content', 'shortContent', 'metaDescription', 'metaTitle']) if (typeof r[k] === 'string') data[k] = r[k];
      const u = await db.product.update({ where: { id }, data, select: { id: true, price: true, newPrice: true, digitalPrice: true, physicalPrice: true, bothPrice: true, onlyDigital: true, metaDescription: true, metaTitle: true } }).catch((e: any) => ({ id, error: String(e.message).slice(0, 80) }));
      out.push(u);
    }
    return json(req, { products: out });
  }
  if (kind === 'renumber') { // move products to other ids: [{ from, to? }] (no "to" = next id from 20000 up, the new site's own range)
    // legacy ids must stay free for the legacy catalog (orders / supplier lines / grants are matched by legacy product id)
    const out: any[] = [];
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Product"','id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM "Product" WHERE id >= 20000), 19999), true)`);
      for (const r of recs) {
        const from = +r.from; const ex = await tx.product.findUnique({ where: { id: from }, select: { id: true, name: true } }); if (!ex) { out.push({ from, error: 'not found' }); continue; }
        let to = +r.to || 0;
        if (to && await tx.product.findUnique({ where: { id: to }, select: { id: true } })) { out.push({ from, to, error: 'target taken' }); continue; }
        if (!to) to = Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT nextval(pg_get_serial_sequence('"Product"','id')) AS n`))[0].n);
        if (dry) { out.push({ from, to, name: ex.name, dry: true }); continue; }
        await tx.$executeRawUnsafe(`UPDATE "Product" SET id = $1 WHERE id = $2`, to, from); // FKs cascade on update
        for (const t of ['ProductStat', 'ProductStatDay', 'DownloadLog']) await tx.$executeRawUnsafe(`UPDATE "${t}" SET "productId" = $1 WHERE "productId" = $2`, to, from);
        out.push({ from, to, name: ex.name });
      }
      await tx.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Product"','id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM "Product" WHERE id >= 20000), 19999), true)`);
    });
    return json(req, { moved: out });
  }
  if (kind === 'orderDiff') { // live legacy list reduced to id/pay/status/total → ids to re-read (no personal data in or out)
    const { orderDiff } = await import('@/lib/legacyPersonal');
    const out = await orderDiff(recs); const why: Record<string, number> = {}; for (const o of out) why[o.why] = (why[o.why] || 0) + 1;
    return json(req, { checked: recs.length, ids: out.map((o) => o.id), why });
  }
  if (kind === 'stock') { // live legacy stock: [{ id, q }] (q '' = unlimited); dry = report only
    const ids = recs.map((r: any) => +r.id).filter(Boolean);
    const cur = new Map((await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, quantity: true } })).map((p) => [p.id, p.quantity]));
    const changes: { id: number; from: number | null; to: number | null }[] = [];
    for (const r of recs) { const id = +r.id; if (!cur.has(id)) continue; const s = String(r.q ?? '').trim(); const to = s === '' ? null : Math.trunc(Number(s)); if (s !== '' && !Number.isFinite(to)) continue; const from = cur.get(id) ?? null; if (from !== to) changes.push({ id, from, to }); }
    if (!dry) for (const c of changes) await db.product.update({ where: { id: c.id }, data: { quantity: c.to } });
    return json(req, { checked: recs.length, known: cur.size, changed: changes.length, sample: changes.slice(0, 15) });
  }
  const res = kind === 'users' ? await importUsers(recs, dry) : kind === 'orders' ? await importOrders(recs, dry) : kind === 'carts' ? await importCarts(recs[0], dry) : kind === 'supplierPaid' ? await importSupplierPaid(recs, dry) : kind === 'lineModes' ? await importLineModes(recs, dry) : kind === 'usersGone' ? await importUsersGone(recs, dry) : kind === 'ordersGone' ? await importOrdersGone(recs, dry) : null;
  if (!res) return json(req, { error: 'unknown kind' }, 400);
  // the report has counts and reasons only; previews (personal data) are returned only for dry runs
  return json(req, dry || kind === 'lineModes' ? res : { report: res.report });
}

// Totals to compare with the legacy admin (no personal data).
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (!tokenOk(tokenFrom(req, null))) return json(req, { error: 'unauthorized' }, 401);
  const what = u.searchParams.get('what') || 'summary';
  if (what === 'mailtest') { // sends one test message, only to an address on the shop's own domain
    const to = String(u.searchParams.get('to') || '').trim().toLowerCase();
    if (!/^[^@\s]+@greentec\.co\.il$/.test(to)) return json(req, { error: 'only @greentec.co.il' }, 400);
    const { mailReady, sendMailDetailed } = await import('@/lib/mail');
    if (!mailReady()) return json(req, { ready: false });
    const r = await sendMailDetailed(to, 'בדיקת מייל – גרינטק', '<div dir="rtl" style="font-family:Arial,sans-serif">זהו מייל בדיקה מהאתר החדש של גרינטק. אם קיבלת אותו – שליחת המיילים מהאתר עובדת.</div>', 'מייל בדיקה מהאתר החדש של גרינטק.');
    return json(req, { ready: true, ...r });
  }
  if (what === 'payplustest') { // one ₪1 test order (owner-approved live PayPlus check) for an account on the shop's own domain
    const email = String(u.searchParams.get('email') || '').trim().toLowerCase();
    if (!/^[^@\s]+@greentec\.co\.il$/.test(email)) return json(req, { error: 'only @greentec.co.il' }, 400);
    const user = await db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
    if (!user) return json(req, { error: 'no such user' }, 404);
    const p = await db.product.findFirst({ where: { status: 1, NOT: { digitalFile: '' } }, orderBy: { id: 'asc' } });
    if (!p) return json(req, { error: 'no product' }, 404);
    const o = await db.order.create({ data: { userId: user.id, email: user.email, firstName: user.name || '', paymentStatus: 'pending', total: 1, isTest: true, items: { create: [{ productId: p.id, name: p.name, mode: 'digital', quantity: 1, origPrice: 1, price: 1 }] } } });
    return json(req, { order: o.id, product: p.id });
  }
  if (what === 'orderpeek') { // order state without personal details
    const o = await db.order.findUnique({ where: { id: Number(new URL(req.url).searchParams.get('id')) }, select: { id: true, paymentStatus: true, paidAt: true, total: true, reference: true, payCard: true, invoiceNumber: true, invoiceError: true, isTest: true, _count: { select: { grants: true } } } });
    let card: any = {}; try { card = JSON.parse(o?.payCard || '{}'); } catch {}
    return json(req, o ? { ...o, payCard: { brand: card.brand || '', hasLast4: !!card.last4, payments: card.payments } } : null);
  }
  if (what === 'testproduct') { // a hidden ₪1 digital product for the live payment test (noindex, no category, not in the sitemap)
    const src = await db.product.findFirst({ where: { digitalFile: { not: '' }, status: 1 }, orderBy: { id: 'asc' }, select: { digitalFile: true } });
    const data: any = { name: 'מוצר בדיקה – תשלום 1 ₪', status: 1, sku: 'TEST-1', robots: 'noindex, nofollow', digitalPrice: 1, price: 1, onlyDigital: true, purchaseModes: '0', buyLabels: { digital: 'הורדת האלבום', order: ['digital'] }, digitalFile: src?.digitalFile || '', metaTitle: 'מוצר בדיקה', content: '<p>מוצר פנימי לבדיקת תשלום. לא מוצג באתר.</p>' };
    const p = await db.product.upsert({ where: { urlPath: '/בדיקה/מוצר-בדיקה-1-שח' }, create: { urlPath: '/בדיקה/מוצר-בדיקה-1-שח', ...data }, update: data, select: { id: true, urlPath: true } });
    return json(req, { id: p.id, url: p.urlPath, hasFile: !!src });
  }
  if (what === 'invtest') { // חשבונית ירוקה connection check with an invented order – nothing issued; ?pdf=1 returns the sample PDF
    try { const g = await import('@/lib/greenInvoice'); const oid = Number(new URL(req.url).searchParams.get('order')) || 0;
      const r = oid ? { mode: g.invoiceMode(), file: await g.previewInvoice(oid), pdfBytes: 0 } : await g.previewSample(); if (oid) r.pdfBytes = Buffer.from(r.file, 'base64').length;
      if (new URL(req.url).searchParams.get('pdf') === '1' && r.file) return new Response(Buffer.from(r.file, 'base64'), { headers: { 'Content-Type': 'application/pdf' } });
      return json(req, { mode: r.mode, pdfBytes: r.pdfBytes }); }
    catch (e) { const shape = (v: string) => ({ len: v.length, trimmedLen: v.trim().length, uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim()), quotes: /["'{}]/.test(v), spaces: /\s/.test(v.trim()) });
      return json(req, { error: String((e as Error).message || e).slice(0, 300), id: shape(process.env.GREENINVOICE_API_ID || ''), secret: shape(process.env.GREENINVOICE_API_SECRET || ''), same: (process.env.GREENINVOICE_API_ID || '').trim() === (process.env.GREENINVOICE_API_SECRET || '').trim(), mode: process.env.GREENINVOICE_MODE || '' }); }
  }
  if (what === 'supplierProducts') { // public catalog of one supplier: how its page orders them (pinned / sort / bundle / categories)
    const sid = Number(u.searchParams.get('id'));
    const rows = await db.productSupplier.findMany({ where: { supplierId: sid }, select: { pinned: true, sort: true, product: { select: { id: true, name: true, status: true, isSet: true, categories: { select: { category: { select: { name: true } } } } } } } });
    return json(req, rows.map((r) => [r.product.id, r.product.status, r.product.isSet, r.pinned, r.sort, r.product.name, r.product.categories.map((c) => c.category.name).join(', ')]));
  }
  if (what === 'vendorUser') { // why an artist does / doesn't see "רכישות למוצרים שלי" (no personal data)
    const sid = Number(u.searchParams.get('supplier'));
    const prods = await db.product.findMany({ where: { suppliers: { some: { supplierId: sid } } }, select: { id: true, name: true, status: true, vendorUserId: true, vendorLegacyId: true } });
    const uids = [...new Set(prods.map((p) => p.vendorUserId).filter(Boolean) as number[])];
    const lids = [...new Set(prods.map((p) => p.vendorLegacyId).filter(Boolean) as number[])];
    const users = await db.user.findMany({ where: { OR: [{ id: { in: uids } }, { legacyId: { in: lids } }] }, select: { id: true, legacyId: true, type: true, active: true, passwordHash: true, lastSeen: true, email: true, _count: { select: { orders: true } } } });
    const aliases = await db.legacyUserAlias.findMany({ where: { legacyId: { in: lids } } });
    const lines = uids.length ? await db.orderItem.count({ where: { product: { vendorUserId: { in: uids } }, order: { paymentStatus: 'completed', deleted: false } } }) : 0;
    return json(req, { products: prods.length, noVendor: prods.filter((p) => !p.vendorUserId && !p.vendorLegacyId).map((p) => p.id),
      byVendor: Object.entries(prods.reduce((m: any, p) => { const k = `${p.vendorUserId ?? '-'}/L${p.vendorLegacyId ?? '-'}`; m[k] = (m[k] || 0) + 1; return m; }, {})),
      users: await Promise.all(users.map(async (x) => { const local = x.email.split('@')[0].replace(/\./g, '').replace(/\+.*$/, ''); const dom = x.email.split('@')[1] || '';
        const twins = await db.user.findMany({ where: { email: { endsWith: '@' + dom, mode: 'insensitive' }, id: { not: x.id } }, select: { id: true, email: true, type: true, createdAt: true, lastSeen: true } });
        return { id: x.id, legacyId: x.legacyId, type: x.type, active: x.active, hasPassword: !!x.passwordHash, lastSeen: x.lastSeen, orders: x._count.orders,
          sameMailboxOtherAccounts: twins.filter((t) => t.email.split('@')[0].replace(/\./g, '').replace(/\+.*$/, '').toLowerCase() === local.toLowerCase()).map((t) => ({ id: t.id, type: t.type, createdAt: t.createdAt, lastSeen: t.lastSeen })) }; })), aliases, paidLines: lines });
  }
  if (what === 'shopnotice') { // run the real "new order" notice for one paid order (to the shop's own mailbox) and report
    const { mailShopNewOrder } = await import('@/lib/orderMail');
    return json(req, { ok: await mailShopNewOrder(Number(u.searchParams.get('id'))) });
  }
  if (what === 'shopmailtest') { // re-send the shop's "new order" notice for one paid order, with the mail provider's answer (owner's own mailbox only)
    const st = await db.setting.findMany({ where: { key: { in: ['orders_email', 'email'] } } });
    const to = (st.find((x) => x.key === 'orders_email')?.value || st.find((x) => x.key === 'email')?.value || 'sales@greentec.co.il').trim();
    const { sendMailDetailed } = await import('@/lib/mail');
    const id = Number(u.searchParams.get('id'));
    const r = await sendMailDetailed(to, `בדיקה: הזמנה חדשה ${id}`, `<div dir="rtl" style="font-family:Arial">זהו מייל בדיקה של עדכון "הזמנה חדשה" מהאתר (הזמנה ${id}). אם הגיע – העדכונים עובדים.</div>`);
    return json(req, { toDomain: to.split('@')[1] || '', settingSet: !!st.find((x) => x.key === 'orders_email')?.value, ...r });
  }
  if (what === 'ppsettle') { // pending PayPlus orders: ask PayPlus whether they were paid; completes only on PayPlus's approval with the same amount
    const { settleOrder } = await import('@/lib/payplus');
    const ids = String(u.searchParams.get('ids') || '').split(',').map(Number).filter((n) => n > 0).slice(0, 30); const out: any[] = [];
    for (const id of ids) { try { out.push([id, await settleOrder(id)]); } catch (e) { out.push([id, 'error: ' + String(e).slice(0, 120)]); } }
    return json(req, out);
  }
  if (what === 'ppdiag') { // PayPlus key check: shapes only (never the values) + the gateway's answer per header style
    const k = (process.env.PAYPLUS_API_KEY || ''), s = (process.env.PAYPLUS_SECRET_KEY || ''), pg = (process.env.PAYPLUS_PAGE_UID || '');
    const shape = (v: string) => ({ len: v.length, trimmedLen: v.trim().length, uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.trim()), quotes: /["'{}]/.test(v), spaces: /\s/.test(v.trim()) });
    const base = process.env.PAYPLUS_ENV === 'production' ? 'https://restapi.payplus.co.il/api/v1.0/' : 'https://restapidev.payplus.co.il/api/v1.0/';
    const body = JSON.stringify({ payment_page_uid: pg.trim(), charge_method: 1, amount: 1, currency_code: 'ILS', language_code: 'he', more_info: 'diag', customer: { customer_name: 'בדיקה', email: 'jon@greentec.co.il' }, items: [{ name: 'בדיקה', quantity: 1, price: 1, vat_type: 0 }] });
    const variants: Record<string, Record<string, string>> = {
      authJson: { Authorization: JSON.stringify({ api_key: k.trim(), secret_key: s.trim() }) },
      dashHeaders: { 'api-key': k.trim(), 'secret-key': s.trim() },
      underscoreHeaders: { api_key: k.trim(), secret_key: s.trim() },
      swapped: { Authorization: JSON.stringify({ api_key: s.trim(), secret_key: k.trim() }) },
    };
    const h8 = (v: string) => require('crypto').createHash('sha256').update(v.trim()).digest('hex').slice(0, 8);
    const out: any = { env: process.env.PAYPLUS_ENV || '', base, keyHash: h8(k), secretHash: h8(s), key: shape(k), secret: shape(s), page: shape(pg), tries: {} };
    for (const [name, h] of Object.entries(variants)) {
      try { const r = await fetch(base + 'PaymentPages/generateLink', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body, signal: AbortSignal.timeout(20000) }); const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch {}
        out.tries[name] = { status: r.status, result: j?.results?.status, description: (j?.results?.description || j?.message || t).toString().slice(0, 160), gotLink: !!j?.data?.payment_page_link, ...(name === 'authJson' && j?.data?.payment_page_link ? { link: String(j.data.payment_page_link) } : {}) };
      } catch (e) { out.tries[name] = { error: String(e).slice(0, 120) }; }
    }
    return json(req, out);
  }
  if (what === 'summary') {
    const [users, legacyUsers, aliases, orders, byPay, items, grants, credits, carts, paidLines, maxOrder, modes, deleted, testMoved] = await Promise.all([
      db.user.count(), db.user.count({ where: { legacyId: { not: null } } }), db.legacyUserAlias.count(), db.order.count({ where: { legacy: true } }),
      db.order.groupBy({ by: ['paymentStatus'], where: { legacy: true }, _count: { _all: true }, _sum: { total: true } }),
      db.orderItem.count({ where: { order: { legacy: true } } }), db.downloadGrant.count(), db.credit.count(), db.abandonedCart.count(),
      db.orderItem.count({ where: { supplierStatus: true } }), db.order.aggregate({ where: { legacy: true }, _max: { id: true } }),
      db.orderItem.groupBy({ by: ['mode'], where: { order: { legacy: true } }, _count: { _all: true } }), db.order.count({ where: { legacy: true, deleted: true } }), db.order.count({ where: { id: { gte: 9_000_000 } } }),
    ]);
    const vendorProducts = await db.product.count({ where: { vendorLegacyId: { not: null } } }), vendorUnlinked = await db.product.count({ where: { vendorLegacyId: { not: null }, vendorUserId: null } });
    const paidNoUser = await db.order.count({ where: { legacy: true, paymentStatus: 'completed', userId: null } });
    return json(req, { users, legacyUsers, aliases, orders, deleted, testMoved, vendorProducts, vendorUnlinked, paidNoUser, maxOrder: maxOrder._max.id, items, modes: modes.map((m) => [m.mode, m._count._all]), grants, credits, carts, paidLines, byPay: byPay.map((x) => ({ s: x.paymentStatus, n: x._count._all, sum: Number(x._sum.total || 0) })) });
  }
  if (what === 'orderStates') { // id → payment status + status id, to find orders that changed in the legacy admin
    const from = +(u.searchParams.get('from') || 0), to = +(u.searchParams.get('to') || 1e9);
    const rows = await db.order.findMany({ where: { legacy: true, id: { gte: from, lte: to } }, select: { id: true, paymentStatus: true, userStatusId: true, total: true }, orderBy: { id: 'asc' } });
    return json(req, { rows: rows.map((r) => [r.id, r.paymentStatus, r.userStatusId, Number(r.total)]) });
  }
  if (what === 'productIds') { // ids of all products (not trashed) – for the live legacy stock sync (tracked=1: only products with a stock count)
    return json(req, { ids: (await db.product.findMany({ where: { status: { gte: 0 }, ...(u.searchParams.get('tracked') ? { quantity: { not: null } } : {}) }, select: { id: true }, orderBy: { id: 'asc' } })).map((p) => p.id) });
  }
  if (what === 'adminscreen') { // temporary admin-parity check: the new admin's HTML for am/ac/id (compared in the owner's browser; labels only)
    const sp = Object.fromEntries(new URL(req.url).searchParams.entries()); const { screen } = await import('@/lib/admin/screen');
    const admin = await db.user.findFirst({ where: { type: { in: [69, 70, 99] } }, orderBy: { id: 'asc' } });
    let id = +sp.id || 0; // lu=1: the id is a legacy user id (users got new ids on import)
    if (sp.lu === '1' && id) id = (await db.user.findFirst({ where: { legacyId: id }, select: { id: true } }))?.id || 0;
    try { return cors(req, new NextResponse(await screen(sp.am || '', sp.ac || '', id, sp, admin), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); }
    catch (e) { return cors(req, new NextResponse('ERR ' + String((e as Error).message || e).slice(0, 200), { status: 500 })); }
  }
  if (what === 'legacyUserIds') { // legacy ids already here + legacy ids of supplier users (ids only)
    const us = await db.user.findMany({ where: { legacyId: { not: null } }, select: { legacyId: true, type: true } });
    const al = await db.legacyUserAlias.findMany({ select: { legacyId: true } }).catch(() => [] as any[]);
    return json(req, { ids: [...us.map((x) => x.legacyId), ...(al as any[]).map((x) => x.legacyId)], suppliers: us.filter((x) => [50, 80].includes(x.type)).map((x) => x.legacyId) });
  }
  if (what === 'imagecopy') { // copy every legacy image into the bucket now, while the legacy server still answers (start=1 starts the job)
    const { startImageMigration, imageStatus } = await import('@/lib/imageMigration');
    const st: any = u.searchParams.get('start') ? await startImageMigration() : await imageStatus();
    return json(req, { ...st, errors: (st.errors || []).slice(0, 20) });
  }
  if (what === 'productCats') { // public catalog: product id → category ids + names (to compare with the legacy admin product list)
    const [cats, links, prods] = await Promise.all([
      db.category.findMany({ select: { id: true, name: true, parentId: true } }),
      db.productCategory.findMany({ select: { productId: true, categoryId: true } }),
      db.product.findMany({ select: { id: true, status: true } }),
    ]);
    const by: Record<number, number[]> = {}; for (const l of links) (by[l.productId] = by[l.productId] || []).push(l.categoryId);
    return json(req, { cats: cats.map((c) => [c.id, c.name, c.parentId]), rows: prods.map((p) => [p.id, p.status, by[p.id] || []]) });
  }
  if (what === 'readiness') { // go-live checklist: flags only, never a secret value
    const has = (...k: string[]) => k.every((x) => !!process.env[x]);
    const { imageStatus } = await import('@/lib/imageMigration');
    const [img, nf, hot] = await Promise.all([
      imageStatus().catch((e) => ({ error: String(e) })),
      db.notFoundLog.groupBy({ by: ['kind'], _count: { _all: true }, _sum: { hits: true } }).catch(() => []),
      db.$queryRawUnsafe<{ n: bigint }[]>(`select count(*)::bigint n from "Product" where "mainImage" ~* '^https?://(www\\.)?greentec\\.co\\.il'`).catch(() => [{ n: -1n }]),
    ]);
    return json(req, {
      staging: process.env.STAGING === '1', siteUrl: process.env.SITE_URL || '', payplusEnv: process.env.PAYPLUS_ENV || '', payplusKeys: has('PAYPLUS_API_KEY', 'PAYPLUS_SECRET_KEY', 'PAYPLUS_PAGE_UID'),
      paypalEnv: process.env.PAYPAL_ENV || '', paypalKeys: has('PAYPAL_CLIENT_ID', 'PAYPAL_SECRET'), google: has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'),
      greenInvoiceMode: process.env.GREENINVOICE_MODE || 'off', greenInvoiceKeys: has('GREENINVOICE_API_ID', 'GREENINVOICE_API_SECRET'),
      mail: process.env.MAIL_PROVIDER || '', mailKey: has('MAIL_API_KEY'), legacyImageOrigin: process.env.LEGACY_IMAGE_ORIGIN || '',
      images: img, notFound: nf, productsHotlinked: Number((hot as any)[0]?.n ?? -1),
    });
  }
  if (what === 'filegaps') { // products that had a digital file on the legacy site but none here: catalog facts + legacy order ids holding them (no personal data)
    const ids = String(u.searchParams.get('ids') || '').split(',').map(Number).filter(Boolean).slice(0, 400);
    const ps = await db.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true, isSet: true, urlPath: true, onlyDigital: true, digitalPrice: true } });
    const grants = await db.downloadGrant.groupBy({ by: ['productId'], where: { productId: { in: ids } }, _count: { _all: true } });
    const items = await db.orderItem.findMany({ where: { productId: { in: ids }, order: { legacy: true } }, select: { productId: true, orderId: true, order: { select: { paymentStatus: true } } }, orderBy: { orderId: 'desc' }, take: 20000 });
    const comps = await db.bundleItem.groupBy({ by: ['productId'], where: { productId: { in: ids } }, _count: { _all: true } }).catch(() => [] as any[]);
    const G = new Map(grants.map((g) => [g.productId, g._count._all])); const C = new Map((comps as any[]).map((g) => [g.productId, g._count._all]));
    const O: Record<number, number[]> = {};
    for (const it of items) { const a = (O[it.productId!] = O[it.productId!] || []); if (a.length < 8 && !a.includes(it.orderId)) it.order.paymentStatus === 'completed' ? a.unshift(it.orderId) : a.push(it.orderId); }
    return json(req, { rows: ps.map((p) => ({ ...p, digitalPrice: Number(p.digitalPrice || 0), grants: G.get(p.id) || 0, inBundles: C.get(p.id) || 0, orders: O[p.id] || [] })) });
  }
  if (what === 'vendorcheck') { // new-site orders of the last days: why a sale does / does not reach the supplier (no personal data)
    const days = Math.min(30, Math.max(1, Number(u.searchParams.get('days') || 3)));
    const orders = await db.order.findMany({ where: { legacy: false, createdAt: { gte: new Date(Date.now() - days * 864e5) } }, orderBy: { id: 'desc' }, take: 40,
      select: { id: true, createdAt: true, paidAt: true, paymentStatus: true, paymentMethod: true, isTest: true, deleted: true, total: true,
        items: { select: { id: true, productId: true, mode: true, price: true, product: { select: { name: true, vendorUserId: true, vendorLegacyId: true } } } } } });
    const vids = [...new Set(orders.flatMap((o) => o.items.map((i) => i.product?.vendorUserId).filter(Boolean) as number[]))];
    const vendors = await db.user.findMany({ where: { id: { in: vids } }, select: { id: true, type: true, legacyId: true } });
    return json(req, { staging: process.env.STAGING === '1', vendors, orders });
  }
  if (what === 'supplierNonLegacy') { // paid supplier lines that did not come from the legacy site (ids only)
    const rows: any[] = await db.$queryRawUnsafe(`SELECT o.id, o."isTest" AS t, p."vendorLegacyId" AS v FROM "OrderItem" i JOIN "Product" p ON p.id = i."productId" JOIN "Order" o ON o.id = i."orderId"
      WHERE p."vendorLegacyId" IS NOT NULL AND o."paymentStatus" = 'completed' AND o.deleted = false AND o.legacy = false`);
    return json(req, { rows });
  }
  if (what === 'supplierLines') { // per supplier (legacy user id): paid lines and ticked lines, to compare with the legacy user cards
    const rows: any[] = await db.$queryRawUnsafe(`SELECT p."vendorLegacyId" AS v, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE i."supplierStatus")::int AS paid
      FROM "OrderItem" i JOIN "Product" p ON p.id = i."productId" JOIN "Order" o ON o.id = i."orderId"
      WHERE p."vendorLegacyId" IS NOT NULL AND o."paymentStatus" = 'completed' AND o.deleted = false GROUP BY 1`);
    return json(req, { rows });
  }
  if (what === 'files') { // can every paying customer download what he bought? (counts and product ids only)
    const rows: any[] = await db.$queryRawUnsafe(`SELECT p.id, p."digitalFile" AS f, p."isSet" AS s, COUNT(g.*)::int AS grants, COUNT(DISTINCT g."userId")::int AS users
      FROM "DownloadGrant" g JOIN "Product" p ON p.id = g."productId" GROUP BY p.id`);
    const comp: any[] = await (db.$queryRawUnsafe(`SELECT b."bundleId" AS s, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE c."digitalFile" <> '')::int AS f FROM "BundleItem" b JOIN "Product" c ON c.id = b."productId" GROUP BY 1`) as Promise<any[]>).catch(() => [] as any[]);
    const compBy = new Map(comp.map((c) => [c.s, c]));
    const check = u.searchParams.get('head') === '1';
    const { exists } = await import('@/lib/storage');
    const out = { products: rows.length, withFile: 0, bundleViaParts: 0, missing: [] as any[], missingInBucket: [] as number[], grantsMissing: 0, usersMissing: 0 };
    for (const r of rows) {
      const c = compBy.get(r.id);
      if (r.f) { out.withFile++; if (check && !(await exists(r.f))) out.missingInBucket.push(r.id); continue; }
      if (r.s && c && c.f === c.n && c.n > 0) { out.bundleViaParts++; continue; }
      out.missing.push([r.id, r.grants, r.users]); out.grantsMissing += r.grants; out.usersMissing += r.users;
    }
    out.missing.sort((a, b) => b[1] - a[1]);
    return json(req, out);
  }
  if (what === 'unlinked') { // order lines without a product on the new site (product gone from the legacy catalog)
    const rows: any[] = await db.$queryRawUnsafe(`SELECT i.name, i.mode, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE o."paymentStatus" = 'completed')::int AS paid
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE o.legacy AND i."productId" IS NULL GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 300`);
    return json(req, { rows });
  }
  return json(req, { error: 'unknown' }, 400);
}
