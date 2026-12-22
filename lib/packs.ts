// "כל האלבומים בקובץ אחד" (owner 2026-12-22): from 5 albums up, one button → one ZIP → one save prompt.
// The site only writes the request (DownloadPack); services/packer builds the ZIP into the bucket (packs/<id>.zip).
// Nobody ever gets an address that works without signing in: /dl/pack/… checks the session on every request (app/dl).
// Until the owner opens it (Setting "packs_public" = 1, admin → דו"חות → הורדה מרוכזת) only admins see the button.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { db } from './db';
import { ADMIN_TYPES } from './auth';

export const PACK_MIN = 5;
const DAY_LIMIT = 12; // new files one customer may ask for in 24 hours
type U = { id: number; type: number };
type Item = { p: number; n: string; k: string; m: string };
export type PackView = { id: string; status: string; done: number; total: number; bytes: number; url: string; missing: string[]; error: boolean };

export const packsOpen = async () => (await db.setting.findUnique({ where: { key: 'packs_public' } }).catch(() => null))?.value === '1';
export const isAdmin = (u?: { type: number } | null) => !!u && ADMIN_TYPES.includes(u.type);
export const packsVisible = async (u?: U | null) => !!u && (isAdmin(u) || (await packsOpen()));

// ---- the hidden order mark inside every MP3 (ID3 "PRIV", not shown by players) ----
const sig = (num: string) => createHmac('sha256', process.env.SESSION_SECRET || 'dev-secret-change-me').update('song-mark:' + num).digest('hex').slice(0, 12);
export const orderMark = (num: string | number) => { const n = String(num || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 24); return n ? `o=${n};s=${sig(n)}` : ''; };
export function readOrderMark(v: string) {
  const m = String(v || '').match(/^o=([0-9A-Za-z-]{1,24});s=([0-9a-f]{12})$/); if (!m) return null;
  return { order: m[1], valid: timingSafeEqual(Buffer.from(m[2]), Buffer.from(sig(m[1]))) };
}

// ---- which albums ----
const prod = { select: { id: true, name: true, previewName: true, digitalFile: true, bundleItems: { orderBy: { sort: 'asc' as const }, select: { product: { select: { id: true, name: true, previewName: true, digitalFile: true } } } } } };
const filesOf = (p: any) => [p, ...(p.bundleItems || []).map((b: any) => b.product)].filter((x: any) => x?.digitalFile);
/** Everything this customer may download (each album once, marked with the order it was bought in). */
export async function userItems(userId: number, only?: number[]): Promise<Item[]> {
  const grants = await db.downloadGrant.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { orderId: true, product: prod, order: { select: { id: true, orderNumber: true } } } });
  const out = new Map<number, Item>(); const pick = only?.length ? new Set(only) : null;
  for (const g of grants) for (const f of filesOf(g.product)) if (!out.has(f.id) && (!pick || pick.has(f.id))) out.set(f.id, { p: f.id, n: f.previewName || f.name, k: f.digitalFile, m: orderMark(g.order ? g.order.orderNumber || g.order.id : '') });
  return [...out.values()];
}
/** The albums of one paid order. */
export async function orderItems(orderId: number): Promise<{ order: { id: number; userId: number | null; num: string } | null; items: Item[] }> {
  const o = await db.order.findUnique({ where: { id: orderId }, select: { id: true, userId: true, orderNumber: true, paymentStatus: true, deleted: true, items: { select: { mode: true, product: { select: { ...prod.select, onlyDigital: true } } } } } });
  if (!o || o.deleted || o.paymentStatus !== 'completed') return { order: null, items: [] };
  const num = o.orderNumber || String(o.id); const out = new Map<number, Item>();
  for (const i of o.items) if (i.product && (i.mode === 'digital' || i.mode === 'both' || i.product.onlyDigital)) for (const f of filesOf(i.product)) if (!out.has(f.id)) out.set(f.id, { p: f.id, n: f.previewName || f.name, k: f.digitalFile, m: orderMark(num) });
  return { order: { id: o.id, userId: o.userId, num }, items: [...out.values()] };
}
const fingerprint = (items: Item[]) => createHash('sha1').update(items.map((i) => `${i.p}|${i.k}|${i.m}`).sort().join('\n')).digest('hex');

// ---- requests ----
const clean = (s: string) => s.replace(/["\\/:*?<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
export const packUrl = (p: { id: string; title: string }) => `/dl/pack/${p.id}/${encodeURIComponent(clean(p.title))}.zip`;
export const viewOf = (p: any): PackView => ({ id: p.id, status: p.status, done: p.done, total: p.total, bytes: Number(p.bytes || 0), url: p.status === 'ready' ? packUrl(p) : '', missing: (p.info as any)?.missing || [], error: p.status === 'failed' });
const findLive = (userId: number, key: string) => db.downloadPack.findFirst({ where: { userId, key, OR: [{ status: { in: ['queued', 'building'] } }, { status: 'ready', expiresAt: { gt: new Date(Date.now() + 36e5) } }] }, orderBy: { createdAt: 'desc' } });

export async function requestPack(u: U, req: { orderId?: number; ids?: number[] }, opts: { notify?: boolean; priority?: number } = {}): Promise<{ error?: string; pack?: PackView }> {
  let items: Item[]; let title: string; let orderId: number | null = null;
  if (req.orderId) {
    const r = await orderItems(req.orderId); if (!r.order || (r.order.userId !== u.id && !isAdmin(u))) return { error: 'ההזמנה לא נמצאה' };
    items = r.items; orderId = r.order.id; title = `גרינטק - הזמנה ${r.order.num}`; if (items.length < PACK_MIN) return { error: `הורדה בקובץ אחד זמינה מ-${PACK_MIN} אלבומים ומעלה` };
  } else {
    const all = await userItems(u.id); if (all.length < PACK_MIN) return { error: `הורדה בקובץ אחד זמינה מ-${PACK_MIN} אלבומים ומעלה` };
    const pick = new Set((req.ids || []).map(Number)); items = pick.size ? all.filter((i) => pick.has(i.p)) : all; if (!items.length) return { error: 'לא נבחרו אלבומים' };
    title = items.length === all.length ? 'גרינטק - כל האלבומים שלי' : `גרינטק - ${items.length === 1 ? items[0].n : items.length + ' אלבומים'}`;
  }
  const key = fingerprint(items); const old = await findLive(u.id, key);
  if (old) { if (opts.notify && !old.notify && old.status !== 'ready') await db.downloadPack.update({ where: { id: old.id }, data: { notify: true, priority: Math.max(old.priority, opts.priority || 0) } }); return { pack: viewOf(old) }; }
  if (!isAdmin(u) && (await db.downloadPack.count({ where: { userId: u.id, createdAt: { gt: new Date(Date.now() - 864e5) } } })) >= DAY_LIMIT) return { error: 'הוכנו לך כבר הרבה קבצים היום. אפשר לנסות שוב מחר, או להוריד כל אלבום בנפרד.' };
  const p = await db.downloadPack.create({ data: { userId: u.id, orderId, key, title, items: items as any, total: items.length, notify: !!opts.notify, priority: opts.priority || 0 } });
  return { pack: viewOf(p) };
}
/** Right after payment: a big order's file is already being built when the customer opens the download page. */
export async function prebuildOrderPack(orderId: number) {
  try {
    if (!(await packsOpen())) return; const r = await orderItems(orderId); if (!r.order?.userId || r.items.length < PACK_MIN) return;
    const u = await db.user.findUnique({ where: { id: r.order.userId }, select: { id: true, type: true } }); if (u) await requestPack(u, { orderId });
  } catch (e) { console.error('prebuildOrderPack', orderId, String(e).slice(0, 160)); }
}
export async function getPack(u: U, id: string) { const p = await db.downloadPack.findUnique({ where: { id } }); return p && (p.userId === u.id || isAdmin(u)) ? p : null; }
/** Before every download: the customer still owns every album in the file (a cancelled order closes it). */
export async function stillAllowed(u: U, p: { userId: number; items: any }) {
  if (isAdmin(u)) return true; if (p.userId !== u.id) return false;
  const mine = new Set((await userItems(u.id)).map((i) => i.p)); return ((p.items as Item[]) || []).every((i) => mine.has(i.p));
}

// ---- the button ----
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as any)[c]);
export const sizeText = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/></svg>';
/** '' when there are fewer than 5 albums or the feature is not open for this viewer. */
export async function packBlock(u: U | null | undefined, where: { orderId?: number }) {
  if (!u || !(await packsVisible(u))) return '';
  const items = where.orderId ? (await orderItems(where.orderId)).items : await userItems(u.id); if (items.length < PACK_MIN) return '';
  const p = await findLive(u.id, fingerprint(items)); const v = p ? viewOf(p) : null; const n = items.length;
  const state = v?.status === 'ready' ? 'ready' : v ? 'busy' : 'idle';
  return `<div class="gt-pack is-${state}" data-gt-pack data-total="${n}"${where.orderId ? ` data-order="${where.orderId}"` : ''}${v ? ` data-id="${v.id}"` : ''}>
<span class="gt-pack-ico">${ICON}</span><div class="gt-pack-txt"><b data-pack-title>${n} אלבומים בקובץ אחד</b><span data-pack-note role="status" aria-live="polite">${state === 'ready' ? `הקובץ מוכן · <span dir="ltr">${sizeText(v!.bytes)}</span>` : state === 'busy' ? 'מכינים את הקובץ…' : 'לחיצה אחת ושמירה אחת, עם תיקייה לכל אלבום'}</span><span class="gt-pack-bar" hidden><i></i></span></div>
<a class="btn btn-primary gt-pack-go" role="button" href="${v?.url ? esc(v.url) : '#'}" data-pack-go>${state === 'ready' ? 'הורדה' : 'הורדת כל האלבומים'}</a></div>`;
}
