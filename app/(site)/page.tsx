import { db } from '@/lib/db';
import { T } from '@/lib/tpl';
import { latestIn, withDescendants } from '@/lib/catalog';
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

// "האלבומים הנמכרים ביותר" wall (owner 2026-12-21): the newest music albums of the last two years – category "אלבומים חדשים" first, then the rest
// of "מוזיקה יהודית" (without the deals / USB categories) – never holiday albums (חנוכה, פורים, פסח...)
const HOLIDAY = /חנוכה|פורים|פסח|סוכות|שבועות|ראש[\s-]*השנה|יום[\s-]*כיפור|ימים[\s-]*נוראים|בעומר|בשבט|חגים|חג\s|ליל[\s-]*הסדר|הושענות|שמחת[\s-]*תורה|chanuk|hanuk|purim|pesach|passover|sukkos|succos|rosh[\s-]*hashana|yom[\s-]*kippur|holiday/i;
const VIDEO = /וידאו|וידיאו|video|לצפיה|לצפייה|dvd/i; // albums only, not filmed shows
let bestCache: { at: number; take: number; list: { id: number; name: string; urlPath: string; mainImage: string }[] } | null = null;
async function newMusicAlbums(take: number) {
  if (bestCache && bestCache.take === take && Date.now() - bestCache.at < 600e3) return bestCache.list; // every 10 minutes
  const out: { id: number; name: string; urlPath: string; mainImage: string }[] = [];
  // only albums released in the last ~2 years: the product's "שנת יציאה" (releaseYear; the legacy list ends at 2023, which the
  // legacy admin uses for every newer album too) – a product made on this site without a year counts by its real date (the catalog seed of 2026-11-23 has no real dates).
  // The product number is NOT a date: old albums were added to the store recently too.
  const year = new Date().getFullYear();
  const recent = { OR: [{ releaseYear: { gte: Math.min(2023, year - 2) } }, { releaseYear: null, createdAt: { gte: new Date(Math.max(Date.now() - 730 * 864e5, Date.parse('2026-11-24'))) } }] };
  const all = await withDescendants([56]);
  for (const cats of [await withDescendants([57]), all.filter((c) => c !== 344 && c !== 347)]) {
    const ps = await db.product.findMany({ where: { status: 1, NOT: { mainImage: '' }, id: { notIn: out.map((o) => o.id) }, categories: { some: { categoryId: { in: cats } } }, ...recent }, orderBy: { id: 'desc' }, take: take * 4, select: { id: true, name: true, urlPath: true, mainImage: true } });
    for (const p of ps) if (out.length < take && !HOLIDAY.test(p.name + ' ' + p.urlPath) && !VIDEO.test(p.name)) out.push(p);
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
      const best = await newMusicAlbums((html.slice(a, b).match(cell) || []).length);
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
  // far below the first screen: loaded when the visitor gets near them
  html = html.replace(/<img (src="[^"]*\/n-img-\d\.webp")/g, '<img loading="lazy" $1');
  html = ldScript(organization(), website()) + html;
  return (
    <>
      {/* on a phone the banner in the top bar is the largest picture of the first screen: first in line (same files / sizes as components/Header.tsx) */}
      <link rel="preload" as="image" type="image/webp" imageSrcSet="/t/assets/greenshow/greenshow_topbar_900.webp 900w, /t/assets/greenshow/greenshow_topbar_1300.webp 1300w" imageSizes="(min-width: 1200px) 450px, (min-width: 660px) 640px, 100vw" fetchPriority="high" />
      <div dangerouslySetInnerHTML={{ __html: html }} />
      {T.homeScripts.map((s, i) => <script key={i} dangerouslySetInnerHTML={{ __html: s.replace('const sc=Math.max(W/IW,H/IH)', "const sc=(getComputedStyle(img).objectFit==='contain'?Math.min:Math.max)(W/IW,H/IH)").replace('oy=(H-rh)*0.5', "oy=(H-rh)*((parseFloat(getComputedStyle(img).objectPosition.split(' ')[1]) || 50) / 100)") }} />)}
    </>
  );
}
