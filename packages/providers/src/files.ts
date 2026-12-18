/**
 * File storage for media (L15 decided Cloudflare R2; the adapter is connected with its keys on the
 * Connections screen). Only what the media rules need: keep and remove. Tests use memory.
 */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /**
   * Long videos (YuhSagas up to 2 GB, NEW UPDATE 2026-12-18) are never held whole in memory: they are kept from a
   * stream, measured, and read back a piece at a time. Stores without these fall back to put and get.
   */
  putStream?(key: string, body: ReadableStream<Uint8Array>, bytes: number, contentType: string): Promise<void>;
  size?(key: string): Promise<number | null>;
  getRange?(key: string, start: number, end: number): Promise<Uint8Array | null>;
}

export class MemoryFileStore implements FileStore {
  private files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, bytes: Uint8Array, contentType: string) {
    this.files.set(key, { bytes, contentType });
  }
  async remove(key: string) {
    this.files.delete(key);
  }
  async has(key: string) {
    return this.files.has(key);
  }
  async get(key: string) {
    return this.files.get(key) ?? null;
  }
  async putStream(key: string, body: ReadableStream<Uint8Array>, bytes: number, contentType: string) {
    const out = new Uint8Array(bytes);
    let at = 0;
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, at);
      at += value.length;
    }
    this.files.set(key, { bytes: at === bytes ? out : out.subarray(0, at), contentType });
  }
  async size(key: string) {
    return this.files.get(key)?.bytes.length ?? null;
  }
  async getRange(key: string, start: number, end: number) {
    const f = this.files.get(key);
    return f ? f.bytes.subarray(start, Math.min(end, f.bytes.length - 1) + 1) : null;
  }
  /** Every key held (tests check nothing is left behind). */
  keys(): string[] {
    return [...this.files.keys()];
  }
}
