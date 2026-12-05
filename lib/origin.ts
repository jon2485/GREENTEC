// The public origin of a request. Behind Railway's proxy `req.url` carries the internal address
// (http://localhost:8080), so redirects built from it send the browser to localhost. Use the forwarded host instead.
export function publicOrigin(req: Request): string {
  const h = req.headers;
  const host = (h.get('x-forwarded-host') || h.get('host') || '').split(',')[0].trim();
  const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim() || (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  if (host && !/^(localhost|127\.|0\.0\.0\.0)/.test(host)) return `${proto}://${host}`;
  if (process.env.SITE_URL && !host) return process.env.SITE_URL.replace(/\/$/, '');
  try { return new URL(req.url).origin; } catch { return process.env.SITE_URL || 'http://localhost:3000'; }
}
