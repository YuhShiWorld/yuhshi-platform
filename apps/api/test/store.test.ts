/** YuhStore on the server (registers/store.v1.json; yuhstoreRules; safety assessment S1). */
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { yuhstoreRules } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { places } from '@yuhshi/registers';
import { priceIn } from '@yuhshi/registers/market';
import { store as S } from '@yuhshi/registers/store';
import { encodePng } from '@yuhshi/scan';
import { onOrderMoney, sweepOrders } from '../src/market/orders';
import { appSalePrice, fulfilApp, sweepStore, useFor } from '../src/modules/store';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let images: TestImageScanner;
let files: MemoryFileStore;
let clock: Date;
const day = 86_400_000;
const later = (days: number) => (clock = new Date(clock.getTime() + days * day));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images }, siteOrigin: 'https://yuhshi.com', now: () => clock, files });
});
afterEach(async () => {
  onOrderMoney(null);
  await app.close();
  await db.close();
});

type T = { userId: string; sessionToken: string };
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
const get = (w: T, url: string) => app.inject({ method: 'GET', url, headers: auth(w.sessionToken) });
const send = (w: T, url: string, payload: Record<string, unknown> = {}, method: 'POST' | 'PUT' | 'DELETE' = 'POST') => app.inject({ method, url, headers: auth(w.sessionToken), payload });
const ctx = () => ({ db, now: () => clock, files, providers: { imageScan: images } }) as unknown as AppContext;
async function member(name: string): Promise<T> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as T;
  await send(who, '/v1/me/names', { realName: `${name} Real`, displayName: name });
  await send(who, '/v1/usernames', { username: name });
  await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  return who;
}
/** A signed-in staff member; the passkey check itself is tested with the staff console. */
async function staffer(name: string): Promise<T> {
  const s = await member(name);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content,safety}', now())", [s.userId]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
const PNG = async (w = 512, h = 512) => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) data.set([81, 65, 215, 255], i);
  return Buffer.from(await encodePng({ data, width: w, height: h })).toString('base64');
};
const PAGE = '<!doctype html><title>Phrase game</title><main id="g">Play</main><script>YuhShi.languages()</script>';
async function maker(name: string): Promise<T> {
  const d = await member(name);
  expect((await send(d, '/v1/store/making/rules', { name: 'LinguaWorks' })).statusCode).toBe(200);
  return d;
}
async function built(d: T, over: Record<string, unknown> = {}): Promise<string> {
  const made = await send(d, '/v1/store/making/apps', { kind: 'mini-app', category: 'learning', name: 'PhraseQuest', line: 'A phrase game to play with your Phrasebook', about: 'Match phrases with their meaning, alone or with a friend beside you.', uses: ['languages', 'save'], keeps: 'Your game progress', languages: ['en'], lite: true, offline: 'partly', price: { free: true }, ...over });
  expect(made.json(), 'made').toMatchObject({ ok: true });
  const id = made.json().app.id as string;
  expect((await send(d, `/v1/store/making/apps/${id}/pictures`, { data: await PNG(), as: 'icon' })).json()).toMatchObject({ ok: true });
  if ((over.kind ?? 'mini-app') === 'mini-app') expect((await send(d, `/v1/store/making/apps/${id}/code`, { page: PAGE })).json()).toMatchObject({ ok: true });
  return id;
}
const yes = (s: T, id: string) => send(s, `/internal/v1/store/apps/${id}`, { approve: true, checks: [...S.checks, S.checkTogether] });
async function listed(d: T, s: T, over: Record<string, unknown> = {}): Promise<string> {
  const id = await built(d, over);
  if (over.price && !(over.price as { free?: boolean }).free) await db.query("INSERT INTO market_sellers (user_id, identity_at, approved_at) VALUES ($1, now(), now()) ON CONFLICT DO NOTHING", [d.userId]);
  expect((await send(d, `/v1/store/making/apps/${id}/send`)).json().app.state).toBe('waiting');
  expect((await yes(s, id)).json()).toEqual({ ok: true });
  return id;
}
const use = async (w: T, id: string, u: string, write?: unknown) => (await send(w, `/v1/store/apps/${id}/use`, { use: u, ...(write === undefined ? {} : { write }) })).json().answer;
const kinds = async (w: T) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.userId])).map((n) => n.kind);

describe('YuhStore in a YuhPass Fam (registers/store.v1.json family)', () => {
  const PRICE = { free: false, way: 'once', amount: 999, trialDays: 0 };
  const inFamily = (owner: T, m: T, state = 'in') => db.query('INSERT INTO pay_family (owner_id, member_id, state, at) VALUES ($1, $2, $3, now())', [owner.userId, m.userId, state]);
  const seen = async (w: T, id: string) => (await get(w, `/v1/store/apps/${id}`)).json().app;
  const offers = async (w: T) => (await get(w, '/v1/store/mine')).json().family.map((a: { id: string }) => a.id);
  async function set(over: Record<string, unknown> = {}) {
    const [d, s, ama, kofi, esi] = [await maker('dev.one'), await staffer('staff.one'), await member('ama'), await member('kofi'), await member('esi')];
    const id = await listed(d, s, { price: PRICE, family: true, ...over });
    await fulfilApp(ctx(), { userId: kofi.userId, appId: id, amount: 999, currency: 'USD', paymentRef: 'pay-1' });
    return { id, ama, kofi, esi };
  }

  it('is shared only once its buyer chooses it, with the people in the family and nobody else, and never says who', async () => {
    const { id, ama, kofi, esi } = await set();
    expect((await send(kofi, `/v1/store/apps/${id}/family`, { on: true })).statusCode).toBe(409);
    await inFamily(ama, kofi);
    expect((await seen(kofi, id)).canShare).toBe(true);
    expect(await seen(ama, id)).toMatchObject({ familyHas: false, canShare: false });
    expect((await send(ama, `/v1/store/apps/${id}/add`)).statusCode).toBe(403);
    expect((await send(ama, `/v1/store/apps/${id}/family`, { on: true })).statusCode).toBe(404);
    expect((await send(kofi, `/v1/store/apps/${id}/family`, { on: true })).json().install.shared).toBe(true);
    // The one who pays for the plan has it from a person in the family; someone only asked to join, or outside, does not.
    expect(await seen(ama, id)).toMatchObject({ familyHas: true, install: null });
    expect(await offers(ama)).toEqual([id]);
    await inFamily(ama, esi, 'invited');
    expect((await seen(esi, id)).familyHas).toBe(false);
    expect((await send(esi, `/v1/store/apps/${id}/add`)).statusCode).toBe(403);
    expect((await send(ama, `/v1/store/apps/${id}/add`)).statusCode).toBe(200);
    const page = await get(ama, `/v1/store/apps/${id}`);
    expect(page.json().app.install).toMatchObject({ fromFamily: true, mayUse: true, orderId: null, allowed: [] });
    expect(page.body).not.toContain(kofi.userId);
    expect(await offers(ama)).toEqual([]);
    expect((await get(ama, `/v1/store/apps/${id}/run`)).statusCode).toBe(200);
    // Each has their own switches: the buyer's say nothing for anyone else.
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['languages'] });
    expect(await use(ama, id, 'languages')).toEqual({ ok: false, why: 'not-allowed' });
    // Someone who yes joins has it too, from another member.
    await db.query("UPDATE pay_family SET state = 'in' WHERE member_id = $1", [esi.userId]);
    expect((await seen(esi, id)).familyHas).toBe(true);
  });

  it('ends by itself when it is stopped, removed, blocked, given back or the family ends, and keeps what was theirs', async () => {
    const { id, ama, kofi } = await set();
    await inFamily(ama, kofi);
    const share = () => send(kofi, `/v1/store/apps/${id}/family`, { on: true });
    const can = async () => (await seen(ama, id)).install.mayUse;
    await share();
    await send(ama, `/v1/store/apps/${id}/add`);
    await db.query("INSERT INTO store_saves (user_id, app_id, data, at) VALUES ($1, $2, '{\"level\":3}', now())", [ama.userId, id]);
    expect(await can()).toBe(true);
    await send(kofi, `/v1/store/apps/${id}/family`, { on: false });
    expect(await can()).toBe(false);
    expect((await get(ama, `/v1/store/apps/${id}/run`)).statusCode).toBe(404);
    await share();
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [ama.userId, kofi.userId]);
    expect(await can()).toBe(false);
    await db.query('DELETE FROM blocks');
    expect(await can()).toBe(true);
    await db.query('DELETE FROM pay_family');
    expect(await can()).toBe(false);
    await inFamily(ama, kofi);
    await send(kofi, `/v1/store/apps/${id}/remove`);
    expect(await can()).toBe(false);
    // Adding it again shares nothing by itself.
    await send(kofi, `/v1/store/apps/${id}/add`);
    expect(await can()).toBe(false);
    await share();
    expect((await send(kofi, `/v1/store/apps/${id}/refund`)).statusCode).toBe(200);
    expect(await can()).toBe(false);
    // Bought by themselves, their progress is still there.
    await fulfilApp(ctx(), { userId: ama.userId, appId: id, amount: 999, currency: 'USD', paymentRef: 'pay-2' });
    expect((await seen(ama, id)).install).toMatchObject({ mayUse: true, fromFamily: false });
    expect((await db.query<{ data: unknown }>('SELECT data FROM store_saves WHERE user_id = $1', [ama.userId]))[0]!.data).toEqual({ level: 3 });
  });

  it('follows the month that was paid, and needs a developer who offers it', async () => {
    const { id, ama, kofi } = await set({ price: { ...PRICE, way: 'monthly' } });
    await inFamily(ama, kofi);
    await fulfilApp(ctx(), { userId: kofi.userId, appId: id, amount: 999, currency: 'USD', paymentRef: 'pay-m', until: new Date(clock.getTime() + 30 * day) });
    await send(kofi, `/v1/store/apps/${id}/family`, { on: true });
    await send(ama, `/v1/store/apps/${id}/add`);
    expect((await seen(ama, id)).install.mayUse).toBe(true);
    await db.query('UPDATE store_installs SET paid_until = $2 WHERE user_id = $1', [kofi.userId, clock.toISOString()]);
    expect((await seen(ama, id)).install.mayUse).toBe(false);
    await db.query('UPDATE store_installs SET shared_at = NULL');
    await db.query("UPDATE store_apps SET live = jsonb_set(live, '{family}', 'false')");
    expect((await seen(kofi, id)).canShare).toBe(false);
    expect((await send(kofi, `/v1/store/apps/${id}/family`, { on: true })).statusCode).toBe(403);
  });
});

describe('YuhStore: making and checking', () => {
  it('needs the rules, a whole app, every check and another person before anyone sees it', async () => {
    const [d, s, kofi] = [await member('dev.one'), await staffer('staff.one'), await member('kofi')];
    expect((await send(d, '/v1/store/making/apps', { kind: 'mini-app', category: 'learning' })).json().field).toBe('rules');
    expect((await send(d, '/v1/store/making/rules', { name: 'YuhShi Games' })).json().field).toBe('name');
    await send(d, '/v1/store/making/rules', { name: 'LinguaWorks' });
    const id = await built(d);
    expect((await get(kofi, '/v1/store')).json().items).toEqual([]);
    await send(d, `/v1/store/making/apps/${id}/send`);
    expect((await get(kofi, `/v1/store/apps/${id}`)).statusCode).toBe(404);
    expect((await send(s, `/internal/v1/store/apps/${id}`, { approve: true, checks: ['rules'] })).json().field).toBe('checks');
    expect((await send(kofi, `/internal/v1/store/apps/${id}`, { approve: true, checks: S.checks })).statusCode).toBe(404);
    await yes(s, id);
    const [seen] = (await get(kofi, '/v1/store')).json().items;
    expect(seen).toMatchObject({ id, name: 'PhraseQuest', price: null, stars: null, reviews: null, has: false, dev: { name: 'LinguaWorks', verified: false } });
    expect(await kinds(d)).toEqual(['app-answered']);
  });

  it('refuses what an app may never have, unsafe addresses, look-alike names and unfinished apps', async () => {
    const d = await maker('dev.two');
    const base = { kind: 'mini-app', category: 'learning' };
    for (const never of [...yuhstoreRules.neverReachable, 'market-sales']) expect((await send(d, '/v1/store/making/apps', { ...base, uses: [never] })).json().field, never).toBe('uses');
    expect((await send(d, '/v1/store/making/apps', { ...base, kind: 'business-tool' })).json().field).toBe('kind');
    expect((await send(d, '/v1/store/making/apps', { ...base, name: 'YuhGame' })).json().field).toBe('name');
    for (const address of ['http://tutor.example.com', 'https://127.0.0.1/', 'https://app.yuhshi.com/', 'https://a:b@tutor.com/', 'https://localhost/', 'javascript:alert(1)']) expect((await send(d, '/v1/store/making/apps', { kind: 'connected-app', category: 'tools', address })).json().field, address).toBe('address');
    const id = (await send(d, '/v1/store/making/apps', base)).json().app.id;
    expect((await send(d, `/v1/store/making/apps/${id}/send`)).statusCode).toBe(422);
    expect((await send(d, `/v1/store/making/apps/${id}/pictures`, { data: await PNG(600, 300), as: 'icon' })).json().field).toBe('data');
  });

  it('nobody checks or picks their own app, and there are at most 3 labelled picks', async () => {
    const s = await staffer('staff.two');
    const other = await staffer('staff.three');
    await send(s, '/v1/store/making/rules', { name: 'Staff Games' });
    const id = await built(s);
    await send(s, `/v1/store/making/apps/${id}/send`);
    expect((await yes(s, id)).statusCode).toBe(403);
    await yes(other, id);
    expect((await send(s, `/internal/v1/store/apps/${id}/pick`)).statusCode).toBe(403);
    expect((await send(other, `/internal/v1/store/apps/${id}/pick`)).statusCode).toBe(200);
    expect((await get(other, '/v1/store')).json().picks.map((p: { id: string; pick: boolean }) => [p.id, p.pick])).toEqual([[id, true]]);
  });
});

describe('YuhStore: what an app can use', () => {
  it('gives an app only what was switched on, one by one, and nothing before it is asked', async () => {
    const [d, s, kofi] = [await maker('dev.three'), await staffer('staff.four'), await member('kofi')];
    await db.query("UPDATE users SET languages = '{en,tw}' WHERE id = $1", [kofi.userId]);
    const id = await listed(d, s);
    expect(await use(kofi, id, 'languages')).toEqual({ ok: false, why: 'not-now' });
    await send(kofi, `/v1/store/apps/${id}/add`);
    expect(await use(kofi, id, 'languages')).toEqual({ ok: false, why: 'not-allowed' });
    expect((await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['name'] })).statusCode).toBe(422);
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['languages'] });
    expect(await use(kofi, id, 'languages')).toEqual({ ok: true, value: ['en', 'tw'] });
    expect(await use(kofi, id, 'save', { level: 3 })).toEqual({ ok: false, why: 'not-allowed' });
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['save'] });
    expect(await use(kofi, id, 'languages')).toEqual({ ok: false, why: 'not-allowed' });
    expect(await use(kofi, id, 'save', { level: 3 })).toEqual({ ok: true, value: true });
    expect(await use(kofi, id, 'save')).toEqual({ ok: true, value: { level: 3 } });
    expect(await use(kofi, id, 'save', 'x'.repeat(S.miniApp.saveMaxBytes + 1))).toEqual({ ok: false, why: 'too-big' });
    for (const never of ['messages', 'location', 'contacts', '__proto__', 'constructor']) expect(await use(kofi, id, never), never).toEqual({ ok: false, why: 'unknown' });
    // Removed: its access and what it kept are gone, also after adding it again.
    await send(kofi, `/v1/store/apps/${id}/remove`);
    expect(await use(kofi, id, 'save')).toEqual({ ok: false, why: 'not-now' });
    await send(kofi, `/v1/store/apps/${id}/add`);
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['save'] });
    expect(await use(kofi, id, 'save')).toEqual({ ok: true, value: null });
  });

  it('serves a mini app sealed: no network, no cookies, no camera, only to people who have it', async () => {
    const [d, s, kofi] = [await maker('dev.four'), await staffer('staff.five'), await member('kofi')];
    const id = await listed(d, s);
    expect((await get(kofi, `/v1/store/apps/${id}/run`)).statusCode).toBe(404);
    await send(kofi, `/v1/store/apps/${id}/add`);
    const page = await get(kofi, `/v1/store/apps/${id}/run`);
    const csp = String(page.headers['content-security-policy']);
    expect(csp).toContain('sandbox allow-scripts;');
    expect(csp).not.toContain('allow-same-origin');
    expect(csp).toContain("connect-src 'none'");
    expect(csp).toContain("default-src 'none'");
    expect(page.headers['permissions-policy']).toContain('camera=()');
    // The rules come before the first line of the developer's own page.
    // The page is in two layers: the outer one lets the inner one go nowhere, and the inner one can't make frames of its own.
    expect(page.body.match(/<iframe/g)).toHaveLength(1);
    expect(page.body).toContain('sandbox="allow-scripts"');
    expect(page.body).toContain("require-trusted-types-for 'script'");
    expect((await send(d, `/v1/store/making/apps/${id}/code`, { page: PAGE.replace('Play', '<iframe SrcDoc="x"></iframe>') })).json().field).toBe('code');
    expect(page.body.indexOf('Content-Security-Policy')).toBeLessThan(page.body.indexOf('Phrase game'));
    expect(page.body.indexOf('window.YuhShi=')).toBeLessThan(page.body.indexOf('Phrase game'));
    expect(page.body).not.toContain(kofi.sessionToken);
  });

  it('stops at so many asks a minute', async () => {
    const [d, s, kofi] = [await maker('dev.five'), await staffer('staff.six'), await member('kofi')];
    const id = await listed(d, s);
    await send(kofi, `/v1/store/apps/${id}/add`);
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['languages'] });
    const ask = () => useFor(ctx(), { appId: id, userId: kofi.userId, use: 'languages', per: 'minute' });
    for (let n = 0; n < S.miniApp.asksPerMinute; n++) expect((await ask()).ok).toBe(true);
    expect(await ask()).toEqual({ ok: false, why: 'too-many' });
    clock = new Date(clock.getTime() + 60_000);
    expect((await ask()).ok).toBe(true);
  });

  it('asks again only for something new in a new version, and people keep the old version until it is approved', async () => {
    const [d, s, kofi] = [await maker('dev.six'), await staffer('staff.seven'), await member('kofi')];
    const id = await listed(d, s);
    await send(kofi, `/v1/store/apps/${id}/add`);
    await send(kofi, `/v1/store/apps/${id}/allow`, { allow: ['languages', 'save'] });
    await send(d, `/v1/store/making/apps/${id}`, { uses: ['languages', 'name'] }, 'PUT');
    await send(d, `/v1/store/making/apps/${id}/code`, { page: PAGE.replace('Play', 'Play again') });
    expect((await get(kofi, `/v1/store/apps/${id}/run`)).body).not.toContain('Play again');
    await send(d, `/v1/store/making/apps/${id}/send`);
    expect((await get(s, '/internal/v1/store/apps')).json().items[0]).toMatchObject({ isUpdate: true, newUses: ['name'] });
    await yes(s, id);
    expect((await get(kofi, `/v1/store/apps/${id}`)).json().app.install).toMatchObject({ allowed: ['languages'], toAsk: ['name'] });
    expect(await use(kofi, id, 'name')).toEqual({ ok: false, why: 'not-allowed' });
    expect((await get(kofi, `/v1/store/apps/${id}/run`)).body).toContain('Play again');
  });

  it('warns after 83 days unused and ends the access at 90; opening it in time keeps it', async () => {
    const [d, s, kofi, ama] = [await maker('dev.seven'), await staffer('staff.eight'), await member('kofi'), await member('ama')];
    const id = await listed(d, s);
    for (const w of [kofi, ama]) {
      await send(w, `/v1/store/apps/${id}/add`);
      await send(w, `/v1/store/apps/${id}/allow`, { allow: ['languages'] });
    }
    later(82);
    expect((await sweepStore(ctx())).warned).toBe(0);
    later(1);
    expect(await sweepStore(ctx())).toMatchObject({ warned: 2, ended: 0 });
    expect(await kinds(kofi)).toEqual(['app-access']);
    await db.query('UPDATE sessions SET expires_at = $1', [new Date(clock.getTime() + 400 * day).toISOString()]);
    await send(ama, `/v1/store/apps/${id}/opened`);
    later(7);
    expect(await sweepStore(ctx())).toMatchObject({ warned: 0, ended: 1 });
    expect((await useFor(ctx(), { appId: id, userId: kofi.userId, use: 'languages', per: 'minute' })).ok).toBe(false);
    expect((await useFor(ctx(), { appId: id, userId: ama.userId, use: 'languages', per: 'minute' })).ok).toBe(true);
  });
});

describe('YuhStore: Sign in with YuhShi', () => {
  const back = 'https://tutorbridge.com/back';
  const verifier = 'v'.repeat(64);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const token = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/apps/token', payload });
  async function connected() {
    const [d, s, kofi] = [await maker('dev.eight'), await staffer('staff.nine'), await member('kofi')];
    const id = await listed(d, s, { kind: 'connected-app', name: 'TutorBridge', uses: ['name', 'languages'], address: 'https://tutorbridge.com/', returns: [back] });
    const secret = (await send(d, `/v1/store/making/apps/${id}/secret`)).json().secret as string;
    const ask = { app: id, back, want: 'name languages', state: 's1', challenge };
    const code = async (allow: string[]) => new URL((await send(kofi, '/v1/store/allow', { ...ask, allow })).json().to).searchParams.get('code')!;
    const trade = (c: string, more: object = {}) => token({ grant_type: 'authorization_code', client_id: id, client_secret: secret, code: c, redirect_uri: back, code_verifier: verifier, ...more });
    return { d, s, kofi, id, secret, ask, code, trade };
  }
  const call = (key: string, u: string) => app.inject({ method: 'GET', url: `/v1/apps/me/${u}`, headers: auth(key) });

  it('shares only what was switched on, and only with the app that has its secret and proof', async () => {
    const { kofi, ask, code, trade, id, secret } = await connected();
    expect((await get(kofi, `/v1/store/allow?${new URLSearchParams(ask)}`)).json()).toMatchObject({ app: { name: 'TutorBridge' }, want: ['name', 'languages'], site: 'tutorbridge.com', free: true });
    const c = await code(['name']);
    expect((await trade(c, { client_secret: 'yas_wrong' })).statusCode).toBe(401);
    expect((await trade(await code(['name']), { code_verifier: 'x'.repeat(64) })).json()).toEqual({ error: 'invalid_grant' });
    expect((await trade(await code(['name']), { redirect_uri: 'https://evil.com/' })).json()).toEqual({ error: 'invalid_grant' });
    const keys = (await trade(c)).json();
    expect(keys).toMatchObject({ token_type: 'Bearer', scope: 'name' });
    expect((await call(keys.access_token, 'name')).json()).toEqual({ value: { name: 'kofi', username: 'kofi' } });
    expect((await call(keys.access_token, 'languages')).statusCode).toBe(403);
    expect((await call(keys.access_token, 'messages')).statusCode).toBe(404);
    // An app's key opens nothing else in YuhShi.
    expect((await app.inject({ method: 'GET', url: '/v1/store/mine', headers: auth(keys.access_token) })).statusCode).toBe(401);
    const stored = JSON.stringify(await db.query('SELECT * FROM store_keys')) + JSON.stringify(await db.query('SELECT secret_hash FROM store_apps'));
    for (const plain of [keys.access_token, keys.refresh_token, secret, c]) expect(stored).not.toContain(plain);
    expect(id).toMatch(/^app_/);
  });

  it('never sends anyone to an unknown address or with more than the app may ask', async () => {
    const { kofi, ask } = await connected();
    for (const bad of [{ back: 'https://evil.com/' }, { back: `${back}?x=1` }, { want: 'name messages' }, { want: 'save' }, { challenge: 'short' }, { app: 'app_nothing' }]) {
      const r = await send(kofi, '/v1/store/allow', { ...ask, ...bad, allow: ['name'] });
      expect(r.statusCode, JSON.stringify(bad)).toBe(422);
      expect(r.json().to, JSON.stringify(bad)).toBeUndefined();
    }
  });

  it('renews once with each renewal key; a copied one ends every key; removing the app ends them at once', async () => {
    const { kofi, code, trade, id, secret } = await connected();
    const first = (await trade(await code(['name']))).json();
    const renew = (key: string) => token({ grant_type: 'refresh_token', client_id: id, client_secret: secret, refresh_token: key });
    clock = new Date(clock.getTime() + 61 * 60_000);
    expect((await call(first.access_token, 'name')).statusCode).toBe(401);
    const second = (await renew(first.refresh_token)).json();
    expect((await call(second.access_token, 'name')).statusCode).toBe(200);
    expect((await renew(first.refresh_token)).json()).toEqual({ error: 'invalid_grant' });
    expect((await call(second.access_token, 'name')).statusCode).toBe(401);
    const third = (await trade(await code(['name']))).json();
    await send(kofi, `/v1/store/apps/${id}/remove`);
    expect((await call(third.access_token, 'name')).statusCode).toBe(401);
    expect((await renew(third.refresh_token)).statusCode).toBe(400);
  });
});

describe('YuhStore: money, trials, reviews and switching off', () => {
  it('charges the price where the buyer lives, keeps 90% for the developer, and gives money back within 14 days without a reason', async () => {
    const [d, s, kofi] = [await maker('dev.nine'), await staffer('staff.ten'), await member('kofi')];
    const low = places.find((p) => p.priceBand === 'D')!.code;
    await db.query('UPDATE users SET country = $2 WHERE id = $1', [kofi.userId, low]);
    const id = await listed(d, s, { price: { amount: 1999, way: 'once', trialDays: 7 } });
    const here = priceIn(1999, 'D');
    expect((await get(kofi, `/v1/store/apps/${id}`)).json().app).toMatchObject({ price: here, priceCountry: low, trialDays: 7 });
    expect(await appSalePrice(db, id, kofi.userId)).toMatchObject({ amount: here, renews: false });
    expect((await send(kofi, `/v1/store/apps/${id}/add`)).statusCode).toBe(403);
    const buy = () => fulfilApp(ctx(), { userId: kofi.userId, appId: id, amount: here, currency: 'USD', paymentRef: 'pay-1' });
    const order = await buy();
    expect((await buy()).id).toBe(order.id);
    expect(order.seller_gets).toBe(Math.floor(here * 0.9));
    later(13);
    expect(await sweepOrders(ctx())).toMatchObject({ received: 0 });
    expect((await send(kofi, `/v1/store/apps/${id}/refund`)).json()).toEqual({ ok: true });
    const back: string[] = [];
    onOrderMoney({ release: async () => true, refund: async (_c, o) => back.push(o.id) > 0 });
    await sweepOrders(ctx());
    expect(back).toEqual([order.id]);
    expect((await get(kofi, '/v1/store/mine')).json().items).toEqual([]);
    expect((await send(kofi, `/v1/store/apps/${id}/refund`)).statusCode).toBe(409);
  });

  it('money back for a renewed month leaves the month before it', async () => {
    const [d, s, kofi] = [await maker('dev.month'), await staffer('staff.month'), await member('kofi')];
    const id = await listed(d, s, { price: { amount: 499, way: 'monthly' } });
    const [first, second] = ['2027-01-02T10:00:00.000Z', '2027-02-02T10:00:00.000Z'];
    for (const [n, until] of [first, second].entries()) {
      await db.query("INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, seller_id, seller_minor, details, status, environment, partner, client_key, created_at) VALUES ($1, $2, 'app', $3, 'App', 499, 'USD', $5, 449, '{}', 'paid', 'test', 'test', $1, $4)", [`pay-m${n}`, kofi.userId, id, clock.toISOString(), d.userId]);
      await db.query("INSERT INTO pay_owned (order_id, user_id, kind, item_id, at, until) VALUES ($1, $2, 'app', $3, $4, $5)", [`pay-m${n}`, kofi.userId, id, clock.toISOString(), until]);
      await fulfilApp(ctx(), { userId: kofi.userId, appId: id, amount: 499, currency: 'USD', paymentRef: `pay-m${n}`, until: new Date(until) });
    }
    const install = async () => (await get(kofi, `/v1/store/apps/${id}`)).json().app.install;
    expect((await install()).paidUntil).toBe(second);
    expect((await send(kofi, `/v1/store/apps/${id}/refund`)).json()).toEqual({ ok: true });
    expect(await install()).toMatchObject({ paidUntil: first, mayUse: true });
    expect((await send(kofi, `/v1/store/apps/${id}/refund`)).json()).toEqual({ ok: true });
    expect((await get(kofi, '/v1/store/mine')).json().items).toEqual([]);
  });

  it('a developer may ask less in some places, never more than that place’s band', async () => {
    const d = await maker('dev.ten');
    const make = (bands: object) => send(d, '/v1/store/making/apps', { kind: 'mini-app', category: 'tools', price: { amount: 999, way: 'once', bands } });
    expect((await make({ D: priceIn(999, 'D') + 1 })).json().field).toBe('price');
    expect((await make({ D: 99 })).json().app.price).toEqual({ amount: 999, way: 'once', trialDays: 0, bands: { D: 99 } });
  });

  it('a trial is free, had once, told of 3 days before its end, and never charges by itself', async () => {
    const [d, s, kofi] = [await maker('dev.trial'), await staffer('staff.trial'), await member('kofi')];
    const id = await listed(d, s, { price: { amount: 499, way: 'monthly', trialDays: 7 } });
    expect((await send(kofi, `/v1/store/apps/${id}/add`, { trial: true })).statusCode).toBe(200);
    later(3);
    expect((await sweepStore(ctx())).trials).toBe(0);
    later(1);
    expect((await sweepStore(ctx())).trials).toBe(1);
    expect(await kinds(kofi)).toEqual(['app-access']);
    later(3.1);
    expect((await get(kofi, `/v1/store/apps/${id}/run`)).statusCode).toBe(404);
    expect((await db.query('SELECT 1 FROM market_orders')).length).toBe(0);
    await send(kofi, `/v1/store/apps/${id}/remove`);
    expect((await send(kofi, `/v1/store/apps/${id}/add`, { trial: true })).statusCode).toBe(409);
  });

  it('reviews come only from people who used it a day, show no name, and stars show from 10', async () => {
    const [d, s, kofi] = [await maker('dev.review'), await staffer('staff.review'), await member('kofi')];
    const id = await listed(d, s);
    await send(kofi, `/v1/store/apps/${id}/add`);
    await send(kofi, `/v1/store/apps/${id}/opened`);
    expect((await send(kofi, `/v1/store/apps/${id}/review`, { stars: 5 })).statusCode).toBe(403);
    later(2);
    expect((await send(kofi, `/v1/store/apps/${id}/review`, { stars: 5, words: 'Write to me on +233 24 123 4567' })).json().field).toBe('words');
    expect((await send(kofi, `/v1/store/apps/${id}/review`, { stars: 5, words: 'Made practising Twi fun.' })).statusCode).toBe(200);
    expect((await send(d, `/v1/store/apps/${id}/review`, { stars: 5 })).statusCode).toBe(403);
    const seen = (await get(d, `/v1/store/apps/${id}`)).json().app;
    expect(seen).toMatchObject({ stars: null, reviews: null, reviewList: [{ stars: 5, usedDays: 2, words: 'Made practising Twi fun.', mine: false }] });
    expect(JSON.stringify(seen.reviewList)).not.toMatch(/kofi|usr_/);
    const rid = seen.reviewList[0].id;
    expect((await send(d, `/v1/store/apps/${id}/reviews/${rid}/reply`, { words: 'Thank you!' })).statusCode).toBe(200);
    expect((await send(d, `/v1/store/apps/${id}/reviews/${rid}/reply`, { words: 'Again' })).statusCode).toBe(409);
    for (let n = 0; n < 9; n++) {
      const u = `usr_many${n}`;
      await db.query('INSERT INTO users (id, created_at) VALUES ($1, now())', [u]);
      await db.query('INSERT INTO store_reviews (id, app_id, user_id, stars, used_days, at) VALUES ($1, $2, $3, 4, 3, now())', [`arv_${n}`, id, u]);
    }
    expect((await get(kofi, `/v1/store/apps/${id}`)).json().app).toMatchObject({ stars: 4.1, reviews: 10 });
  });

  it('switched off by safety: nobody can open it, everyone reads why, and held payments go back', async () => {
    const [d, s, kofi] = [await maker('dev.off'), await staffer('staff.off'), await member('kofi')];
    const id = await listed(d, s, { price: { amount: 999, way: 'once' } });
    await fulfilApp(ctx(), { userId: kofi.userId, appId: id, amount: 999, currency: 'USD', paymentRef: 'pay-off' });
    await send(kofi, `/v1/store/apps/${id}/report`, { reason: 'scam' });
    expect((await get(s, '/internal/v1/store/find')).json().items).toMatchObject([{ id, reasons: ['scam'] }]);
    expect((await send(s, `/internal/v1/store/apps/${id}/off`, { reason: 'It asked people for their passwords.' })).json()).toEqual({ ok: true, refunds: 1 });
    expect((await get(kofi, `/v1/store/apps/${id}/run`)).statusCode).toBe(404);
    expect((await get(kofi, '/v1/store')).json().items).toEqual([]);
    expect((await get(kofi, '/v1/store/mine')).json().items[0]).toMatchObject({ running: false, offReason: 'It asked people for their passwords.' });
    expect(await kinds(kofi)).toContain('app-off');
    expect((await db.query<{ money: string }>('SELECT money FROM market_orders'))[0]!.money).toBe('refund');
    // Only a new approval brings it back: the developer's own pause and un-pause don't.
    await send(d, `/v1/store/making/apps/${id}/pause`, { on: false });
    expect((await get(kofi, '/v1/store')).json().items).toEqual([]);
  });

  it('orders by language, then Lite and stars, never by money, and hides across a block', async () => {
    const [d, s, kofi] = [await maker('dev.order'), await staffer('staff.order'), await member('kofi')];
    await db.query("UPDATE users SET languages = '{fr}' WHERE id = $1", [kofi.userId]);
    const fr = await listed(d, s, { name: 'Mots du jour', languages: ['fr'], lite: false });
    later(0.01);
    const en = await listed(d, s, { name: 'Word of the day', languages: ['en'] });
    const ids = async (q = '') => (await get(kofi, `/v1/store${q}`)).json().items.map((x: { id: string }) => x.id);
    expect(await ids()).toEqual([fr, en]);
    expect(await ids('?q=day')).toEqual([en]);
    expect(await ids('?category=business')).toEqual([]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [kofi.userId, d.userId]).catch(async () => db.query("INSERT INTO blocks (id, blocker_id, blocked_id, created_at) VALUES ('blk_1', $1, $2, now())", [kofi.userId, d.userId]));
    expect(await ids()).toEqual([]);
  });
});

describe('YuhStore on yuhshi.com', () => {
  it('shows an approved app with what it may ask for, listed only when its developer says so, and says it is gone once switched off', async () => {
    const [d, s] = [await maker('dev.site'), await staffer('staff.site')];
    const id = await listed(d, s);
    const code = (await db.query<{ code: string }>('SELECT code FROM store_apps WHERE id = $1', [id]))[0]!.code;
    const open = async (url: string) => (await app.inject({ url: `/v1/public/${url}` }));
    const page = (await open(`items/app/${code}`)).json();
    expect(page).toMatchObject({ index: false, canonical: `/apps/phrasequest-${code}`, thing: { title: 'PhraseQuest', category: 'learning', appKind: 'mini-app', free: true, pictures: [] } });
    expect(JSON.stringify(page)).not.toMatch(/stars|reviews|people|code_key|secret|userId/);
    expect((await open(`shop/app/${code}/pictures/${page.thing.icon}`)).headers['content-type']).toBe('image/webp');
    expect((await open('shop/app')).json().items).toEqual([]);
    expect((await send(d, `/v1/shop/app/${id}/on-site`, { on: true }, 'PUT')).json()).toMatchObject({ on: true, link: `https://yuhshi.com/apps/phrasequest-${code}` });
    expect((await open('shop/app?category=learning')).json().items).toMatchObject([{ code }]);
    expect((await open('shop/app?category=tools')).json().items).toEqual([]);
    await db.query('UPDATE store_apps SET off_at = now() WHERE id = $1', [id]);
    expect((await open(`items/app/${code}`)).statusCode).toBe(410);
  });
});

describe('a mini app shown to everyone in a G-YuhGo (registers/store.v1.json together)', () => {
  const room = async (host: T, ...people: T[]) => {
    await db.query("INSERT INTO go_rooms (id, host_id, started_at) VALUES ('rom_1', $1, now())", [host.userId]);
    for (const p of [host, ...people]) await db.query("INSERT INTO go_room_people (room_id, user_id, state, invited_at) VALUES ('rom_1', $1, 'in', now())", [p.userId]);
  };
  const at = '/v1/store/together/rom_1';
  const shown = async (w: T) => (await get(w, at)).json().shown;
  const run = async (w: T, id: string) => (await get(w, `/v1/store/apps/${id}/run`)).statusCode;
  const seats = async () => (await db.query<{ seat: number }>('SELECT seat FROM store_shown_people ORDER BY seat')).map((x) => x.seat);
  async function set(way: string, over: Record<string, unknown> = {}) {
    const [d, s, ama, kofi, esi, ben] = [await maker('dev.one'), await staffer('staff.one'), await member('ama'), await member('kofi'), await member('esi'), await member('ben')];
    const id = await listed(d, s, { together: way, ...over });
    await send(ama, `/v1/store/apps/${id}/add`);
    await room(kofi, ama, esi);
    return { id, d, s, ama, kofi, esi, ben };
  }

  it('is tried as two people before it is approved, is off unless its developer says so, and only for mini apps', async () => {
    const [d, s] = [await maker('dev.one'), await staffer('staff.one')];
    const id = await built(d, { together: 'everyone' });
    await send(d, `/v1/store/making/apps/${id}/send`);
    expect((await send(s, `/internal/v1/store/apps/${id}`, { approve: true, checks: S.checks })).statusCode).toBe(422);
    expect((await yes(s, id)).json()).toEqual({ ok: true });
    expect((await get(d, `/v1/store/apps/${id}`)).json().app.together).toBe('everyone');
    const plain = await built(d, { name: 'Word cards' });
    expect((await db.query<{ together: string }>('SELECT together FROM store_apps WHERE id = $1', [plain]))[0]!.together).toBe('no');
    expect((await send(d, '/v1/store/making/apps', { kind: 'connected-app', category: 'learning', name: 'TutorBridge', together: 'everyone' })).json()).toMatchObject({ ok: false, field: 'together' });
  });

  it('everyone in the call can join and open it, nobody else, and someone without it gets nothing of theirs into it', async () => {
    const { id, ama, kofi, esi, ben } = await set('everyone', { price: { free: true } });
    expect(await shown(kofi)).toBeNull();
    expect((await send(esi, at, { app: id })).statusCode).toBe(404);
    expect((await send(ama, at, { app: id })).json().shown).toMatchObject({ app: { id, name: 'PhraseQuest' }, by: ama.userId, seat: 1, mayStop: true });
    // Not joined: they read who shows what, never who joined.
    expect(await shown(esi)).toMatchObject({ seat: null, people: [], mayStop: false, needsApp: false });
    expect(await run(esi, id)).toBe(404);
    expect((await send(esi, `${at}/join`)).json().shown).toMatchObject({ seat: 2, people: [{ userId: ama.userId, seat: 1 }, { userId: esi.userId, seat: 2 }] });
    expect(await run(esi, id)).toBe(200);
    expect((await use(esi, id, 'save', { a: 1 })).ok).toBe(false);
    expect(await db.query('SELECT 1 FROM store_installs WHERE user_id = $1', [esi.userId])).toHaveLength(0);
    // Not in the call: as if there were no such call.
    expect((await get(ben, at)).statusCode).toBe(404);
    expect((await send(ben, `${at}/join`)).statusCode).toBe(404);
    expect(await run(ben, id)).toBe(404);
    // One at a time.
    expect((await send(ama, at, { app: id })).statusCode).toBe(409);
    // Only who shows it, or the host, stops it for everyone.
    expect((await send(esi, `${at}/stop`)).statusCode).toBe(403);
    expect((await shown(kofi)).mayStop).toBe(true);
    expect((await send(kofi, `${at}/stop`)).json()).toEqual({ ok: true, shown: null });
    expect(await run(esi, id)).toBe(404);
    expect(await seats()).toEqual([]);
  });

  it('for people who have it: anyone else reads that they need it', async () => {
    const { id, ama, esi } = await set('owners');
    await send(ama, at, { app: id });
    expect((await shown(esi)).needsApp).toBe(true);
    expect((await send(esi, `${at}/join`)).statusCode).toBe(403);
    await send(esi, `/v1/store/apps/${id}/add`);
    expect((await shown(esi)).needsApp).toBe(false);
    expect((await send(esi, `${at}/join`)).json().shown.seat).toBe(2);
  });

  it('refuses an app that isn’t made for it', async () => {
    const { id, ama } = await set('no');
    expect((await send(ama, at, { app: id })).statusCode).toBe(403);
  });

  it('a free seat is given again; it ends when the person showing it leaves, the last one closes it, the app stops or the call ends', async () => {
    const { id, d, ama, kofi, esi } = await set('everyone');
    const show = async () => { expect((await send(ama, at, { app: id })).statusCode).toBe(200); await send(esi, `${at}/join`); await send(kofi, `${at}/join`); };
    await show();
    await send(esi, `${at}/leave`);
    expect(await seats()).toEqual([1, 3]);
    await send(esi, `${at}/join`);
    expect(await seats()).toEqual([1, 2, 3]);
    // Closing their own copy leaves it on for the others; the last one ends it.
    await send(ama, `${at}/leave`);
    expect((await shown(esi)).seat).toBe(2);
    await send(esi, `${at}/leave`);
    expect((await send(kofi, `${at}/leave`)).json().shown).toBeNull();
    await show();
    await db.query("UPDATE go_room_people SET state = 'left' WHERE user_id = $1", [esi.userId]);
    expect((await shown(kofi)).people).toHaveLength(2);
    expect(await run(esi, id)).toBe(404);
    await db.query("UPDATE go_room_people SET state = 'left' WHERE user_id = $1", [ama.userId]);
    expect(await run(kofi, id)).toBe(404);
    expect(await shown(kofi)).toBeNull();
    await db.query("UPDATE go_room_people SET state = 'in'");
    await show();
    await db.query('UPDATE store_apps SET off_at = now() WHERE id = $1', [id]);
    expect(await shown(kofi)).toBeNull();
    await db.query('UPDATE store_apps SET off_at = NULL WHERE id = $1', [id]);
    await show();
    await db.query('UPDATE go_rooms SET ended_at = now()');
    expect((await get(kofi, at)).statusCode).toBe(404);
    await sweepStore(ctx());
    expect(await db.query('SELECT 1 FROM store_shown')).toHaveLength(0);
    void d;
  });
});
