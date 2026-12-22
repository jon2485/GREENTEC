// The site's storage bucket: albums are read from it, the finished ZIP is written to packs/<id>.zip.
import { S3Client, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { open } from 'node:fs/promises';

const env = (...k) => k.map((x) => process.env[x]).find(Boolean) || '';
export const BUCKET = env('S3_BUCKET', 'BUCKET');
export const s3 = new S3Client({
  region: env('S3_REGION', 'REGION') || 'auto', endpoint: env('S3_ENDPOINT', 'ENDPOINT') || undefined, forcePathStyle: env('S3_FORCE_PATH_STYLE') === '1',
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 5,
  credentials: { accessKeyId: env('S3_ACCESS_KEY_ID', 'ACCESS_KEY_ID'), secretAccessKey: env('S3_SECRET_ACCESS_KEY', 'SECRET_ACCESS_KEY') },
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const isMissing = (e) => e?.name === 'NoSuchKey' || e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404;

// One connection to the bucket is slow (about 5 MB/s), many together are not: an album comes in 8 MB pieces, several at a time.
const PIECE = 8 << 20, PARALLEL = Math.max(1, +(process.env.PACK_CONNECTIONS || 8));
async function piece(key, from, to, etag) {
  for (let n = 1; ; n++) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key, Range: `bytes=${from}-${to}`, ...(etag ? { IfMatch: etag } : {}) })); const b = Buffer.from(await r.Body.transformToByteArray());
      const total = Number((r.ContentRange || '').split('/')[1] || b.length); if (b.length !== Math.min(to, total - 1) - from + 1) throw new Error(`short read ${b.length}`);
      return { b, total, etag: r.ETag };
    } catch (e) { if (isMissing(e) || e?.$metadata?.httpStatusCode === 412 || e?.$metadata?.httpStatusCode === 416 || n >= 5) throw e; await wait(500 * n); }
  }
}
/** Download one object to a file. A dropped connection repeats only its own piece. */
export async function fetchTo(key, file) {
  const fh = await open(file, 'w');
  try {
    let first; try { first = await piece(key, 0, PIECE - 1); } catch (e) { if (e?.$metadata?.httpStatusCode === 416) return 0; throw e; } // an empty file
    await fh.write(first.b, 0, first.b.length, 0); let next = PIECE;
    await Promise.all(Array.from({ length: PARALLEL }, async () => { while (next < first.total) { const at = next; next += PIECE; const r = await piece(key, at, Math.min(at + PIECE, first.total) - 1, first.etag); await fh.write(r.b, 0, r.b.length, at); } }));
    return first.total;
  } finally { await fh.close(); }
}
export const remove = (key) => s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
export const sizeOf = async (key) => (await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }))).ContentLength;

/** write(buffer) → 16 MB parts, several uploads at a time; nothing of the ZIP is kept on disk. */
export class Upload {
  constructor(key, partSize = 16 << 20, parallel = 6) { Object.assign(this, { key, partSize, parallel, buf: [], len: 0, parts: [], n: 0, active: new Set(), error: null }); }
  async start() { this.id = (await s3.send(new CreateMultipartUploadCommand({ Bucket: BUCKET, Key: this.key, ContentType: 'application/zip' }))).UploadId; return this; }
  async #send(body) {
    const PartNumber = ++this.n;
    const job = s3.send(new UploadPartCommand({ Bucket: BUCKET, Key: this.key, UploadId: this.id, PartNumber, Body: body, ContentLength: body.length })).then((r) => { this.parts.push({ PartNumber, ETag: r.ETag }); }).catch((e) => { this.error ||= e; }).finally(() => this.active.delete(job));
    this.active.add(job); if (this.active.size >= this.parallel) await Promise.race(this.active); if (this.error) throw this.error;
  }
  write = async (b) => {
    while (b.length) { const k = Math.min(b.length, this.partSize - this.len); this.buf.push(b.subarray(0, k)); this.len += k; b = b.subarray(k); if (this.len === this.partSize) { const body = Buffer.concat(this.buf, this.len); this.buf = []; this.len = 0; await this.#send(body); } }
  };
  async finish() {
    if (this.len || !this.n) await this.#send(Buffer.concat(this.buf, this.len)); await Promise.all(this.active); if (this.error) throw this.error;
    await s3.send(new CompleteMultipartUploadCommand({ Bucket: BUCKET, Key: this.key, UploadId: this.id, MultipartUpload: { Parts: this.parts.sort((a, b) => a.PartNumber - b.PartNumber) } }));
  }
  async abort() { await Promise.allSettled(this.active); if (this.id) await s3.send(new AbortMultipartUploadCommand({ Bucket: BUCKET, Key: this.key, UploadId: this.id })).catch(() => {}); }
}
/** Uploads of packs that were cut in the middle (a restart) and never finished. */
export async function sweepUploads(olderMs = 864e5) {
  const r = await s3.send(new ListMultipartUploadsCommand({ Bucket: BUCKET, Prefix: 'packs/' }));
  for (const u of r.Uploads || []) if (u.Initiated && Date.now() - new Date(u.Initiated).getTime() > olderMs) await s3.send(new AbortMultipartUploadCommand({ Bucket: BUCKET, Key: u.Key, UploadId: u.UploadId })).catch(() => {});
}
