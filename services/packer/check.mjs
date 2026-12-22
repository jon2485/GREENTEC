// One full read-only check of the shop's albums: does every file exist and open, how many songs can carry the order number.
// Runs once per value of the variable PACK_CHECK; the result is kept in Setting "pack_check". No file is changed.
import { mkdtemp, rm, open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { extractAlbum, kindOf } from './extract.mjs';
import { fetchTo, isMissing } from './store.mjs';
import { markPlan } from './mark.mjs';

export async function checkAll(db, tag, log, idle = async () => {}) {
  const prev = (await db.query(`SELECT value FROM "Setting" WHERE key='pack_check'`)).rows[0]?.value; try { if (prev && JSON.parse(prev).tag === tag) return; } catch { /* run again */ }
  const { rows } = await db.query(`SELECT id, name, status, "digitalFile" k FROM "Product" WHERE "digitalFile" <> '' AND status >= 0 ORDER BY id`);
  const r = { tag, albums: rows.length, bytes: 0, songs: 0, markable: 0, files: 0, kinds: {}, types: {}, missing: [], unopened: [], noSongs: [], notes: [], failed: [] }; const t0 = Date.now(); let next = 0, done = 0; log(`check of ${rows.length} albums started`);
  const one = async (p) => {
    const dir = await mkdtemp(join(tmpdir(), 'chk-'));
    try {
      const src = join(dir, 'src'); let size; try { size = await fetchTo(p.k, src); } catch (e) { if (isMissing(e)) { r.missing.push(p.id); return; } throw e; }
      r.bytes += size; const kind = await kindOf(src); r.kinds[kind] = (r.kinds[kind] || 0) + 1; if (/\.txt$/i.test(p.k)) { r.notes.push(p.id); return; }
      const a = await extractAlbum(src, join(dir, 'out'), basename(p.k)); if (!a.opened) { r.unopened.push([p.id, a.error]); log(`album ${p.id} does not open: ${a.error}`); }
      let songs = 0; for (const f of a.files) { r.files++; const ext = (f.name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || '-').toLowerCase(); r.types[ext] = (r.types[ext] || 0) + 1; if (/^(mp3|wav|flac|m4a|wma|aac|ogg|mp4|avi|mkv|mov|mpg|vob|wmv)$/.test(ext)) songs++; if (ext === 'mp3') { r.songs++; const fh = await open(f.path, 'r'); const b = Buffer.alloc(64); await fh.read(b, 0, 64, 0); await fh.close(); if (markPlan(b, 'o=1;s=0')) r.markable++; } }
      if (a.opened && !songs) r.noSongs.push(p.id);
    } catch (e) { r.failed.push([p.id, String(e.message).slice(0, 80)]); log(`album ${p.id} failed: ${e.message}`); } finally { await rm(dir, { recursive: true, force: true }); if (++done % 100 === 0) log(`checked ${done}/${rows.length}, ${Math.round(r.bytes / 1e9)} GB, ${Math.round((Date.now() - t0) / 1000)}s`); }
  };
  await Promise.all([0, 1, 2].map(async () => { while (next < rows.length) { await idle(); if (next < rows.length) await one(rows[next++]); } }));
  r.seconds = Math.round((Date.now() - t0) / 1000);
  await db.query(`INSERT INTO "Setting"(key, value) VALUES ('pack_check', $1) ON CONFLICT (key) DO UPDATE SET value = $1`, [JSON.stringify(r)]); log('check done ' + JSON.stringify(r));
}
