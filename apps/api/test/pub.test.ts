/** YuhPub, Public Live (registers/pub.v1.json): plans, audiences, minutes, guests, chat and safety. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault } from '@yuhshi/providers';
import { buildServer } from '../src/server';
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
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });
const tick = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

describe('YuhPub (registers/pub.v1.json)', () => {
  it('only Plus and above go live; Keep ups only reaches people who keep up both ways; Except and blocks hold; nobody but the host sees numbers', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    const yaw = await person('yaw@example.com', 'yaw.d', 'GH');
    expect((await post(ama.sessionToken, '/v1/pub', {})).json().message).toMatch(/YuhPass Plus/);
    // With YuhShi's room server not set up, nobody is told and nothing starts.
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [ama.userId]);
    const vaulted = await app.inject({ method: 'GET', url: '/v1/pub/me', headers: auth(ama.sessionToken) });
    expect(vaulted.json().roomsOpen).toBe(true);
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [ama.userId]);
    const me = (await get(ama.sessionToken, '/v1/pub/me')).json();
    // Ghana is price band C: 30% of Plus's 10 hours.
    expect(me).toMatchObject({ plan: 'ok', minutesLeft: 180, live: null });
    for (const [a, b] of [[kofi, ama], [ama, kofi], [efua, ama], [ama, efua], [yaw, ama]] as const) await keepUp(a.userId, b.userId);
    const live = await post(ama.sessionToken, '/v1/pub', { title: 'Kente weaving live', audience: 'keepups', except: [efua.userId] });
    expect(live.statusCode).toBe(200);
    const id = live.json().pub.id as string;
    expect(live.json().pub.counts).toMatchObject({ watching: 0, minutesLeft: 180 });
    // Kofi keeps up both ways: he may watch and was told; Efua is left out; Yaw keeps up one way only.
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).json().pub).toMatchObject({ title: 'Kente weaving live', counts: null, youAreHost: false });
    expect((await get(efua.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    expect((await get(yaw.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    expect((await db.query<{ user_id: string }>("SELECT user_id FROM notifications WHERE kind = 'pub-live'")).map((r) => r.user_id)).toEqual([kofi.userId]);
    expect((await get(kofi.sessionToken, '/v1/pub/live')).json().live.map((l: { id: string }) => l.id)).toEqual([id]);
    // The pass lets Kofi watch only; Ama sends.
    const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(claims((await get(kofi.sessionToken, `/v1/pub/${id}/pass`)).json().token).video).toMatchObject({ room: `pub-${id}`, canPublish: false, canSubscribe: true, canPublishData: false });
    expect(claims((await get(ama.sessionToken, `/v1/pub/${id}/pass`)).json().token).video).toMatchObject({ canPublish: true, canPublishData: true });
    // Already live: one at a time.
    expect((await post(ama.sessionToken, '/v1/pub', {})).statusCode).toBe(409);
    // A block either way ends watching.
    await post(kofi.sessionToken, `/v1/pub/${id}/block`, {});
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
  });

  it('counts minutes by people watching and ends when they run out; a private YuhPub reaches only the invited', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    expect((await get(ama.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(180);
    expect((await post(ama.sessionToken, '/v1/pub', { audience: 'private' })).json().message).toMatch(/Choose who you are inviting/);
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'private', invited: [kofi.userId] })).json().pub.id as string;
    expect((await get(efua.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    tick(30);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    const v = (await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub;
    expect(v.counts.minutesLeft).toBe(150);
    // Out of minutes: the YuhPub ends by itself.
    await db.query('UPDATE pub_streams SET used_minutes = 1000 WHERE id = $1', [id]);
    tick(1);
    const ended = (await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub;
    expect(ended).toMatchObject({ live: false, ended: { reason: 'out-of-minutes' } });
    expect((await post(ama.sessionToken, '/v1/pub', {})).json().message).toMatch(/minutes for this month are used/);
  });

  it('brings a guest on screen only once they say yes; chat, removing a line, Report and the host taking someone out', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'pro' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'public', title: 'Market day' })).json().pub.id as string;
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    expect((await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub.watchers).toMatchObject([{ userId: kofi.userId, username: 'kofi.boateng', invited: false }]);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/invite`, { userId: kofi.userId })).statusCode).toBe(200);
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).json().pub.youInvited).toBe(true);
    const yes = (await post(kofi.sessionToken, `/v1/pub/${id}/invite/answer`, { yes: true })).json().pub;
    expect(yes.youOnScreen).toBe(true);
    expect(yes.onScreen.map((p: { userId: string }) => p.userId)).toContain(kofi.userId);
    expect(told.some((t) => t.url.endsWith('/UpdateParticipant') && (t.body as { identity: string }).identity === kofi.userId)).toBe(true);
    // Chat: one line every few seconds; the host can take a line away.
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/chat`, { words: 'Akwaaba from Kumasi!' })).statusCode).toBe(200);
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/chat`, { words: 'Again' })).statusCode).toBe(409);
    const lines = (await get(ama.sessionToken, `/v1/pub/${id}/chat`)).json().lines;
    expect(lines).toMatchObject([{ words: 'Akwaaba from Kumasi!', isHost: false }]);
    expect((await app.inject({ method: 'DELETE', url: `/v1/pub/${id}/chat/${lines[0].id}`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await get(ama.sessionToken, `/v1/pub/${id}/chat`)).json().lines).toEqual([]);
    // Report the host; then the host takes Kofi out for good.
    const rep = await post(kofi.sessionToken, `/v1/pub/${id}/report`, { reason: 'spam' });
    expect(rep.statusCode).toBe(200);
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM reports'))[0]!.subject_kind).toBe('pub');
    await post(ama.sessionToken, `/v1/pub/${id}/remove`, { userId: kofi.userId });
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    // The host ends it.
    await post(ama.sessionToken, `/v1/pub/${id}/leave`);
    expect((await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub.live).toBe(false);
    expect(told.some((t) => t.url.endsWith('/DeleteRoom'))).toBe(true);
  });
});
