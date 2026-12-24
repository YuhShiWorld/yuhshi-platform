/** Swap Games on the server (registers/swap-games.v1.json): the answer stays hidden until the other person's try. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { linesText } from '@yuhshi/registers/swap-games';
import { buildServer, type AppContext } from '../src/server';
import { sweepSwapGames } from '../src/swap-games';

// The two doors in exchanges.ts are M's file: they come with claude/patches/m4-games-doors.patch.
const joined = readFileSync(join(__dirname, '../src/modules/exchanges.ts'), 'utf8').includes('planSwapGame');
let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
let ama: Who;
let ana: Who;
let xch: string;
type Who = { userId: string; h: { authorization: string } };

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
const op = async (u: Who, type: string, subject: string, payload: object) => (await app.inject({ method: 'POST', url: '/v1/ops', headers: u.h, payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] } })).json().results[0] as { state: string; message?: string };
const turn = (u: Who, payload: object) => op(u, 'exchange.turn', xch, payload);
const view = async (u: Who) => ((await app.inject({ method: 'GET', url: '/v1/exchanges', headers: u.h })).json().exchanges as Array<Record<string, any>>).find((x) => x.id === xch)!;

beforeEach(async () => {
  clock = new Date('2027-01-10T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
  [ama, ana] = [await member('ama', 'NG'), await member('ana', 'BR')];
  xch = newId('exchange');
  await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, matched_at, due_at) VALUES ($1, $2, $3, 'active', 'mini', 'surprise-me', $4, $4, $5)", [xch, ama.userId, ana.userId, clock.toISOString(), new Date(clock.getTime() + 72 * 3_600_000).toISOString()]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe.skipIf(!joined)('Swap Games', () => {
  const LINES = linesText(['I have four sisters', 'We share the first yam together', 'I swim every morning']);

  it('hides the answer until the other person has guessed, and says nothing but the answer and the guess', async () => {
    expect(await turn(ama, { step: 'share', words: LINES, game: { id: 'two-truths', answer: '2' } })).toMatchObject({ state: 'delivered' });
    expect((await view(ama)).games).toEqual([{ by: 'me', game: 'two-truths', choices: ['1', '2', '3'], answer: '2', guess: null, tried: false }]);
    expect((await view(ana)).games).toEqual([{ by: 'them', game: 'two-truths', choices: ['1', '2', '3'], answer: null, guess: null, tried: false }]);
    expect(await turn(ana, { step: 'try', game: { guess: '4' } })).toMatchObject({ state: 'failed', message: 'Choose one of the answers.' });
    expect(await turn(ana, { step: 'try' })).toMatchObject({ state: 'failed' });
    // A guess is a whole turn: nothing else has to be added.
    expect(await turn(ana, { step: 'try', game: { guess: '1' } })).toMatchObject({ state: 'delivered' });
    expect((await view(ana)).games).toEqual([{ by: 'them', game: 'two-truths', choices: ['1', '2', '3'], answer: '2', guess: '1', tried: true }]);
    // The way back is its own choice: an ordinary share, then an ordinary try, finish the YuhShi as always.
    expect(await turn(ana, { step: 'share', words: 'A song my aunt sings' })).toMatchObject({ state: 'delivered' });
    expect(await turn(ama, { step: 'try', words: 'I hummed it' })).toMatchObject({ state: 'delivered' });
    expect((await view(ama)).status).toBe('completed');
    // Nothing about the game is written to the permanent log.
    expect(JSON.stringify(await db.query('SELECT payload FROM events'))).not.toContain('two-truths');
  });

  it('answering without a guess shows the answer too', async () => {
    await turn(ama, { step: 'share', words: 'Smoky red rice for every wedding', game: { id: 'taste-tell', answer: '  Jollof   rice ' } });
    expect((await view(ana)).games[0]).toMatchObject({ answer: null, choices: null });
    await turn(ana, { step: 'try', words: 'I would love to taste it' });
    expect((await view(ana)).games[0]).toMatchObject({ answer: 'Jollof rice', guess: null, tried: true });
  });

  it('refuses a clue without its part, an unknown game, contact details, and any game in a Deep YuhShi', async () => {
    const no = async (payload: object, words: RegExp) => expect((await turn(ama, { step: 'share', ...payload })).message).toMatch(words);
    await no({ words: 'Rain', game: { id: 'guess-word', answer: 'rain' } }, /video/);
    await no({ words: 'Rain', game: { id: 'draw-word', answer: 'sun' } }, /Draw something/);
    await no({ words: 'Listen', game: { id: 'street-sound', answer: 'market' } }, /sound/);
    await no({ words: 'Only one line', game: { id: 'two-truths', answer: '1' } }, /three lines/);
    await no({ words: LINES, game: { id: 'two-truths', answer: '9' } }, /answer first/);
    await no({ words: 'Red rice', game: { id: 'taste-tell', answer: '' } }, /Name the dish/);
    await no({ words: 'Red rice', game: { id: 'taste-tell', answer: 'write to ama@example.com' } }, /can’t share/);
    await no({ words: 'Red rice', game: { id: 'poker' } }, /not known/);
    await db.query("UPDATE exchanges SET length = 'deep' WHERE id = $1", [xch]);
    await no({ words: LINES, game: { id: 'two-truths', answer: '2' } }, /not known/);
    expect(await db.query('SELECT 1 FROM swap_rounds')).toEqual([]);
    expect(await db.query('SELECT 1 FROM exchange_turns')).toEqual([]);
  });

  it('goes with the turn: hidden when removed or blocked, deleted after 90 days unless both keep the YuhShi', async () => {
    await turn(ama, { step: 'share', words: LINES, game: { id: 'two-truths', answer: '2' } });
    const ctx = { db, now: () => clock } as unknown as AppContext;
    expect(await sweepSwapGames(ctx)).toEqual({ removed: 0 });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, clock.toISOString()]);
    expect((await view(ama)).games).toEqual([]);
    await db.query('DELETE FROM blocks');
    await app.inject({ method: 'POST', url: `/v1/exchanges/${xch}/turns/share`, headers: ama.h, payload: { action: 'remove' } });
    expect((await view(ana)).games).toEqual([]);
    clock = new Date(clock.getTime() + 91 * 86_400_000);
    await db.query('UPDATE exchanges SET kept_by = ARRAY[asker_id, partner_id]');
    expect(await sweepSwapGames(ctx)).toEqual({ removed: 0 });
    await db.query("UPDATE exchanges SET kept_by = '{}'");
    expect(await sweepSwapGames(ctx)).toEqual({ removed: 1 });
  });
});
