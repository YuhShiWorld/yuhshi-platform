/**
 * The one small storage interface the offline engine needs. The web uses IndexedDB (yuhshi.db),
 * phones and Lite plug in SQLite behind the same shape, tests use memory. Tables match the storage
 * register: yuhshi.db:outbox, yuhshi.db:drafts, yuhshi.db:data, and the media list for yuh_media.
 */
export type Table = 'outbox' | 'drafts' | 'data' | 'media';
export const TABLES: readonly Table[] = ['outbox', 'drafts', 'data', 'media'];

export interface LocalStore {
  get<T>(table: Table, key: string): Promise<T | undefined>;
  put<T>(table: Table, key: string, value: T): Promise<void>;
  delete(table: Table, key: string): Promise<void>;
  all<T>(table: Table): Promise<Array<{ key: string; value: T }>>;
}

export class MemoryStore implements LocalStore {
  private tables = new Map<Table, Map<string, unknown>>(TABLES.map((t) => [t, new Map()]));
  async get<T>(table: Table, key: string) {
    return structuredClone(this.tables.get(table)!.get(key)) as T | undefined;
  }
  async put<T>(table: Table, key: string, value: T) {
    this.tables.get(table)!.set(key, structuredClone(value));
  }
  async delete(table: Table, key: string) {
    this.tables.get(table)!.delete(key);
  }
  async all<T>(table: Table) {
    return [...this.tables.get(table)!.entries()].map(([key, value]) => ({ key, value: structuredClone(value) as T }));
  }
}

const DB_NAME = 'yuhshi.db';
const DB_VERSION = 1;

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/** IndexedDB on the web (storage register: yuhshi.db, app.yuhshi.com only). */
export class IdbStore implements LocalStore {
  private constructor(private db: IDBDatabase) {}

  static async open(factory: IDBFactory = indexedDB): Promise<IdbStore> {
    const req = factory.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      for (const t of TABLES) if (!req.result.objectStoreNames.contains(t)) req.result.createObjectStore(t);
    };
    return new IdbStore(await request(req));
  }

  private tx(table: Table, mode: IDBTransactionMode) {
    return this.db.transaction(table, mode).objectStore(table);
  }
  async get<T>(table: Table, key: string) {
    return (await request(this.tx(table, 'readonly').get(key))) as T | undefined;
  }
  async put<T>(table: Table, key: string, value: T) {
    await request(this.tx(table, 'readwrite').put(value, key));
  }
  async delete(table: Table, key: string) {
    await request(this.tx(table, 'readwrite').delete(key));
  }
  async all<T>(table: Table) {
    const store = this.tx(table, 'readonly');
    const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
    return keys.map((k, i) => ({ key: String(k), value: values[i] as T }));
  }
  close() {
    this.db.close();
  }
}

/** Bytes a value takes when kept (UTF-8 JSON), used for the storage budgets. */
export function sizeOf(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
