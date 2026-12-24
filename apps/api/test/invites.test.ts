/** Inviting friends (registers/invites.v1.json): a note and a link, told only by who joined, thanked with covers. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { invites } from '@yuhshi/registers/invites';
import { points } from '@yuhshi/registers/points';
import { sweepInvites } from '../src/modules/invites';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock }) as unknown as AppContext;
/** The switch in the points register, whichever way it stands: both are tried here. */
const rule = points.schedule.find((r) => r.id === 'referral-verified') as { active: boolean };
const given = rule.active;
const points200 = (on: boolean) => {
  rule.active = on;
};
beforeEach(async () => {
  clock = new Date('2027-01-10T10:00:00.000Z');
  points200(false);
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  vi.restoreAllMocks();
  points200(given);
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(name: string, checked = true, joinedDaysAgo = 100): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET country = 'GH', display_name = $2, age_checked_at = $3, created_at = $4 WHERE id = $1", [r.userId, name, checked ? clock.toISOString() : null, new Date(clock.getTime() - joinedDaysAgo * 86_400_000).toISOString()]);
  await db.query("UPDATE sessions SET expires_at = '2035-01-01'");
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = async (method: 'GET' | 'POST' | 'DELETE', u: Who | null, url: string, payload?: object) => {
  const r = await app.inject({ method, url, headers: u?.h ?? {}, ...(payload ? { payload } : {}) });
  return { status: r.statusCode, ...r.json() };
};
const make = async (u: Who, body: object = {}) => (await call('POST', u, '/v1/invites', body)).invites[0];
const notices = async (u: Who) => (await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind = 'invite-joined'", [u.userId])).length;

describe('inviting friends', () => {
  it('makes a passport with a note; its page shows only the name, country, note and cover', async () => {
    const ama = await member('ama');
    const v = await make(ama, { note: '  Come and   meet the world with me. ' });
    expect(v).toMatchObject({ note: 'Come and meet the world with me.', cover: 'plain', link: `https://yuhshi.com/invite/${v.code}` });
    expect(await call('GET', null, `/v1/public/invites/${v.code}`)).toEqual({ status: 200, ok: true, invite: { name: 'ama', country: 'GH', note: 'Come and meet the world with me.', cover: 'plain' } });
    expect((await call('POST', ama, '/v1/invites', { note: 'Call me on +233 24 123 4567' })).status).toBe(422);
    expect((await call('POST', ama, '/v1/invites', { note: 'x'.repeat(201) })).status).toBe(422);
    expect((await call('POST', ama, '/v1/invites', { cover: 'dawn' })).status).toBe(422);
    expect((await call('POST', await member('young', false), '/v1/invites', {})).ok).toBe(false);
    for (let i = 0; i < 9; i++) await make(ama);
    expect((await call('POST', ama, '/v1/invites', {})).status).toBe(409);
    expect((await call('DELETE', ama, `/v1/invites/${v.id}`)).invites).toHaveLength(9);
    expect((await call('GET', null, `/v1/public/invites/${v.code}`)).status).toBe(404);
  });

  it('closes after 90 days, and only its maker can take it back', async () => {
    const [ama, eve] = [await member('ama'), await member('eve')];
    const v = await make(ama);
    await call('DELETE', eve, `/v1/invites/${v.id}`);
    expect((await call('GET', null, `/v1/public/invites/${v.code}`)).status).toBe(200);
    clock = new Date(clock.getTime() + 90 * 86_400_000);
    expect((await call('GET', null, `/v1/public/invites/${v.code}`)).status).toBe(404);
  });

  it('tells the maker only when the person who joined says so, once, and never for old members, themselves or across a block', async () => {
    const [ama, old, kofi, eve] = [await member('ama'), await member('old', true, 15), await member('kofi', false, 0), await member('eve', false, 0)];
    const v = await make(ama);
    expect((await call('GET', kofi, `/v1/invites/from/${v.code}`)).invite.name).toBe('ama');
    expect([(await call('GET', ama, '/v1/invites')).joined, await notices(ama)]).toEqual([[], 0]);
    for (const u of [ama, old]) expect((await call('POST', u, `/v1/invites/from/${v.code}`)).status).toBe(404);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [ama.userId, eve.userId]);
    expect((await call('POST', eve, `/v1/invites/from/${v.code}`)).status).toBe(404);
    expect((await call('POST', kofi, `/v1/invites/from/${v.code}`)).person.displayName).toBe('ama');
    expect((await call('POST', kofi, `/v1/invites/from/${v.code}`)).status).toBe(404);
    expect([(await call('GET', ama, '/v1/invites')).joined.map((p: { displayName: string }) => p.displayName), await notices(ama)]).toEqual([['kofi'], 1]);
  });

  it('thanks with covers once the first person finishes the age check, and gives no points while they are switched off', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi', false, 0)];
    const v = await make(ama);
    await call('POST', kofi, `/v1/invites/from/${v.code}`);
    await sweepInvites(ctx());
    expect((await call('GET', ama, '/v1/invites')).covers).toEqual(['plain']);
    await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [kofi.userId, clock.toISOString()]);
    expect(await sweepInvites(ctx())).toEqual({ checked: 1 });
    expect((await call('GET', ama, '/v1/invites')).covers).toEqual(['plain', 'dawn', 'sky', 'waves', 'weave']);
    expect((await call('POST', ama, '/v1/invites', { cover: 'waves' })).invites.map((i: { cover: string }) => i.cover).sort()).toEqual(['plain', 'waves']);
    const mine = () => db.query<{ rule: string; amount: number }>("SELECT rule, amount FROM points_ledger WHERE user_id = $1 AND rule LIKE 'referral-%'", [ama.userId]);
    expect(await mine()).toEqual([]);
    // Switched on in the register: the approved points, once for each person.
    points200(true);
    await sweepInvites(ctx());
    await sweepInvites(ctx());
    expect((await mine()).map((l) => [l.rule, Number(l.amount)])).toEqual([['referral-verified', 200]]);
  });

  it('gives points for at most 10 friends a month, and nothing for what a friend buys', async () => {
    points200(true);
    const ama = await member('ama');
    const v = await make(ama);
    for (let i = 0; i < 11; i++) await call('POST', await member(`friend${i}`, true, 0), `/v1/invites/from/${v.code}`);
    await sweepInvites(ctx());
    await sweepInvites(ctx());
    const got = await db.query<{ rule: string }>("SELECT rule FROM points_ledger WHERE user_id = $1 AND rule LIKE 'referral-%'", [ama.userId]);
    expect(got.map((l) => l.rule)).toEqual(Array(10).fill('referral-verified'));
    expect(invites.points.rule).toBe('referral-verified');
  });
});
