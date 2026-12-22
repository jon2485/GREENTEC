export const metadata = { title: 'ניהול · גרינטק', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
// a new address for the admin's CSS/JS on every deploy, so browsers never keep an old look from their cache
const V = (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.BUILD_ID || String(Date.now())).slice(0, 8);

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#34425a" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@300..700&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href={"/admin-assets/sli/simple-line-icons.css?v=" + V} />
        <link rel="stylesheet" href="/t/vendor/bootstrap.rtl.min.css" />
        <link rel="stylesheet" href={"/admin-assets/admin.css?v=" + V} />
        <link rel="stylesheet" href={"/t/assets/css/order-view.css?v=" + V} />
        <link rel="icon" href="/t/assets/images/logo-v.png" />
      </head>
      <body className="adm">
        {children}
        <script src="/t/vendor/bootstrap.bundle.min.js" defer></script>
        <script src={"/admin-assets/admin.js?v=" + V} defer></script>
        <script src={"/admin-assets/legacy-import.js?v=" + V} defer></script>
        <script src={"/t/assets/js/gt-pack.js?v=" + V} defer></script>
      </body>
    </html>
  );
}
