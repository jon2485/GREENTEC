// "כל האלבומים בקובץ אחד" – builds the ZIP a customer asked for (table DownloadPack, written by the site: lib/packs.ts).
// Runs as its own Railway service with no public address, so the shop never slows down. One album at a time on the local
// disk; the ZIP goes straight to the bucket (packs/<id>.zip). Customers get it only through the site, signed in (app/dl).
import http from 'node:http';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import pg from 'pg';
import { ZipStream } from './zip.mjs';
import { extractAlbum } from './extract.mjs';
import { safeName, unique } from './names.mjs';
import { Upload, fetchTo, remove, sizeOf, isMissing, sweepUploads } from './store.mjs';

const WORKERS = Math.max(1, +(process.env.PACK_WORKERS || 2)), POLL = +(process.env.PACK_POLL_MS || 2000), KEEP_DAYS = 7, TRIES = 3, AHEAD = 3;
const NOW = `(now() at time zone 'utc')`; // Prisma keeps UTC in "timestamp without time zone"
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: WORKERS + 2, idleTimeoutMillis: 30000 });
db.on('error', (e) => console.error('[packer] db', e.message));
const log = (...a) => console.log('[packer]', ...a);
let stopping = false;

const CLAIM = `UPDATE "DownloadPack" SET status='building', attempts=attempts+1, done=0, heartbeat=${NOW}
 WHERE id = (SELECT id FROM "DownloadPack" WHERE attempts < ${TRIES} AND (status='queued' OR (status='building' AND heartbeat < ${NOW} - interval '3 minutes'))
 ORDER BY priority DESC, "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`;

export async function build(pack) {
  const t0 = Date.now(); const dir = await mkdtemp(join(tmpdir(), 'pack-')); const key = `packs/${pack.id}.zip`; const up = new Upload(key); const zip = new ZipStream(up.write);
  const items = pack.items; const folders = new Set(); const missing = []; let marked = 0, songs = 0, files = 0; const closed = [], got = new Map();
  const beat = setInterval(() => db.query(`UPDATE "DownloadPack" SET heartbeat=${NOW} WHERE id=$1 AND status='building'`, [pack.id]).catch(() => {}), 30000);
  try {
    await up.start();
    for (const [i, it] of items.entries()) {
      if (stopping) throw Object.assign(new Error('restart'), { restart: true });
      const src = join(dir, 'src' + i); const out = join(dir, 'out');
      for (let n = i; n < Math.min(items.length, i + AHEAD); n++) if (!got.has(n)) { const f = fetchTo(items[n].k, join(dir, 'src' + n)); f.catch(() => {}); got.set(n, f); } // the next albums are already on their way
      try { await got.get(i); } catch (e) { if (!isMissing(e)) throw e; missing.push(it.n); await db.query(`UPDATE "DownloadPack" SET done=$2, heartbeat=${NOW} WHERE id=$1`, [pack.id, i + 1]); continue; }
      const a = await extractAlbum(src, out, basename(it.k)); if (!a.opened) { closed.push(it.p); log(`album ${it.p} delivered unopened: ${a.error}`); }
      const folder = unique(folders, safeName(it.n)); const names = new Set();
      for (const f of a.files.sort((x, y) => x.name.localeCompare(y.name, 'he', { numeric: true }))) {
        const r = await zip.addFile(`${folder}/${unique(names, f.name, true)}`, f.path, { mark: it.m || '', date: f.date }); files++;
        if (/\.mp3$/i.test(f.name)) { songs++; if (r.marked) marked++; }
      }
      await rm(out, { recursive: true, force: true }); await rm(src, { force: true });
      await db.query(`UPDATE "DownloadPack" SET done=$2, heartbeat=${NOW} WHERE id=$1`, [pack.id, i + 1]);
    }
    if (!files) throw new Error('no files');
    const bytes = await zip.finish(); await up.finish();
    const stored = await sizeOf(key); if (stored !== bytes) throw new Error(`stored ${stored} of ${bytes}`);
    const info = { files, songs, marked, missing, unopened: closed, seconds: Math.round((Date.now() - t0) / 1000) };
    await db.query(`UPDATE "DownloadPack" SET status='ready', "fileKey"=$2, bytes=$3, info=$4, error='', "readyAt"=${NOW}, "expiresAt"=${NOW} + interval '${KEEP_DAYS} days' WHERE id=$1`, [pack.id, key, bytes, JSON.stringify(info)]);
    log(`pack ${pack.id}: ${items.length} albums, ${files} files, ${Math.round(bytes / 1e6)} MB, ${info.seconds}s, marked ${marked}/${songs}${missing.length ? `, missing ${missing.length}` : ''}${closed.length ? `, unopened ${closed.length}` : ''}`);
    if (process.env.SITE_URL) await fetch(process.env.SITE_URL.replace(/\/$/, '') + '/api/packs/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: pack.id }), signal: AbortSignal.timeout(15000) }).catch(() => {});
  } catch (e) {
    await up.abort(); const last = pack.attempts >= TRIES && !e.restart; log(`pack ${pack.id} ${last ? 'failed' : 'will be retried'}: ${e.message}`);
    await db.query(`UPDATE "DownloadPack" SET status=$2, error=$3, attempts=attempts-$4 WHERE id=$1`, [pack.id, last ? 'failed' : 'queued', String(e.message).slice(0, 200), e.restart ? 1 : 0]).catch(() => {});
  } finally { clearInterval(beat); await Promise.allSettled(got.values()); await rm(dir, { recursive: true, force: true }); }
}

export async function cleanup() {
  const { rows } = await db.query(`SELECT id, "fileKey" FROM "DownloadPack" WHERE status='ready' AND "expiresAt" < ${NOW} LIMIT 200`);
  for (const r of rows) { try { if (r.fileKey) await remove(r.fileKey); await db.query(`UPDATE "DownloadPack" SET status='expired', "fileKey"='' WHERE id=$1`, [r.id]); } catch (e) { log('cleanup', e.message); } }
  if (rows.length) log(`removed ${rows.length} old packs`);
  await db.query(`UPDATE "DownloadPack" SET status='failed', error='stopped too many times' WHERE status IN ('queued','building') AND attempts >= ${TRIES} AND (heartbeat IS NULL OR heartbeat < ${NOW} - interval '3 minutes')`);
  await sweepUploads().catch(() => {});
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const busy = new Set();
async function worker() {
  while (!stopping) {
    let p = null; try { p = (await db.query(CLAIM)).rows[0]; } catch (e) { if (!/does not exist/.test(e.message)) log('queue', e.message); await wait(10000); continue; }
    if (!p) { await wait(POLL); continue; }
    const j = build(p); busy.add(j); await j; busy.delete(j);
  }
}
await mkdir(tmpdir(), { recursive: true });
http.createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/plain' }); r.end('ok'); }).listen(+(process.env.PORT || 8080));
for (let i = 0; i < WORKERS; i++) worker();
setInterval(() => cleanup().catch((e) => log('cleanup', e.message)), 15 * 60000); setTimeout(() => cleanup().catch(() => {}), 20000);
process.on('SIGTERM', async () => { stopping = true; await Promise.race([Promise.allSettled(busy), wait(8000)]); process.exit(0); });
log(`ready, ${WORKERS} workers`);
if (process.env.PACK_TEST) await import('./selftest.mjs').then((m) => m.selfTest(db, +process.env.PACK_TEST, build, log)).catch((e) => log('selftest', e.message));
if (process.env.PACK_CHECK) import('./check.mjs').then((m) => m.checkAll(db, process.env.PACK_CHECK, log, async () => { while (busy.size) await wait(2000); })).catch((e) => log('check', e.message)); // customers first
