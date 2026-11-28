import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/** The one database interface every module uses. PostgreSQL in production, PGlite in tests and on a laptop. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn in one transaction; everything inside commits or nothing does. */
  transaction<R>(fn: (tx: Db) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

function wrap(q: Queryable, tx: Db['transaction'], close: () => Promise<void>): Db {
  return {
    async query<T>(sql: string, params: unknown[] = []) {
      return (await q.query(sql, params)).rows as T[];
    },
    transaction: tx,
    close,
  };
}

/** In-process PostgreSQL (WASM). Each call gives a fresh, empty database. */
export async function pgliteDb(): Promise<Db> {
  const lite = new PGlite();
  await lite.waitReady;
  const db: Db = wrap(
    lite,
    (fn) => lite.transaction((t) => fn(wrap(t, () => Promise.reject(new Error('nested transaction')), async () => {}))),
    () => lite.close(),
  );
  return db;
}

/** A real PostgreSQL pool (production, staging). */
export function postgresDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  return wrap(
    pool,
    async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client, () => Promise.reject(new Error('nested transaction')), async () => {}));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    () => pool.end(),
  );
}
