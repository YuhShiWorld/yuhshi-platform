import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

/** The one database interface every module uses. PostgreSQL in production, PGlite in tests and on a laptop. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Runs fn in one transaction; everything inside commits or nothing does. */
  transaction<R>(fn: (tx: Db) => Promise<R>): Promise<R>;
  close(): Promise<void>;
  /** PGlite only, while nothing has been asked of it: starts as a copy of a database `build` has prepared once (see migrate). */
  startAs?: (build: (db: Db) => Promise<string[]>) => Promise<string[] | null>;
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

/**
 * In-process PostgreSQL (WASM). Each call gives a fresh, empty database. The engine starts with the first question, so
 * `migrate` can start it as a copy of one it has already prepared: making a database and running every migration takes
 * about 2.3 seconds, a copy 0.3, and every server test begins with one (2026-12-24: a test's set-up passed 10 seconds).
 */
export async function pgliteDb(): Promise<Db> {
  let lite: Promise<PGlite> | null = null;
  const start = (loadDataDir?: Blob) => (lite ??= (async () => {
    const one = new PGlite(loadDataDir ? { loadDataDir } : {});
    await one.waitReady;
    return one;
  })());
  const db = wrap(
    { query: async (sql, params) => (await start()).query(sql, params) },
    async (fn) => (await start()).transaction((t) => fn(wrap(t, () => Promise.reject(new Error('nested transaction')), async () => {}))) as never,
    async () => void (await (await lite)?.close()),
  );
  db.startAs = async (build) => {
    if (lite) return null;
    prepared ??= (async () => {
      const first = new PGlite();
      await first.waitReady;
      const applied = await build(wrap(first, (fn) => first.transaction((t) => fn(wrap(t, () => Promise.reject(new Error('nested transaction')), async () => {}))) as never, async () => {}));
      const copy = await first.dumpDataDir('none');
      await first.close();
      return { applied, copy };
    })();
    // A failed migration is said by the one who asked, and tried again by the next.
    const { applied, copy } = await prepared.catch((e: unknown) => { prepared = null; throw e; });
    await start(copy);
    return [...applied];
  };
  return db;
}
let prepared: Promise<{ applied: string[]; copy: Blob }> | null = null;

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
