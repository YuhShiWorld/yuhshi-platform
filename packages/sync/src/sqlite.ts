import { TABLES, type LocalStore, type Table } from './store';

/**
 * The few calls of an SQLite database the offline engine uses. expo-sqlite's database object
 * (`openDatabaseAsync('yuhshi.db')`) has exactly this shape on Android, iOS and Lite.
 */
export interface SqliteDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, ...params: Array<string | number | null>): Promise<unknown>;
  getFirstAsync<T>(sql: string, ...params: Array<string | number | null>): Promise<T | null>;
  getAllAsync<T>(sql: string, ...params: Array<string | number | null>): Promise<T[]>;
}

/** yuhshi.db on phones and Lite: one key-value table per storage-register table, in write-ahead mode. */
export class SqliteStore implements LocalStore {
  private constructor(private db: SqliteDatabase) {}

  static async open(db: SqliteDatabase): Promise<SqliteStore> {
    const create = TABLES.map((t) => `CREATE TABLE IF NOT EXISTS ${t} (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`).join('\n');
    await db.execAsync(`PRAGMA journal_mode = WAL;\n${create}`);
    return new SqliteStore(db);
  }

  private static check(table: Table): Table {
    if (!TABLES.includes(table)) throw new Error(`Unknown table ${table}`);
    return table;
  }

  async get<T>(table: Table, key: string) {
    const row = await this.db.getFirstAsync<{ value: string }>(`SELECT value FROM ${SqliteStore.check(table)} WHERE key = ?`, key);
    return row ? (JSON.parse(row.value) as T) : undefined;
  }
  async put<T>(table: Table, key: string, value: T) {
    await this.db.runAsync(`INSERT INTO ${SqliteStore.check(table)} (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, JSON.stringify(value));
  }
  async delete(table: Table, key: string) {
    await this.db.runAsync(`DELETE FROM ${SqliteStore.check(table)} WHERE key = ?`, key);
  }
  async all<T>(table: Table) {
    const rows = await this.db.getAllAsync<{ key: string; value: string }>(`SELECT key, value FROM ${SqliteStore.check(table)} ORDER BY key`);
    return rows.map((r) => ({ key: r.key, value: JSON.parse(r.value) as T }));
  }
}
