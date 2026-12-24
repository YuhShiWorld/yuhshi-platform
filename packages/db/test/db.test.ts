import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyChain } from '@yuhshi/contracts';
import { appendToStream, migrate, migrations, pgliteDb, readStream, type Db } from '../src/index';

let db: Db;
beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
});
afterEach(() => db.close());

const actor = { kind: 'user' as const, id: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W' };
const base = { actor, subject: 'xch_1', occurredAt: '2026-11-28T10:00:00.000Z' };

describe('migrations', () => {
  it('apply once, in order', async () => {
    expect(await migrate(db)).toEqual([]);
    const ids = (await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id')).map((r) => r.id);
    expect(ids).toEqual(migrations.map((m) => m.id));
  });
});

describe('a prepared copy', () => {
  it('is the same as a database migrated the long way, and never shares anything with another copy', async () => {
    const slow = await pgliteDb();
    const other = await pgliteDb();
    try {
      // Asked something first, so it can't start as a copy: every migration runs on it.
      expect(await slow.query('SELECT 1 AS n')).toEqual([{ n: 1 }]);
      expect(await migrate(slow)).toEqual(migrations.map((m) => m.id));
      expect(await migrate(other)).toEqual(migrations.map((m) => m.id));
      const shape = (d: Db) => d.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`);
      const rules = (d: Db) => d.query(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' UNION ALL SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal UNION ALL SELECT conrelid::regclass || ' ' || pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1`);
      expect(await shape(other)).toEqual(await shape(slow));
      expect(await rules(other)).toEqual(await rules(slow));
      await other.query('CREATE TABLE only_here (id text)');
      expect(await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'only_here'`)).toEqual([]);
    } finally {
      await slow.close();
      await other.close();
    }
    // It runs every migration one by one on purpose, which grows with every join and takes longer than Vitest's 5 seconds on a busy machine.
  }, 60_000);
});

describe('event store', () => {
  it('appends a verifiable hash chain per stream', async () => {
    await db.transaction((tx) => appendToStream(tx, 'xch_1', { ...base, id: 'evt_1', type: 'exchange.requested', payload: { mode: 'audio' } }));
    await db.transaction((tx) => appendToStream(tx, 'xch_1', { ...base, id: 'evt_2', type: 'exchange.accepted', payload: {} }));
    await db.transaction((tx) => appendToStream(tx, 'xch_2', { ...base, subject: 'xch_2', id: 'evt_3', type: 'exchange.requested', payload: {} }));
    const s1 = await readStream(db, 'xch_1');
    expect(s1.map((e) => e.seq)).toEqual([1, 2]);
    expect(verifyChain(s1)).toEqual([]);
    expect((await readStream(db, 'xch_2'))[0]!.seq).toBe(1);
  });
  it('refuses to change or delete an event', async () => {
    await db.transaction((tx) => appendToStream(tx, 'xch_1', { ...base, id: 'evt_1', type: 'exchange.requested', payload: {} }));
    await expect(db.query("UPDATE events SET payload = '{}' WHERE id = 'evt_1'")).rejects.toThrow(/append-only/);
    await expect(db.query("DELETE FROM events WHERE id = 'evt_1'")).rejects.toThrow(/append-only/);
  });
  it('rolls back a failed transaction completely', async () => {
    await expect(
      db.transaction(async (tx) => {
        await appendToStream(tx, 'xch_1', { ...base, id: 'evt_1', type: 'exchange.requested', payload: {} });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await readStream(db, 'xch_1')).toEqual([]);
  });
});
