# Go-live runbook (staging → www.greentec.co.il)

Owner-approved day only, on a weekday morning (the owner watches orders, mails and 404s for two days). Claude runs the technical
steps with the owner; each step has a check. Rollback at any point: point DNS back to the legacy server (keep it running ≥ 2 weeks).

## Before the day (all can be done now)
1. **Digital files.** Admin → מוצרים → סינון "קובץ דיגיטלי: חסר – היה באתר הישן" = products that had a file on the legacy site and
   still have none here. Upload from the owner's PC (product → קבצים דיגיטליים). Until then a sale of such a product e-mails the shop
   (`alertMissingFiles`) and the customer sees "הקובץ יהיה זמין להורדה בקרוב". Legacy "files" that are only a note ("יישלח במייל")
   were copied as they are; a sale of one e-mails the shop "לשלוח ללקוח במייל".
2. **Images.** `GET /api/migrate/personal?what=imagecopy` → state `done`, `failed` 0 (start again with `&start=1`; re-runnable).
3. **GitHub repo → private** (owner: GitHub → repo → Settings → Danger zone → Change visibility). Then push any commit and check that
   Railway still deploys.
4. **PayPal** (only if customers pay with PayPal): developer.paypal.com → Apps & Credentials → **Live** → Create App → copy Client ID
   and Secret into Railway variables `PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`, `PAYPAL_ENV=live`. Until then a PayPal choice tells the
   customer the team will contact them.
5. **Google sign-in** (optional): Google Cloud console → OAuth client → `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; redirect URI
   `https://www.greentec.co.il/api/auth/google/callback`. The button is hidden until both are set.
6. Ask the hosting company for an address of the old server that keeps working after the DNS move (for `LEGACY_IMAGE_ORIGIN`),
   or leave it empty once step 2 shows every image copied.

## Rollback values (recorded 2026-12-17)
- Cloudflare before the switch: `greentec.co.il` A 185.197.31.74 (proxied), `www` A 185.197.31.74 (proxied). `files.greentec.co.il` and `s.greentec.co.il` stay as they are.
- Railway TXT ownership records are in place (`_railway-verify`, `_railway-verify.www`); both domains verified.

## On the day (≈ 1.5 hours; the sync alone ≈ 30 min)
1. **Final sync** in a browser logged in to the legacy admin: `window.__MT=…`, paste `tools/legacy-sync/gtsync.js`,
   `__gtsync.runLive({ dry: true })` → check counts → `__gtsync.runLive()`. Compare `what=summary` with the legacy totals
   (`__gtsync.legacyTotals`).
2. Railway variables: remove `STAGING`, `STAGING_USER`, `STAGING_PASS`; `SITE_URL=https://www.greentec.co.il`;
   `GREENINVOICE_MODE=live` (only now – the legacy site stops issuing when it stops taking orders); `LEGACY_IMAGE_ORIGIN` per step 6.
3. Railway → service web → Settings → Domains → add `www.greentec.co.il` (and `greentec.co.il`). Copy the CNAME target.
4. Cloudflare DNS: `www` CNAME → the Railway target (proxied), apex `greentec.co.il` likewise (non-www → www is done by the app).
   **Do not touch the mail records** (Zoho MX, SPF, DKIM, DMARC, brevo-code, brevo1/2._domainkey).
5. Checks right after: home, a product, a category, search, checkout with a real ₪1 test product (owner approves), the invoice,
   the confirmation mail, robots.txt = Allow, no X-Robots-Tag, http → https, non-www → www, the SEO crawl comparison (§12).
6. Search Console: submit `/sitemap.xml`; verification code in Setting `google_site_verification`. Merchant Center: the feed.
7. Clean-up (same day): delete `app/api/migrate/*`, `lib/migrate.ts`, the middleware exemption, `tools/legacy-sync`,
   `tools/admin-parity`, the Railway variable `MIGRATION_TOKEN`; redeploy.
8. Two weeks: admin → SEO → דפים שלא נמצאו (404) daily; orders/mails daily.
