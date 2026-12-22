// Streaming ZIP writer: files are stored as they are (music is already compressed), UTF-8 names, ZIP64 when needed.
// Sizes and checksums are known before a file is written, so every entry has a complete header (best compatibility).
import { open } from 'node:fs/promises';
import { crc32 } from 'node:zlib';
import { markPlan } from './mark.mjs';

const U32 = 0xffffffff, CHUNK = 1 << 20;
const dosTime = (d) => { const y = Math.max(1980, d.getFullYear()); return [(d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()]; };

export class ZipStream {
  constructor(write) { this.write = write; this.offset = 0; this.entries = []; }
  async #out(buf) { this.offset += buf.length; await this.write(buf); }
  /** @returns {{size:number, marked:boolean}} */
  async addFile(name, path, { mark = '', date = new Date() } = {}) {
    const fh = await open(path, 'r');
    try {
      const st = await fh.stat(); let plan = null;
      if (mark && /\.mp3$/i.test(name)) { const h = Buffer.alloc(64); const { bytesRead } = await fh.read(h, 0, 64, 0); plan = markPlan(h.subarray(0, bytesRead), mark); }
      const lead = plan ? Buffer.concat([plan.header, plan.frame]) : null; const from = plan ? plan.insertAt : 0;
      const size = st.size - from + (lead ? lead.length : 0);
      let crc = lead ? crc32(lead) : 0; const buf = Buffer.allocUnsafe(CHUNK);
      for (let p = from; p < st.size;) { const { bytesRead } = await fh.read(buf, 0, CHUNK, p); if (!bytesRead) throw new Error('file changed while reading'); crc = crc32(buf.subarray(0, bytesRead), crc); p += bytesRead; }
      const e = { name: Buffer.from(name, 'utf8'), crc: crc >>> 0, size, offset: this.offset, time: dosTime(date) };
      await this.#out(this.#local(e)); if (lead) await this.#out(lead);
      for (let p = from; p < st.size;) { const b = Buffer.allocUnsafe(Math.min(CHUNK, st.size - p)); const { bytesRead } = await fh.read(b, 0, b.length, p); if (!bytesRead) throw new Error('file changed while reading'); await this.#out(b.subarray(0, bytesRead)); p += bytesRead; }
      this.entries.push(e); return { size, marked: !!plan };
    } finally { await fh.close(); }
  }
  #local(e) {
    const big = e.size >= U32; const h = Buffer.alloc(30); const x = big ? Buffer.alloc(20) : Buffer.alloc(0);
    if (big) { x.writeUInt16LE(1, 0); x.writeUInt16LE(16, 2); x.writeBigUInt64LE(BigInt(e.size), 4); x.writeBigUInt64LE(BigInt(e.size), 12); }
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(big ? 45 : 20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8); h.writeUInt16LE(e.time[0], 10); h.writeUInt16LE(e.time[1], 12);
    h.writeUInt32LE(e.crc, 14); h.writeUInt32LE(big ? U32 : e.size, 18); h.writeUInt32LE(big ? U32 : e.size, 22); h.writeUInt16LE(e.name.length, 26); h.writeUInt16LE(x.length, 28);
    return Buffer.concat([h, e.name, x]);
  }
  async finish() {
    const start = this.offset;
    for (const e of this.entries) {
      const f = []; const big = e.size >= U32, far = e.offset >= U32; if (big) f.push(e.size, e.size); if (far) f.push(e.offset);
      const x = f.length ? Buffer.alloc(4 + f.length * 8) : Buffer.alloc(0); if (f.length) { x.writeUInt16LE(1, 0); x.writeUInt16LE(f.length * 8, 2); f.forEach((v, i) => x.writeBigUInt64LE(BigInt(v), 4 + i * 8)); }
      const h = Buffer.alloc(46); const ver = f.length ? 45 : 20;
      h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(ver, 4); h.writeUInt16LE(ver, 6); h.writeUInt16LE(0x0800, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(e.time[0], 12); h.writeUInt16LE(e.time[1], 14);
      h.writeUInt32LE(e.crc, 16); h.writeUInt32LE(big ? U32 : e.size, 20); h.writeUInt32LE(big ? U32 : e.size, 24); h.writeUInt16LE(e.name.length, 28); h.writeUInt16LE(x.length, 30); h.writeUInt32LE(0x20, 38); h.writeUInt32LE(far ? U32 : e.offset, 42);
      await this.#out(Buffer.concat([h, e.name, x]));
    }
    const size = this.offset - start, n = this.entries.length; const z64 = n >= 0xffff || size >= U32 || start >= U32;
    if (z64) {
      const at = this.offset; const r = Buffer.alloc(56); r.writeUInt32LE(0x06064b50, 0); r.writeBigUInt64LE(44n, 4); r.writeUInt16LE(45, 12); r.writeUInt16LE(45, 14); r.writeBigUInt64LE(BigInt(n), 24); r.writeBigUInt64LE(BigInt(n), 32); r.writeBigUInt64LE(BigInt(size), 40); r.writeBigUInt64LE(BigInt(start), 48);
      const l = Buffer.alloc(20); l.writeUInt32LE(0x07064b50, 0); l.writeBigUInt64LE(BigInt(at), 8); l.writeUInt32LE(1, 16); await this.#out(Buffer.concat([r, l]));
    }
    const t = Buffer.alloc(22); t.writeUInt32LE(0x06054b50, 0); t.writeUInt16LE(Math.min(n, 0xffff), 8); t.writeUInt16LE(Math.min(n, 0xffff), 10); t.writeUInt32LE(Math.min(size, U32), 12); t.writeUInt32LE(Math.min(start, U32), 16);
    await this.#out(t); return this.offset;
  }
}
