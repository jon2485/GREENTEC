// PACK_SPEED: where does the time go? (bucket → memory with 1 / 8 / 24 connections, disk, opening an album). Logs only.
import { mkdtemp, rm, open, stat } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { GetObjectCommand } from '@aws-sdk/client-s3'; import { s3, BUCKET, fetchTo } from './store.mjs'; import { extractAlbum } from './extract.mjs';
export async function speed(db, log) {
  const { rows } = await db.query(`SELECT "digitalFile" k FROM "Product" WHERE "digitalFile" LIKE '%.zip' ORDER BY id DESC LIMIT 12 OFFSET 40`); const dir = await mkdtemp(join(tmpdir(), 'spd-')); const mb = (b, t) => `${(b / 1e6).toFixed(0)} MB in ${((Date.now() - t) / 1000).toFixed(1)}s = ${(b / 1e3 / (Date.now() - t)).toFixed(0)} MB/s`;
  for (const [n, par, size] of [[0, 1, 32 << 20], [1, 8, 4 << 20], [2, 24, 2 << 20], [3, 8, 32 << 20]]) { const t = Date.now(); let got = 0; let first = 0;
    await Promise.all(Array.from({ length: par }, async (_, i) => { const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: rows[(n * 3 + (size > 8 << 20 ? i : 0)) % rows.length].k, Range: `bytes=${size > 8 << 20 ? 0 : i * size}-${(size > 8 << 20 ? 0 : i * size) + size - 1}` })).catch(() => null); if (!r) return; first ||= Date.now() - t; for await (const c of r.Body) got += c.length; }));
    log(`speed: ${par} connections × ${size >> 20} MB to memory: ${mb(got, t)}, first byte ${first} ms`); }
  { const f = join(dir, 'w'); const b = Buffer.alloc(8 << 20, 7); const t = Date.now(); const fh = await open(f, 'w'); for (let i = 0; i < 48; i++) await fh.write(b); await fh.sync(); await fh.close(); log(`speed: disk write ${mb(48 * b.length, t)}`); const t2 = Date.now(); const r = await open(f, 'r'); for (let p = 0; ; ) { const { bytesRead } = await r.read(b, 0, b.length, p); if (!bytesRead) break; p += bytesRead; } await r.close(); log(`speed: disk read ${mb(48 * b.length, t2)}`); await rm(f); }
  for (const x of rows.slice(0, 3)) { let t = Date.now(); const s = join(dir, 's'); const n = await fetchTo(x.k, s); log(`speed: fetchTo ${mb(n, t)}`); t = Date.now(); const a = await extractAlbum(s, join(dir, 'o' + n), x.k); let o = 0; for (const f of a.files) o += (await stat(f.path)).size; log(`speed: open album ${mb(o, t)}, ${a.files.length} files`); }
  await rm(dir, { recursive: true, force: true });
}
