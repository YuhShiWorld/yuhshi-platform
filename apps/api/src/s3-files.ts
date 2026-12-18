/**
 * Media storage on any S3-compatible service (owner, 2026-12-18: "I can also use a different service for this and not
 * only google cloud"; registers/hosting.v1.json providers): Amazon S3, Cloudflare R2, Backblaze B2, Wasabi,
 * DigitalOcean Spaces, MinIO and others speak the same S3 API. Requests are signed with AWS Signature Version 4.
 * On Google Cloud, Cloud Storage is used instead (CloudStorageFileStore).
 */
import { createHash, createHmac } from 'node:crypto';
import type { FileStore } from '@yuhshi/providers';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type S3Options = { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string; fetch: Fetch; now?: () => Date };

const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const hmac = (k: Buffer | string, s: string) => createHmac('sha256', k).update(s).digest();
// S3 keys keep their slashes; everything else outside the unreserved set is %-encoded, as SigV4 asks.
const encodeKey = (key: string) => key.split('/').map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');

/** The headers that sign one request (exported for the test against AWS's published example). */
export function signV4(o: { method: string; url: URL; region: string; accessKeyId: string; secretAccessKey: string; body: Uint8Array | string; headers?: Record<string, string>; now: Date; service?: string; unsignedPayload?: boolean }) {
  const service = o.service ?? 's3';
  const amz = o.now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amz.slice(0, 8);
  // A streamed long video is sent with S3's UNSIGNED-PAYLOAD: the request is signed, the body is checked by TLS.
  const payload = o.unsignedPayload ? 'UNSIGNED-PAYLOAD' : sha256(o.body);
  const headers: Record<string, string> = { ...(o.headers ?? {}), host: o.url.host, 'x-amz-content-sha256': payload, 'x-amz-date': amz };
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const query = [...o.url.searchParams.entries()].map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)]).sort(([a], [b]) => (a! < b! ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [o.method, o.url.pathname, query, names.map((n) => `${n}:${lower[n]}\n`).join(''), names.join(';'), payload].join('\n');
  const scope = `${day}/${o.region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${o.secretAccessKey}`, day), o.region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(toSign).digest('hex');
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${o.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

export class S3FileStore implements FileStore {
  constructor(private readonly o: S3Options) {}
  private async send(method: string, key: string, body: Uint8Array = new Uint8Array(), headers: Record<string, string> = {}) {
    const url = new URL(`${this.o.endpoint.replace(/\/$/, '')}/${encodeURIComponent(this.o.bucket)}/${encodeKey(key)}`);
    const signed = signV4({ method, url, region: this.o.region, accessKeyId: this.o.accessKeyId, secretAccessKey: this.o.secretAccessKey, body, headers, now: (this.o.now ?? (() => new Date()))() });
    return this.o.fetch(url.toString(), { method, headers: signed, ...(method === 'PUT' ? { body: body as unknown as BodyInit } : {}) });
  }
  async put(key: string, bytes: Uint8Array, contentType: string) {
    const r = await this.send('PUT', key, bytes, { 'content-type': contentType });
    if (!r.ok) throw new Error(`Storage could not keep ${key}: ${r.status}`);
  }
  async remove(key: string) {
    const r = await this.send('DELETE', key);
    if (!r.ok && r.status !== 404) throw new Error(`Storage could not remove ${key}: ${r.status}`);
  }
  async has(key: string) {
    const r = await this.send('HEAD', key);
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`Storage answered ${r.status} for ${key}`);
    return true;
  }
  async putStream(key: string, body: ReadableStream<Uint8Array>, bytes: number, contentType: string) {
    const url = new URL(`${this.o.endpoint.replace(/\/$/, '')}/${encodeURIComponent(this.o.bucket)}/${encodeKey(key)}`);
    const signed = signV4({ method: 'PUT', url, region: this.o.region, accessKeyId: this.o.accessKeyId, secretAccessKey: this.o.secretAccessKey, body: '', headers: { 'content-type': contentType, 'content-length': String(bytes) }, now: (this.o.now ?? (() => new Date()))(), unsignedPayload: true });
    const r = await this.o.fetch(url.toString(), { method: 'PUT', headers: signed, body: body as unknown as BodyInit, duplex: 'half' } as RequestInit);
    if (!r.ok) throw new Error(`Storage could not keep ${key}: ${r.status}`);
  }
  async size(key: string) {
    const r = await this.send('HEAD', key);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Storage answered ${r.status} for ${key}`);
    const n = r.headers.get('content-length');
    return n === null ? null : Number(n);
  }
  async getRange(key: string, start: number, end: number) {
    const r = await this.send('GET', key, new Uint8Array(), { range: `bytes=${start}-${end}` });
    if (r.status === 404 || r.status === 416) return null;
    if (!r.ok) throw new Error(`Storage could not read ${key}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async get(key: string) {
    const r = await this.send('GET', key);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Storage could not read ${key}: ${r.status}`);
    return { bytes: new Uint8Array(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? 'application/octet-stream' };
  }
}
