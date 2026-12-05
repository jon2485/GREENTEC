/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },
  eslint: { ignoreDuringBuilds: true },
  // Railway installs without devDependencies (no TypeScript at build time), so types are checked with `npm run typecheck` instead
  typescript: { ignoreBuildErrors: true },
  output: undefined,
  // trailing slashes are handled in middleware.ts: everything → without the slash, except the legacy /articles/ (its canonical)
  skipTrailingSlashRedirect: true,
  // noindex on staging is set at runtime only (middleware.ts): a build-time header would survive into production
  // if the go-live build were made with STAGING=1 – that must never happen.
  // Browser caching of the template's static files (not hashed): without it every page re-asks the server for ~25 files.
  async headers() {
    const long = 'public, max-age=2592000, stale-while-revalidate=604800'; // fonts, images, vendor libraries: 30 days
    const short = 'public, max-age=600, stale-while-revalidate=86400'; // our CSS/JS: 10 minutes, then refreshed in the background
    return [
      { source: '/t/vendor/:path*', headers: [{ key: 'Cache-Control', value: long }] },
      { source: '/t/assets/fonts/:path*', headers: [{ key: 'Cache-Control', value: long }] },
      { source: '/t/assets/images/:path*', headers: [{ key: 'Cache-Control', value: long }] },
      { source: '/t/assets/greenshow/:path*', headers: [{ key: 'Cache-Control', value: long }] },
      { source: '/t/assets/videos/:path*', headers: [{ key: 'Cache-Control', value: long }] },
      { source: '/t/assets/css/:path*', headers: [{ key: 'Cache-Control', value: short }] },
      { source: '/t/assets/js/:path*', headers: [{ key: 'Cache-Control', value: short }] },
      { source: '/admin-assets/:path*', headers: [{ key: 'Cache-Control', value: short }] },
    ];
  },

};
export default nextConfig;
