// Public images uploaded from the admin (bucket keys under media/), legacy copies under /media/legacy/... and album samples.
// Served with a stable address and a long cache (good for Google Images) – see lib/mediaProxy.ts.
import { serveMedia } from '@/lib/mediaProxy';
export const dynamic = 'force-dynamic';
async function handle(req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const parts = (await params).key.map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  // album samples uploaded from the admin: /media/sample/{productId}/{file} → products/{id}/sample/{file} (that folder only)
  if (parts[0] === 'sample') {
    if (parts.length !== 3 || !/^\d+$/.test(parts[1]) || parts[2].includes('..')) return new Response('Not found', { status: 404 });
    return serveMedia(req, `products/${parts[1]}/sample/${parts[2]}`);
  }
  const key = 'media/' + parts.join('/');
  const legacy = parts[0] === 'legacy' ? '/' + parts.slice(1).join('/') : undefined;
  return serveMedia(req, key, legacy);
}
export const GET = handle;
export const HEAD = handle;
