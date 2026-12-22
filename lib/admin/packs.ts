// דו"חות → הורדה מרוכזת: opening the one-file download to customers, the files prepared lately, and "which order is this song from".
import { db } from '@/lib/db';
import { esc, A, AJ, actBtn, card, table, badge, dt } from '@/lib/admin/ui';
import { PACK_MIN, packsOpen, readOrderMark, sizeText, viewOf } from '@/lib/packs';

const ST: Record<string, [string, string]> = { queued: ['בתור', 'secondary'], building: ['בהכנה', 'info'], ready: ['מוכן', 'success'], failed: ['נכשל', 'danger'], expired: ['נמחק', 'light'] };
export async function packsScreen() {
  const open = await packsOpen();
  const rows = await db.downloadPack.findMany({ orderBy: { createdAt: 'desc' }, take: 100, include: { user: { select: { id: true, name: true, email: true } } } });
  const state = card('הורדת כל האלבומים בקובץ אחד', `<p>${badge(open ? 'פתוח ללקוחות' : 'ניסיון – רק מנהלים רואים את הכפתור', open ? 'success' : 'warning')}</p>
<p class="text-muted">הכפתור מופיע למי שיש לו ${PACK_MIN} אלבומים ומעלה להורדה, ב"ההורדות שלי" ובעמוד ההזמנה. הקובץ נשמר 7 ימים מההורדה האחרונה, וההורדה פועלת רק כשהלקוח מחובר לחשבון שלו.</p>
${open ? actBtn(AJ('packs', 'open', 0), 'חזרה למצב ניסיון', 'להסתיר שוב את הכפתור מהלקוחות?', 'btn-light') : actBtn(AJ('packs', 'open', 1), 'פתיחה ללקוחות', 'לפתוח את ההורדה המרוכזת לכל הלקוחות?', 'btn-primary')}`);
  // trial: ready examples to try the button on (paid orders with 5+ downloads)
  const tryOn = open ? [] : await db.$queryRaw<{ id: number; num: string; at: Date; n: number }[]>`SELECT o.id, o."orderNumber" num, o."createdAt" at, count(DISTINCT p.id)::int n FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id JOIN "Product" p ON p.id = i."productId" WHERE o."paymentStatus" = 'completed' AND NOT o.deleted AND p."digitalFile" <> '' AND (i.mode IN ('digital', 'both') OR p."onlyDigital") GROUP BY o.id HAVING count(DISTINCT p.id) >= ${PACK_MIN} ORDER BY o.id DESC LIMIT 6`;
  const trial = tryOn.length ? card('לניסיון: הזמנות אחרונות עם 5 אלבומים ומעלה', `<p class="text-muted">פותחים הזמנה ולוחצים "הורדת כל האלבומים". הלקוח לא רואה את זה ולא מקבל הודעה.</p>${table(['הזמנה', 'תאריך', 'אלבומים', ''], tryOn.map((o) => [`#${esc(o.num || o.id)}`, dt(o.at, false), String(o.n), `<a class="btn btn-sm btn-light-primary" href="${A('orders', 'view', { id: o.id })}#files">פתיחה</a>`]))}`) : '';
  const trace = card('מאיזו הזמנה השיר הזה?', `<p class="text-muted">בוחרים קובץ MP3, והמערכת מציגה את מספר ההזמנה ששמור בו. הקובץ נבדק בדפדפן ולא מועלה לשום מקום.</p>
<input type="file" class="form-control" accept=".mp3,audio/mpeg" data-pack-trace="${AJ('packs', 'trace')}" aria-label="בחירת קובץ MP3 לבדיקה"><div class="mt-2" data-pack-trace-out role="status" aria-live="polite"></div>`);
  const list = card(`קבצים שהוכנו (${rows.length})`, rows.length ? table(['תאריך', 'לקוח', 'תוכן', 'אלבומים', 'גודל', 'מצב', 'זמן הכנה', 'שירים מסומנים', 'הורדות'], rows.map((r) => {
    const v = viewOf(r); const i: any = r.info || {}; const s = ST[r.status] || [r.status, 'secondary'];
    return [dt(r.createdAt), `<a href="${A('user', 'edit_user', { id: r.user.id })}">${esc(r.user.name || r.user.email)}</a>`, r.orderId ? `<a href="${A('orders', 'view', { id: r.orderId })}">${esc(r.title.replace('גרינטק - ', ''))}</a>` : esc(r.title.replace('גרינטק - ', '')),
      r.status === 'building' ? `${r.done} מתוך ${r.total}` : String(r.total), v.bytes ? `<span dir="ltr">${sizeText(v.bytes)}</span>` : '', badge(s[0], s[1]) + (r.error && r.status !== 'ready' ? `<div class="small text-muted" dir="ltr">${esc(r.error)}</div>` : '') + (i.missing?.length ? `<div class="small text-danger">חסרים: ${esc(i.missing.join(', '))}</div>` : ''),
      i.seconds != null ? `${i.seconds} שנ׳` : '', i.songs != null ? `${i.marked} מתוך ${i.songs}` : '', String(r.downloads)];
  })) : '<p class="text-muted mb-0">עדיין לא הוכנו קבצים.</p>');
  return state + trial + trace + list;
}
export async function packsOpenSave(on: number) {
  const value = on === 1 ? '1' : '0';
  await db.setting.upsert({ where: { key: 'packs_public' }, update: { value }, create: { key: 'packs_public', value } });
  return { status: 'success', message: value === '1' ? 'ההורדה המרוכזת פתוחה ללקוחות' : 'חזרנו למצב ניסיון', reload: true };
}
export async function packsTrace(f: FormData) {
  const m = readOrderMark(String(f.get('mark') || '')); if (!m) return { status: 'error', message: 'בקובץ הזה אין מספר הזמנה' };
  if (!m.valid) return { status: 'error', message: `רשום בקובץ מספר ${m.order}, אבל האימות שלו נכשל. אי אפשר להסתמך עליו.` };
  const o = await db.order.findFirst({ where: { OR: [{ orderNumber: m.order }, ...(/^\d{1,9}$/.test(m.order) ? [{ id: +m.order }] : [])] }, select: { id: true, firstName: true, lastName: true, createdAt: true } });
  return { status: 'success', message: '', order: m.order, url: o ? A('orders', 'view', { id: o.id }) : '', who: o ? `${o.firstName} ${o.lastName}`.trim() : '', date: o ? dt(o.createdAt, false) : '' };
}
