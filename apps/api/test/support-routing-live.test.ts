/** Who gets a ticket: the team of its area, a backup, and who knows the service or the country (owner, 2026-12-25; registers/support.v1.json routing). */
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

const wantTeam = async (id: string) => (await db.query<{ team: string }>("SELECT team FROM support_wants WHERE case_id = $1 AND purpose = 'helper'", [id]))[0]?.team;
describe('who gets it', () => {
  it('language first, then who knows the service, then who knows the country', async () => {
    const ama = await signIn('ama@example.com');
    const [plain, knows, place] = [await helper('Plain'), await helper('Knows'), await helper('Place')];
    await post('/internal/v1/support/me', { services: ['yuhvids', 'nonsense'] }, knows);
    await post('/internal/v1/support/me', { places: ['CM', 'XX'] }, place);
    expect((await live(knows)).me.services).toEqual(['yuhvids']);
    expect((await live(place)).me.places).toEqual(['CM']);
    const c = await open(ama.sessionToken, { details: { country: 'CM' } });
    expect([await rings(plain), await rings(knows), await rings(place)]).toEqual([[], [c.id], []]);
    const d = await open(ama.sessionToken, { service: 'yuhcalls', area: 'camera', details: { country: 'CM' } });
    expect(await rings(place)).toEqual([d.id]);
  });
  it('a country never puts anyone ahead: whoever has waited longest comes first', async () => {
    const [ama, kofi] = [await signIn('ama@example.com'), await signIn('kofi@example.com')];
    const first = await open(ama.sessionToken, { details: { country: 'GH' } });
    clock = new Date(clock.getTime() + 60_000);
    await open(kofi.sessionToken, { details: { country: 'CM' } });
    const place = await helper('Place', { max: 1, status: 'away' });
    await post('/internal/v1/support/me', { places: ['CM'] }, place);
    await post('/internal/v1/support/me', { status: 'here' }, place);
    expect(await rings(place)).toEqual([first.id]);
  });
  it('a break-in goes before an older question, and danger before both', async () => {
    const [ama, kofi, efua] = [await signIn('ama@example.com'), await signIn('kofi@example.com'), await signIn('efua@example.com')];
    const old = await open(ama.sessionToken);
    clock = new Date(clock.getTime() + 60_000);
    const hacked = await open(kofi.sessionToken, { service: 'account', area: 'hacked', words: 'Someone is in my account' });
    clock = new Date(clock.getTime() + 60_000);
    const danger = await open(efua.sessionToken, { words: 'Someone is threatening me and I am scared' });
    const lead = await helper('Aisha', { lead: true, max: 1, status: 'away' });
    await post('/internal/v1/support/me', { status: 'here' }, lead);
    const waiting = ((await live(lead)).lead.waiting as Array<{ id: string }>).map((w) => w.id);
    expect(waiting).toEqual([danger.id, hacked.id, old.id]);
  });
  it('asks the backup team only when the team can’t, and never for payments', async () => {
    const [ama, kofi] = [await signIn('ama@example.com'), await signIn('kofi@example.com')];
    const calls = await helper('Calls', { teams: ['calls'] });
    const a = await open(ama.sessionToken);
    expect(await rings(calls)).toEqual([a.id]);
    await accept(a.id, calls);
    const videos = await helper('Videos', { teams: ['videos'], max: 1 });
    const b = await open(kofi.sessionToken);
    expect(await rings(videos)).toEqual([b.id]);
    await accept(b.id, videos);
    const efua = await signIn('efua@example.com');
    const c = await open(efua.sessionToken);
    expect(await rings(calls)).toEqual([]);
    await later(S.routing.backup.afterMinutes * 60 + 5, calls, videos);
    expect(await rings(calls)).toEqual([c.id]);
    const d = await open(efua.sessionToken, { service: 'yuhwallet', area: 'charged' });
    await later(S.routing.backup.afterMinutes * 60 + 5, calls, videos);
    expect([...(await rings(calls)), ...(await rings(videos))]).not.toContain(d.id);
  });
});

describe('for leads', () => {
  it('tells leads when an area grows, when it may be a fault, and when tickets keep going to another team', async () => {
    const aisha = await helper('Aisha', { lead: true });
    const mercy = await helper('Mercy', { teams: ['payments'] });
    const people = [];
    for (let i = 0; i < 5; i++) people.push(await signIn(`p${i}@example.com`));
    const ids = [];
    for (const p of people) ids.push((await open(p.sessionToken, { service: 'yuhmarket', area: 'refund' })).id);
    expect((await live(aisha)).lead.faults).toEqual([{ topic: 'yuhmarket/refund', n: 5 }]);
    // One line for that area alone: someone with another YuhMarket question doesn't see it.
    expect((await post('/internal/v1/support/known', { topic: 'yuhmarket/refund', on: true }, aisha)).statusCode).toBe(200);
    const other = await open(people[0]!.sessionToken, { service: 'yuhmarket', area: 'selling' });
    expect((await get(`/v1/me/support/${ids[0]}`, people[0]!.sessionToken)).known).toBe(true);
    expect((await get(`/v1/me/support/${other.id}`, people[0]!.sessionToken)).known).toBe(false);
    expect((await get('/v1/me/support', people[0]!.sessionToken)).known).toEqual(['yuhmarket/refund']);
    let r = await get('/internal/v1/support/routes', aisha);
    expect(r.grows).toEqual([{ service: 'yuhmarket', area: 'refund', n: 5, usual: 0 }]);
    expect(r.learns).toEqual([]);
    for (const id of ids) {
      await post(`/internal/v1/support/${id}/pass`, { team: 'payments', words: 'The payment itself failed.' }, aisha);
      for (let i = 0; i < 4 && !(await rings(mercy)).includes(id); i++) await later(30, aisha, mercy);
      await accept(id, mercy);
      await post(`/internal/v1/support/${id}/messages`, { words: 'Your refund is on its way.' }, mercy);
      await post(`/internal/v1/support/${id}/close`, {}, mercy);
    }
    r = await get('/internal/v1/support/routes', aisha);
    expect(r.learns).toEqual([{ service: 'yuhmarket', area: 'refund', from: 'market', to: 'payments', n: 5 }]);
    expect(r.routes.find((x: { service: string; area: string }) => x.service === 'yuhmarket' && x.area === 'refund').team).toBe('market');
  });
});
