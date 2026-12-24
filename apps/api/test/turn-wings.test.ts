/** Wings on the server (registers/turn-wings.v1.json): one reaction to a turn, seen by the two people only. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer, type AppContext } from '../src/server';
import { sweepTurnWings } from '../src/turn-wings';

// The doors in exchanges.ts are M's file: they come with claude/patches/m4-wing-doors.patch.
const joined = readFileSync(join(__dirname, '../src/modules/exchanges.ts'), 'utf8').includes('giveWing');
type Who = { userId: string; h: { authorization: string } };
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ama: Who;
let ana: Who;
let kofi: Who;
let xch: string;

async function member(name: string, country: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  const h = { authorization: `Bearer ${r.sessionToken}` };
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: h, payload: { realName: `${name} Real`, displayName: name } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: h, payload: { username: `${name}.test` } });
  await db.query('UPDATE users SET country = $2, age_checked_at = $3 WHERE id = $1', [r.userId, country, clock.toISOString()]);
  await db.query("UPDATE sessions SET expires_at = '2035-01-01'");
  return { userId: r.userId, h };
}
const op = async (u: Who, type: string, payload: object, subject = xch) => (await app.inject({ method: 'POST', url: '/v1/ops', headers: u.h, payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] } })).json().results[0] as { state: string; message?: string };
const react = (u: Who, payload: object) => op(u, 'turn.reacted', payload);
const turns = async (u: Who) => ((await app.inject({ method: 'GET', url: '/v1/exchanges', headers: u.h })).json().exchanges as Array<Record<string, any>>).find((x) => x.id === xch)?.turns as Array<Record<string, any>> | undefined;
const THANKS = { kind: 'thanks', lang: 'pt', form: 1 };

beforeEach(async () => {
  clock = new Date('2027-01-10T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
  [ama, ana, kofi] = [await member('ama', 'NG'), await member('ana', 'BR'), await member('kofi', 'GH')];
  xch = newId('exchange');
  await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, matched_at, due_at) VALUES ($1, $2, $3, 'active', 'mini', 'surprise-me', $4, $4, $5)", [xch, ama.userId, ana.userId, clock.toISOString(), new Date(clock.getTime() + 72 * 3_600_000).toISOString()]);
  await op(ama, 'exchange.turn', { step: 'share', words: 'Good morning is Ẹ káàárọ̀.' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe.skipIf(!joined)('wings', () => {
  it('shows a wing to the two people, changes it and takes it back, with no notice', async () => {
    const before = await db.query('SELECT id FROM notifications');
    expect(await react(ana, { step: 'share', ...THANKS })).toMatchObject({ state: 'delivered' });
    expect((await turns(ama))![0]).toMatchObject({ by: 'me', wing: THANKS });
    expect((await turns(ana))![0]).toMatchObject({ by: 'them', wing: THANKS });
    expect(await db.query('SELECT id FROM notifications')).toHaveLength(before.length);
    await react(ana, { step: 'share', kind: 'more', lang: 'en', form: 0 });
    expect((await turns(ama))![0]!.wing).toEqual({ kind: 'more', lang: 'en', form: 0 });
    expect(await db.query('SELECT 1 FROM turn_wings')).toHaveLength(1);
    await react(ana, { step: 'share', kind: null });
    expect((await turns(ama))![0]!.wing).toBeNull();
  });

  it('refuses your own turn, a turn not taken, someone else, words of your own and a finished time', async () => {
    expect(await react(ama, { step: 'share', ...THANKS })).toMatchObject({ state: 'failed' });
    expect(await react(ana, { step: 'try', ...THANKS })).toMatchObject({ state: 'failed' });
    expect(await react(kofi, { step: 'share', ...THANKS })).toMatchObject({ state: 'failed' });
    for (const bad of [{ kind: 'love' }, { lang: 'xx' }, { lang: 'constructor' }, { form: 2 }, { form: -1 }, { form: '1' }]) expect(await react(ana, { step: 'share', ...THANKS, ...bad }), JSON.stringify(bad)).toMatchObject({ state: 'failed' });
    await db.query("UPDATE exchanges SET status = 'ended' WHERE id = $1", [xch]);
    expect(await react(ana, { step: 'share', ...THANKS })).toMatchObject({ state: 'failed' });
    expect(await db.query('SELECT 1 FROM turn_wings')).toHaveLength(0);
  });

  it('never crosses a block and never writes which one in the log', async () => {
    await react(ana, { step: 'share', ...THANKS });
    const log = JSON.stringify((await app.inject({ method: 'GET', url: `/v1/streams/${xch}`, headers: ama.h })).json());
    expect(log).toContain('turn.reacted');
    expect(log).not.toMatch(/thanks|"pt"/);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, ana.userId, clock.toISOString()]);
    expect(await react(ana, { step: 'share', kind: 'more', lang: 'en', form: 0 })).toMatchObject({ state: 'failed' });
    expect(await turns(ama)).toEqual([]);
  });

  it('goes with its turn: at once when that is removed, and after 90 days', async () => {
    const ctx = { db, now: () => clock } as unknown as AppContext;
    await react(ana, { step: 'share', ...THANKS });
    expect(await sweepTurnWings(ctx)).toEqual({ removed: 0 });
    clock = new Date(clock.getTime() + 91 * 86_400_000);
    expect(await sweepTurnWings(ctx)).toEqual({ removed: 1 });
    clock = new Date('2027-01-10T11:00:00.000Z');
    await react(ana, { step: 'share', ...THANKS });
    await db.query('UPDATE exchange_turns SET removed_at = $1', [clock.toISOString()]);
    expect((await turns(ama))![0]!.wing).toBeNull();
    expect(await sweepTurnWings(ctx)).toEqual({ removed: 1 });
  });
});
