/**
 * File storage for media (L15 decided Cloudflare R2; the adapter is connected with its keys on the
 * Connections screen). Only what the media rules need: keep and remove. Tests use memory.
 */
export interface FileStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  remove(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
  get(key: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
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
  /** Every key held (tests check nothing is left behind). */
  keys(): string[] {
    return [...this.files.keys()];
  }
}
