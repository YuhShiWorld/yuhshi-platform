/** Tickets go by service and area to the right team (owner, 2026-12-25; registers/support.v1.json routing). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { support as S } from '@yuhshi/registers/support';
import { resetSupportMemory } from '../src/modules/support';
import { assignSupport } from '../src/modules/support-live';
import { buildServer, type AppContext } from '../src/server';
import type { WebAuthn } from '../src/webauthn';

const fakeWebAuthn: WebAuthn = {
  async registrationOptions() {
    const challenge = `reg-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyRegistration({ response, expectedChallenge }) {
    const r = response as { id?: string; challenge?: string };
    return r?.challenge === expectedChallenge && r.id ? { id: r.id, publicKey: 'pk', counter: 0, transports: ['internal'] } : null;
  },
  async authenticationOptions() {
    const challenge = `auth-${Math.random().toString(36).slice(2)}`;
    return { challenge, options: { challenge } };
  },
  async verifyAuthentication({ response, expectedChallenge, passkey }) {
    const r = response as { id?: string; challenge?: string; counter?: number };
    return r?.challenge === expectedChallenge && r.id === passkey.id ? { newCounter: r.counter ?? passkey.counter + 1 } : null;
  },
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let images: TestImageScanner;
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  resetSupportMemory();
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});


const auth = (t?: string) => (t ? { authorization: `Bearer ${t}` } : {});
const get = async (url: string, t?: string) => (await app.inject({ method: 'GET', url, headers: auth(t) })).json();
const post = (url: string, payload: object, t?: string) => app.inject({ method: 'POST', url, payload, headers: auth(t) });
async function signIn(email: string) {
  await post('/v1/auth/email/start', { email });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await post('/v1/auth/email/finish', { token })).json() as { userId: string; sessionToken: string };
}
async function staff(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await post('/v1/passkeys/register/options', {}, first.sessionToken)).json();
  await post('/v1/passkeys/register/verify', { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' }, first.sessionToken);
  const opts = (await post('/v1/auth/passkey/options', {})).json();
  const done = (await post('/v1/auth/passkey/finish', { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{support}', now())", [first.userId]);
  return done.sessionToken as string;
}
const ctx = () => ({ db, now: () => clock, ownerUserIds: [], providers: {}, siteOrigin: 'https://yuhshi.com', files }) as unknown as AppContext;
const later = async (seconds: number, ...beat: string[]) => {
  // Time passes in steps a desk would ask in, so helpers who are there stay there.
  for (let left = seconds; left > 0; left -= 30) {
    clock = new Date(clock.getTime() + Math.min(30, left) * 1000);
    for (const t of beat) await get('/internal/v1/support/live', t);
    await assignSupport(ctx());
  }
};
type Ask = { service?: string; area?: string; item?: string | null; words?: string; lang?: string; details?: object };
const open = async (t: string, more: Ask = {}) => (await post('/v1/me/support', { service: 'yuhvids', area: 'upload', words: 'My video stays at Checking since this morning', lang: 'en', ...more }, t)).json() as { id: string };
/** A helper on the desk: their token, here now. */
async function helper(name: string, o: { langs?: string[]; teams?: string[]; lead?: boolean; max?: number; status?: string } = {}) {
  const token = await staff(`${name.toLowerCase()}@example.com`);
  const r = await post('/internal/v1/support/me', { status: 'away', name, langs: o.langs ?? ['en'], max: o.max ?? 3 }, token);
  expect(r.statusCode).toBe(200);
  await db.query('UPDATE support_helpers SET teams = $2, lead = $3 WHERE name = $1', [name, o.teams ?? [], o.lead ?? false]);
  await post('/internal/v1/support/me', { status: o.status ?? 'here' }, token);
  return token;
}
const live = (t: string) => get('/internal/v1/support/live', t);
const rings = async (t: string) => (await live(t)).offers.map((o: { id: string }) => o.id) as string[];
const accept = (id: string, t: string) => post(`/internal/v1/support/${id}/accept`, {}, t);

const row = async (id: string) => (await db.query<{ topic: string; team: string; service: string; area: string; fast: boolean; item: { title: string } | null }>('SELECT topic, team, service, area, fast, item FROM support_cases WHERE id = $1', [id]))[0]!;
const wantTeam = async (id: string) => (await db.query<{ team: string }>("SELECT team FROM support_wants WHERE case_id = $1 AND purpose = 'helper'", [id]))[0]?.team;
async function market(buyer: string, seller: string, title = 'Kente pattern pack') {
  const id = `mor_${Math.random().toString(36).slice(2)}`;
  const cols = (await db.query<{ column_name: string; data_type: string }>("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'market_orders' AND is_nullable = 'NO' AND column_default IS NULL"));
  const known: Record<string, unknown> = { id, number: `YM-${id.slice(4, 10).toUpperCase()}`, kind: 'listing', buyer_id: buyer, seller_id: seller, title, step: 'placed', created_at: clock.toISOString() };
  const value = (c: { column_name: string; data_type: string }) => known[c.column_name] ?? (c.data_type === 'integer' ? 100 : c.data_type.startsWith('timestamp') ? clock.toISOString() : c.data_type === 'text' ? `x-${id}` : c.data_type === 'jsonb' ? '{}' : false);
  await db.query(`INSERT INTO market_orders (${cols.map((c) => c.column_name).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map(value));
  return id;
}

describe('service, area and team', () => {
  it('sends each area to its team, keeps the topic for what is built on it, and refuses what does not exist', async () => {
    const ama = await signIn('ama@example.com');
    const a = await open(ama.sessionToken, { service: 'yuhmarket', area: 'payout' });
    expect(await row(a.id)).toMatchObject({ topic: 'market', team: 'payments', service: 'yuhmarket', area: 'payout', fast: true });
    expect(await wantTeam(a.id)).toBe('payments');
    const b = await open(ama.sessionToken, { service: 'yuhcart', area: 'broken' });
    expect(await row(b.id)).toMatchObject({ topic: 'cart', team: 'cart', fast: false });
    for (const bad of [{ service: 'yuhmarket', area: 'hacked' }, { service: 'nowhere', area: 'broken' }, { service: 'yuhmarket' }]) expect((await post('/v1/me/support', { ...bad, words: 'Help me please', lang: 'en' }, ama.sessionToken)).statusCode, JSON.stringify(bad)).toBe(422);
    // Danger goes to safety whatever was chosen; an app from before still sends a topic.
    const c = await open(ama.sessionToken, { service: 'yuhmarket', area: 'order', words: 'The seller is threatening me and I am scared' });
    expect(await wantTeam(c.id)).toBe('safety');
    expect((await post('/v1/me/support', { topic: 'videos', words: 'Old app', lang: 'en' }, ama.sessionToken)).statusCode).toBe(201);
    const list = await get('/v1/me/support', ama.sessionToken);
    expect(list.cases.map((x: { service: string | null }) => x.service).sort()).toEqual(['yuhcart', 'yuhmarket', 'yuhmarket', null].sort());
  });
  it('works for someone who is not signed in, with the names in their language', async () => {
    const h = await get('/v1/public/help?lang=en');
    expect(h.services.find((s: { id: string }) => s.id === 'yuhmarket').areas.map((a: { name: string }) => a.name)).toContain('A refund');
    expect(JSON.stringify(h.services)).not.toMatch(/support\./);
    expect((await post('/v1/public/support', { service: 'account', area: 'code', words: 'No code comes', lang: 'en' })).statusCode).toBe(201);
    expect((await db.query<{ team: string }>('SELECT team FROM support_cases'))[0]!.team).toBe('account');
    expect((await post('/v1/public/support', { service: 'account', area: 'refund', words: 'No code comes', lang: 'en' })).statusCode).toBe(422);
  });
  it('adds only a thing of the person’s own', async () => {
    const [ama, kofi, eve] = [await signIn('ama@example.com'), await signIn('kofi@example.com'), await signIn('eve@example.com')];
    const id = await market(ama.userId, kofi.userId);
    const url = '/v1/me/support/items?service=yuhmarket&area=refund';
    expect((await get(url, ama.sessionToken)).items).toMatchObject([{ id, title: 'Kente pattern pack', kind: 'order' }]);
    expect((await get(url, kofi.sessionToken)).items).toHaveLength(1);
    expect((await get(url, eve.sessionToken)).items).toEqual([]);
    expect((await get('/v1/me/support/items?service=yuhmarket&area=howTo', ama.sessionToken)).items).toEqual([]);
    // The order they came from is in the list even when newer ones fill it, and never somebody else's.
    for (let i = 0; i < S.routing.items.show; i++) { clock = new Date(clock.getTime() + 1000); await market(ama.userId, kofi.userId, `Newer ${i}`); }
    expect((await get(url, ama.sessionToken)).items.map((i: { id: string }) => i.id)).not.toContain(id);
    expect((await get(`${url}&item=${id}`, ama.sessionToken)).items[0].id).toBe(id);
    expect((await get(`${url}&item=${id}`, eve.sessionToken)).items).toEqual([]);
    const c = await open(ama.sessionToken, { service: 'yuhmarket', area: 'refund', item: id });
    expect((await row(c.id)).item!.title).toBe('Kente pattern pack');
    expect((await post('/v1/me/support', { service: 'yuhmarket', area: 'refund', item: id, words: 'x', lang: 'en' }, eve.sessionToken)).statusCode).toBe(422);
  });
  it('the person corrects it while they wait, and it moves to the right team; never once a helper is there', async () => {
    const ama = await signIn('ama@example.com');
    const mercy = await helper('Mercy', { teams: ['payments'] });
    const c = await open(ama.sessionToken);
    expect(await rings(mercy)).toEqual([]);
    expect((await post(`/v1/me/support/${c.id}/about`, { service: 'yuhwallet', area: 'charged' }, ama.sessionToken)).statusCode).toBe(200);
    expect(await rings(mercy)).toEqual([c.id]);
    await accept(c.id, mercy);
    expect((await post(`/v1/me/support/${c.id}/about`, { service: 'yuhvids', area: 'upload' }, ama.sessionToken)).statusCode).toBe(409);
    const eve = await signIn('eve@example.com');
    expect((await post(`/v1/me/support/${c.id}/about`, { service: 'yuhvids', area: 'upload' }, eve.sessionToken)).statusCode).toBe(404);
    // The person never sees who sorted what.
    expect(JSON.stringify((await get(`/v1/me/support/${c.id}`, ama.sessionToken)).events)).not.toContain('sorted');
  });
});

describe('the desk', () => {
  it('finds tickets by service, area, language and country, and says how many wait for each', async () => {
    const john = await helper('John', { status: 'away' });
    for (let i = 0; i < 6; i++) {
      const p = await signIn(`p${i}@example.com`);
      await open(p.sessionToken, i < 5 ? { service: 'yuhmarket', area: 'refund', details: { country: 'CM' } } : { lang: 'fr' });
    }
    const n = async (q: string) => (await get(`/internal/v1/support?state=open&${q}`, john)).cases.length;
    expect([await n(''), await n('service=yuhmarket'), await n('service=yuhmarket&area=order'), await n('area=refund&country=CM'), await n('lang=fr'), await n('country=GH')]).toEqual([6, 5, 0, 5, 1, 0]);
    const t = await get('/internal/v1/support/totals', john);
    expect(t.byService).toEqual([{ id: 'yuhmarket', n: 5 }, { id: 'other', n: 1 }]);
    expect(t.byArea[0]).toEqual({ id: 'yuhmarket/refund', n: 5 });
  });
  it('a helper corrects a ticket: waiting, it moves; in a chat, the chat stays', async () => {
    const ama = await signIn('ama@example.com');
    const [john, mercy] = [await helper('John'), await helper('Mercy', { teams: ['payments'] })];
    const c = await open(ama.sessionToken);
    await accept(c.id, john);
    const r = await post(`/internal/v1/support/${c.id}/about`, { service: 'yuhwallet', area: 'charged' }, john);
    expect(r.json().team).toBe('payments');
    expect(await rings(mercy)).toEqual([]);
    expect((await get(`/internal/v1/support/${c.id}`, john))).toMatchObject({ service: 'yuhwallet', area: 'charged', taken: 'you' });
    const d = await open(ama.sessionToken, { service: 'yuhspace', area: 'joining' });
    await post(`/internal/v1/support/${d.id}/skip`, {}, john);
    await post(`/internal/v1/support/${d.id}/about`, { service: 'yuhpass', area: 'plan' }, john);
    expect(await rings(mercy)).toEqual([d.id]);
    expect((await post(`/internal/v1/support/${c.id}/about`, { service: 'yuhpass', area: 'hacked' }, john)).statusCode).toBe(422);
  });
  it('only a lead changes where an area goes; what waits follows, and it can go back', async () => {
    const ama = await signIn('ama@example.com');
    const c = await open(ama.sessionToken, { service: 'yuhmarket', area: 'file' });
    const john = await helper('John', { status: 'away' });
    const aisha = await helper('Aisha', { lead: true, status: 'away' });
    const set = (body: object, t: string) => post('/internal/v1/support/routes', { service: 'yuhmarket', area: 'file', ...body }, t);
    expect((await set({ team: 'learning' }, john)).statusCode).toBe(403);
    expect((await set({ team: 'nowhere' }, aisha)).statusCode).toBe(422);
    expect((await set({ team: 'payments', backup: 'videos' }, aisha)).statusCode).toBe(422);
    expect((await set({ team: 'learning', backup: 'videos' }, aisha)).statusCode).toBe(200);
    expect(await wantTeam(c.id)).toBe('learning');
    const one = async () => (await get('/internal/v1/support/routes', aisha)).routes.find((r: { service: string; area: string }) => r.service === 'yuhmarket' && r.area === 'file');
    expect(await one()).toMatchObject({ team: 'learning', backup: 'videos', changed: true });
    await set({}, aisha);
    expect(await one()).toMatchObject({ team: 'market', changed: false });
    expect(await wantTeam(c.id)).toBe('market');
  });
});
