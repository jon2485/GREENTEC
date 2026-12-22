// Opens one album file (ZIP or RAR; anything else stays a single file) into a folder and lists what is in it.
import { open, stat, mkdir } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { join, basename } from 'node:path';
import { crc32 } from 'node:zlib';
import yauzl from 'yauzl';
import { createExtractorFromFile } from 'node-unrar-js';
import { safePath, isJunk } from './names.mjs';

export async function kindOf(path) {
  const fh = await open(path, 'r'); const b = Buffer.alloc(8); await fh.read(b, 0, 8, 0); await fh.close();
  if (b.toString('latin1', 0, 4) === 'PK\x03\x04') return 'zip';
  if (b.toString('latin1', 0, 6) === 'Rar!\x1a\x07') return 'rar';
  return 'file';
}

// Names in a ZIP: UTF-8 when marked (or when the bytes are valid UTF-8), otherwise old Hebrew Windows names:
// CP862 (Windows "compressed folder") or CP1255.
const u8 = new TextDecoder('utf-8', { fatal: true }), w1255 = new TextDecoder('windows-1255');
export function zipName(raw, flag = 0, extra = []) {
  for (const x of extra) if (x.id === 0x7075 && x.data.length > 5 && x.data[0] === 1 && x.data.readUInt32LE(1) === crc32(raw)) return x.data.toString('utf8', 5);
  if (flag & 0x800) return raw.toString('utf8');
  try { return u8.decode(raw); } catch { /* an old code page */ }
  let c862 = 0, c1255 = 0; for (const b of raw) { if (b >= 0x80 && b <= 0x9a) c862++; else if (b >= 0xe0 && b <= 0xfa) c1255++; }
  if (c1255 > c862) return w1255.decode(raw);
  return [...raw].map((b) => (b < 0x80 ? String.fromCharCode(b) : b <= 0x9a ? String.fromCharCode(0x05d0 + b - 0x80) : '_')).join('');
}

async function unzip(path, dir) {
  const z = await new Promise((ok, no) => yauzl.open(path, { lazyEntries: true, decodeStrings: false, autoClose: false }, (e, f) => (e ? no(e) : ok(f))));
  const out = []; let n = 0;
  try {
    for (;;) {
      const e = await new Promise((ok, no) => { z.removeAllListeners('entry'); z.removeAllListeners('end'); z.removeAllListeners('error'); z.once('entry', ok); z.once('end', () => ok(null)); z.once('error', no); if (z.entriesRead >= z.entryCount) ok(null); else z.readEntry(); });
      if (!e) break;
      const raw = e.fileNameRaw || e.fileName; const name = zipName(Buffer.from(raw), e.generalPurposeBitFlag, e.extraFields || []);
      if (/[\\/]$/.test(name)) continue;
      if (e.generalPurposeBitFlag & 1) throw new Error('password protected');
      if (isJunk(name)) continue;
      const f = join(dir, 'f' + ++n);
      const rs = await new Promise((ok, no) => z.openReadStream(e, (er, s) => (er ? no(er) : ok(s))));
      let crc = 0; rs.on('data', (b) => { crc = crc32(b, crc); });
      await pipeline(rs, createWriteStream(f));
      if ((crc >>> 0) !== e.crc32) throw new Error('damaged file in the archive');
      out.push({ path: f, name, date: e.getLastModDate?.() });
    }
  } finally { z.close(); }
  return out;
}

async function unrar(path, dir) {
  const names = []; const x = await createExtractorFromFile({ filepath: path, targetPath: dir, filenameTransform: (n) => { names.push(n); return 'f' + names.length; } });
  const dates = new Map(); const { arcHeader, files } = x.extract();
  if (arcHeader.flags.volume) throw new Error('part of a multi-volume archive');
  for (const f of files) dates.set(f.fileHeader.name, f.fileHeader.time);
  return names.map((n, i) => ({ path: join(dir, 'f' + (i + 1)), name: n, date: new Date(dates.get(n) || Date.now()) })).filter((f) => !isJunk(f.name));
}

/** → [{ path, name, date }] with clean relative names; `opened` is false when the original file is delivered as it is. */
export async function extractAlbum(path, dir, originalName) {
  await mkdir(dir, { recursive: true });
  const whole = [{ path, name: safePath(basename(originalName)), date: (await stat(path)).mtime }];
  const kind = await kindOf(path); if (kind === 'file') return { files: whole, opened: true };
  let list; try { list = kind === 'zip' ? await unzip(path, dir) : await unrar(path, dir); } catch (e) { return { files: whole, opened: false, error: String(e?.message || e).slice(0, 120) }; }
  if (!list.length) return { files: whole, opened: false, error: 'empty archive' };
  for (const f of list) { f.name = safePath(f.name); if (!(f.date instanceof Date) || isNaN(f.date)) f.date = new Date(); }
  // one folder around everything adds nothing: the album already gets its own folder
  for (;;) { const top = list[0].name.split('/')[0]; if (!list.every((f) => f.name.startsWith(top + '/'))) break; for (const f of list) f.name = f.name.slice(top.length + 1); }
  return { files: list, opened: true };
}
