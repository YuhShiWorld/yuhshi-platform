/** YuhDev and YuhAPI: keys, what a call counts and costs, and that nothing but yuhshi.com's own public things is answered (registers/yuhdev.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { accountName } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, testTranslator } from '@yuhshi/providers';
import { languages } from '@yuhshi/registers';
import { charsStepMilli, devItem, devItemId, filterValues, freeCalls, freeChars, OPEN_THINGS, openApi } from '@yuhshi/registers/yuhdev';
import { sweepAds } from '../src/ads';
import { keepClaim } from '../src/bank-claims';
import { sweepDev } from '../src/yuhdev';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let pay: TestPaymentsProvider;
let clock: Date;
let away = false;
const real = testTranslator();
const engine = { detect: real.detect, translate: async (...a: Parameters<typeof real.translate>) => { if (away) throw new Error('away'); return real.translate(...a); } };
const ctx = () => ({ db, now: () => clock, providers: { payments: pay, email: mail }, environment: 'test', siteOrigin: 'https://yuhshi.com' }) as unknown as AppContext;
beforeEach(async () => {
  away = false;
  clock = new Date('2026-12-05T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  pay = new TestPaymentsProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: pay, textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner(), translate: engine }, siteOrigin: 'https://yuhshi.com', now: () => clock } as unknown as Parameters<typeof buildServer>[0]);
});
afterEach(async () => {
  await app.close();
  await db.close();
});
type Who = { id: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $3, country = 'US', email_confirmed_at = $2, phone_confirmed_at = $2, age_checked_at = $2 WHERE id = $1", [r.userId, clock.toISOString(), name]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', now())", [name, r.userId]);
  await db.query("UPDATE sessions SET expires_at = '2030-01-01' WHERE user_id = $1", [r.userId]);
  return { id: r.userId, h: { authorization: `Bearer ${r.sessionToken}` } };
}
async function staffer(): Promise<Who> {
  const s = await member('esi');
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [s.id]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.id]);
  return s;
}
const call = (w: Who | null, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, ...(w ? { headers: w.h } : {}), ...(payload ? { payload } : {}) });
const get = async (w: Who | null, url: string) => (await call(w, 'GET', url)).json();
let n = 0;
async function buy(w: Who, kind: string, id: string): Promise<{ id: string; ref: string }> {
  const p = await get(w, `/v1/pay/price?kind=${kind}&id=${encodeURIComponent(id)}`);
  const o = (await call(w, 'POST', '/v1/pay/orders', { kind, id, key: `partner-key-${++n}`, seenMinor: p.amountMinor })).json();
  const ref = (await db.query<{ r: string }>('SELECT partner_ref AS r FROM pay_orders WHERE id = $1', [o.orderId]))[0]!.r;
  pay.succeed(ref);
  expect((await get(w, `/v1/pay/orders/${o.orderId}`)).status).toBe('paid');
  return { id: o.orderId, ref };
}
const business = async (w: Who, name: string) => ((await call(w, 'POST', '/v1/orgs', { name, kind: 'media', country: 'US', about: 'Films about food.' })).json() as { id: string }).id;

type Acc = { id: string; keys: Array<{ id: string; last4: string; test: boolean; usedOn: string | null }>; used: { calls: number; chars: number }; left: { calls: number; chars: number }; money: { leftCents: number; backCents: number } | null; tier: string; off: unknown; role: string };
const open = async (w: Who, more: object = {}): Promise<Acc> => {
  const r = await call(w, 'POST', '/v1/developers', { what: 'A map of cultural events for my town.', rules: true, ...more });
  expect(r.statusCode).toBe(200);
  return r.json().accounts.at(-1);
};
const newKey = async (w: Who, id: string, test = false): Promise<string> => (await call(w, 'POST', `/v1/developers/${id}/keys`, { name: 'My server', test })).json().key;
const api = (key: string | null, url: string, payload?: object) => app.inject({ method: payload ? 'POST' : 'GET', url: `/v1/open${url}`, ...(key ? { headers: { authorization: `Bearer ${key}` } } : {}), ...(payload ? { payload } : {}) });
const account = async (w: Who): Promise<Acc> => (await get(w, '/v1/developers')).accounts[0];
const used = (id: string, calls: number, chars = 0) => db.query("UPDATE dev_accounts SET month = $2, calls = $3, chars = $4 WHERE id = $1", [id, clock.toISOString().slice(0, 7), calls, chars]);
const nextMinute = () => void (clock = new Date(clock.getTime() + 60_000));

describe('YuhDev accounts and keys', () => {
  it('needs an adult, a few words and the rules, and opens one for each person', async () => {
    const w = await member('ama');
    await db.query('UPDATE users SET age_checked_at = NULL WHERE id = $1', [w.id]);
    expect((await call(w, 'POST', '/v1/developers', { what: 'A map of events.', rules: true })).json().code).toBe('ageCheckNeeded');
    await db.query('UPDATE users SET age_checked_at = now() WHERE id = $1', [w.id]);
    expect((await call(w, 'POST', '/v1/developers', { what: 'Map', rules: true })).json().field).toBe('what');
    expect((await call(w, 'POST', '/v1/developers', { what: 'A map of events.' })).json().field).toBe('rules');
    await open(w);
    expect((await call(w, 'POST', '/v1/developers', { what: 'Another map of events.', rules: true })).statusCode).toBe(409);
  });
  it('shows a key once, keeps only its fingerprint, and ends it at once', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    expect(key).toMatch(/^yk_live_[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(await db.query('SELECT * FROM dev_keys'))).not.toContain(key);
    expect(JSON.stringify(await get(w, '/v1/developers'))).not.toContain(key);
    expect((await api(key, '/languages')).statusCode).toBe(200);
    const seen = (await account(w)).keys[0]!;
    expect(seen).toMatchObject({ last4: key.slice(-4), test: false, usedOn: '2026-12-05' });
    await call(w, 'DELETE', `/v1/developers/${a.id}/keys/${seen.id}`);
    const r = await api(key, '/languages');
    expect(r.statusCode).toBe(401);
    expect(r.json().message).toBe((await api('yk_live_' + 'x'.repeat(43), '/languages')).json().message);
    for (const k of [null, 'yk_live_short', w.h.authorization.slice(7)]) expect((await api(k, '/languages')).statusCode).toBe(401);
  });
  it('has room for ten keys, and nobody else can touch them', async () => {
    const w = await member('ama');
    const other = await member('kofi');
    const a = await open(w);
    for (let i = 0; i < 10; i++) expect(await newKey(w, a.id, true)).toMatch(/^yk_test_/);
    expect((await call(w, 'POST', `/v1/developers/${a.id}/keys`, { name: 'One more' })).statusCode).toBe(409);
    expect((await call(other, 'POST', `/v1/developers/${a.id}/keys`, { name: 'Mine now' })).statusCode).toBe(404);
    expect((await call(other, 'DELETE', `/v1/developers/${a.id}`)).statusCode).toBe(404);
  });
  it('belongs to a business: admins look after keys, only the owner sees money and hears of new keys', async () => {
    const boss = await member('ama');
    const admin = await member('kofi');
    const org = await business(boss, 'Accra Films');
    await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ($1, $2, 'admin', 'in', now())", [org, admin.id]);
    const a = await open(admin, { orgId: org });
    expect(a).toMatchObject({ role: 'admin', money: null });
    await newKey(admin, a.id);
    expect((await db.query('SELECT 1 FROM notifications WHERE user_id = $1 AND kind = $2', [boss.id, 'dev-key'])).length).toBe(1);
    expect((await account(boss)).money).toEqual({ leftCents: 0, backCents: 0 });
    expect((await call(admin, 'DELETE', `/v1/developers/${a.id}`)).statusCode).toBe(403);
    expect((await call(admin, 'GET', `/v1/pay/price?kind=dev&id=${encodeURIComponent(devItemId(a.id, 'pro'))}`)).statusCode).toBe(404);
    // The business closes: its keys end with it.
    await call(boss, 'DELETE', `/v1/orgs/${org}`);
    expect((await db.query('SELECT 1 FROM orgs WHERE id = $1', [org])).length).toBe((await db.query('SELECT 1 FROM dev_accounts')).length);
  });
});

describe('YuhAPI', () => {
  it('describes itself in a standard way, for everyone', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/open/openapi' });
    expect(r.json()).toEqual(JSON.parse(JSON.stringify(openApi())));
    expect(Object.keys(r.json().paths)).toHaveLength(OPEN_THINGS.length * 2 + 1);
  });
  it('answers a test key with the samples, and counts nothing', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id, true);
    for (const t of OPEN_THINGS) {
      expect((await api(key, `/${t.id}`)).json().items).toEqual([t.example]);
      for (const f of Object.keys(t.filters)) if (filterValues(t.id, f)) expect(filterValues(t.id, f), `${t.id} ${f}`).toContain(t.example[f]);
      expect(Object.keys(t.example).sort()).toEqual(Object.keys(t.fields).sort());
      expect((await api(key, `/${t.id}/${String(t.example.code)}`)).json().item).toMatchObject(t.example);
    }
    expect((await api(key, '/translate', { text: 'Good morning', to: 'fr' })).json()).toMatchObject({ text: '[fr] Good morning', characters: 12 });
    expect((await account(w)).used).toEqual({ calls: 0, chars: 0 });
  });
  it('gives only what its maker put on yuhshi.com, without their name, country or picture', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    const event = async (audience: string, title: string) => (await db.query<{ id: string }>("INSERT INTO yuh_events (id, host_id, title, about, topic, place, language, starts_at, minutes, audience, created_at, updated_at) VALUES ($1, $2, $3, 'Told slowly.', 'crafts', 'GH', 'en', '2026-12-20T18:00:00Z', 60, $4, now(), now()) RETURNING id", [`yev_${title}`, w.id, title, audience]))[0]!.id;
    const shown = await event('public', 'Adire');
    const hidden = await event('keep-ups', 'Friends');
    const items = (await api(key, '/events')).json().items;
    expect(items).toHaveLength(1);
    expect(Object.keys(items[0]).sort()).toEqual(Object.keys(OPEN_THINGS.find((t) => t.id === 'events')!.fields).sort());
    expect(items[0]).toMatchObject({ code: shown, by: '@ama', free: true, url: 'https://yuhshi.com/events/event-adire' });
    expect(JSON.stringify(items)).not.toMatch(/displayName|country|"US"/);
    expect((await api(key, `/events/${shown}`)).json().item.title).toBe('Adire');
    expect((await api(key, `/events/${hidden}`)).statusCode).toBe(404);
    expect((await api(key, '/events?place=NG')).json().items).toEqual([]);
    expect((await api(key, '/events?who=ama')).json()).toMatchObject({ code: 'invalid', field: 'who' });
    expect((await api(key, '/people')).statusCode).toBe(404);
    for (const t of ['apps', 'blog', 'courses', 'lessons', 'market', 'shops', 'work']) {
      nextMinute();
      expect((await api(key, `/${t}`)).json(), t).toEqual({ ok: true, items: [] });
      expect((await api(key, `/${t}/k7fq2m9x`)).statusCode, t).toBe(404);
    }
    expect((await api(key, '/places/gh')).json().item).toMatchObject({ code: 'GH', name: 'Ghana', currencies: ['GHS'] });
    expect((await api(key, '/languages')).json().items).toHaveLength(languages.length);
  });
  it('holds to its calls in a minute, faster with YuhDev Pro', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    await api(key, '/languages/en');
    await db.query('UPDATE dev_accounts SET minute_n = 60');
    const r = await api(key, '/languages/en');
    expect(r.statusCode).toBe(429);
    expect(Number(r.headers['retry-after'])).toBe(60);
    await buy(w, 'dev', devItemId(a.id, 'pro'));
    expect(await account(w)).toMatchObject({ tier: 'pro', included: { calls: 2_000_000, chars: 500_000 } });
    expect((await api(key, '/languages/en')).statusCode).toBe(200);
  });
  it('translates, keeps nothing, and counts nothing when it cannot', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    expect((await api(key, '/translate', { text: 'Bonjour à tous', to: 'en' })).json()).toMatchObject({ text: '[en] Bonjour à tous', from: 'fr', to: 'en', characters: 14 });
    for (const [body, field] of [[{ to: 'en' }, 'text'], [{ text: 'x'.repeat(5001), to: 'en' }, 'text'], [{ text: 'Hi', to: 'klingon' }, 'to'], [{ text: 'Hi', to: 'fr', from: 'zz' }, 'from']] as const) expect((await api(key, '/translate', body)).json()).toMatchObject({ code: 'invalid', field });
    expect((await account(w)).used).toEqual({ calls: 1, chars: 14 });
    away = true;
    expect((await api(key, '/translate', { text: 'Hello there', to: 'fr' })).statusCode).toBe(503);
    expect((await account(w)).used).toEqual({ calls: 2, chars: 14 });
    for (const t of await db.query<{ t: string }>("SELECT table_name AS t FROM information_schema.tables WHERE table_name LIKE 'dev_%'")) expect(JSON.stringify(await db.query(`SELECT * FROM ${t.t}`))).not.toContain('Bonjour');
  });
});

describe('Money', () => {
  it('goes on past the free part only with money added before, a step at a time', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    await used(a.id, freeCalls - 1);
    expect((await api(key, '/languages/en')).statusCode).toBe(200);
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'dev-near'")).length).toBe(1);
    const r = await api(key, '/languages/en');
    expect(r.statusCode).toBe(402);
    await api(key, '/languages/en');
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'dev-out'")).length).toBe(1);
    expect((await account(w)).used.calls).toBe(freeCalls);
    await buy(w, 'dev', devItemId(a.id, 1000));
    expect((await api(key, '/languages/en')).statusCode).toBe(200);
    expect(await account(w)).toMatchObject({ money: { leftCents: 950 }, left: { calls: 999 } });
    expect((await api(key, '/languages/en')).statusCode).toBe(200);
    expect(await account(w)).toMatchObject({ money: { leftCents: 950 }, left: { calls: 998 } });
    // The next month is free again, and what is left of the step stays.
    clock = new Date('2027-01-01T00:00:10.000Z');
    await api(key, '/languages/en');
    expect(await account(w)).toMatchObject({ used: { calls: 1 }, left: { calls: 998 } });
  });
  it('charges characters in their own steps, and gives them back when translation fails', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    await buy(w, 'dev', devItemId(a.id, 1000));
    await used(a.id, 0, freeChars - 10);
    expect((await api(key, '/translate', { text: 'x'.repeat(30), to: 'fr' })).statusCode).toBe(200);
    expect(charsStepMilli).toBe(11_000);
    expect(await account(w)).toMatchObject({ money: { leftCents: 989 }, left: { chars: 4980 } });
    away = true;
    await api(key, '/translate', { text: 'x'.repeat(100), to: 'fr' });
    expect(await account(w)).toMatchObject({ money: { leftCents: 989 }, left: { chars: 4980 }, used: { chars: freeChars + 20 } });
  });
  it('costs less for calls where prices are lower, and the same for translation', async () => {
    const w = await member('ama');
    await db.query("UPDATE users SET country = 'RW' WHERE id = $1", [w.id]);
    const a = await open(w);
    const key = await newKey(w, a.id);
    const x = (await account(w)) as Acc & { prices: { callsStepMilli: number; charsStepMilli: number; proCents: number } };
    expect(x.prices.callsStepMilli).toBeLessThan(50_000);
    expect(x.prices.charsStepMilli).toBe(11_000);
    await buy(w, 'dev', devItemId(a.id, 1000));
    await used(a.id, freeCalls);
    await api(key, '/languages/en');
    expect((await db.query<{ n: string }>('SELECT left_milli AS n FROM dev_money'))[0]!.n.toString()).toBe(String(1_000_000 - x.prices.callsStepMilli));
  });
  it('books what was used, gives the rest back, and stays even', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    await buy(w, 'dev', devItemId(a.id, 1000));
    await used(a.id, freeCalls);
    await api(key, '/languages/en');
    expect(await sweepDev(ctx())).toEqual({ booked: 1 });
    expect(await sweepDev(ctx())).toEqual({ booked: 0 });
    const r = await call(w, 'POST', `/v1/developers/${a.id}/money-back`);
    expect(r.json().account.money).toEqual({ leftCents: 0, backCents: 0 });
    expect((await call(w, 'POST', `/v1/developers/${a.id}/money-back`)).statusCode).toBe(409);
    const sum = async (account: string) => Number((await db.query<{ n: string }>('SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger WHERE account = $1', [account]))[0]!.n);
    expect(await sum(accountName('yuhshi', 'dev-unused'))).toBe(0);
    expect(await sum(accountName('yuhshi', 'dev'))).toBe(-50);
    expect(Number((await db.query<{ n: string }>('SELECT coalesce(sum(amount_minor), 0) AS n FROM pay_ledger'))[0]!.n)).toBe(0);
    expect((await db.query<{ n: number }>('SELECT back_usd_minor AS n FROM pay_orders'))[0]!.n).toBe(950);
  });
  it('is not used while a bank looks at the payment, and goes on after', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    const o = await buy(w, 'dev', devItemId(a.id, 1000));
    await used(a.id, freeCalls);
    await db.query('UPDATE pay_orders SET bank_asked_at = now() WHERE id = $1', [o.id]);
    expect((await api(key, '/languages/en')).statusCode).toBe(402);
    await db.query('UPDATE pay_orders SET bank_asked_at = NULL WHERE id = $1', [o.id]);
    expect((await api(key, '/languages/en')).statusCode).toBe(200);
  });
  it('leaves nothing behind when a bank takes the money back, for ads too', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    const org = await business(w, 'Accra Films');
    for (const [kind, id] of [['dev', devItemId(a.id, 1000)], ['ads', `${org}|money|1000`]] as const) {
      const o = await buy(w, kind, id);
      if (kind === 'dev') {
        await used(a.id, freeCalls);
        await api(key, '/languages/en');
        await sweepDev(ctx());
      }
      await keepClaim(ctx(), { ref: `test:${o.ref}`, paymentRef: o.ref, amount: null, state: 'lost', reason: 'fraud', asking: false, answerBy: null });
      await sweepDev(ctx());
      await sweepAds(ctx());
      expect(await db.query('SELECT account, sum(amount_minor) AS n FROM pay_ledger GROUP BY account HAVING sum(amount_minor) <> 0'), kind).toEqual([]);
    }
    nextMinute();
    expect((await account(w)).money).toEqual({ leftCents: 0, backCents: 0 });
  });
  it('closes with its owner: keys end and unused money is on its way back', async () => {
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    await buy(w, 'dev', devItemId(a.id, 1000));
    expect((await call(w, 'DELETE', `/v1/developers/${a.id}`)).json().accounts).toEqual([]);
    expect((await api(key, '/languages')).statusCode).toBe(401);
    expect((await db.query<{ status: string }>('SELECT status FROM pay_orders'))[0]!.status).toMatch(/^refund/);
  });
  it('reads only ids it made itself', () => {
    expect(devItem('dev_1|pro')).toEqual({ accountId: 'dev_1', what: 'pro' });
    expect(devItem('dev_1|money|2500')).toEqual({ accountId: 'dev_1', what: 'money', cents: 2500 });
    for (const id of ['dev_1', 'dev_1|money|499', 'dev_1|money|500001', 'dev_1|money|1e3', 'dev_1|pro|1', '|pro']) expect(devItem(id), id).toBeNull();
  });
});

describe('The Console', () => {
  it('switches an account off with a reason, tells its owner, and on again; nobody decides about themselves', async () => {
    const s = await staffer();
    const w = await member('ama');
    const a = await open(w);
    const key = await newKey(w, a.id);
    expect((await get(s, '/internal/v1/yuhdev')).items[0]).toMatchObject({ person: 'ama', keys: 1, calls: 0, canAct: true });
    expect((await call(w, 'GET', '/internal/v1/yuhdev')).statusCode).toBe(404);
    expect((await call(s, 'POST', `/internal/v1/yuhdev/${a.id}`, { on: false })).json().field).toBe('reason');
    expect((await call(s, 'POST', `/internal/v1/yuhdev/${a.id}`, { on: false, reason: 'resale', note: 'Your site sells our lists.' })).statusCode).toBe(200);
    expect((await api(key, '/languages')).statusCode).toBe(403);
    expect((await account(w)).off).toEqual({ reason: 'resale', note: 'Your site sells our lists.' });
    expect((await call(w, 'POST', `/v1/developers/${a.id}/keys`, { name: 'Another' })).statusCode).toBe(409);
    expect((await call(s, 'POST', `/internal/v1/yuhdev/${a.id}`, { on: true })).json().steps).toHaveLength(2);
    expect((await api(key, '/languages')).statusCode).toBe(200);
    expect((await db.query("SELECT 1 FROM notifications WHERE kind = 'dev-answered'")).length).toBe(2);
    const own = await open(s);
    expect((await call(s, 'POST', `/internal/v1/yuhdev/${own.id}`, { on: false, reason: 'rules' })).statusCode).toBe(403);
  });
});

describe('api.yuhshi.com is for other companies’ servers only (registers/hosting.v1.json opens)', () => {
  it('answers YuhAPI there, and nothing of a person’s, on test and on live', async () => {
    const anna = await member('anna');
    for (const host of ['api.yuhshi.com', 'api.staging.yuhshi.com']) {
      const at = (url: string, h: Record<string, string> = {}) => app.inject({ method: 'GET', url, headers: { host, ...h } });
      expect((await at('/v1/open/openapi')).statusCode, host).toBe(200);
      expect((await at('/health')).statusCode).toBe(200);
      for (const url of ['/v1/me', '/v1/developers', '/internal/v1/yuhdev', '/v1/openapi', '/v1/open']) expect((await at(url, anna.h)).statusCode, url).toBe(404);
    }
    expect((await app.inject({ method: 'GET', url: '/v1/developers', headers: { host: 'app.yuhshi.com', ...anna.h } })).statusCode).toBe(200);
  });
});
