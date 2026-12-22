import test from 'node:test'; import assert from 'node:assert/strict'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { markPlan, readMark } from './mark.mjs'; import { ZipStream } from './zip.mjs'; import { extractAlbum, zipName } from './extract.mjs'; import { safeName, safePath, unique, isJunk } from './names.mjs';

const frame = (id, d) => Buffer.concat([Buffer.from(id), Buffer.from([0, 0, 0, d.length, 0, 0]), d]);
const mp3 = (ver = 3, flags = 0) => { const f = frame('TIT2', Buffer.from('\0Song')); return Buffer.concat([Buffer.from('ID3'), Buffer.from([ver, 0, flags, 0, 0, 0, f.length]), f, Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(400, 7)]); };
test('the mark goes in front of the frames and changes nothing else', () => {
  for (const v of [3, 4]) { const a = mp3(v); const p = markPlan(a.subarray(0, 64), 'o=44539;s=0123456789ab'); const b = Buffer.concat([p.header, p.frame, a.subarray(p.insertAt)]);
    assert.equal(readMark(b), 'o=44539;s=0123456789ab'); assert.ok(b.subarray(10 + p.frame.length).equals(a.subarray(10))); assert.equal(b[9], a[9] + p.frame.length); }
});
test('unusual files stay as they are', () => { assert.equal(markPlan(Buffer.from([0xff, 0xfb, 0x90, 0x64, ...Array(60).fill(0)]), 'o=1;s=1'), null); assert.equal(markPlan(mp3(2), 'o=1;s=1'), null); assert.equal(markPlan(mp3(), ''), null); });
test('names', () => {
  assert.equal(safeName('אברהם פריד – תשפ"ז: The Music Continues?'), 'אברהם פריד – תשפ״ז - The Music Continues'); assert.equal(safePath('..\\..\\C:/x/../a?.mp3'), 'C -/x/a.mp3'); assert.equal(safeName('con'), '_con');
  const s = new Set(); assert.deepEqual([unique(s, 'A.mp3', true), unique(s, 'a.mp3', true)], ['A.mp3', 'a (2).mp3']); assert.ok(isJunk('__MACOSX/._a')); assert.ok(!isJunk('01 שיר.mp3'));
  assert.equal(zipName(Buffer.from([0x99, 0x89, 0x98])), 'שיר'); assert.equal(zipName(Buffer.from([0xf9, 0xe9, 0xf8])), 'שיר'); assert.equal(zipName(Buffer.from('שיר')), 'שיר');
});
test('ZIP in, ZIP out', async () => {
  const d = mkdtempSync(join(tmpdir(), 'pk-')); writeFileSync(join(d, 's.mp3'), mp3()); writeFileSync(join(d, 'n.txt'), 'hello'); const out = []; const z = new ZipStream(async (b) => { out.push(Buffer.from(b)); });
  const r = await z.addFile('אלבום/01 שיר.mp3', join(d, 's.mp3'), { mark: 'o=7;s=0123456789ab' }); await z.addFile('אלבום/n.txt', join(d, 'n.txt')); const n = await z.finish(); assert.ok(r.marked); assert.equal(Buffer.concat(out).length, n); writeFileSync(join(d, 'o.zip'), Buffer.concat(out));
  const a = await extractAlbum(join(d, 'o.zip'), join(d, 'x'), 'o.zip'); assert.ok(a.opened); assert.deepEqual(a.files.map((f) => f.name), ['01 שיר.mp3', 'n.txt']); // its single folder is dropped
  writeFileSync(join(d, 'bad.zip'), Buffer.concat(out).subarray(0, 60)); const b = await extractAlbum(join(d, 'bad.zip'), join(d, 'y'), 'bad.zip'); assert.equal(b.opened, false); assert.equal(b.files[0].name, 'bad.zip');
});
