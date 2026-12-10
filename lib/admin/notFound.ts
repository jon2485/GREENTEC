// SEO → "דפים שלא נמצאו (404)": addresses that answered 404, most requested first, with a one-click 301.
import { db } from '@/lib/db';
import { flushNotFound } from '@/lib/notFoundLog';
import { A, AJ, esc, card, table, btn, actBtn, dt, badge } from './ui';

export async function notFoundScreen(sp: Record<string, string>) {
  await flushNotFound().catch(() => {});
  const kind = sp.kind === 'image' ? 'image' : 'page';
  const humans = sp.h === '1';
  const where: any = { kind, ...(humans ? { hits: { gt: 0 } } : {}) };
  const rows = (await db.notFoundLog.findMany({ where, orderBy: [{ hits: 'desc' }, { lastAt: 'desc' }], take: 500 })).filter((r) => !humans || r.hits > r.botHits);
  const [nPage, nImg] = await Promise.all([db.notFoundLog.count({ where: { kind: 'page' } }), db.notFoundLog.count({ where: { kind: 'image' } })]);
  const bar = `<div class="d-flex flex-wrap gap-2 mb-3">${btn(A('seo', 'not_found'), `דפים (${nPage})`, kind === 'page' ? 'btn-primary' : 'btn-light')}${btn(A('seo', 'not_found', { kind: 'image' }), `תמונות (${nImg})`, kind === 'image' ? 'btn-primary' : 'btn-light')}${btn(A('seo', 'not_found', { kind, h: humans ? '' : '1' }), humans ? 'הצג גם כניסות של רובוטים' : 'רק כניסות של אנשים', 'btn-light')}</div>`;
  const help = `<p class="text-muted small">כל כתובת באתר שמישהו (גולש או גוגל) ביקש ולא נמצאה. לכתובת שהייתה דף אמיתי – הוסיפו הפניה לדף המתאים, והיא נעלמת מהרשימה. "התעלמות" מוחקת את השורה מהיומן בלבד.</p>`;
  const body = table(['כתובת', 'כניסות', 'מתוכן רובוטים', 'ראשונה', 'אחרונה', 'הגיעו מ-', kind === 'page' ? 'הפניה לכתובת' : ''], rows.map((r) => [
    `<a href="${esc(encodeURI(r.path))}" target="_blank" rel="noopener" dir="ltr">${esc(r.path)}</a>`,
    String(r.hits), r.botHits ? `${r.botHits}` : '0', dt(r.firstAt), dt(r.lastAt),
    r.referer ? `<span class="small text-muted" dir="ltr">${esc(r.referer.replace(/^https?:\/\//, '').slice(0, 60))}</span>` : '',
    kind === 'page'
      ? `<div class="adm-nf-act"><form data-ajax action="${AJ('seo', 'nf_redirect', r.id)}" class="d-flex gap-1"><input class="form-control form-control-sm" name="to" placeholder="/הכתובת-החדשה" dir="ltr" required><button class="btn btn-sm btn-primary">הפניה</button></form><div class="mt-1">${actBtn(AJ('seo', 'nf_ignore', r.id), 'התעלמות', '')}</div></div>`
      : actBtn(AJ('seo', 'nf_ignore', r.id), 'התעלמות', ''),
  ]));
  return card('דפים שלא נמצאו (404)', bar + help + (rows.length ? body : `<p class="mb-0">${badge('אין', 'success')} לא נרשמו כתובות שלא נמצאו.</p>`));
}

export async function notFoundRedirect(id: number, f: FormData) {
  const r = await db.notFoundLog.findUnique({ where: { id } }); if (!r) return { status: 'error', message: 'השורה לא נמצאה' };
  let to = String(f.get('to') || '').trim();
  try { const u = new URL(to); if (/greentec\.co\.il$/.test(u.hostname)) to = u.pathname + u.search; } catch {}
  if (!to.startsWith('/') && !/^https?:\/\//.test(to)) to = '/' + to;
  try { to = decodeURI(to); } catch {}
  if (to === r.path) return { status: 'error', message: 'הכתובת החדשה זהה לכתובת הישנה' };
  await db.redirect.upsert({ where: { from: r.path }, create: { from: r.path, to }, update: { to } });
  await db.notFoundLog.delete({ where: { id } });
  return { status: 'success', message: `נוספה הפניה 301: ${r.path} → ${to}`, reload: true };
}
export async function notFoundIgnore(id: number) {
  await db.notFoundLog.delete({ where: { id } }).catch(() => {});
  return { status: 'success', message: 'הוסר מהיומן', reload: true };
}
