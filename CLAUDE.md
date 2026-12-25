# GREENTEC 2.0 — handoff for Claude Code

> **בעברית, בקצרה:** זה האתר החדש של גרינטק (greentec.co.il). הוא מחליף את מערכת UPME/PHP הישנה. חזית האתר בנויה לפי העיצוב המאושר. ממשק הניהול צריך לשכפל את המערכת הקיימת **בדיוק**, בתוספת השיפורים שסוכמו. הבעלים מדבר עברית: כל תשובה אליו בעברית.

## 1. Goal and non‑negotiables

- Rebuild greentec.co.il (Jewish music, films, Judaica and games store; about 3,900 products, about half of them digital albums) without the legacy PHP code or its developer.
- **Admin = identical structure to the current UPME admin.** Same menu, same screen names, the same `/admin?am={module}&ac={action}&id={id}` URLs, and saves to `/admin/adminAjax/{Module}/{action}/{id}`. The only changes are the agreed improvements (§4).
- **Every product URL and its SEO must be preserved exactly:** `urlPath`, title, meta description, canonical, H1 and content. These live in the `Product` table and are served by `app/(site)/[...slug]`. Never rename a slug automatically.
- **Design is the top priority.** The approved design is the template in `design/template-v2/*.html`, with its assets in `public/t/`. Reuse its markup and classes exactly; don't invent a new look. Earlier minimal or "Musica/Milando" redesigns were rejected.
- **Hebrew, RTL, mobile‑first.** Reply to the owner in Hebrew.

## 2. Security & data rules (from the owner — must follow)

- **No customer personal data in this repo, ever.** That means no names, emails, phones, addresses or orders. The repo is public, so recommend the owner make it private. `data/greentec-seed.json.gz` holds only the public catalog plus admin content (categories, suppliers, pages, articles, blocks, labels, order statuses, gallery images, 10 redirects).
- Legacy customer and order exports stay **only on the owner's PC**. Importing real orders and users is a later, separately approved step.
- Never store or print passwords, API keys or card data. Credentials go in Railway variables only.
- Staging must stay password‑protected (`STAGING_USER`/`STAGING_PASS` basic auth in `middleware.ts`) and noindex (`STAGING=1`).
- Payments on staging are a **test gateway** (`/pay/[id]`, `app/api/pay`). No real charges. A real gateway (and Green Invoice / חשבונית ירוקה) comes later, with the owner's approval.

## 3. Stack & layout

- **Next.js 15 (App Router) + PostgreSQL via Prisma 6.** Bootstrap 5 RTL, jQuery and Flickity come from the template (`public/t/vendor`).
- **Digital files (about 100 GB of RAR/ZIP)** go in a **Railway Storage Bucket** (S3‑compatible; storage $0.015/GB‑month, no egress or operation fees). Downloads are **short‑lived signed URLs straight from the bucket** (`lib/storage.ts`, `app/api/download/[id]`). Files must never be streamed through the web server.
- `Product.digitalFile` holds the bucket object key, e.g. `products/8843/album.rar`.

```
app/(site)/            storefront (own root layout: Header + Footer from the template)
  page.tsx             homepage = tokenized template (components/tpl.json) + live products
  [...slug]/page.tsx   resolves product (exact urlPath) → category → page → article → 301 redirect
  supplier/[id]        manufacturer/artist page (new; legacy had none)
  cart, checkout, pay/[id], account (?tab=details|password|downloads|orders|wishlist), login, signup, search, articles
app/api/               cart, search, wishlist, checkout, pay (test), download/[id], auth/*, account, health
app/admin/             ← TO BUILD (see §5). Needs its own root layout (no storefront header)
lib/                   db, auth (scrypt + HMAC cookie), cart (cookie), cartData (totals/shipping/coupon),
                       catalog (listing, pinning, bundles-first), render (template cards), pages (shop/product HTML),
                       orders (completeOrder → DownloadGrant), downloads, storage (S3), format (3 prices)
components/            Header.tsx, Footer.tsx, template-parts.json, tpl.json (extracted template fragments + icons)
prisma/schema.prisma   data model mirroring UPME admin field names
scripts/seed.mjs       seeds the DB from data/greentec-seed.json.gz when empty (runs on every start; no-op if seeded)
tools/extract_tpl.py   regenerates components/tpl.json from design/template-v2 (python3 tools/extract_tpl.py design/template-v2 data/greentec-seed.json.gz components/tpl.json)
docs/                  audit specs: 17-Admin-System-Spec.md (authoritative admin spec), 02-Admin-Screen-Inventory.csv (54 screens), business rules, bundles, SEO mapping, PRD, acceptance tests
design/template-v2/    approved HTML pages (assets are under public/t — paths in the HTML are ./assets, ./vendor)
```

**Images:** product images are hot‑linked from `https://www.greentec.co.il/uploads_thumbs/resized/{large|medium}/products/{⌈id/750⌉}/{id}/main_image.webp` (`LEGACY_MEDIA_BASE`). Before go‑live, copy them into the bucket and serve them through a `/media/...` route.

**Note:** the cloud sandbox that started this project couldn't download Prisma engines (binaries.prisma.sh was blocked), so the DB code is **not yet run end‑to‑end**. `next build` compiles. Run it locally or on Railway first and fix whatever breaks.

## 4. Agreed improvements (the only allowed deviations from UPME)

1. **3 fixed prices per product:** `digitalPrice` (הורדת האלבום), `physicalPrice` (עותק פיזי), `bothPrice` (רכישת האלבום + הורדה). Legacy rule: `price` = download price, `price + physical_price` = both. The seed already split the prices this way. `lib/format.ts priceOptions()` drives every price display.
2. **Simple coupons, starting from zero.** Types: percent / amount / free shipping. Optional min total, max uses and expiry (`Coupon` model). Don't import the 9 legacy coupons.
3. **Bundles (מארזים):** a product with `isSet=true`, plus `BundleItem` rows (`source = set | ref_product`). A bundle can be composed from existing products and/or have its own uploaded file. Buying a bundle grants downloads for its own file and every component file. Bundles appear **before** single products on category, supplier and search pages (`Category.bundlesFirst`).
4. **Pinning (נעיצה):** `ProductCategory.pinned` and `ProductSupplier.pinned`. Pinned items stay first in every sort.
5. **Design screen** in admin: homepage slider (Album 1 → hero), homepage sections (which categories feed each section, item counts) and menus. Today the hero and section titles are static from the template, and the sections are fed by `latestIn()` in `app/(site)/page.tsx`. Make them editable.
6. **Download rights:** every paid order line with mode `digital` or `both` (or an `onlyDigital` product) creates a `DownloadGrant` (`lib/orders.ts`). The same applies to historical paid orders when they're imported later. The owner will re‑upload the RAR files.

## 5. What's left (in order)

1. **Railway staging — DONE (2026-11-23):** project `greentec-staging` (Postgres + bucket `greentec-files` in ams + service `web` from this repo, auto-deploy on push to main), URL https://web-production-4cc24908.up.railway.app, basic-auth user `greentec`, password in the `STAGING_PASS` variable. First deploy seeded 3,878 products successfully. Original plan: a project with Postgres + Bucket + this repo. Variables: `DATABASE_URL` (reference), `STAGING=1`, `STAGING_USER`, `STAGING_PASS`, `SESSION_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (generated test values; never the owner's real password), `SITE_URL`, and the bucket variables (`BUCKET`/`ENDPOINT`/`ACCESS_KEY_ID`/`SECRET_ACCESS_KEY`/`REGION` or `S3_*`). `npm start` runs `prisma db push` → seed → `next start`. Generate a domain and give the URL plus basic‑auth credentials to the owner.
2. **Verify the storefront on staging.** Check home, category pages (sort, paging, price filter, pinned, bundles), product pages (options, quick view, add to cart), cart, checkout → test payment → downloads tab, search, articles and pages. Run an SEO check: for a sample of 200 products from `data/greentec-seed.json.gz`, compare title, meta and canonical against `urlPath`.
3. **Admin (`app/admin`) — FIRST VERSION BUILT (2026-11-23):** `app/admin/page.tsx` (dispatch by am/ac), `app/admin/adminAjax/[...p]/route.ts` (all saves, JSON `{status,message,redirect?,reload?}`), screens in `lib/admin/*` (`resources.ts` = config-driven CRUD for the simple screens; `products.ts`, `orders.ts`, `content.ts`), client JS/CSS in `public/admin-assets/`. Uploads go browser → bucket (presigned PUT, multipart > 64 MB; bucket needs CORS with `ExposeHeaders: ETag` — `POST /admin/adminAjax/storage/cors` sets it). Admin images are served via `/media/...`. Homepage design is stored in Setting `home_design` (`lib/homeDesign.ts`). Smoke-tested locally against a seeded Postgres (all 51 menu screens load; product/category/set/order/coupon/menu/design saves work). Still open: wiring `header_landing`/`header_order_success`/`google_site_verification` settings into the storefront, Google Shopping feed route, Search Console report, coupon bulk codes. Original spec: following `docs/17-Admin-System-Spec.md` and `docs/02-Admin-Screen-Inventory.csv` (screens A01–A54; same Hebrew names, same `am`/`ac` values).
   - **Sidebar groups:** הזמנות · מוצרים · שיווק · תוכן · משלוחים · משתמשים · דוחות · SEO · מערכת. The UI should be Metronic‑like, clean and RTL.
   - **Fully functional first:**
     - products: list with filters; edit with the **14 tabs** כללי, מחיר (3 prices), קטגוריות, מאפייני מוצר, תמונות, משימות מתוזמנות, SEO, מוצרים נלווים, תוויות, הגדרות עיצוביות, הנחות, קבצים דיגיטליים (direct browser→bucket upload with presigned PUT, multipart for big files, bucket CORS), וריאציות, שונות
     - categories (with item ordering + pin); suppliers (with pin); sets (bundles)
     - orders (list, view, payment status, user status, memos, lines, and "צפייה כלקוח")
     - order statuses, users (card + credits), coupons, shipping, pages, articles, menus, galleries/slider, blocks, labels, redirects, system settings, headers
     - reports: digital downloads by date/supplier/vendor (from `DownloadLog`), searches, wishlist, product stats
   - The other screens can start as working lists.
   - **Never build "כיבוי האתר" (shutdown) or "התחברות כמשתמש" (login‑as‑user) without the owner's explicit approval.**
   - Admin access: `User.type` in 69/70/99 (`lib/auth.ts requireAdmin`).
3a. **Migration from the legacy site (docs/MIGRATION.md) — A–D BUILT (2026-11-23), E waits for `design/admin-template`:**
   - A: `scripts/import-legacy-admin.mjs` merges `data/legacy-admin-full.json.gz` (runs once automatically on start via `--once`; re-run from admin → מערכת → ייבוא נתונים מהמערכת הישנה). Never touches urlPath/SEO/names seeded from the storefront.
   - C: `lib/imageMigration.ts` copies legacy images to `media/legacy/...` in the bucket and rewrites DB URLs (admin button, background job, status in Setting `image_migration`).
   - D: `app/api/migrate/{files,upload-url,complete,cors}` with `MIGRATION_TOKEN` (Railway variable; endpoints are exempt from staging basic auth). **TODO after the file migration: delete `app/api/migrate/*`, `lib/migrate.ts`, the middleware exemption, and the `MIGRATION_TOKEN` variable.**
   - B: `lib/legacyPersonal.ts` + the same admin screen: files are parsed in the browser and sent in batches (nothing stored on disk/logged). Users keyed on `User.legacyId`, orders keep their legacy id (`Order.legacy=true`), paid digital lines → DownloadGrant. "שכחתי סיסמה": `/forgot-password`, `/reset-password`, `lib/mail.ts` (`MAIL_PROVIDER` resend|brevo|sendgrid, `MAIL_API_KEY`, `MAIL_FROM`). Imported customers have no password; login sends them to set one.
   - Tracking codes (`header_landing`, `header_order_success`, `google_site_verification`) are wired into the storefront, **production only** (not when `STAGING=1`).
4. **Bulk upload of the 100 GB:** a script or guide (e.g. rclone or Cyberduck to the bucket), matched to products by id/filename, then setting `Product.digitalFile`.
5. **Later, each with separate approval:** import real users and orders (from the owner's PC export, never committed), the real payment gateway, emails/SMS for order statuses, image migration, and DNS cutover.

## 5b. Full migration & admin redesign

See **docs/MIGRATION.md** (owner request 2026-11-23): import everything from the legacy site (non-personal data in `data/legacy-admin-full.json.gz`; personal data only via the admin import screen), images, digital files receiving endpoint, and rebuild the admin look on the "Modern" admin1 template, RTL and mobile-first.

## 6. Conventions

- Storefront HTML is generated server‑side as strings that copy the template markup (`lib/render.ts`, `lib/pages.ts`) and are rendered with `dangerouslySetInnerHTML`. Use plain `<a>` links (full page loads), so the template's jQuery/Flickity scripts re‑initialize.
- Client behaviour lives in `public/t/assets/js/gt-site.js` (cart, wishlist, live search, shop toolbar) and `quickview.js` (reads `data-qv-*`, including `data-qv-opts`).
- Commit messages in English; replies to the owner in Hebrew.

## 7. SEO (2026-11-24)

- `lib/seo.ts`: JSON-LD builders (OnlineStore, WebSite+SearchAction, Product/AggregateOffer, BreadcrumbList, CollectionPage/ItemList, Article), `listingSeo()` (canonical: page N self-canonical, sort → plain page, filters min/max/sup → noindex,follow), `demoteH1()` (one H1 per page), entity decoding.
- Legacy title / meta description / keywords / canonical / H1 / content are never changed; only empty descriptions get a generated fallback. A 150-product sample matched the live site 150/150 (title, canonical, H1, description where present).
- No `aggregateRating`: the legacy site printed invented ratings (against Google's rules) – do not add ratings without real reviews.
- `app/sitemap.ts` (all public URLs + product images), `app/robots.ts`, `/feeds/google-shopping.xml` (physical products for Google Merchant Center), `/search/results` → `/search` (legacy), non-www → www in `middleware.ts` (production only).
- At go-live: remove STAGING=1, set SITE_URL=https://www.greentec.co.il, submit the sitemap in Search Console (the legacy verification code `RLskCWeT87U2JNdwUPnndsr8gFA6ychYZJnLaUPVUn4` goes in Setting `google_site_verification`), add the feed in Merchant Center.

## 8. Purchase buttons = the live legacy pages (2026-11-25)

- Every legacy product page was scraped (4,500 URLs, Setting `legacy_buttons`) and applied through the temporary `/api/migrate/buttons`: one button per option, exactly the legacy text and price ("הורדת האלבום - ₪50", "רכישת האלבום + הורדה - ₪25", "הוספה לסל - ₪70"). Legacy modes: `product_digital_downloads=0` → `digitalPrice` (download only), `=1` → `bothPrice` (album + download, shipped), quantity form → physical (`price`/`newPrice`), `product_link_price` → `buyLabels.link` (extra linked edition, e.g. "אלבום USB - 65 ₪", mode `link`, shipped).
- `Product.buyLabels` = `{digital?, both?, physical?, link?: {label, price}, order: [...]}`; `lib/format.ts priceOptions()` reads it. Crossed-out price = `price` when `newPrice` is set and higher than what is charged.
- Verified page-by-page against the legacy site (3,878 products). `scripts/audit-legacy.mjs` compares against `legacy_buttons` on every start.
- TODO with the other migration routes: delete `app/api/migrate/buttons`.

## 9. Tests and checks (2026-11-26)

- `tests/e2e` (Playwright): storefront, product buttons, stock, checkout → test payment → downloads, security, admin (every menu screen loads, no-op saves change no stored field). How to run: `tools/e2e-local/README.md`. Run them before pushing.
- `npm run typecheck` must stay clean.
- Hydration gate in `app/(site)/layout.tsx`: React hydrates only after DOMContentLoaded (fixes React #418 on slow connections, which broke the template scripts' buttons). Template scripts are `defer`.
- Category default order = the legacy "סדר מוצרים" (`Category.productsOrder`, legacy values such as `attr.2:desc`), inherited from the nearest parent; category pages include sub-category products unless `hideChildCats`. First 12 products matched the live site in 148/151 categories (the rest: a legacy dead link, the custom games page, a 404 URL).
- `Product.releaseYear` comes from legacy `attributes[2]` (option id → year, `scripts/seed.mjs` LEGACY_YEARS).
- Admin saves keep stored text when only CRLF/whitespace differs (`keepUnchanged` in `lib/admin/ui.ts`); switches are read with `getAll` (a hidden "0" precedes the checkbox).
- Legacy Google Shopping feed URL `/GoogleShopping/feed/1` serves the same feed as `/feeds/google-shopping.xml`.

## 10. משתמש ספק – supplier users (2026-11-26, owner: "critical, exactly like the legacy site")

- A supplier is a registered user the admin made **"משתמש פרימיום" (type 50)** (80 also accepted) and linked to products
  (product → מאפייני מוצר → משתמש ספק; `Product.vendorUserId`). All 31 legacy suppliers are type 50.
- Legacy links use legacy user ids: kept in `Product.vendorLegacyId`; `vendorUserId` is filled when that user is imported
  (`lib/legacyPersonal.ts`, and `syncVendorUsers()` in `scripts/seed.mjs` on every start). Until then the editor shows "L<id>".
- Supplier's personal area: `/account?tab=sales` "רכישות למוצרים שלי" (legacy `/user/profile` #list-orders2): every PAID line of
  his products – מספר הזמנה, תאריך הזמנה (date + time), המוצר (+ "[מוצר דיגיטלי]"), כמות, מחיר. Never buyer details.
- Admin: user card → "הזמנות ספק" (#, order number → order, payment date+time, product, qty, price, סטטוס tick =
  `OrderItem.supplierStatus`, one-way, endpoint `ProductUserSuppliers/update_order_item_status` as in legacy) and
  דו"חות → קבצים דיגיטליים with "משתמש ספק" + dates → PDF / Excel. `lib/vendors.ts`, test `tests/e2e/vendor.spec.ts`.
- Test orders (`Order.isTest`, every checkout on staging) count in the supplier views only when `STAGING=1`, marked
  "[הזמנת בדיקה]" – never in production. Product editor warns when a product has no משתמש ספק and offers, in one click, the
  supplier user linked to the same artist's other products (`data-set-vendor`).
- Album samples uploaded from the admin (bucket key `products/{id}/sample/{file}`) are played from `/media/sample/{id}/{file}`
  (`sampleUrl()` in `lib/mediaProxy.ts`, byte ranges for iPhone); only that folder is public, never the album file.
- "לא להציג לאמן" (owner 2026-12-21): a tick per line in admin order → מוצרים (`OrderItem.vendorHidden`, saved at once via
  `orders/vendor_hide`). A ticked line is left out of the supplier's personal area, the user card → הזמנות ספק and
  דו"חות → קבצים דיגיטליים (`vendorSalesWhere`, `digitalSales`).
- "המלאי אזל" (owner 2026-12-21): `completeOrder` marks a line `OrderItem.stockOut` when its stock decrement leaves the product at 0;
  the admin order shows a red alert above the tabs + a badge on the line, the orders list a badge next to the order number.
- Supplier activity (owner 2026-12-21): `UserActivity` rows (login / visit of /account / sales = "רכישות למוצרים שלי", `lib/activity.ts`,
  suppliers only, throttled). Admin dashboard card "הספקים – כניסות וצפייה במכירות" (`vendorActivityCard` in `lib/admin/content.ts`).
- TODO after the orders are imported: copy the legacy "סטטוס" ticks (legacy user card → הזמנות ספק, read-only) to `supplierStatus`.
- Hydration gate also holds `self.__next_f` (page data) until DOMContentLoaded – robust when a cached chunk runs early.

## 11. Customers, orders and history from the legacy site (2026-11-26, owner: "continue exactly where I stopped")

- `app/api/migrate/personal` (MIGRATION_TOKEN, temporary) runs the same import as the admin screen (`lib/legacyPersonal.ts`):
  kinds `users`, `orders`, `carts` (abandoned carts + deleted orders), `supplierPaid`; `GET ?what=summary|orderStates|supplierLines`
  returns counts only. The data goes from the owner's browser (legacy admin + its IndexedDB exports) straight to the DB.
- Users keep the legacy id (`User.legacyId`); a second legacy account with the same e-mail → `LegacyUserAlias` (its orders,
  downloads and supplier products go to the first account). Orders keep the legacy id; a staging test order that holds a
  legacy number is moved to 9,000,000 + id. Dates are Israel time (DST aware, `israelTime()`).
- Line mode: "כולל מוצר פיזי: X" under the legacy line name = album + download (`both`); otherwise prices, then the order
  status ("הרכישה הדיגיטלית הושלמה!" / "החבילה נשלחה!"). Paid `digital`/`both` lines → DownloadGrant → buttons in
  /account?tab=orders (per line, per bundle component, "הורדת כל הקבצים") – `lib/orderFiles.ts`.
- "שולם לספק" (supplier card → הזמנות ספק → סטטוס): the legacy page shows a ticked line without its line id, so ticks are
  matched by order + supplier + product name/price/qty. Re-importing an order keeps the ticks and `legacyItemId`.
- `Order.trackingCode` = legacy "קישור מעקב הזמנה". Legacy credits and SMS were empty (checked) – nothing to import.
- Done on staging 2026-11-26 (`tools/legacy-sync/`): orders, sums per payment status, accounts, supplier lines and ticks
  identical to the legacy site. Line types are exact for Yossi Klein's products (his supplier view); for other lines they
  are inferred (~99% on Yossi's lines as a test). 558 legacy lines have no product (deals, coupon lines, deleted items).
- Legacy admins (type 70) are not in the legacy user list API – never treat them as deleted.
- At cutover: run the browser sync once more (`run({skipUsers:true, skipOrders:true})`), then delete
  `app/api/migrate/personal`, `tools/legacy-sync` and the other migration routes.

## 12. URL / SEO parity with the legacy site (2026-11-27, owner: "super critical – years of Google rankings")

- Full check (browser crawl of the live site, every page compared with staging through `/api/migrate/peek`):
  5,246 legacy URLs (the legacy site has no sitemap; our sitemap + every internal link), 14,710 image URLs.
  Result: same status, title, canonical, H1, keywords and robots on every page; legacy redirects copied (14);
  descriptions differ only where the legacy page had none (generated fallback, by design).
- Fixed on the way: `/products/category/{id}` (69 indexed Judaica categories without an address), supplier/contact/
  articles titles (no " | גרינטק"), keywords lost in the export ([REDACTED] → restored from the live pages), robots
  noindex of 2 pages, 2 supplier names cut at a quote, `/index.php` `/home` `/home/index` `/Articles` → 301,
  listing pages canonical to page 1 (legacy), `/articles/` keeps its legacy canonical, trailing slashes → 308 in middleware.
- Images keep their legacy addresses: `/uploads/...`, `/uploads_thumbs/...` are served from the bucket copy
  (`media/legacy/<path>`, `lib/mediaProxy.ts`, stable URL, 1-year cache); a missing one is fetched once from
  `LEGACY_IMAGE_ORIGIN`. No expiring signed-URL redirects for public images.
- Staging noindex is runtime-only (middleware). Never add build-time noindex headers (next.config) – they would
  survive into production.

### Cutover checklist (SEO)
1. Final sync of orders (§11). 2. `LEGACY_IMAGE_ORIGIN` = an address of the old server that still works after the DNS
   move (ask the host), or confirm every image is in the bucket. 3. Remove `STAGING`, `STAGING_USER/PASS`, set
   `SITE_URL=https://www.greentec.co.il`, redeploy (fresh build). 4. DNS: keep Cloudflare proxy (caching of images).
5. Right after the switch: re-run the crawl comparison against the live domain, robots.txt (Allow), no X-Robots-Tag,
   non-www → www, http → https. 6. Search Console: submit /sitemap.xml, watch "Pages" and 404s for two weeks;
   any old URL that shows up as 404 → add a 301 in the admin (Redirect table).

## 13. PayPlus and "המשך עם Google" (2026-11-27)

- PayPlus (`lib/payplus.ts`, `app/api/payplus/{start,callback}`): Railway variables `PAYPLUS_API_KEY`, `PAYPLUS_SECRET_KEY`,
  `PAYPLUS_PAGE_UID`, `PAYPLUS_ENV=staging|production` (staging = PayPlus test terminal). An order is paid only after a
  signed callback (or the customer's return) AND PayPlus's own IPN answer approves it with the same amount;
  `completeOrder` is atomic (no double stock/coupon). The callback is exempt from the staging password.
  Real charges only with the owner's explicit approval; on staging use the test terminal.
- Google sign-in (`lib/google.ts`, `app/api/auth/google`): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; redirect URI
  `{SITE_URL}/api/auth/google/callback`. Logs in by verified e-mail – imported legacy customers get in without a password.

## 14. Mail, shipping, order updates (2026-11-29)

- Mail: Brevo (`MAIL_PROVIDER=brevo`, `MAIL_API_KEY`, `MAIL_FROM="גרינטק <sales@greentec.co.il>"`), domain authenticated (brevo-code, brevo1/2._domainkey, DMARC p=none). On staging (`STAGING=1`) `lib/mail.ts` sends only to `@greentec.co.il` (+ `MAIL_STAGING_ALLOW`) because staging holds real customers.
- Order e-mails (`lib/orderMail.ts`): confirmation on first payment (`completeOrder`), status change when the status has "שליחת הודעה", tracking link when `trackingCode` is set/changed, admin note with "לשלוח ללקוח". Personal area shows the tracking link and the status message.
- Shipping (`lib/shipping.ts`): methods per country (checkout country select, default IL); fixed price, or weight tiers when the method has no price (legacy "משקלים", seeded by `syncShippingWeights()`); "חינם מעל" only when > 0, and only ABOVE the sum: exactly ₪150 pays for shipping (owner 2026-12-24).
- Railway limits: web 1 vCPU / 2 GB, Postgres 1 vCPU / 1 GB (owner budget: never above ~$120/month, site must never go down → no hard billing limit).

## 15. חשבונית ירוקה (morning) – invoices (2026-12-06)

- `lib/greenInvoice.ts`: one "חשבונית מס / קבלה" (type 320) per paid order, built like the legacy site's documents
  (description = order number, a row per line with catalogNum = מק"ט and VAT-inclusive prices, shipping/discount rows,
  payment = card brand + last 4 + regular/payments from PayPlus (`Order.payCard`), PayPal = type 5), PDF e-mailed to the customer.
  Called from `completeOrder` (first payment only, never for `isTest`, never for legacy orders); idempotent (`invoiceId`
  claim). Stored on the order: `invoiceId/Number/Url/Error`. Admin order → card "חשבונית" (retry / sample PDF at
  `/admin/invoice-preview/{id}`); the customer's order view links the invoice.
- Variables: `GREENINVOICE_API_ID`, `GREENINVOICE_API_SECRET` (a NEW key named greentec-new-site – the legacy site keeps its
  own key "website"; never delete it before cutover), `GREENINVOICE_MODE` = off (default) | preview (staging: builds via
  /documents/preview, nothing issued) | live (production only; ignored when STAGING=1). Turn on live only at cutover,
  and only once the legacy site stops issuing (otherwise each order gets two invoices).

## 16. Admin parity check against the legacy UPME admin (2026-12-08, owner: "everything I had there must be in the new one")

- Method: every legacy menu screen + its first edit screen were fetched in the owner's logged-in browser and compared
  (tabs, labels, form fields) with the new screen rendered by the temporary `GET /api/migrate/personal?what=adminscreen&am=&ac=&id=`
  (uses `lib/admin/screen.ts`, the same dispatch as `/admin`). Labels only – no values leave the browser.
- Added: shipping editor tabs (כללי / מחיר / משקלים rows / רשימת ארצות checkboxes), the 18 inactive legacy countries
  (249 like legacy, `syncCountries()`), product רוחב/אורך/מידה/כמות באריזה גדולה/קטנה, מוצר קופה sums + checkout offer
  (cart mode `checkout`, stored on the order as `physical`), admin "הפרופיל שלי" tabs (current-password check, repeat, image),
  user card first/last name + groups checkbox + password repeat, bulk one-time coupon codes (`coupons/bulk`),
  per-campaign report, order-status message variables `{שם פרטי} {שם משפחה} {שם מלא} {מספר הזמנה} {קישור להזמנה} {סה"כ לתשלום}`.
- **Variations:** the product "וריאציות" tab now edits `Product.variantsJson` (what the storefront shows: groups, price/stock per
  combination, paid add-ons). A combination missing in the legacy data = not for sale, and stays so. The old `ProductVariation`
  rows are no longer edited (they never reached the storefront). "מלאי וריאציות" lists out-of-stock combinations, editable in place.
- Deliberate differences: no permanent "מחק הכל" in the recycle bin / deleted orders (keeps order history and SEO);
  "התחברות כמשתמש" and "כיבוי האתר" stay unbuilt without the owner's approval; GoogleShopping is one feed with settings.
- Stock: legacy quantities change with every sale. `POST /api/migrate/personal {kind:'stock', records:[{id,q}], dry}` sets
  `Product.quantity` from the live legacy edit pages (read in the owner's browser). Run it again at cutover.

## 17. 404 log (2026-12-09)

- SEO → "דפים שלא נמצאו (404)" (`am=seo&ac=not_found`, `lib/admin/notFound.ts`): every address that answered 404 (pages from
  `[...slug]`, legacy images from `lib/mediaProxy.ts`), hits / bot hits / first / last / referer. Per row: "הפניה" creates a
  301 in `Redirect` and removes the row; "התעלמות" removes the row only.
- `lib/notFoundLog.ts` counts in memory and writes every ~20 s (one upsert per address); attack probes (.php/.env/wp-…) and
  /api, /_next, /admin are not logged; one-off addresses unseen for 90 days are pruned daily.
- After the DNS switch, check this screen daily for the first two weeks (cutover checklist §12 step 6).

## 18. Admin look = the owner's "Modern" template (admin1), 2026-12-10

- Only the look changed (same screens, am/ac URLs, adminAjax saves). The template files are NOT in the repo (ThemeForest
  licence, repo is public): `public/admin-assets/admin.css` is our own CSS in its visual language – navy sidebar #34425a with
  line icons, white top bar, grey page header + breadcrumb, flat white panels, stat tiles with a thin coloured bar, Open Sans.
  Brand: dark #2a2b2c block with the storefront SVG logo (`components/logo-h.svg`) + lime #cadb2d (primary buttons, accents).
- Icons: Simple Line Icons 2.5.5 (MIT, `public/admin-assets/sli/`); `MENU[].icon` = icon name.
- Shell (`app/admin/page.tsx`): desktop ≥992px fixed sidebar, ☰ = compact icon sidebar with fly-out submenus (localStorage
  `admSmall`); <992px dark top bar, off-canvas drawer (backdrop / Esc / swipe right to close) and a bottom bar
  הזמנות · מוצרים · לקוחות · הוספת מוצר (`products manage#add` focuses quick-add) · עוד. Top-bar search → `am=dashboard&ac=find`.
- <992px: every `table()` row is a card (`data-label` per cell; two per row on tablets), list filters fold behind
  "סינון וחיפוש" (`filterBar`), 44px touch targets, 16px inputs (no iOS zoom), sticky save bar above the bottom bar,
  tabs wrap. Order view: חיוג / וואטסאפ / מייל buttons. Dashboard: today's orders, revenue, pending, downloads, stock tiles.
- Owner 2026-12-10 ("buttons/titles not clear, I can't find things"): buttons in the template's colours by role –
  btn-primary = save/search/update (teal #22baa0), btn-success = add (purple #7a6fbe), btn-light = secondary (white, border),
  btn-light-primary = open/view (blue outline), btn-light-danger = delete (red outline); `admin.js` adds an icon by the button's
  wording. Bold page title with the group icon, card titles with a teal bar, tabs = navy bar with an icon per tab
  (`TAB_ICONS` in `lib/admin/ui.ts`), menu search box ("איפה זה?") that ignores Hebrew final letters; Enter opens the first hit.
- `tests/e2e/admin-mobile.spec.ts`: every menu screen + product/order/user card at 390 / 820 / 1440 – nothing wider than the
  window, no sideways tables below 992px; drawer, bottom bar, filter fold and compact sidebar work.

## 19. Second parity pass against the legacy admin (2026-12-10, owner: "everything must work perfectly, incl. tabs and buttons")

- `tools/admin-parity/parity.js` runs in the owner's logged-in browser on www.greentec.co.il and compares, per legacy menu screen
  (+ its first list row and edit screen), tabs / buttons / labels / columns / titles with the new screen (labels only).
- Rebuilt like legacy: order view = tabs פרטים · מוצרים · הערות הזמנה · מידע (Client / OS) · זיכויים · קבצים ("שליחה" re-sends the
  download e-mail, `orders/send_files`); user card = tabs חשבון אישי · הזמנות · זיכויים · הזמנות ספק · sms (+ הרשאות הורדה);
  `#<tab key>` in an admin address opens that tab. Legacy labels everywhere (product editor, settings, SEO + "Facebook",
  "סטטוס" select on pages / articles / labels, image widget "בחירת תמונה / שינוי / הסרה"), "כללי" tabs on single-tab screens,
  menus "עריכה", shipping "רשימת ארצות", albums "הגדרות" (`albums/album_configs`), product labels tab as a table, bulk price
  "הבא", property lists overview, label "צפייה".
- סטטיסטיקת מוצרים = last 90 days from `ProductStatDay` (views, added to cart, wishlist – carts/wishes were never counted before).
- `tests/e2e/admin-actions.spec.ts`: every screen – tabs open, internal links answer 200, save forms post to adminAjax, no JS errors.
- Image fields have "בחירה" (pick an image already uploaded to the bucket, `adminAjax/media/list`, legacy file manager) next to
  "בחירת תמונה / שינוי / הסרה". Checkout offers: filtered first, then the first 3 that qualify.
- Still different on purpose: "עריכה באתר" (legacy front-end editor), "מחק הכל", "התחברות" (login as user), GoogleShopping list
  (one feed), coupons start from zero (agreed), legacy "תוספת מחיר" = the 3 prices (agreed).

## 20. Go-live readiness (2026-12-10) – runbook in docs/CUTOVER.md

- Temporary diagnostics (delete with the migrate routes): `what=readiness` (flags only, never secret values), `what=filegaps&ids=`,
  `what=imagecopy[&start=1]`, `what=legacyUserIds`, POST `kind: 'orderDiff'` (id/pay/status/total only).
- Images: the copy job ran on staging (21,556 addresses, 17 failed = missing on the legacy server too); DB image addresses now
  point to our own host (/uploads..., /uploads_thumbs...) served from the bucket. Any redeploy kills a running background job –
  don't push while `imagecopy` is running; it is re-runnable.
- Digital files: legacy "files" that are only a note ("יישלח במייל", 46) were copied as they are; a sale of one e-mails the shop.
  A download sold without any file e-mails the shop too (`alertMissingFiles`, from `completeOrder`). Admin filter
  "קובץ דיגיטלי: חסר – היה באתר הישן" lists what the owner still has to upload (143 on 2026-12-10, 9 of them ever bought).
- Final sync: `__gtsync.runLive()` from any browser logged in to the legacy admin (no IndexedDB exports needed); latest 4,000
  orders by default; stock reads ≈ 3,500 edit pages (≈ 25 min). Rehearsed 2026-12-10: 31 users + 71 orders + 12 stock changes, legacy = staging (max order 44420).
- Product ids: legacy ids (≤ the legacy max) belong to the legacy catalog – orders, supplier lines and grants are matched by them.
  Products made on the new site live at 20000+ (POST `kind: 'renumber'` moved the ₪1 test product and "אברהם פריד – תשפ"ז" there,
  and resets the sequence). A product added on the legacy site after the copy: create it in the new admin, then renumber it to its
  legacy id (`{from: <new id>, to: <legacy id>}`); `runLive` lists such products (`counts.legacyProductsMissingHere`).
  Categories checked live 2026-12-10: 3,899/3,899 shared products in exactly the legacy categories.

## 21. Admin sidebar = the legacy look (2026-12-17, owner: "closer to the original")
- Measured on greentec.co.il/admin (Metronic admin_1): sidebar #364150 (235px), brand block #2b3643, items 14px/300 white with
  #6b788b icons, hover/open #2c3542, current group #36c6d3, sub-items 14px/500 #b4bcc8 (padding 6px 43px), current sub-item #3e4b5c.
  Group icons = the legacy ones (FontAwesome → closest Simple Line Icon). CSS block at the end of `admin.css`; sizes are desktop
  only (≥992px keeps 44px touch targets on phones). The sidebar profile block is hidden on desktop (legacy had none).

## 22. LIVE since 2026-12-17 ~14:04 Israel time
- Cloudflare: `greentec.co.il` CNAME → `yjonbl50.up.railway.app`, `www` CNAME → `fygmetml.up.railway.app` (both proxied, SSL Full).
  **Rollback:** both back to A `185.197.31.74` (proxied) and Railway variables `STAGING=1` + `STAGING_USER=greentec`
  (`STAGING_PASS` was kept). DB backup "before-go-live-2026-12-17" on the Postgres service.
- Railway variables at go-live: `STAGING=0`, `STAGING_USER` empty, `SITE_URL=https://www.greentec.co.il`, `GREENINVOICE_MODE=live`,
  `LEGACY_IMAGE_ORIGIN` empty (the old server is no longer behind www). The Railway address 301s to www (API endpoints excepted).
- Final legacy sync ran just before the switch (users, orders, supplier ticks, stock 3,536 checked / 27 changed; 0 orders after).
- Still to do: delete the migration routes + MIGRATION_TOKEN (§3a/§11/§20), Search Console sitemap, Merchant Center feed, 404 log daily for 2 weeks.

## 23. All the albums in one file (2026-12-22, owner: "one save prompt for all of them, and no link that can be passed on")

- From 5 albums up (`PACK_MIN` in `lib/packs.ts`): a button in "ההורדות שלי" (tick boxes choose only some) and in an order → one ZIP, a folder
  per album, one save prompt. **Trial until the owner opens it:** only admins see it; Setting `packs_public` = 1 from
  admin → דו"חות → הורדה מרוכזת (`lib/admin/packs.ts`). When open, the old "הורדת כל הקבצים" of a set (a prompt per file) is hidden.
- `DownloadPack` row = the request; `services/packer` (its own Railway service, no public domain, root directory `services/packer`,
  watch path the same) builds it: fetches each album, opens ZIP / RAR, writes a stored ZIP64 straight to the bucket (`packs/<id>.zip`),
  deletes it 7 days after the last download. After payment of 5+ albums the file is prebuilt (`prebuildOrderPack`).
- **No address works without signing in.** `/dl/pack/<id>/…` and `/dl/album/<product>/…` (`app/dl`) check the session and the rights on
  every request, resumes included. The Cloudflare Worker `services/dl-worker/worker.js` on `www.greentec.co.il/dl/*` follows the site's
  redirect itself, so the storage address never reaches the customer. Without the Worker the redirect is a one-minute signed address.
  Do not serve these files through a Railway service: its proxy cuts every HTTP response at 15 minutes.
- Hidden order number in each MP3: ID3v2 `PRIV` frame, owner `greentec.co.il`, `o=<order>;s=<hmac>` (`services/packer/mark.mjs`). Players do
  not show it; title / artist / album / picture / sound are byte-identical (+47 bytes). MP3s without an ID3v2 tag stay unmarked.
  Which order a song is from: the same admin screen (checked in the browser, nothing is uploaded).
- Tests: `cd services/packer && npm test`.

## 24. After the payment (2026-12-24)

- Cookies can be changed only in a route handler, never while a page renders. PayPlus sends the customer back to
  `/api/payplus/return?order=` (settles with PayPlus, empties the cart, then `/pay/<id>?pp=1`). `/pay/[id]` only reads.
- `completeOrder` → `afterPayment` (`lib/orders.ts`): every step is on its own (`step()`); one that fails is logged
  (`completeOrder <order> <step>`) and the rest still run. Download rights are inserted with `skipDuplicates`.
- Mail provider down (timeout, 5xx, non-JSON refusal): the message is kept in `MailQueue` and sent again every few minutes for up to 24 hours
  (password links 45 minutes) – `lib/mail.ts`, `lib/mailQueue.ts`, started from `instrumentation.ts`.
- Invoices carry the day they are issued (חשבונית ירוקה refuses a date before its last document); the payment line keeps its own date.
- `lib/finishCutOrder.ts`: one-time completion of order 44634 (Settings `finished_order_44634*`). Can be deleted.
- /signup returns to `next` (the checkout), like /login.

## 25. Buying without signing in (2026-12-24, owner approved)

- /checkout opens without an account. The order goes to the account of the typed e-mail (a new one gets an account without a password),
  but the browser is **not** signed in to it: `lib/guest.ts` sets a signed cookie (`gt_guest`, 7 days, last 10 orders) with the numbers of
  the orders made in this browser. It opens only their pay page and their downloads. No link that can be passed on (owner's rule).
- Every place that shows or pays an order asks `canSeeOrder()`; downloads ask `guestDownload()`. Never show anything else of the account.

## 26. Phone orders alert in the admin (2026-12-24, owner)

- `lib/admin/phoneOrders.ts`: an order with "תשלום בטלפון" that is still "ממתין לתשלום" shows in a red box above every admin screen (with the
  list on the dashboard and the orders list, one line elsewhere), a red number on הזמנות (menu, phone bottom bar) and in the browser tab,
  "להתקשר ללקוח" in the orders list and on the order. Open screens ask `orders/phone_alert` once a minute.
- "טיפלתי" adds an order memo (`PHONE_DONE`) and changes nothing else; any other payment status ends the alert too. Old-site orders are not counted.
- No e-mail is sent for an order before it is paid (phone, bank transfer).

## 27. Express courier orders stand out (2026-12-24, owner)

- `lib/admin/express.ts`: express = the order's shipping method name contains "אקספרס" / "express". Orange tag "משלוח אקספרס" + coloured row in
  every admin order list (orders, dashboard, search, user card, customer popup, phone box), an orange strip on the order itself, and
  "אקספרס!" at the start of the subject + a strip in the shop's new-order mail. The customer's mails and the shipping label are unchanged.

## 28. Search while typing in the admin (2026-12-24, owner)

- Orders, deleted orders and customers lists: a text filter works while typing (250 ms after the last letter). The parts marked `data-live` are
  replaced from `GET adminAjax/search/list?am=&ac=&…` (the same screen function, allowed screens only); the address keeps the filter.
- Top bar: `adminAjax/search/top?q=` shows customers, orders and products under the box; Enter still opens the full results.
- `lib/admin/personSearch.ts`: every typed word must match (first name, last name, e-mail or phone), in any order – use it for any customer search.

## 29. Orders a supplier has not seen yet (2026-12-24, owner)

- Dashboard → "הספקים – כניסות וצפייה במכירות": column "הזמנות שעוד לא ראה" = number of paid orders since his last visit to "רכישות למוצרים שלי";
  the number links to his user card → הזמנות ספק with `sp_unseen=1` (only those orders).
- `lib/vendors.ts`: `vendorSeen()` decides since when (no recorded visit → his last sign-in before 21.12.2026, when the log started; not signed in to
  the new site → since go-live), `vendorUnseen()` counts for all the suppliers in one query, `vendorSales({ after })` lists the same lines.
- A refresh of the sales page within 15 minutes is one visit, but moves its time forward (`lib/activity.ts`).
- "לא להציג לספק" (owner 2026-12-24): a button per order in user card → הזמנות ספק (`orders/vendor_hide_order/{order}`, `hideVendorOrder`): sets
  `OrderItem.vendorHidden` on every line of that order that belongs to this supplier (never another supplier's). The row stays on the screen with
  "להציג שוב"; later it is under "הזמנות שלא מוצגות לספק (n)" (`sp_hidden=1`). Same field as "לא להציג לאמן" in the order, so it also leaves the report.
- Only the new site counts (owner 2026-12-24: "the old site is not interesting"): sign-ins before `GO_LIVE` (17.12.2026, copied from the legacy site) are ignored –
  "עוד לא נכנס" – and a supplier who has not signed in yet is counted from go-live. No recorded sales view = "לא נרשמה", never "אף פעם".

## 30. Tracking link for the customer (2026-12-24, owner: "we enter a link the customer can click and follow")

- `lib/admin/tracking.ts`: button "קישור מעקב" on every paid order of the new site with something to ship (orders list → popup, admin.js `[data-track]`) and the
  card "מעקב משלוח" on the order. An Israel Post item number is enough (13 characters, ends in IL): `trackingLink` builds
  `https://doar.israelpost.co.il/deliverytracking?itemcode=<number>`, the address the post's own site shows after a search (checked 2026-12-24). A full link, or a message
  with one, is kept as pasted; the post's page without a number and any other number are refused.
- `orders/send_tracking/{id}`: saves `Order.trackingCode`, status → "החבילה נשלחה!" (a finished / cancelled order keeps its status), ONE mail (`mailTracking`: button +
  the link as text) and an order memo with the time it was sent. Emptying the field on the order removes the link, no mail.
- Orders list → "עוד לא נשלחו (n)" (`kind=tosend`): paid, shippable, not self-pickup, no link, no closing status. Changing the status in bulk also clears an order from it.
- The mail itself (owner approved the design 2026-12-24): `lib/trackingMail.ts` – logo (`/t/assets/images/mail-logo.png`, rendered from `components/logo-h.svg`), progress
  bar, number + button, "איך החבילה מגיעה אליך" (`shipTerms()`: kind and days from the method's NAME in the admin, the rest = the checkout's terms), address, courier phone
  for express, products in the parcel (never download-only lines). The shipment number decides how it arrives when it differs from the order
  (2026-12-25): digits = courier to the door, RR = registered, RK = fast registered (collected); the days of the ordered method are then left out. Write day ranges as "5 עד 10": "5–10" reads backwards in Hebrew.

## 31. Buy buttons above the text (2026-12-24, owner)

- Product page order (`productPage` in `lib/pages.ts`): name, artist, price, choices (size / colour), buy buttons, shipping line, then the whole description, then מק"ט / share.
  A long text or track list no longer pushes the buttons down. The text stays complete on the same page (SEO unchanged). Test: `tests/e2e/buy-order.spec.ts`.

## 28. Page speed (2026-12-24, owner approved)

- Measured with PageSpeed Insights (phone, slow 4G): the server was never the problem (~0.17 s); the weight of the first visit was.
- Fonts are served from our own server: `@font-face` at the top of `style.css`, files in `public/t/assets/fonts` (byte-identical to Google
  Fonts, SIL OFL). Do not add fonts.googleapis.com back to the storefront. The three TelAviv `.woff2` files were unreadable (Type 1 data), so
  browsers fetched every headline font twice; they are now real woff2, made from the `.woff`.
- Changed static files under `/t/assets/fonts|images|greenshow` are cached for 30 days: a changed file needs a new name or `?v=`.
- GreenShow banner = `greenshow_topbar_900/1300.webp` (`components/Header.tsx`; the homepage preloads it – keep both lists the same). The film and
  its poster are fetched only when someone opens it. Phones (<768px) get `white-bg-m.webp` (the middle strip of the same texture, same place)
  and `hero-bg-m.webp`. Category pages preload the picture behind the title.
- Still open, each needs its own check: Google tags (580 KB; `UA-130188320-1` is the closed Universal Analytics, but GA4 may be connected
  through it), the page HTML sent twice (React data copy of `dangerouslySetInnerHTML`), Cloudflare Rocket Loader.

## 32. Adding stock in one tap (2026-12-24, owner: "when a purchase takes stock down, a quick button to add stock, without going into every product")

- `lib/admin/stock.ts` + `[data-stock]` in admin.js: the button "הוספת מלאי" opens a popup (+1 / +5 / +10 or a typed number, a minus takes back a mistake) and the
  numbers on the page change in place. Where: orders list (the lowest stock of the order's products), customer popup and order (per product), dashboard card
  "מלאי שירד בקניות" (30 days, lowest first), מלאי → "נמכרו ב־30 יום". Saves to `products/add_stock` (pid[] + add[]), added in the database itself.
- Every screen says what is left of EACH product: filling one never makes the others look filled (owner's order 44675). `OrderItem.stockOut` is only the history of
  the purchase; the tag "המלאי אזל" in the orders list stays until every product of the order is back.
- Not shown for: downloads, unlimited products (`quantity` null), and products with sizes / colours – their stock is per combination (מלאי וריאציות).
  Note: a purchase does not take stock off a combination (only `Product.quantity` goes down).

## 33. Mistyped e-mail addresses (2026-12-25, owner)

- About 200 accounts of the old site have an address such as gamil.com / gmail.con, and never get our mails. `gtMailFix()` (gt-site.js) suggests the right one;
  /checkout and /signup have an empty `[data-gt-mailfix]` holder under the field: "התכוונת ל־…?" with "כן, לתקן" / "לא, הכתובת שלי נכונה". Also for an address filled in
  from the account. Nothing changes by itself; a form sent with an open question stops once, and the second time always goes through (never lose a sale).
- A real domain that gets a wrong suggestion → add it to the `OK` list. Test: `tests/e2e/mail-fix.spec.ts`.

## 34. Tracking mail without an order (2026-12-25, owner)

- Orders list → "שליחת מעקב בלי הזמנה" (`[data-track-free]` in admin.js, `orders/free_tracking`, `sendFreeTracking` in `lib/admin/tracking.ts`): name, e-mail, shipment number
  (or a full link) and, if wanted, the products → the same mail as §30 without an order number and without the link to the order page (`freeTrackingMail`). For phone orders.
- "תצוגה מקדימה" shows the mail and sends nothing. The server stops once (then "לשלוח בכל זאת") when the number is already on an order, was already sent, or the
  customer has a paid order that waits for a number (old-site orders too) – then it belongs there. Sent ones are kept in `TrackingMail`; the popup lists the last 5.
- RK numbers (fast registered) never show the days of the ordered method. Test: `tests/e2e/free-tracking.spec.ts`.
