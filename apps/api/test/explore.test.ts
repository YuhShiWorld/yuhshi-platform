/** YuhExplore on the server (build session M4; registers/explore.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { giveSeat, seatPrice } from '../src/modules/explore';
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
let told: { url: string; body: unknown; auth: string }[];

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  told = [];
  const vault = new MemoryVault();
  await vault.put('rooms/test/api', 'https://rooms.test');
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
    vault,
    // The group server's admin calls are recorded, never sent.
    httpFetch: async (url, init) => {
      told.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')), auth: String((init?.headers as Record<string, string>)?.authorization ?? '') });
      return new Response('{}', { status: 200 });
    },
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function member(email: string, username: string) {
  const who = await signIn(email);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${username} Real`, displayName: username } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(who.sessionToken), payload: { method: 'mobile-network' } })).json();
  age.set(age.lastRef(), 'adult');
  await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(who.sessionToken) });
  return who;
}

async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function person(email: string, username: string, country: string, extra: { gender?: string; plan?: string; languages?: string[] } = {}) {
  const who = await member(email, username);
  await inCountry(who.sessionToken, country);
  if (extra.gender) await app.inject({ method: 'PUT', url: '/v1/me/gender', headers: auth(who.sessionToken), payload: { gender: extra.gender } });
  if (extra.plan) await db.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [who.userId, extra.plan]);
  if (extra.languages) await db.query('UPDATE users SET languages = $2 WHERE id = $1', [who.userId, extra.languages]);
  // Old enough accounts, unless a test says otherwise.
  await db.query("UPDATE users SET created_at = '2026-10-01' WHERE id = $1", [who.userId]);
  return who;
}
const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, clock.toISOString()]);
const later = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: `/v1/explore/${url}`, headers: auth(t), payload }).then((r) => r.json());
const put = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'PUT', url: `/v1/explore/${url}`, headers: auth(t), payload }).then((r) => r.json());
const get = (t: string, url: string) => app.inject({ method: 'GET', url: `/v1/explore/${url}`, headers: auth(t) }).then((r) => r.json());
const list = (t: string, q = '') => get(t, `experiences${q}`).then((r) => r.experiences);
const cook = { title: 'Jollof from my kitchen', about: 'Cook along with me in Accra.', kind: 'cook-along', place: 'GH', language: 'en', minutes: 60, groupSize: 2, ready: ['Rice', 'Tomatoes'], priceCents: null, audience: 'public' };
const offer = async (t: string, extra: Record<string, unknown> = {}) => (await post(t, 'experiences', { ...cook, startsAt: later(120), ...extra })).experience;

describe('YuhExplore', () => {
  it('any age-checked adult hosts; the form says which field is wrong, and contact details are refused', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const young = await signIn('young@example.com');
    expect(await post(young.sessionToken, 'experiences', { ...cook, startsAt: later(120) })).toMatchObject({ ok: false, code: 'ageCheckNeeded' });
    const t = ama.sessionToken;
    for (const [bad, field] of [[{ title: 'x' }, 'title'], [{ kind: 'safari' }, 'kind'], [{ groupSize: 10 }, 'groupSize'], [{ minutes: 7 }, 'minutes'], [{ priceCents: 50 }, 'priceCents'], [{ startsAt: later(5) }, 'startsAt'], [{ about: 'Call me on +233 24 123 4567' }, 'about'], [{ ready: Array(9).fill('Rice') }, 'ready']] as const)
      expect(await post(t, 'experiences', { ...cook, startsAt: later(120), ...bad })).toMatchObject({ ok: false, field });
    const x = await offer(t);
    expect(x).toMatchObject({ title: 'Jollof from my kitchen', youHost: true, ready: ['Rice', 'Tomatoes'], priceCents: null, groupSize: 2 });
    expect(x.sessions).toHaveLength(1);
    // Nobody hosts two at once.
    expect(await post(t, `experiences/${x.id}/sessions`, { startsAt: later(150) })).toMatchObject({ ok: false, code: 'conflict', field: 'startsAt' });
    expect((await post(t, `experiences/${x.id}/sessions`, { startsAt: later(180) })).experience.sessions).toHaveLength(2);
  });

  it('booking: soonest first, full said in words, never a number for a guest; the host sees who booked', async () => {
    const [ama, kofi, ana, li] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH'), await person('ana@example.com', 'ana.souza', 'BR'), await person('li@example.com', 'li.wei', 'CN')];
    const x = await offer(ama.sessionToken);
    const s = x.sessions[0].id;
    expect((await list(kofi.sessionToken, '?kind=cook-along&place=GH')).map((e: { id: string }) => e.id)).toEqual([x.id]);
    expect(await list(kofi.sessionToken, '?kind=workshop')).toEqual([]);
    // Your own are under Hosting, not among what you can book.
    expect(await list(ama.sessionToken)).toEqual([]);
    expect(await list(ama.sessionToken, '?view=hosting')).toHaveLength(1);
    expect((await post(kofi.sessionToken, `sessions/${s}/book`)).experience.sessions[0]).toMatchObject({ booked: true, guests: null });
    // Two people at the same moment for the last place: one gets it.
    const both = await Promise.all([post(ana.sessionToken, `sessions/${s}/book`), post(li.sessionToken, `sessions/${s}/book`)]);
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    const late = both[0].ok ? li : ana;
    const seen = (await get(late.sessionToken, `experiences/${x.id}`)).experience;
    expect(seen.sessions[0]).toMatchObject({ full: true, booked: false, guests: null });
    expect((await get(ama.sessionToken, `experiences/${x.id}`)).experience.sessions[0].guests).toHaveLength(2);
    expect(await list(kofi.sessionToken, '?view=booked')).toHaveLength(1);
    // A block, either way, frees the place and hides everything.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect(await get(kofi.sessionToken, `experiences/${x.id}`)).toMatchObject({ ok: false, code: 'notFound' });
    expect(await list(kofi.sessionToken, '?view=booked')).toEqual([]);
    expect(await post(late.sessionToken, `sessions/${s}/book`)).toMatchObject({ ok: true });
  });

  it('Keep ups only is seen by people who keep up both ways', async () => {
    const [ama, kofi] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH')];
    const x = await offer(ama.sessionToken, { audience: 'keep-ups' });
    expect(await list(kofi.sessionToken)).toEqual([]);
    await keepUp(ama.userId, kofi.userId);
    expect(await get(kofi.sessionToken, `experiences/${x.id}`)).toMatchObject({ ok: false });
    await keepUp(kofi.userId, ama.userId);
    expect(await list(kofi.sessionToken)).toHaveLength(1);
  });

  it('a guest moves to another time or gives up the place; a full time leaves the old place as it was', async () => {
    const [ama, kofi, ana] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH'), await person('ana@example.com', 'ana.souza', 'BR')];
    const x = await offer(ama.sessionToken, { groupSize: 1 });
    const [a, b] = (await post(ama.sessionToken, `experiences/${x.id}/sessions`, { startsAt: later(300) })).experience.sessions.map((s: { id: string }) => s.id);
    await post(kofi.sessionToken, `sessions/${a}/book`);
    await post(ana.sessionToken, `sessions/${b}/book`);
    expect(await post(kofi.sessionToken, `sessions/${a}/move`, { to: b })).toMatchObject({ ok: false, code: 'conflict' });
    expect((await get(kofi.sessionToken, `experiences/${x.id}`)).experience.sessions.map((s: { booked: boolean }) => s.booked)).toEqual([true, false]);
    await post(ana.sessionToken, `sessions/${b}/book`, { on: false });
    expect((await post(kofi.sessionToken, `sessions/${a}/move`, { to: b })).experience.sessions.map((s: { booked: boolean }) => s.booked)).toEqual([false, true]);
    expect(await post(ana.sessionToken, `sessions/${a}/book`)).toMatchObject({ ok: true });
  });

  it('what people booked is kept: length and price wait, the group never shrinks below them, and stopping cancels every time', async () => {
    const [ama, kofi, ana] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH'), await person('ana@example.com', 'ana.souza', 'BR')];
    const x = await offer(ama.sessionToken);
    const s = x.sessions[0].id;
    await post(kofi.sessionToken, `sessions/${s}/book`);
    await post(ana.sessionToken, `sessions/${s}/book`);
    expect(await put(ama.sessionToken, `experiences/${x.id}`, { ...cook, minutes: 90 })).toMatchObject({ ok: false, field: 'minutes' });
    expect(await put(ama.sessionToken, `experiences/${x.id}`, { ...cook, priceCents: 500 })).toMatchObject({ ok: false, field: 'priceCents' });
    expect(await put(ama.sessionToken, `experiences/${x.id}`, { ...cook, groupSize: 1 })).toMatchObject({ ok: false, field: 'groupSize' });
    expect((await put(ama.sessionToken, `experiences/${x.id}`, { ...cook, title: 'Jollof, slowly' })).experience.title).toBe('Jollof, slowly');
    expect(await put(kofi.sessionToken, `experiences/${x.id}`, cook)).toMatchObject({ ok: false, code: 'forbidden' });
    expect((await put(ama.sessionToken, `sessions/${s}`, { startsAt: later(240) })).experience.sessions[0].startsAt).toBe(later(240));
    await app.inject({ method: 'DELETE', url: `/v1/explore/experiences/${x.id}`, headers: auth(ama.sessionToken) });
    // The person who booked still sees that it was cancelled; nobody else finds it.
    expect((await list(kofi.sessionToken, '?view=booked'))[0]).toMatchObject({ closed: true, sessions: [{ cancelled: true, booked: true }] });
    expect(await list(kofi.sessionToken)).toEqual([]);
    expect(await post(kofi.sessionToken, `sessions/${s}/book`, { on: false })).toMatchObject({ ok: true });
  });

  it('a paid place comes only from a confirmed payment', async () => {
    const [ama, kofi, ana] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH'), await person('ana@example.com', 'ana.souza', 'BR')];
    const x = await offer(ama.sessionToken, { priceCents: 1500, groupSize: 1 });
    const s = x.sessions[0].id;
    expect(await post(kofi.sessionToken, `sessions/${s}/book`)).toMatchObject({ ok: false });
    expect(await seatPrice(db, kofi.userId, s, clock)).toMatchObject({ cents: 1500, hostId: ama.userId });
    expect(await seatPrice(db, ama.userId, s, clock)).toBeNull();
    expect(await giveSeat(db, kofi.userId, s, true, clock)).toBe('given');
    expect(await seatPrice(db, ana.userId, s, clock)).toBeNull();
    expect(await giveSeat(db, ana.userId, s, true, clock)).toBe('full');
    // Given back through the order, never by a tap that would forget the money.
    expect(await post(kofi.sessionToken, `sessions/${s}/book`, { on: false })).toMatchObject({ ok: false });
  });

  it('the room: opened from 15 minutes before, guests only watch until they say yes, and the host can take someone out', async () => {
    const [ama, kofi, ana] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH'), await person('ana@example.com', 'ana.souza', 'BR')];
    const s = (await offer(ama.sessionToken)).sessions[0].id;
    await post(kofi.sessionToken, `sessions/${s}/book`);
    expect(await post(ama.sessionToken, `sessions/${s}/start`)).toMatchObject({ ok: false, code: 'conflict' });
    clock = new Date(clock.getTime() + 110 * 60_000);
    expect(await post(kofi.sessionToken, `sessions/${s}/enter`)).toMatchObject({ ok: false });
    expect((await post(ama.sessionToken, `sessions/${s}/start`)).room).toMatchObject({ live: true, youAreHost: true, youOnStage: true });
    expect(await post(ana.sessionToken, `sessions/${s}/enter`)).toMatchObject({ ok: false, code: 'forbidden' });
    expect((await post(kofi.sessionToken, `sessions/${s}/enter`)).room).toMatchObject({ youOnStage: false, inRoom: null });
    expect(await get(kofi.sessionToken, `sessions/${s}/pass`)).toMatchObject({ ok: true, speaks: false });
    await post(kofi.sessionToken, `sessions/${s}/hand`, { up: true });
    expect((await get(ama.sessionToken, `sessions/${s}/room`)).room.hands).toHaveLength(1);
    await post(ama.sessionToken, `sessions/${s}/stage`, { userId: kofi.userId, action: 'invite' });
    expect(await get(kofi.sessionToken, `sessions/${s}/pass`)).toMatchObject({ speaks: false });
    expect((await post(kofi.sessionToken, `sessions/${s}/stage/answer`, { yes: true })).room.youOnStage).toBe(true);
    expect(await get(kofi.sessionToken, `sessions/${s}/pass`)).toMatchObject({ speaks: true });
    // It has started: the place can't be moved or given up, but leaving is always open.
    expect(await post(kofi.sessionToken, `sessions/${s}/book`, { on: false })).toMatchObject({ ok: false });
    await post(ama.sessionToken, `sessions/${s}/remove`, { userId: kofi.userId });
    expect(await post(kofi.sessionToken, `sessions/${s}/enter`)).toMatchObject({ ok: false, code: 'forbidden' });
    expect(told.some((x) => x.url.includes('RemoveParticipant'))).toBe(true);
    expect(await post(ama.sessionToken, `sessions/${s}/end`)).toMatchObject({ ok: true });
    expect(await get(ama.sessionToken, `sessions/${s}/pass`)).toMatchObject({ ok: false });
  });

  it('report and block take you out at once, and reach the safety team', async () => {
    const [ama, kofi] = [await person('ama@example.com', 'ama.mensah', 'GH'), await person('kofi@example.com', 'kofi.boateng', 'GH')];
    const x = await offer(ama.sessionToken);
    const s = x.sessions[0].id;
    expect(await post(kofi.sessionToken, `experiences/${x.id}/report`, { reason: 'nope' })).toMatchObject({ ok: false, field: 'reason' });
    await post(kofi.sessionToken, `sessions/${s}/book`);
    clock = new Date(clock.getTime() + 110 * 60_000);
    await post(ama.sessionToken, `sessions/${s}/start`);
    await post(kofi.sessionToken, `sessions/${s}/enter`);
    const frame = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
    expect(await post(kofi.sessionToken, `sessions/${s}/report`, { reason: 'harassment', frames: [frame] })).toMatchObject({ ok: true, evidence: 1 });
    expect(await db.query("SELECT target_id FROM reports WHERE subject_kind = 'experience'")).toEqual([{ target_id: ama.userId }]);
    expect((await get(kofi.sessionToken, `sessions/${s}/room`)).room.youInRoom).toBe(false);
    await post(kofi.sessionToken, `sessions/${s}/enter`);
    expect(await post(kofi.sessionToken, `sessions/${s}/block`, {})).toMatchObject({ ok: true });
    expect(await post(kofi.sessionToken, `sessions/${s}/enter`)).toMatchObject({ ok: false, code: 'notFound' });
  });
});
