// The order number inside an MP3, in a field that players do not show (ID3v2 "PRIV" frame, owner "greentec.co.il").
// Title, artist, album, picture and the sound itself are never touched: the frame is inserted in front of the existing
// frames and only the tag's length grows. Anything unusual (no ID3v2 tag, v2.2, a tag checksum) is left exactly as it is.
export const OWNER = 'greentec.co.il';
const syncsafe = (b, o) => ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
const putSyncsafe = (n) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
/** head = the first bytes of the file (64 are enough). → { insertAt, header, frame } or null when the file stays as it is. */
export function markPlan(head, payload) {
  if (!payload || !/^[\x20-\x7e]{1,80}$/.test(payload)) return null;
  if (head.length < 14 || head.toString('latin1', 0, 3) !== 'ID3') return null;
  const ver = head[3], flags = head[5];
  if (ver !== 3 && ver !== 4) return null;
  if ([6, 7, 8, 9].some((i) => head[i] & 0x80)) return null; // a damaged length
  let at = 10;
  if (flags & 0x40) { // extended header
    if (ver === 3) { const n = head.readUInt32BE(10); if (n !== 6 && n !== 10) return null; if (head[14] & 0x80) return null; at = 14 + n; }
    else { const n = syncsafe(head, 10); if (n < 6 || n > 40) return null; if (head[15] & 0x20) return null; at = 10 + n; }
  }
  const size = syncsafe(head, 6);
  const data = Buffer.concat([Buffer.from(OWNER + '\0', 'latin1'), Buffer.from(payload, 'latin1')]);
  if (data.length > 120) return null; // one length byte is enough in both versions
  const frame = Buffer.concat([Buffer.from('PRIV', 'latin1'), Buffer.from([0, 0, 0, data.length, 0, 0]), data]);
  if (at > 10 + size || size + frame.length >= 1 << 28) return null;
  const header = Buffer.from(head.subarray(0, at)); putSyncsafe(size + frame.length).copy(header, 6);
  return { insertAt: at, header, frame };
}
/** The payload stored in a marked file (first bytes of the file), or ''. */
export function readMark(buf) {
  const i = buf.indexOf(Buffer.from('PRIV', 'latin1')); if (i < 0 || i > 64) return '';
  const len = buf[i + 7]; const d = buf.subarray(i + 10, i + 10 + len); const z = d.indexOf(0);
  return d.toString('latin1', 0, z) === OWNER ? d.toString('latin1', z + 1) : '';
}
