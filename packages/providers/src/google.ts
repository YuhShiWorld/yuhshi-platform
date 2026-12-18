/**
 * Google Cloud for YuhShi's own servers (owner, 2026-12-02: "Everything will be hosted on google cloud"; rule 47: built now,
 * switched on with the Google Cloud set-up). On Cloud Run and Compute Engine the service's own identity gives the access
 * token, from the metadata server, so no key is ever stored: the vault is Google Secret Manager and media go to Cloud
 * Storage. `fetch` is passed in so tests run without Google.
 */
import type { FileStore } from './files';
import type { SecretVault } from './vault';

/** Base64 of UTF-8 words and back, without Node's Buffer (the providers run in any JavaScript engine). */
const toBase64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const fromBase64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const METADATA = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

/** An access token from the metadata server, kept until a minute before it ends. */
export function metadataToken(fetchFn: Fetch, now: () => number = Date.now): () => Promise<string> {
  let token: { value: string; until: number } | null = null;
  return async () => {
    if (token && token.until > now() + 60_000) return token.value;
    const r = await fetchFn(METADATA, { headers: { 'Metadata-Flavor': 'Google' } });
    if (!r.ok) throw new Error(`Google metadata server answered ${r.status}`);
    const j = (await r.json()) as { access_token: string; expires_in: number };
    token = { value: j.access_token, until: now() + j.expires_in * 1000 };
    return token.value;
  };
}

/**
 * Secret Manager ids allow letters, digits, - and _ only, so a vault name's "/" becomes "__" and "." becomes "-_"
 * (both never used in YuhShi's vault names otherwise); `yuhshi__` keeps YuhShi's secrets apart from anything else.
 */
export function secretId(name: string): string {
  if (!/^[A-Za-z0-9/._-]+$/.test(name) || name.includes('__')) throw new Error(`Not a vault name: ${name}`);
  return `yuhshi__${name.replaceAll('/', '__').replaceAll('.', '-_')}`;
}

export class SecretManagerVault implements SecretVault {
  private readonly base: string;
  private readonly token: () => Promise<string>;
  constructor(private readonly opts: { projectId: string; fetch: Fetch; token?: () => Promise<string> }) {
    this.base = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(opts.projectId)}/secrets`;
    this.token = opts.token ?? metadataToken(opts.fetch);
  }
  private async call(path: string, init: RequestInit = {}) {
    return this.opts.fetch(`${this.base}${path}`, { ...init, headers: { authorization: `Bearer ${await this.token()}`, 'content-type': 'application/json', ...(init.headers as Record<string, string> | undefined) } });
  }
  async put(name: string, value: string) {
    const id = secretId(name);
    const made = await this.call(`?secretId=${id}`, { method: 'POST', body: JSON.stringify({ replication: { automatic: {} }, labels: { owner: 'yuhshi' } }) });
    if (!made.ok && made.status !== 409) throw new Error(`Secret Manager could not make ${id}: ${made.status}`);
    const added = await this.call(`/${id}:addVersion`, { method: 'POST', body: JSON.stringify({ payload: { data: toBase64(value) } }) });
    if (!added.ok) throw new Error(`Secret Manager could not keep ${id}: ${added.status}`);
  }
  async get(name: string) {
    const r = await this.call(`/${secretId(name)}/versions/latest:access`);
    if (r.status === 404) return undefined;
    if (!r.ok) throw new Error(`Secret Manager answered ${r.status} for ${secretId(name)}`);
    const j = (await r.json()) as { payload?: { data?: string } };
    return j.payload?.data ? fromBase64(j.payload.data) : undefined;
  }
  async has(name: string) {
    return (await this.get(name)) !== undefined;
  }
  async remove(name: string) {
    const r = await this.call(`/${secretId(name)}`, { method: 'DELETE' });
    if (!r.ok && r.status !== 404) throw new Error(`Secret Manager could not remove ${secretId(name)}: ${r.status}`);
  }
}

/** Media in one Cloud Storage bucket (registers/video.v1.json storage), through its JSON API. */
export class CloudStorageFileStore implements FileStore {
  private readonly token: () => Promise<string>;
  constructor(private readonly opts: { bucket: string; fetch: Fetch; token?: () => Promise<string> }) {
    this.token = opts.token ?? metadataToken(opts.fetch);
  }
  private object(key: string) {
    return `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.opts.bucket)}/o/${encodeURIComponent(key)}`;
  }
  private async auth() {
    return { authorization: `Bearer ${await this.token()}` };
  }
  async put(key: string, bytes: Uint8Array, contentType: string) {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.opts.bucket)}/o?uploadType=media&name=${encodeURIComponent(key)}`;
    const r = await this.opts.fetch(url, { method: 'POST', headers: { ...(await this.auth()), 'content-type': contentType }, body: bytes as unknown as BodyInit });
    if (!r.ok) throw new Error(`Cloud Storage could not keep ${key}: ${r.status}`);
  }
  async remove(key: string) {
    const r = await this.opts.fetch(this.object(key), { method: 'DELETE', headers: await this.auth() });
    if (!r.ok && r.status !== 404) throw new Error(`Cloud Storage could not remove ${key}: ${r.status}`);
  }
  async has(key: string) {
    const r = await this.opts.fetch(this.object(key), { headers: await this.auth() });
    if (r.status === 404) return false;
    if (!r.ok) throw new Error(`Cloud Storage answered ${r.status} for ${key}`);
    return true;
  }
  async putStream(key: string, body: ReadableStream<Uint8Array>, bytes: number, contentType: string) {
    const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.opts.bucket)}/o?uploadType=media&name=${encodeURIComponent(key)}`;
    const init = { method: 'POST', headers: { ...(await this.auth()), 'content-type': contentType, 'content-length': String(bytes) }, body: body as unknown as BodyInit, duplex: 'half' } as RequestInit;
    const r = await this.opts.fetch(url, init);
    if (!r.ok) throw new Error(`Cloud Storage could not keep ${key}: ${r.status}`);
  }
  async size(key: string) {
    const meta = await this.opts.fetch(this.object(key), { headers: await this.auth() });
    if (meta.status === 404) return null;
    if (!meta.ok) throw new Error(`Cloud Storage answered ${meta.status} for ${key}`);
    const { size } = (await meta.json()) as { size?: string };
    return size === undefined ? null : Number(size);
  }
  async getRange(key: string, start: number, end: number) {
    const r = await this.opts.fetch(`${this.object(key)}?alt=media`, { headers: { ...(await this.auth()), range: `bytes=${start}-${end}` } });
    if (r.status === 404 || r.status === 416) return null;
    if (!r.ok) throw new Error(`Cloud Storage could not read ${key}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  }
  async get(key: string) {
    const meta = await this.opts.fetch(this.object(key), { headers: await this.auth() });
    if (meta.status === 404) return null;
    if (!meta.ok) throw new Error(`Cloud Storage answered ${meta.status} for ${key}`);
    const { contentType } = (await meta.json()) as { contentType?: string };
    const r = await this.opts.fetch(`${this.object(key)}?alt=media`, { headers: await this.auth() });
    if (!r.ok) throw new Error(`Cloud Storage could not read ${key}: ${r.status}`);
    return { bytes: new Uint8Array(await r.arrayBuffer()), contentType: contentType ?? 'application/octet-stream' };
  }
}
