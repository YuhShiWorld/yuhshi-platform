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
