// 404 log: counted in memory and written in batches (one upsert per address every ~20 s), so a crawler storm costs
// almost nothing. Obvious attack probes (wp-login, .env, .php …) are not logged. Never throws into a page.
import { db } from './db';

type Hit = { kind: string; hits: number; bot: number; referer: string };
const buf = new Map<string, Hit>();
let timer: ReturnType<typeof setTimeout> | null = null;
const JUNK = /(\.(php\d?|aspx?|jsp|cgi|env|git|sql|bak|ini|ya?ml|log)$)|\/(wp-|wordpress|xmlrpc|phpmyadmin|cgi-bin|\.well-known\/(?!security))/i;
const BOT = /bot|crawl|spider|slurp|bing|google|yandex|baidu|duckduck|semrush|ahrefs|mj12|petal|facebookexternalhit/i;

export function logNotFound(path: string, opts: { kind?: 'page' | 'image'; referer?: string | null; ua?: string | null } = {}) {
  try {
    let p = path || '/'; try { p = decodeURIComponent(p); } catch {}
    p = p.split('#')[0].slice(0, 500);
    if (p !== '/index.php' && JUNK.test(p)) return;
    if (/^\/(_next|api|admin)\//.test(p)) return;
    const h = buf.get(p) || { kind: opts.kind || 'page', hits: 0, bot: 0, referer: '' };
    h.hits++; if (BOT.test(opts.ua || '')) h.bot++;
    const ref = String(opts.referer || ''); if (ref && !h.referer) h.referer = ref.slice(0, 300);
    buf.set(p, h);
    if (buf.size > 2000) void flush();
    if (!timer) timer = setTimeout(() => { timer = null; void flush(); }, 20_000);
  } catch {}
}

let pruned = 0;
async function flush() {
  const items = [...buf.entries()]; buf.clear();
  if (Date.now() - pruned > 86_400_000) { // once a day: drop one-off addresses not seen for 90 days
    pruned = Date.now();
    await db.notFoundLog.deleteMany({ where: { hits: { lte: 1 }, lastAt: { lt: new Date(Date.now() - 90 * 86_400_000) } } }).catch(() => {});
  }
  for (const [path, h] of items) {
    await db.notFoundLog.upsert({
      where: { path },
      create: { path, kind: h.kind, hits: h.hits, botHits: h.bot, referer: h.referer },
      update: { hits: { increment: h.hits }, botHits: { increment: h.bot }, lastAt: new Date(), ...(h.referer ? { referer: h.referer } : {}) },
    }).catch(() => {});
  }
}
export const flushNotFound = flush; // tests / admin "refresh"
