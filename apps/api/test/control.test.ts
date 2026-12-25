/** The staff page with growth, costs and safety (registers/control.v1.json), and the safety net on cloud translation. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { budgetFor, budgetState, control as R, stepFor } from '@yuhshi/registers/control';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, testTranslator } from '@yuhshi/providers';
import { sweepControl } from '../src/control';
import { flushMeter } from '../src/meter';
import { sweepOrders } from '../src/modules/billing';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com' }) as unknown as AppContext;
beforeEach(async () => {
  clock = new Date('2026-12-10T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), translate: testTranslator() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test' });
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { userId: string; h: { authorization: string } };
async function member(name: string, country: string | null = 'GH', plan = 'free'): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query('UPDATE users SET country = $2, email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, pass_plan = $4, display_name = $5, created_at = $3 WHERE id = $1', [r.userId, country, clock.toISOString(), plan, name]);
  return { userId: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staff(roles = ['control']): Promise<Who> {
  const w = await member('kofi', null);
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, $3)', [w.userId, roles, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [w.userId]);
  return w;
}
const call = (w: Who, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers: w.h, ...(payload ? { payload } : {}) });
const look = async (w: Who, month = '') => (await call(w, 'GET', `/internal/v1/control${month ? `?month=${month}` : ''}`)).json();
const used = (country: string, thing: string, amount: number, who = 'free', day = '2026-12-05') => db.query('INSERT INTO control_days (day, country, who, thing, amount) VALUES ($1, $2, $3, $4, $5)', [day, country, who, thing, amount]);
/** What someone already had translated today, all but `left` characters of the most at that step. */
const had = (w: Who, step: 0 | 1, left: number) => db.query('INSERT INTO control_use (user_id, day, characters) VALUES ($1, $2, $3) ON CONFLICT (user_id, day) DO UPDATE SET characters = $3', [w.userId, clock.toISOString().slice(0, 10), R.net.steps[step]!.charactersADay - left]);
const word = (w: Who, words: string) => call(w, 'POST', '/v1/translate/word', { words, from: 'fr', to: 'en' });

describe('who may see it', () => {
  it('only staff with this role, with a passkey', async () => {
    expect((await call(await member('ama'), 'GET', '/internal/v1/control')).statusCode).toBe(404);
    const s = await staff(['content']);
    expect((await call(s, 'GET', '/internal/v1/control')).statusCode).toBe(404);
    await db.query("UPDATE staff SET roles = '{control}'");
    expect((await call(s, 'GET', '/internal/v1/control')).statusCode).toBe(200);
    expect((await call(s, 'GET', '/internal/v1/whoami')).json().roles).toEqual(['control']);
    await db.query("UPDATE sessions SET method = 'email-link'");
    expect((await call(s, 'GET', '/internal/v1/control')).statusCode).toBe(403);
  });
  it('never says who: no id, name or username in the answer', async () => {
    const s = await staff();
    for (let i = 0; i < 6; i++) await call(await member(`person${i}`), 'GET', '/v1/closed');
    const said = JSON.stringify(await look(s));
    expect(said).not.toMatch(/usr_|person\d|@/);
  });
});

describe('what is counted', () => {
  it('a day and a month once for each person, whatever they open', async () => {
    const [a, b, s] = [await member('ama'), await member('esi', 'GH', 'plus'), await staff()];
    for (let i = 0; i < 3; i++) for (const w of [a, b]) await call(w, 'GET', '/v1/closed');
    clock = new Date('2026-12-11T10:00:00.000Z');
    await call(a, 'GET', '/v1/closed');
    const g = (await look(s)).growth;
    expect(g.people).toBe(2);
    expect(g.days.slice(-2)).toMatchObject([{ day: '2026-12-10', here: 2 }, { day: '2026-12-11', here: 1 }]);
    // Nothing but the last day is kept about a person.
    expect((await db.query<{ d: string }>('SELECT active_on::text AS d FROM users WHERE id = $1', [a.userId]))[0]!.d).toBe('2026-12-11');
  });
  it('someone who has no country yet is counted once they chose it', async () => {
    const [w, s] = [await member('ama', null), await staff()];
    await call(w, 'GET', '/v1/closed');
    expect((await look(s)).growth.people).toBe(0);
    await db.query("UPDATE users SET country = 'GH' WHERE id = $1", [w.userId]);
    await call(w, 'GET', '/v1/closed');
    expect((await look(s)).growth.people).toBe(1);
  });
  it('translated characters go to the country of whoever asked, and nobody else’s', async () => {
    const [a, b] = [await member('ama'), await member('esi', 'NG', 'pro')];
    await word(a, 'bonjour');
    await word(b, 'merci');
    await flushMeter(ctx());
    expect(await db.query("SELECT country, who, amount::int AS n FROM control_days WHERE thing = 'translate' ORDER BY country")).toEqual([{ country: 'GH', who: 'free', n: 7 }, { country: 'NG', who: 'paid', n: 5 }]);
  });
  it('adds to what another server wrote down', async () => {
    const a = await member('ama');
    await used('GH', 'translate', 100, 'free', '2026-12-10');
    await word(a, 'bonjour');
    await flushMeter(ctx());
    await flushMeter(ctx());
    expect((await db.query<{ n: number }>("SELECT amount::int AS n FROM control_days WHERE thing = 'translate'"))[0]!.n).toBe(107);
  });
  it('kept files are looked at once a day, and a month of days is one month', async () => {
    const [a, s] = [await member('ama'), await staff()];
    await db.query(`INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, created_at) VALUES ('v1', $1, 'sagas', 'posted', 'everyone', 'everyone', 'x', 600, 1280, 720, $2, $3)`, [a.userId, JSON.stringify({ main: { key: 'v1', bytes: 30e9 }, small: { key: 'v1s', bytes: 1e9 } }), clock.toISOString()]);
    await used('GH', 'month', 9);
    await sweepControl(ctx());
    await sweepControl(ctx());
    const gh = (await look(s)).costs.countries[0];
    expect(gh.costs.kept).toBeCloseTo((31 / 31) * R.things.find((t) => t.id === 'kept')!.usd, 6);
  });
});

describe('what each country costs', () => {
  it('works out the cost of Free members only, and shows small countries together', async () => {
    const s = await staff();
    await used('GH', 'month', 1000);
    await used('GH', 'month', 10, 'paid');
    await used('GH', 'translate', 2_000_000);
    await used('GH', 'translate', 9_000_000, 'paid');
    await used('GH', 'video', 100e9);
    await used('', 'translate', 1_000_000, 'shared');
    await used('TO', 'month', 3);
    await used('TO', 'video', 10e9);
    const c = (await look(s)).costs;
    expect(c.countries).toHaveLength(1);
    expect(c.countries[0]).toMatchObject({ country: 'GH', people: 1010, free: 1000, budget: 60, state: 'near', step: 0 });
    expect(c.countries[0].usd).toBeCloseTo(48, 6);
    expect(c.countries[0].each).toBeCloseTo(0.048, 6);
    expect(c.few).toMatchObject({ countries: 1, people: 3 });
    expect(c.paidUsd).toBeCloseTo(180, 6);
    expect(c.sharedUsd).toBeCloseTo(20, 6);
  });
  it('a price from the bill counts from its month on, and says who wrote it and why', async () => {
    const s = await staff();
    await used('GH', 'month', 100);
    await used('GH', 'texts', 100);
    await used('GH', 'month', 100, 'free', '2026-11-05');
    await used('GH', 'texts', 100, 'free', '2026-11-05');
    expect((await call(s, 'POST', '/internal/v1/control/prices', { thing: 'texts', usd: 0.02, note: '' })).json().field).toBe('note');
    expect((await call(s, 'POST', '/internal/v1/control/prices', { thing: 'texts', usd: -1, note: 'The bill of November' })).json().field).toBe('usd');
    const r = (await call(s, 'POST', '/internal/v1/control/prices', { thing: 'texts', usd: 0.02, note: 'The bill of November' })).json();
    expect(r.costs.countries[0].costs.texts).toBeCloseTo(2, 6);
    expect(r.steps[0]).toMatchObject({ what: 'price', about: 'texts', usd: 0.02, by: 'kofi', note: 'The bill of November' });
    expect((await look(s, '2026-11')).costs.countries[0].costs.texts).toBeCloseTo(5, 6);
  });
  it('knows a month from what isn’t one', async () => {
    const s = await staff();
    for (const m of ['2026-13', '2027-01', '2020-01', 'now']) expect((await call(s, 'GET', `/internal/v1/control?month=${m}`)).statusCode).toBe(422);
  });
});

describe('the safety net', () => {
  it('a budget is never less than the smallest one, and has two steps', () => {
    expect(budgetFor(10, 0.06)).toBe(R.budget.atLeastUsd);
    expect(budgetFor(1000, 0.06)).toBe(60);
    expect([60, 60.01, 90.01].map((c) => stepFor(c, 60))).toEqual([0, 1, 2]);
    expect([47, 48, 61].map((c) => budgetState(c, 60))).toEqual(['fine', 'near', 'over']);
  });
  it('over budget, Free members there get fewer new cloud translations a day; nobody else, and nothing else', async () => {
    const [free, paid, far, s] = [await member('ama'), await member('esi', 'GH', 'plus'), await member('ngozi', 'NG'), await staff()];
    await used('GH', 'month', 100);
    await used('GH', 'translate', 1_100_000);
    expect(await sweepControl(ctx())).toEqual({ over: 1 });
    expect((await look(s)).costs.countries[0]).toMatchObject({ state: 'over', step: 1 });
    for (const w of [free, paid, far]) await had(w, 0, 12);
    expect((await word(free, 'bonjour')).statusCode).toBe(200);
    expect((await word(free, 'bonjour')).statusCode).toBe(503);
    expect((await word(free, 'merci')).statusCode).toBe(200);
    expect((await word(free, 'x')).statusCode).toBe(503);
    for (const w of [paid, far]) for (let i = 0; i < 3; i++) expect((await word(w, 'bonjour')).statusCode).toBe(200);
    expect((await call(free, 'GET', '/v1/closed')).statusCode).toBe(200);
    // Tomorrow it starts again, and yesterday's count is gone.
    clock = new Date('2026-12-11T00:30:00.000Z');
    expect((await word(free, 'bonjour')).statusCode).toBe(200);
    await sweepControl(ctx());
    expect(await db.query('SELECT day::text AS d FROM control_use')).toEqual([{ d: '2026-12-11' }]);
  });
  it('a higher budget for that country lifts it at once, and a new month starts without it', async () => {
    const [free, s] = [await member('ama'), await staff()];
    await used('GH', 'month', 100);
    await used('GH', 'translate', 4_000_000);
    await sweepControl(ctx());
    await had(free, 1, 0);
    expect((await word(free, 'bonjour')).statusCode).toBe(503);
    const r = (await call(s, 'POST', '/internal/v1/control/budgets', { place: 'GH', usd: 1, note: 'YuhShi Day in Accra' })).json();
    expect(r.costs.countries[0]).toMatchObject({ budgetEach: 1, own: true, state: 'near', step: 0 });
    expect((await word(free, 'bonjour')).statusCode).toBe(200);
    await call(s, 'POST', '/internal/v1/control/budgets', { place: 'GH', usd: 0.06, note: 'Back to what it was' });
    expect((await word(free, 'bonjour')).statusCode).toBe(503);
    clock = new Date('2027-01-01T00:00:30.000Z');
    await db.query('UPDATE sessions SET expires_at = $1', ['2027-02-01T00:00:00.000Z']);
    expect((await word(free, 'bonjour')).statusCode).toBe(200);
    expect(await sweepControl(ctx())).toEqual({ over: 0 });
  });
});

describe('money, bills and safety', () => {
  it('income is what is YuhShi’s, and bills are written in and taken out', async () => {
    const [a, s] = [await member('ama', 'US'), await staff()];
    const p = (await call(a, 'GET', '/v1/pay/price?kind=plan&id=plus:monthly')).json();
    const o = (await call(a, 'POST', '/v1/pay/orders', { kind: 'plan', id: 'plus:monthly', key: 'control-key-1', seenMinor: p.amountMinor })).json();
    pay.succeed((await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r);
    await sweepOrders(ctx());
    const before = (await look(s)).money;
    expect(before).toMatchObject({ minor: 999, byKind: [{ kind: 'plan', minor: 999 }], bills: [], billsMinor: 0 });
    const r = (await call(s, 'POST', '/internal/v1/control/bills', { month: '2026-12', name: 'Google Cloud', usd: 41.5 })).json();
    expect(r.money).toMatchObject({ billsMinor: 4150, bills: [{ name: 'Google Cloud', usdMinor: 4150 }] });
    const out = (await call(s, 'DELETE', `/internal/v1/control/bills/${r.money.bills[0].id}`)).json();
    expect(out.money.bills).toEqual([]);
    expect(out.steps.map((x: { what: string }) => x.what)).toContain('bill-out');
    expect((await call(s, 'DELETE', `/internal/v1/control/bills/${r.money.bills[0].id}`)).statusCode).toBe(404);
  });
  it('says how long the oldest urgent report has waited', async () => {
    const [a, s] = [await member('ama'), await staff()];
    await db.query("INSERT INTO reports (id, reporter_id, subject_kind, reason, queue, created_at) VALUES ('r1', $1, 'video', 'scam', 'urgent', '2026-12-10T04:30:00Z'), ('r2', $1, 'video', 'scam', 'standard', '2026-12-10T04:30:00Z')", [a.userId]);
    expect((await look(s)).safety).toMatchObject({ urgent: 1, waiting: 1, urgentHours: 5, reports: 2 });
  });
});
