/** One system for every broken rule (registers/violations.v1.json; owner, 2026-12-29: "same facebook style"). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId, type AccountStatus } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { violations as V } from '@yuhshi/registers/violations';
import { buildServer, type AppContext } from '../src/server';
import { activeLimit, adLimit, sweepViolations, violate, type Violation } from '../src/violations';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const DAY = 86_400_000;
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() }, siteOrigin: 'https://yuhshi.com', now: () => clock });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
const later = (days: number) => void (clock = new Date(clock.getTime() + days * DAY));
type Who = { id: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  const email = `${name}@example.com`;
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, age_checked_at = $3, real_name = $4, display_name = $4 WHERE id = $1', [r.userId, 'GH', clock.toISOString(), name]);
  // These tests jump months ahead; being signed in isn't what they are about.
  await db.query("UPDATE sessions SET expires_at = '2031-01-01' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const status = async (w: Who) => (await app.inject({ url: '/v1/me/decisions', headers: w.h })).json() as AccountStatus;
const post = (w: Who, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: w.h, payload });
const broke = (who: Who, by: Who, more: Partial<Violation> = {}) => db.transaction((tx) => violate(tx as unknown as Db, { userId: who.id, rule: 'no-harassment', what: 'comment', subjectId: null, by: by.id, ...more }, clock));
const told = async (w: Who) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.id])).map((x) => x.kind);
async function kinPost(w: Who, words: string): Promise<string> {
  const group = ((await app.inject({ url: '/v1/kin', headers: w.h })).json().groups ?? [])[0]?.id as string;
  await post(w, `/v1/kin/${group}/join`);
  const r = (await post(w, `/v1/kin/${group}/posts`, { body: words })).json();
  expect(r, words).toMatchObject({ ok: true });
  return r.id;
}
const feed = async (w: Who) => {
  const group = ((await app.inject({ url: '/v1/kin', headers: w.h })).json().groups ?? [])[0]?.id as string;
  return (await app.inject({ url: `/v1/kin/${group}/posts`, headers: w.h })).json().posts as Array<Record<string, any>>;
};

describe('the count and what follows', () => {
  it('goes from a warning to a day off, longer each time, to everything, to a second person', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    expect((await status(ama))).toMatchObject({ standing: 'good', off: [], decisions: [], limit: null });
    const got: Array<[string, number | null, number]> = [];
    for (let i = 1; i <= 11; i++) {
      const d = await broke(ama, staff);
      got.push([d.outcome, d.until ? Math.round((Date.parse(d.until) - clock.getTime()) / DAY) : null, d.limits?.length ?? 0]);
      later(1);
    }
    expect(got).toEqual([['warning', 7, 0], ['limit', 1, 1], ['limit', 3, 1], ['limit', 7, 1], ['limit', 7, 1], ['limit', 7, 1], ['limit', 1, 7], ['limit', 3, 7], ['limit', 7, 7], ['limit', 30, 7], ['suspension', 30, 0]]);
    expect(await told(ama)).toEqual(Array(11).fill('violation'));
    expect((await status(ama)).standing).toBe('paused');
  });

  it('says what it was, the rule, what is off and what comes next', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await broke(ama, staff);
    const one = await status(ama);
    expect(one.standing).toBe('warned');
    expect(one.decisions[0]).toMatchObject({ outcome: 'warning', rule: 'no-harassment', what: 'comment', number: 1, counting: true, seen: false, lesson: true, next: { outcome: 'limit', days: 1, limits: ['comments'], closing: false } });
    await broke(ama, staff);
    const two = await status(ama);
    expect(two).toMatchObject({ standing: 'limited', off: [{ feature: 'comments' }], counts: { community: 2 } });
    // Only commenting is off: a message and a post still go.
    expect(await activeLimit(db, ama.id, clock)).toBeNull();
    expect(await activeLimit(db, ama.id, clock, 'messages')).toBeNull();
    expect(await activeLimit(db, ama.id, clock, 'comments')).toMatchObject({ outcome: 'limit' });
    // Nobody but her ever learns it: her decisions name neither the reviewer nor a reporter.
    expect(JSON.stringify(two)).not.toContain(staff.id);
  });

  it('switches a serious rule’s own things off from the first time, and closes nothing alone', async () => {
    const [ama, kofi, staff] = [await member('ama'), await member('kofi'), await member('staff')];
    expect(await broke(ama, staff, { rule: 'no-scams', what: 'message' })).toMatchObject({ outcome: 'limit', limits: ['ads', 'gifts', 'selling'], number: 1 });
    await broke(ama, staff, { rule: 'no-threats', what: 'comment' });
    expect((await status(ama)).off.map((x) => x.feature)).toEqual(['ads', 'comments', 'gifts', 'live', 'messages', 'selling']);
    expect(await broke(kofi, staff, { rule: 'never-allowed' })).toMatchObject({ outcome: 'suspension', closing: true });
    expect((await status(kofi)).decisions[0]).toMatchObject({ closing: true });
  });

  it('helps, never punishes, someone who is struggling', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    expect(await broke(ama, staff, { rule: 'self-harm' })).toMatchObject({ outcome: 'reminder', number: null, limits: null });
    expect((await status(ama)).standing).toBe('good');
  });

  it('counts copyright, selling and a business’s ads each on their own', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await db.query("INSERT INTO orgs (id, name, kind, owner_id, created_at) VALUES ('org_1', 'Ama Foods', 'shop', $1, $2)", [ama.id, clock.toISOString()]);
    await broke(ama, staff, { rule: 'intellectual-property', what: 'post' });
    await broke(ama, staff, { rule: 'fair-work', what: 'market-item' });
    const ad = () => broke(ama, staff, { rule: 'fair-work', what: 'ad', orgId: 'org_1', already: true });
    expect(await ad()).toMatchObject({ outcome: 'warning', number: 1 });
    expect(await ad()).toMatchObject({ outcome: 'limit', number: 2, limits: ['ads'] });
    expect((await status(ama)).counts).toEqual({ copyright: 1, selling: 1 });
    expect(await adLimit(db, 'org_1', clock)).toMatchObject({ limits: ['ads'] });
    // It is the business that can't advertise, not Ama in everything else.
    expect(await activeLimit(db, ama.id, clock, 'ads')).toBeNull();
    expect((await status(ama)).off).toMatchObject([{ feature: 'ads', org: 'Ama Foods' }]);
    expect((await post(ama, '/v1/ads', { org: 'org_1', format: 'glint' })).json()).toMatchObject({ code: 'forbidden', field: 'limited:ads' });
    for (const outcome of ['limit', 'limit', 'limit']) expect((await ad()).outcome).toBe(outcome);
    // The fifth: no more ads until an appeal.
    expect((await adLimit(db, 'org_1', new Date(clock.getTime() + 400 * DAY)))).toMatchObject({ until: null });
  });

  it('counts what was shared before the person was told once, and old things not at all', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    const ids = [await kinPost(ama, 'First post of the day'), await kinPost(ama, 'Second post of the day'), await kinPost(ama, 'A very old one')];
    later(1);
    expect((await broke(ama, staff, { what: 'kin-post', subjectId: ids[0]! })).number).toBe(1);
    expect(await broke(ama, staff, { what: 'kin-post', subjectId: ids[1]! })).toMatchObject({ number: null, outcome: 'content-removed' });
    later(100);
    expect(await broke(ama, staff, { what: 'kin-post', subjectId: ids[2]!, rule: 'no-spam' })).toMatchObject({ number: null });
    expect((await status(ama)).counts).toEqual({ community: 1 });
  });

  it('forgets after 12 months', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await broke(ama, staff);
    later(366);
    expect(await status(ama)).toMatchObject({ standing: 'good', counts: {}, decisions: [{ counting: false }] });
    expect((await broke(ama, staff)).number).toBe(1);
  });
});

describe('what the person can do', () => {
  it('clears a first warning with the lesson, once in 12 months', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    const { id } = await broke(ama, staff);
    expect((await post(ama, `/v1/me/decisions/${id}/learned`, { answer: 'ok' })).statusCode).toBe(422);
    expect((await post(staff, `/v1/me/decisions/${id}/learned`, { answer: 'breaks' })).statusCode).toBe(409);
    expect((await post(ama, `/v1/me/decisions/${id}/learned`, { answer: 'breaks' })).json()).toMatchObject({ standing: 'good', decisions: [{ learned: true, counting: false }] });
    later(2);
    const again = await broke(ama, staff);
    expect(again.number).toBe(1);
    expect((await status(ama)).decisions[0]).toMatchObject({ id: again.id, lesson: false });
    expect((await post(ama, `/v1/me/decisions/${again.id}/learned`, { answer: 'breaks' })).statusCode).toBe(409);
  });

  it('is told once, and hears when everything is on again', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await broke(ama, staff);
    const { id } = await broke(ama, staff);
    await post(staff, `/v1/me/decisions/${id}/seen`);
    expect((await status(ama)).decisions[0]!.seen).toBe(false);
    await post(ama, `/v1/me/decisions/${id}/seen`);
    expect((await status(ama)).decisions[0]!.seen).toBe(true);
    const ctx = { db, now: () => clock } as unknown as AppContext;
    expect((await sweepViolations(ctx)).told).toBe(0);
    later(1.01);
    expect((await sweepViolations(ctx)).told).toBe(1);
    expect((await sweepViolations(ctx)).told).toBe(0);
    expect(await told(ama)).toEqual(['violation', 'violation', 'limit-over']);
    expect((await status(ama)).off).toEqual([]);
  });

  it('is refused where something is off, with the date, and never for reading, reporting or help', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await kinPost(ama, 'Good morning from Kumasi');
    await broke(ama, staff, { what: 'kin-post' });
    await broke(ama, staff, { what: 'kin-post' });
    const group = (await app.inject({ url: '/v1/kin', headers: ama.h })).json().groups[0].id;
    expect((await post(ama, `/v1/kin/${group}/posts`, { body: 'Hello again' })).json()).toMatchObject({ code: 'forbidden', field: 'limited:groups', message: expect.stringContaining('2026-12-02') });
    expect((await app.inject({ url: `/v1/kin/${group}/posts`, headers: ama.h })).statusCode).toBe(200);
    const op = async (type: string, subject: string, payload: object) => (await post(ama, '/v1/ops', { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] })).json().results[0];
    expect(await op('report.filed', newId('report'), { subjectKind: 'person', userId: staff.id, reason: 'spam' })).toMatchObject({ state: 'delivered' });
  });

  it('every route that can be off exists, and nothing that must stay open is on the list', () => {
    const routes = app.printRoutes({ commonPrefix: false });
    expect(routes.length).toBeGreaterThan(0);
    for (const [f, x] of Object.entries(V.features)) for (const s of x.stops) {
      const [method, url] = s.split(' ') as ['POST', string];
      expect(app.hasRoute({ method, url }), `${f}: ${s}`).toBe(true);
      expect(s).not.toMatch(/report|block|leave|support|appeal|delete|refund/);
    }
  });
});

describe('words anyone can read', () => {
  it('stand covered, or held until a person has looked; the writer sees which', async () => {
    const [ama, kofi] = [await member('ama'), await member('kofi')];
    const insult = await kinPost(ama, 'You are an idiot, Kofi');
    const threat = await kinPost(ama, 'I will find you and hurt you');
    const fine = await kinPost(ama, 'Lovely drums tonight');
    const seen = await feed(kofi);
    expect(seen.find((p) => p.id === insult)).toMatchObject({ body: 'You are an idiot, Kofi', kindWords: { rule: 'B1', state: 'may' } });
    expect(seen.find((p) => p.id === threat)).toMatchObject({ body: '', kindWords: { rule: 'T1', state: 'held' } });
    expect(seen.find((p) => p.id === fine)!.kindWords).toBeUndefined();
    expect((await feed(ama)).find((p) => p.id === threat)).toMatchObject({ body: 'I will find you and hurt you', kindWords: { state: 'held' } });
  });

  it('can’t be posted while a warning runs', async () => {
    const [ama, staff] = [await member('ama'), await member('staff')];
    await kinPost(ama, 'Hello');
    await broke(ama, staff);
    const group = (await app.inject({ url: '/v1/kin', headers: ama.h })).json().groups[0].id;
    expect((await post(ama, `/v1/kin/${group}/posts`, { body: 'You idiot' })).json()).toMatchObject({ ok: false, message: expect.stringContaining('2026-12-08') });
    later(8);
    expect((await post(ama, `/v1/kin/${group}/posts`, { body: 'You idiot' })).json()).toMatchObject({ ok: true });
  });
});
