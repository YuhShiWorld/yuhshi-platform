/** YuhShi Day on the server (registers/yuhshi-day.v1.json, L37): it switches itself on, and only the first new exchange earns the stamp. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { sweepYuhshiDay } from '../src/modules/yuhshi-day';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock }) as unknown as AppContext;

beforeEach(async () => {
  clock = new Date('2027-10-04T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; h: { authorization: string } };
async function member(name: string, country: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $3, display_name = $4, age_checked_at = $2 WHERE id = $1', [r.userId, clock.toISOString(), country, name]);
  await db.query("UPDATE sessions SET expires_at = '2035-01-01'");
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const get = async (u: Who, url: string) => (await app.inject({ url, headers: u.h })).json();
const day = (u: Who, tz = 'Africa/Accra') => get(u, `/v1/day?tz=${encodeURIComponent(tz)}`);
const at = (s: string) => { clock = new Date(s); };
const exchange = (a: Who, b: Who, began: string, ended: string) =>
  db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, matched_at, due_at, completed_at) VALUES ($1, $2, $3, 'completed', 'short', 'surprise-me', $4, $4, $5, $5)", [newId('exchange'), a.userId, b.userId, began, ended]);
const call = (a: Who, b: Who, began: string, ended: string, reason = 'left') =>
  db.query('INSERT INTO now_calls (id, a_id, b_id, started_at, on_at, ended_at, end_reason) VALUES ($1, $2, $3, $4, $4, $5, $6)', [newId('event'), a.userId, b.userId, began, ended, reason]);
const notices = async (u: Who) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind LIKE 'day-%' ORDER BY at", [u.userId])).map((n) => n.kind);

describe('YuhShi Day', () => {
  it('switches itself on and off in each person’s own time zone, which cannot be moved once the day has begun anywhere', async () => {
    const ama = await member('ama', 'GH');
    expect(await day(ama)).toMatchObject({ ok: true, year: 2027, date: '2027-10-09', phase: 'soon', stamp: null, todo: null });
    at('2027-10-09T00:00:00Z');
    expect((await day(ama)).phase).toBe('on');
    // A phone set to Samoa doesn't make her day longer.
    expect(await day(ama, 'Pacific/Pago_Pago')).toMatchObject({ phase: 'on', timeZone: 'Africa/Accra', endsAt: '2027-10-10T00:00:00.000Z' });
    at('2027-10-10T00:00:00Z');
    expect((await day(ama)).phase).toBe('after');
    at('2027-10-18T00:00:00Z');
    expect(await day(ama)).toMatchObject({ year: 2028, date: '2028-10-14', phase: 'far' });
  });

  it('sends at most two notices: the reminder only to who asked, and "It is YuhShi Day" in the morning', async () => {
    const [ama, kofi] = [await member('ama', 'GH'), await member('kofi', 'GH')];
    await day(ama);
    await day(kofi);
    await app.inject({ method: 'POST', url: '/v1/day/remind', headers: ama.h, payload: { on: true } });
    at('2027-10-08T11:59:00Z');
    await sweepYuhshiDay(ctx());
    expect(await notices(ama)).toEqual([]);
    at('2027-10-08T12:00:00Z');
    await sweepYuhshiDay(ctx());
    await sweepYuhshiDay(ctx());
    at('2027-10-09T00:01:00Z');
    await sweepYuhshiDay(ctx());
    expect([await notices(ama), await notices(kofi)]).toEqual([['day-reminder'], []]);
    at('2027-10-09T09:00:00Z');
    await sweepYuhshiDay(ctx());
    await sweepYuhshiDay(ctx());
    expect([await notices(ama), await notices(kofi)]).toEqual([['day-reminder', 'day-started'], ['day-started']]);
  });

  it('gives one stamp, for the first exchange with someone new in another country that began on the day, even if it ends after midnight', async () => {
    const [ama, old, near, lucas, mei] = [await member('ama', 'GH'), await member('old', 'BR'), await member('near', 'GH'), await member('lucas', 'BR'), await member('mei', 'JP')];
    await exchange(ama, old, '2027-09-01T10:00:00Z', '2027-09-02T10:00:00Z');
    await day(ama);
    at('2027-10-09T12:00:00Z');
    await exchange(ama, old, '2027-10-09T08:00:00Z', '2027-10-09T08:20:00Z'); // not new
    await exchange(ama, near, '2027-10-09T08:00:00Z', '2027-10-09T08:20:00Z'); // the same country
    await exchange(ama, mei, '2027-10-07T08:00:00Z', '2027-10-09T08:20:00Z'); // began before the day
    await call(ama, lucas, '2027-10-09T09:00:00Z', '2027-10-09T09:01:00Z'); // too short
    await call(ama, lucas, '2027-10-09T09:10:00Z', '2027-10-09T09:20:00Z', 'report');
    expect(await day(ama)).toMatchObject({ stamp: null, todo: { exchange: false, phrase: false, mission: false } });
    await call(ama, lucas, '2027-10-09T23:58:00Z', '2027-10-10T00:12:00Z');
    at('2027-10-10T00:13:00Z');
    expect((await sweepYuhshiDay(ctx())).stamped).toBe(1);
    expect((await day(ama)).stamp).toMatchObject({ year: 2027, yours: 'GH', theirs: 'BR', with: 'lucas' });
    expect((await sweepYuhshiDay(ctx())).stamped).toBe(0);
    // Someone blocked since is no longer named; the stamp stays.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, lucas.userId, clock.toISOString()]);
    expect((await day(ama)).stamp).toMatchObject({ theirs: 'BR', with: null });
  });

  it('gives a recap the morning after, to that person only, without anyone blocked', async () => {
    const [ama, lucas, mei] = [await member('ama', 'GH'), await member('lucas', 'BR'), await member('mei', 'JP')];
    await day(ama);
    at('2027-10-09T20:00:00Z');
    await call(ama, lucas, '2027-10-09T09:00:00Z', '2027-10-09T09:12:00Z');
    await exchange(mei, ama, '2027-10-09T10:00:00Z', '2027-10-09T11:00:00Z');
    expect((await app.inject({ url: '/v1/day/recap', headers: ama.h })).statusCode).toBe(404);
    at('2027-10-10T07:00:00Z');
    const r = await get(ama, '/v1/day/recap');
    expect(r).toMatchObject({ year: 2027, exchanges: 2, countries: ['BR', 'JP'], phrases: 0, next: '2028-10-14' });
    expect(r.people.map((p: { name: string; minutes: number | null; keepingUp: boolean }) => [p.name, p.minutes, p.keepingUp])).toEqual([['lucas', 12, false], ['mei', null, false]]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [mei.userId, ama.userId, clock.toISOString()]);
    expect((await get(ama, '/v1/day/recap')).people).toHaveLength(1);
  });

  it('names countries on yuhshi.com a week later, only where enough people took part, never a number', async () => {
    const ghana = [];
    for (let i = 0; i < 5; i++) ghana.push(await member(`gh${i}`, 'GH'));
    const lucas = await member('lucas', 'BR');
    for (const g of ghana) await db.query("INSERT INTO day_stamps (user_id, year, with_id, yours, theirs, at) VALUES ($1, 2027, $2, 'GH', 'BR', '2027-10-09T10:00:00Z')", [g.userId, lucas.userId]);
    await db.query("INSERT INTO day_stamps (user_id, year, with_id, yours, theirs, at) VALUES ($1, 2027, $2, 'BR', 'GH', '2027-10-09T10:00:00Z')", [lucas.userId, ghana[0]!.userId]);
    at('2027-10-16T00:00:00Z');
    expect((await app.inject({ url: '/v1/public/day' })).json()).toEqual({ ok: true, recap: null });
    at('2027-10-18T00:00:00Z');
    expect((await app.inject({ url: '/v1/public/day' })).json()).toEqual({ ok: true, recap: { year: 2027, countries: ['GH'] } });
  });

  it('opens a teacher’s chosen lesson of a paid YuhShi Course for the day only, and staff can pause a part but never move the day', async () => {
    const [ama, esi] = [await member('ama', 'GH'), await member('esi', 'GH')];
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const id = newId('video');
      ids.push(id);
      await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, language, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'lessons', 'posted', 'only-me', 'everyone', 'Greetings', 'en', 400, 1280, 720, '{}', $3, $3)", [id, esi.userId, clock.toISOString()]);
    }
    const made = (await app.inject({ method: 'POST', url: '/v1/learn/courses', headers: esi.h, payload: { title: 'Twi, the whole way', subject: 'languages', lessons: ids, priceCents: 2000, tasterId: ids[1] } })).json();
    expect(made.course.tasterId).toBe(ids[1]);
    await db.query("UPDATE learn_courses SET status = 'open', opened_at = $1", [clock.toISOString()]);
    const open = async (id: string) => (await app.inject({ url: `/v1/learn/lessons/${id}/card`, headers: ama.h })).statusCode;
    await day(ama);
    expect([await open(ids[0]!), await open(ids[1]!)]).toEqual([404, 404]);
    at('2027-10-09T12:00:00Z');
    expect([await open(ids[0]!), await open(ids[1]!)]).toEqual([404, 200]);

    await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [esi.userId]);
    expect((await app.inject({ url: '/internal/v1/day', headers: esi.h })).statusCode).toBe(403); // no passkey
    await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [esi.userId]);
    expect((await app.inject({ url: '/internal/v1/day', headers: ama.h })).statusCode).toBe(404);
    const set = (part: string, payload: object) => app.inject({ method: 'POST', url: `/internal/v1/day/${part}`, headers: esi.h, payload });
    expect((await set('start', { pause: true, reason: 'Move it' })).statusCode).toBe(422);
    expect((await set('learn', { pause: true })).statusCode).toBe(422);
    expect((await set('learn', { pause: true, reason: 'A reported lesson' })).json().log[0]).toMatchObject({ part: 'learn', by: 'esi', backAt: null });
    expect([await open(ids[1]!), (await day(ama)).paused]).toEqual([404, ['learn']]);
    expect((await set('learn', { pause: false })).json().log[0].backBy).toBe('esi');
    expect(await open(ids[1]!)).toBe(200);
    at('2027-10-10T00:00:00Z');
    expect(await open(ids[1]!)).toBe(404);
  });

  it('puts one new thing from each country on the shelf, only on the day', async () => {
    const [ama, a, b, c] = [await member('ama', 'GH'), await member('ana', 'BR'), await member('bia', 'BR'), await member('mei', 'JP')];
    let n = 0;
    for (const [who, when] of [[a, '2027-09-01'], [b, '2027-09-02'], [c, '2027-08-01'], [ama, '2027-09-03']] as const)
      await db.query("INSERT INTO market_listings (id, owner_id, code, category, title, state, live, listed_at, created_at, updated_at) VALUES ($1, $2, $3, 'music', 'A song', 'listed', '{}', $4, $4, $4)", [`item${++n}`, who.userId, `code${n}`, when]);
    await day(ama);
    expect((await get(ama, '/v1/day/shelf')).items).toEqual([]);
    at('2027-10-09T12:00:00Z');
    expect((await get(ama, '/v1/day/shelf')).items).toEqual(['item2', 'item3']);
  });
});
