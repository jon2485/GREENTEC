// The site's storage bucket: albums are read from it, the finished ZIP is written to packs/<id>.zip.
import { S3Client, GetObjectCommand, HeadObjectCommand, DeleteObjectCommand, CreateMultipartUploadCommand, UploadPartCommand, CompleteMultipartUploadCommand, AbortMultipartUploadCommand, ListMultipartUploadsCommand } from '@aws-sdk/client-s3';
import { createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const env = (...k) => k.map((x) => process.env[x]).find(Boolean) || '';
export const BUCKET = env('S3_BUCKET', 'BUCKET');
export const s3 = new S3Client({
  region: env('S3_REGION', 'REGION') || 'auto', endpoint: env('S3_ENDPOINT', 'ENDPOINT') || undefined, forcePathStyle: env('S3_FORCE_PATH_STYLE') === '1',
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED', maxAttempts: 5,
  credentials: { accessKeyId: env('S3_ACCESS_KEY_ID', 'ACCESS_KEY_ID'), secretAccessKey: env('S3_SECRET_ACCESS_KEY', 'SECRET_ACCESS_KEY') },
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const isMissing = (e) => e?.name === 'NoSuchKey' || e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404;

/** Download one object to a file; a dropped connection is retried. */
export async function fetchTo(key, file) {
  for (let n = 1; ; n++) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key })); await pipeline(r.Body, createWriteStream(file));
      const size = (await stat(file)).size; if (r.ContentLength != null && size !== r.ContentLength) throw new Error(`short read ${size}/${r.ContentLength}`);
      return size;
    } catch (e) { if (isMissing(e) || n >= 4) throw e; await wait(1000 * n); }
  }
}
export const remove = (key) => s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
export const sizeOf = async (key) => (await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }))).ContentLength;

/** write(buffer) → 16 MB parts, three uploads at a time; nothing of the ZIP is kept on disk. */
export class Upload {
  constructor(key, partSize = 16 << 20, parallel = 3) { Object.assign(this, { key, partSize, parallel, buf: [], len: 0, parts: [], n: 0, active: new Set(), error: null }); }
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
