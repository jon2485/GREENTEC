import { db } from '@/lib/db';
import { T } from '@/lib/tpl';
import { latestIn } from '@/lib/catalog';
import { albumCard, movieTile, carouselCell, articleCell, href } from '@/lib/render';
import { getHomeDesign, applySection, heroCells } from '@/lib/homeDesign';
import { ldScript, organization, website, SITE, LOGO } from '@/lib/seo';

export const dynamic = 'force-dynamic';
// title / description / keywords exactly as on the legacy homepage
const DESC = 'גרינטק - מוזיקה ותוכן יהודי, חנות אינטרנטית למיטב התכנים לקהל הדתי, החסידי והחרדי. מוזיקה יהודית, מוזיקה חסידית ומגוון פריטים נוספים!';
export const metadata = {
  title: 'גרינטק - מוזיקה ותוכן יהודי',
  description: DESC,
  keywords: 'Greentec , גרינטק , גרינטק - מוזיקה ותוכן יהודי , מוזיקה יהודית , מוזיקה חסידית , תוכן יהודי',
  alternates: { canonical: SITE + '/' },
  openGraph: { title: 'גרינטק - מוזיקה ותוכן יהודי', description: DESC, url: SITE + '/', type: 'website', siteName: 'גרינטק', locale: 'he_IL', images: [{ url: LOGO, alt: 'גרינטק - מוזיקה ותוכן יהודי' }] },
  twitter: { card: 'summary', site: '@Greentec8' },
};

// "האלבומים הנמכרים ביותר": the albums sold most in the last 90 days (paid orders), topped up from the last year and
// then all time, so the 3D wall always shows real, current best sellers
let bestCache: { at: number; take: number; list: { id: number; name: string; urlPath: string; mainImage: string }[] } | null = null;
async function bestSellingAlbums(take: number) {
  if (bestCache && bestCache.take === take && Date.now() - bestCache.at < 3600e3) return bestCache.list; // once an hour
  const out: { id: number; name: string; urlPath: string; mainImage: string }[] = [];
  for (const days of [90, 365, 0]) {
    const since = days ? new Date(Date.now() - days * 864e5) : undefined;
    const rows = await db.orderItem.groupBy({ by: ['productId'], where: { productId: { not: null }, order: { paymentStatus: 'completed', deleted: false, isTest: false, ...(since ? { paidAt: { gte: since } } : {}) } }, _sum: { quantity: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 200 });
    const ids = rows.map((r) => r.productId as number).filter((id) => !out.some((o) => o.id === id));
    if (!ids.length) continue;
    const ps = await db.product.findMany({ where: { id: { in: ids }, status: 1, NOT: { mainImage: '' }, OR: [{ digitalPrice: { not: null } }, { bothPrice: { not: null } }] }, select: { id: true, name: true, urlPath: true, mainImage: true } });
    for (const id of ids) { const p = ps.find((x) => x.id === id); if (p && out.length < take) out.push(p); }
    if (out.length >= take) break;
  }
  bestCache = { at: Date.now(), take, list: out };
  return out;
}

export default async function Home() {
  const design = await getHomeDesign();
  const fns: Record<string, (x: any) => string> = { MUSIC: albumCard, MOVIES: movieTile, JUDAICA: carouselCell, GAMES: carouselCell, ACCESSORIES: carouselCell };
  const [lists, articles] = await Promise.all([
    Promise.all(design.sections.map((s) => (s.enabled === false || !s.categoryIds.length ? Promise.resolve([]) : latestIn(s.categoryIds, s.count)))),
    db.article.findMany({ where: { status: true }, orderBy: { id: 'desc' }, take: 6 }),
  ]);
  const keep = (tok: string, arr: any[], fn: (x: any) => string, html: string) => (arr.length ? html.replace(tok, arr.map(fn).join('')) : html);
  let html = T.home;
  if (design.heroAlbum) {
    const cells = await heroCells(design.heroAlbum, design.heroButton);
    const a = html.indexOf('<!-- Hero Section Start -->'), b = html.indexOf('<!-- Hero Section End -->');
    if (cells && a >= 0 && b > a) {
      const seg = html.slice(a, b); const open = seg.indexOf('>', seg.indexOf('main-carousel hero-carousel')) + 1; const close = seg.lastIndexOf('</div>');
      html = html.slice(0, a) + seg.slice(0, open) + cells + seg.slice(close) + html.slice(b);
    }
  }
  // A section with no products marked "הצג בדף הבית" is hidden entirely (never filled with other products)
  const SECTION: Record<string, string> = { MUSIC: 'Jewish music', MOVIES: 'Movies', JUDAICA: 'Judaica', GAMES: 'Games', ACCESSORIES: 'Accessories' };
  design.sections.forEach((s, i) => {
    if (!lists[i].length) {
      const a = html.indexOf(`<!-- ${SECTION[s.token]} Section Start -->`), b = html.indexOf(`<!-- ${SECTION[s.token]} Section End -->`);
      if (a >= 0 && b > a) { html = html.slice(0, a) + html.slice(b); return; }
    }
    html = applySection(html, s); html = keep(`{{${s.token}}}`, lists[i], fns[s.token], html);
  });
  // Template demo sections that are not real store data → removed (the homepage shows only real, "הצג בדף הבית" products)
  // "חדש באתר" = the live site's 3 USB-collection boxes, each linking to its category (template look, live links)
  {
    const a = html.indexOf('<!-- New on the site Section Start -->'), b = html.indexOf('<!-- New on the site Section End -->');
    if (a >= 0 && b > a) {
      let sec = html.slice(a, b);
      const links = ['/מוזיקה-ב-usb', '/שמע-לילדים-usb', '/dvd-usb'];
      links.forEach((href, i) => {
        sec = sec.replace(new RegExp(`<div class="item-box group i-${i + 1}">([\\s\\S]*?)</div>`), `<a href="${encodeURI(href)}" class="item-box group i-${i + 1}">$1</a>`);
      });
      sec = sec.replace(/<div class="d-flex justify-content-center">\s*<a href="\/search\?sort=new"[\s\S]*?<\/div>/, '');
      html = html.slice(0, a) + sec + html.slice(b);
    }
  }
  for (const name of ['New singles']) {
    const a = html.indexOf(`<!-- ${name} Section Start -->`), b = html.indexOf(`<!-- ${name} Section End -->`);
    if (a >= 0 && b > a) html = html.slice(0, a) + html.slice(b);
  }
  {
    const a = html.indexOf('<!-- Albums Section Start -->'), b = html.indexOf('<!-- Albums Section End -->');
    if (a >= 0 && b > a) {
      const cell = /<div class="single-3d"><a[\s\S]*?<\/a><\/div>/g;
      const best = await bestSellingAlbums((html.slice(a, b).match(cell) || []).length);
      if (best.length) {
        let i = 0; const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        const sec = html.slice(a, b).replace(cell, () => { const p = best[i++]; return p ? `<div class="single-3d"><a href="${href(p)}"><img alt="${esc(p.name)}" class="rounded lazy" src="${esc(p.mainImage)}" style="display: inline-block;"></a></div>` : ''; });
        html = html.slice(0, a) + sec + html.slice(b);
      }
    }
  }
  html = keep('{{ARTICLES}}', articles, articleCell, html);
  html = html.replace(/\{\{\w+\}\}/g, '');
  // one H1 per page: the template titles every section with <h1>; all but the first (the hero) become <h2> (same class, same look)
  { let n = 0; html = html.replace(/<h1(\s[^>]*)?>([\s\S]*?)<\/h1>/g, (m, a, t) => (n++ === 0 ? m : `<h2${a || ''}>${t}</h2>`)); }
  html = html.replace(/<img([^>]*?)\salt=""/g, '<img$1 alt="" role="presentation"').replace(/<img((?:(?!alt=)[^>])*)>/g, (m, a) => `<img${a} alt="">`);
  html = html.replace(/(<img[^>]*src="[^"]*n-img-1[^"]*"[^>]*?)alt=""/, '$1alt="אוספי USB מוזיקה"').replace(/(<img[^>]*src="[^"]*n-img-2[^"]*"[^>]*?)alt=""/, '$1alt="אוספי USB לילדים"').replace(/(<img[^>]*src="[^"]*n-img-3[^"]*"[^>]*?)alt=""/, '$1alt="אוספי USB וידאו לצפייה"');
  html = ldScript(organization(), website()) + html;
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {T.homeScripts.map((s, i) => <script key={i} dangerouslySetInnerHTML={{ __html: s.replace('const sc=Math.max(W/IW,H/IH)', "const sc=(getComputedStyle(img).objectFit==='contain'?Math.min:Math.max)(W/IW,H/IH)").replace('oy=(H-rh)*0.5', "oy=(H-rh)*((parseFloat(getComputedStyle(img).objectPosition.split(' ')[1]) || 50) / 100)") }} />)}
    </>
  );
}
