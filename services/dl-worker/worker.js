// Cloudflare Worker on www.greentec.co.il/dl/* – hands purchased files over without a time limit and without ever showing
// the customer where they are stored. It holds no secrets: it passes the request (with the customer's session cookie) to
// the site, which checks the sign-in and answers with a one-minute storage address; the Worker follows that address itself.
// Not signed in → the site's own redirect to the sign-in page goes back to the browser as it is.
export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    const ask = new Headers(request.headers); ask.set('x-gt-worker', request.method);
    const site = await fetch(request.url, { method: 'GET', headers: ask, redirect: 'manual', cf: { cacheTtl: 0, cacheEverything: false } });
    const where = site.headers.get('location');
    if (site.status !== 302 || site.headers.get('x-gt-file') !== '1' || !where) return site;
    const h = new Headers(); for (const k of ['range', 'if-range']) if (request.headers.has(k)) h.set(k, request.headers.get(k));
    if (request.method === 'HEAD') h.set('range', 'bytes=0-0');
    const file = await fetch(where, { headers: h });
    const out = new Headers({ 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' });
    for (const k of ['content-type', 'content-length', 'content-range', 'content-disposition', 'etag', 'last-modified']) if (file.headers.has(k)) out.set(k, file.headers.get(k));
    if (request.method === 'HEAD') { const total = (file.headers.get('content-range') || '').split('/')[1]; file.body?.cancel(); out.delete('content-range'); if (total) out.set('content-length', total); return new Response(null, { status: file.ok ? 200 : file.status, headers: out }); }
    if (!file.ok && file.status !== 416) { file.body?.cancel(); return new Response('הקובץ לא זמין כרגע. כדאי לנסות שוב בעוד רגע.', { status: 502, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } }); }
    return new Response(file.body, { status: file.status, headers: out });
  },
};
