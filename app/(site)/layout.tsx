import type { Metadata } from 'next';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { getSettings } from '@/lib/settings';
import { parseScripts, trackingEnabled } from '@/lib/headerCodes';
import { parseGaEvents, GA_FIRE } from '@/lib/gaEvents';

const SITE = process.env.SITE_URL || 'https://www.greentec.co.il';
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'גרינטק – מוזיקה יהודית, סרטים ותוכן יהודי', template: '%s' },
  robots: process.env.STAGING === '1' ? { index: false, follow: false } : undefined,
  icons: { icon: '/t/assets/images/logo-v.png', apple: '/t/assets/images/logo.png' },
  applicationName: 'גרינטק',
  openGraph: { siteName: 'גרינטק', locale: 'he_IL', type: 'website' },
  formatDetection: { telephone: false },
};
export const viewport = { themeColor: '#161616', width: 'device-width', initialScale: 1 };

// Start React's hydration only after the whole HTML document has been parsed (DOMContentLoaded).
// Next.js loads its chunks with async scripts; on a slow connection they run while the (large) page is still
// streaming in, React then hydrates a half-parsed <body>, throws error #418 and rebuilds the page on the client,
// which detaches everything the template scripts (Flickity, quick view, buttons) bound to. Chunks pushed before
// DOMContentLoaded are held and handed to the webpack runtime afterwards. If anything here is unexpected the
// page keeps working as server HTML + template scripts.
const HYDRATION_GATE = `(function(){try{var d=document;if(d.readyState!=='loading')return;var a=self.webpackChunk_N_E=self.webpackChunk_N_E||[];
var held=[],rt=Object.prototype.hasOwnProperty.call(a,'push')?a.push:null,open=false,depth=0,ap=Array.prototype.push;
function run(c){depth++;try{rt(c)}finally{depth--}}
function flush(){if(!open||!rt)return;var h=held;held=[];for(var i=0;i<h.length;i++)run(h[i])}
function q(){if(depth>0)return ap.apply(a,arguments);for(var i=0;i<arguments.length;i++){if(open&&rt)run(arguments[i]);else held.push(arguments[i])}return a.length}
Object.defineProperty(a,'push',{configurable:true,get:function(){return q},set:function(f){rt=f;flush()}});
d.addEventListener('DOMContentLoaded',function(){open=true;flush()})}catch(e){}})();`;

// Second half of the gate, independent of script order: Next streams the page data (RSC payload) through
// self.__next_f in inline scripts in <body>, after this <head> script has run. Holding that data until
// DOMContentLoaded keeps React from hydrating before the whole page is parsed, even when a cached chunk ran
// before the webpack gate above could be installed.
const FLIGHT_GATE = `(function(){try{var d=document;if(d.readyState!=='loading'||self.__next_f)return;var held=[],cb=null,open=false,arr=[];
function flush(){if(!open||!cb)return;var h=held;held=[];for(var i=0;i<h.length;i++)cb(h[i])}
Object.defineProperty(arr,'push',{configurable:true,get:function(){return function(){for(var i=0;i<arguments.length;i++){if(open&&cb)cb(arguments[i]);else held.push(arguments[i])}return held.length}},set:function(f){cb=f;flush()}});
self.__next_f=arr;d.addEventListener('DOMContentLoaded',function(){open=true;flush()})}catch(e){}})();`;
const TAWK_DEFAULT = 'https://embed.tawk.to/5e4eca79298c395d1ce8f925/default'; // greentec.servise tawk account (owner 2026-12-19); was 6a909bd5… in an account we can't reach
const V = (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.BUILD_ID || String(Date.now())).slice(0, 8);

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const st = trackingEnabled() ? await getSettings().catch(() => ({} as Record<string, string>)) : ({} as Record<string, string>);
  const codes = parseScripts(st.header_landing || '');
  const gaCart = parseGaEvents(st.ga_events).filter((e) => e.type === 'cart');
  return (
    <html lang="he" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: FLIGHT_GATE + HYDRATION_GATE }} />
        {/* fonts come from our own server (@font-face in style.css); the three that the top of every page needs start with the page */}
        <link rel="preload" href="/t/assets/fonts/TelAviv-BrutalistBold.woff2?v=2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/t/assets/fonts/TelAviv-BrutalistRegular.woff2?v=2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="preload" href="/t/assets/fonts/heebo-hebrew.woff2" as="font" type="font/woff2" crossOrigin="" />
        <link rel="stylesheet" href="/t/vendor/flickity.min.css" />
        <link rel="stylesheet" href="/t/vendor/flickity-fade.css" />
        <link rel="stylesheet" href="/t/vendor/bootstrap.rtl.min.css" />
        <link rel="stylesheet" href={"/t/assets/css/greenshow-topbar.css?v=" + V} />
        <link rel="stylesheet" href={"/t/assets/css/style.css?v=" + V} />
        <link rel="stylesheet" href={"/t/assets/css/gt-app.css?v=" + V} />
        <link rel="stylesheet" href={"/t/assets/css/order-view.css?v=" + V} />
        <script src="/t/vendor/flickity.pkgd.min.js" defer></script>
        <script src={"/t/vendor/flickity-fade.js?v=" + V} defer></script>
        {st.google_site_verification ? <meta name="google-site-verification" content={st.google_site_verification} /> : null}
        {gaCart.length ? <script dangerouslySetInnerHTML={{ __html: `window.GT_GA_CART=${JSON.stringify(gaCart).replace(/</g, '\\u003c')};window.GT_GA_FIRE=${GA_FIRE};` }} /> : null}
        {codes.map((c, i) => (c.src ? <script key={i} src={c.src} async={c.async} /> : <script key={i} dangerouslySetInnerHTML={{ __html: c.code! }} />))}
      </head>
      <body>
        <div className="d-flex flex-column min-vh-100">
          <Header />
          {children}
          <Footer />
        </div>
        {/* overlays the template scripts build at load (quick view, GreenShow teaser) live here, outside React's tree */}
        <div id="gt-overlays" dangerouslySetInnerHTML={{ __html: '' }} />
        {/* defer: a blocking script here pauses the HTML parser in the middle of React's tree; under load React then starts
            hydrating a half-parsed <body> and throws away the server HTML (React error #418). Deferred scripts keep their order. */}
        <script src="/t/vendor/jquery.min.js" defer></script>
        <script src="/t/vendor/bootstrap.bundle.min.js" defer></script>
        <script src={"/t/assets/js/main.js?v=" + V} defer></script>
        <script src={"/t/assets/js/quickview.js?v=" + V} defer></script>
        <script src={"/t/assets/js/greenshow-teaser.js?v=" + V} defer></script>
        <script src={"/t/assets/js/gt-site.js?v=" + V} defer></script>
        <script src={"/t/assets/js/gt-pack.js?v=" + V} defer></script>
        {/* small WhatsApp button for enquiries (owner 2026-12-17) – bottom left, opposite the tawk.to chat; number from Setting "whatsapp" */}
        <a className="gt-wa" href={`https://wa.me/${String(st.whatsapp || '972508666800').replace(/\D/g, '') || '972508666800'}?text=${encodeURIComponent('שלום גרינטק, יש לי שאלה')}`} target="_blank" rel="noopener" aria-label="פנייה בוואטסאפ"><svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><path fill="#fff" d="M16.04 3C9.4 3 4 8.36 4 14.97c0 2.11.56 4.17 1.62 5.99L4 29l8.25-1.6a12.1 12.1 0 0 0 3.79.6C22.68 28 28 22.64 28 16.03 28 9.4 22.68 3 16.04 3Zm0 22.9c-1.21 0-2.4-.2-3.53-.6l-.5-.18-4.9.95.96-4.73-.2-.48a9.86 9.86 0 0 1-1.45-5.1c0-5.47 4.47-9.92 9.62-9.92 5.3 0 9.8 4.45 9.8 9.92 0 5.47-4.5 10.14-9.8 10.14Zm5.4-7.43c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.25-.46-2.38-1.47-.88-.78-1.47-1.75-1.64-2.05-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.53-.08-.15-.67-1.6-.92-2.2-.24-.57-.49-.5-.67-.5h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.47 1.07 2.88 1.22 3.08.15.2 2.1 3.2 5.08 4.49.71.3 1.27.49 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.41-.08-.13-.27-.2-.57-.35Z"/></svg></a>
        {/* tawk.to live chat (owner 2026-12-17): production only; small bubble just above the WhatsApp button, bottom left (owner 2026-12-19; no CSS zoom/transform on the tawk iframe – iPhone Safari draws it broken), loaded after the page so it never slows the first paint.
            Setting "tawk_embed" (an embed.tawk.to address) overrides the default property; "off" turns it off. */}
        {trackingEnabled() && st.tawk_embed !== 'off' ? <script dangerouslySetInnerHTML={{ __html: `(function(){var u=${JSON.stringify(/^https:\/\/embed\.tawk\.to\//.test(st.tawk_embed || '') ? st.tawk_embed : TAWK_DEFAULT)};function go(){window.Tawk_API=window.Tawk_API||{};var cs=document.querySelector('.cart-sticky'),wb=(cs&&getComputedStyle(cs).display!=='none')?86:14;window.Tawk_API.customStyle={visibility:{desktop:{position:'bl',xOffset:12,yOffset:80},mobile:{position:'bl',xOffset:2,yOffset:wb+56}}};window.Tawk_LoadStart=new Date();var s=document.createElement('script');s.async=true;s.src=u;s.charset='UTF-8';s.setAttribute('crossorigin','*');document.body.appendChild(s);}if(document.readyState==='complete')setTimeout(go,1500);else window.addEventListener('load',function(){setTimeout(go,1500)});})();` }} /> : null}
      </body>
    </html>
  );
}
