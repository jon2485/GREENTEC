// File and folder names that are safe on Windows, macOS, iOS and Android.
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
export function safeName(s, max = 90) {
  let x = String(s ?? '').normalize('NFC')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '') // direction marks
    .replace(/["\u201c\u201d]/g, '״').replace(/[\u0000-\u001f\u007f<>|?*]/g, '').replace(/\s*[\\/]\s*/g, '-').replace(/\s*:\s*/g, ' - ')
    .replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (x.length > max) x = x.slice(0, max).replace(/[\ud800-\udbff]$/, '').trim().replace(/[. ]+$/, '');
  if (!x || RESERVED.test(x)) x = '_' + x;
  return x;
}
export function safeFileName(s, max = 120) {
  const m = String(s ?? '').match(/^(.*?)(\.[A-Za-z0-9]{1,5})?$/s); const ext = m?.[2] || '';
  return safeName(m?.[1] || '', max - ext.length) + ext;
}
/** Every path part cleaned; "..", absolute paths and drive letters can never leave the album's folder. */
export const safePath = (p) => String(p).replace(/\\/g, '/').split('/').filter((x) => x && x !== '.' && x !== '..').map((x, i, a) => (i === a.length - 1 ? safeFileName(x) : safeName(x))).join('/');
export const isJunk = (p) => /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|\._[^/]*)(\/|$)/i.test(String(p).replace(/\\/g, '/'));
/** name, name (2), name (3)… – case-insensitive, as on Windows. */
export function unique(set, name, isFile = false) {
  const m = isFile ? name.match(/^(.*?)(\.[A-Za-z0-9]{1,5})?$/s) : [name, name, '']; let out = name;
  for (let n = 2; set.has(out.toLowerCase()); n++) out = `${m[1]} (${n})${m[2] || ''}`;
  set.add(out.toLowerCase()); return out;
}
