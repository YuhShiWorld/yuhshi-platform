/** A sound of their own is kept with a Keep up only while their Live comes through quiet hours (registers/push.v1.json). */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { newKeepUp, type KeepUpSetting } from '@yuhshi/registers/keepup';
import { applyRatingOp } from '../src/modules/rating';
import type { AppContext } from '../src/server';

let db: Db;
beforeEach(async () => {
  db = await pgliteDb();
  await migrate(db);
});
afterEach(() => db.close());

it('keeps one of YuhShi’s sounds for a person, never anything else, and drops it with the quiet-hours choice', async () => {
  const me = newId('user');
  await db.query('INSERT INTO users (id, created_at) VALUES ($1, now())', [me]);
  const ctx = { now: () => new Date('2026-12-24T10:00:00Z') } as unknown as AppContext;
  const save = async (s: object) => {
    await applyRatingOp(ctx, db, me, { type: 'keep_up.settings_set', subject: me, opId: newId('operation'), payload: { target: 'person', targetId: 'usr_x', setting: { ...newKeepUp('person'), ...s } } });
    return (await db.query<{ setting: KeepUpSetting }>('SELECT setting FROM keep_up_settings'))[0]!.setting.sound;
  };
  expect(await save({ liveThroughQuiet: true, sound: 'tine' })).toBe('tine');
  expect(await save({ liveThroughQuiet: true, sound: '../evil' })).toBeUndefined();
  expect(await save({ liveThroughQuiet: false, sound: 'tine' })).toBeUndefined();
});
