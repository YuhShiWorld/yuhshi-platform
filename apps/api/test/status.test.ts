/** yuhshi.com/status: what the clock sees, and the notes a person writes (registers/status.v1.json). */
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider, vaultName } from '@yuhshi/providers';
import { connectors } from '@yuhshi/registers/partners';
import { statusLine, type StatusNow } from '@yuhshi/registers/status';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let vault: MemoryVault;
let roomsUp: boolean;
let payUp = { stripe: true, flutterwave: true };
class Files extends MemoryFileStore {
  down = false;
  override has(key: string) {
    return this.down ? Promise.reject(new Error('down')) : super.has(key);
  }
}
let files: Files;
beforeEach(async () => {
  clock = new Date('2026-12-25T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  [mail, vault, files, roomsUp] = [new TestEmailProvider(), new MemoryVault(), new Files(), true];
  app = await buildServer({
    db, vault, files, now: () => clock, siteOrigin: 'https://yuhshi.com',
    providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() } as never,
    fetch: (async (url: string) => {
      const up = /stripe/.test(url) ? payUp.stripe : /flutterwave/.test(url) ? payUp.flutterwave : roomsUp;
      return { ok: up, status: up ? 200 : 502, json: async () => ({}), text: async () => '{}' };
    }) as never,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const look = async (times = 1) => {
  for (let i = 0; i < times; i++) {
    clock = new Date(clock.getTime() + 60_000);
    await (app as unknown as { laneJobs: { name: string; run: () => Promise<unknown> }[] }).laneJobs.find((j) => j.name === 'status')!.run();
  }
};
const now = async (): Promise<StatusNow> => (await app.inject('/v1/public/status')).json().status;
const state = async (id: string) => (await now()).parts.find((p) => p.id === id)!.state;

it('says what works, for anyone, and what isn’t open yet', async () => {
  await look();
  const s = await now();
  expect(s.parts.map((p) => [p.id, p.state])).toEqual([['app', 'works'], ['media', 'works'], ['calls', 'not-open'], ['paying', 'not-open'], ['emails', 'works']]);
  expect(statusLine(s.parts)).toBe('YuhShi works');
});

it('one lost answer says nothing; three in a row do, and what lasted is kept', async () => {
  await vault.put('rooms/test/api', 'https://rooms.example');
  await look();
  expect(await state('calls')).toBe('works');
  roomsUp = false;
  files.down = true;
  await look(2);
  expect(await state('calls')).toBe('works');
  await look(1);
  expect([await state('calls'), await state('media'), await state('app')]).toEqual(['trouble', 'trouble', 'works']);
  files.down = false;
  await look(2);
  expect([await state('media'), (await now()).past]).toEqual(['works', []]);
  await look(4);
  roomsUp = true;
  await look(2);
  expect(await state('calls')).toBe('works');
  expect((await now()).past.map((p) => p.part)).toEqual(['calls']);
});

it('a note is written and ended by staff alone, and what people read is never changed', async () => {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'desk@example.com' } });
  const me = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token: mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]! } })).json();
  const send = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${me.sessionToken}` }, payload });
  const note = { parts: ['paying'], state: 'slow', words: 'Paying by card takes longer than usual.' };
  expect((await send('/internal/v1/status/notes', note)).statusCode).toBe(404);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{connections}', now())", [me.userId]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [me.userId]);
  for (const bad of [{ parts: [] }, { parts: ['nowhere'] }, { state: 'works' }, { words: 'short' }]) expect((await send('/internal/v1/status/notes', { ...note, ...bad })).statusCode).toBe(422);
  expect((await send('/internal/v1/status/notes', note)).statusCode).toBe(200);
  expect(await state('paying')).toBe('slow');
  const { id } = (await now()).notes[0]!;
  expect((await send(`/internal/v1/status/notes/${id}`, { words: 'Paying is quick again. Nothing was charged twice.', end: true })).statusCode).toBe(200);
  const s = await now();
  expect([await state('paying'), s.notes[0]!.ended !== null, s.notes[0]!.words.map((w) => w.words)]).toEqual(['works', true, [note.words, 'Paying is quick again. Nothing was charged twice.']]);
  expect((await send(`/internal/v1/status/notes/${id}`, { words: 'Something more to say.' })).statusCode).toBe(404);
  expect(JSON.stringify(s)).not.toContain(me.userId);
});

it('looks at paying by asking the partners switched on, and only when none answers it isn’t working', async () => {
  for (const id of ['stripe', 'flutterwave']) {
    await db.query("INSERT INTO connections (connector_id, environment, fields_set, countries, last_test_ok, last_test_at, updated_by, updated_at) VALUES ($1, 'test', '{}', '{GH}', true, now(), 'x', now())", [id]);
    for (const f of connectors.connectors.find((c) => c.id === id)!.fields) await vault.put(vaultName(id, 'test', f.id), 'k');
  }
  payUp = { stripe: true, flutterwave: false };
  await look(4);
  expect(await state('paying')).toBe('works');
  payUp.stripe = false;
  await look(3);
  expect(await state('paying')).toBe('trouble');
  payUp.flutterwave = true;
  await look(2);
  expect(await state('paying')).toBe('works');
});
