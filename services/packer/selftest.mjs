// PACK_TEST=<n>: build one real file from n albums of the shop, read it back from the bucket and check it, then delete it.
import { GetObjectCommand } from '@aws-sdk/client-s3'; import { randomBytes } from 'node:crypto'; import { mkdtemp, rm } from 'node:fs/promises'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { s3, BUCKET, remove, fetchTo } from './store.mjs'; import { extractAlbum } from './extract.mjs'; import { readMark } from './mark.mjs'; import { open } from 'node:fs/promises';
export async function selfTest(db, n, build, log) {
  const { rows } = await db.query(`(SELECT id p, name n, "digitalFile" k FROM "Product" WHERE "digitalFile" LIKE '%.zip' AND status=1 ORDER BY id DESC LIMIT $1 OFFSET 200) UNION ALL (SELECT id, name, "digitalFile" FROM "Product" WHERE "digitalFile" LIKE '%.rar' AND status=1 ORDER BY id DESC LIMIT 3)`, [n - 3]);
  const id = 'selftest' + randomBytes(8).toString('hex'); const u = (await db.query(`SELECT id FROM "User" WHERE type=99 ORDER BY id LIMIT 1`)).rows[0]; const dir = await mkdtemp(join(tmpdir(), 'st-'));
  try {
    const items = rows.map((r) => ({ ...r, m: 'o=0;s=000000000000' })); await db.query(`INSERT INTO "DownloadPack"(id, "userId", key, title, items, total, status, attempts) VALUES ($1,$2,'selftest','גרינטק - בדיקה',$3,$4,'building',1)`, [id, u.id, JSON.stringify(items), items.length]);
    const t = Date.now(); await build({ id, items, attempts: 1 }); const p = (await db.query(`SELECT status, bytes, info, error, "fileKey" FROM "DownloadPack" WHERE id=$1`, [id])).rows[0]; log(`selftest: ${p.status} ${Math.round(p.bytes / 1e6)} MB in ${Math.round((Date.now() - t) / 1000)}s ${JSON.stringify(p.info)} ${p.error}`); if (p.status !== 'ready') return;
    const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: p.fileKey, Range: `bytes=${p.bytes - 1000}-` })); log(`selftest: resume from the end: ${r.ContentRange}`);
    const f = join(dir, 'z'); await fetchTo(p.fileKey, f); const a = await extractAlbum(f, join(dir, 'x'), 'z.zip'); let ok = 0, mp3 = 0; for (const x of a.files) if (/\.mp3$/i.test(x.name)) { mp3++; const h = await open(x.path); const b = Buffer.alloc(256); await h.read(b, 0, 256, 0); await h.close(); if (readMark(b)) ok++; }
    log(`selftest: read back: opened=${a.opened} ${a.error || ''} files=${a.files.length} mp3=${mp3} marked=${ok}; folders: ${[...new Set(a.files.map((x) => x.name.split('/')[0]))].join(' | ')}`); log(`selftest: first names: ${a.files.slice(0, 12).map((x) => x.name).join(' | ')}`);
  } finally { await remove(`packs/${id}.zip`).catch(() => {}); await db.query(`DELETE FROM "DownloadPack" WHERE id=$1`, [id]); await rm(dir, { recursive: true, force: true }); log('selftest: removed'); }
}
