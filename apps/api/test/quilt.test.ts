/** World quilt (registers/quilt.v1.json): a patch only by a tap, who made it only while the video is open, one last place. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { QUILT_PLACES } from '@yuhshi/registers/quilt';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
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
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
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
type P = { token: string; id: string };
async function person(username: string): Promise<P> {
  const m = await member(`${username}@example.com`, username);
  return { token: m.sessionToken, id: m.userId };
}
let n = 0;
async function post(p: P, topic: string, visibility = 'everyone'): Promise<string> {
  const id = newId('video');
  const at = new Date(clock.getTime() + ++n * 1000).toISOString();
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, topic, country, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glint', 'posted', $3, 'everyone', 'Bread at six', $4, 'GH', 20, 720, 1280, '[]', $5, $5)", [id, p.id, visibility, topic, at]);
  return id;
}
const get = async (p: P, url = '/v1/quilt') => (await app.inject({ url, headers: auth(p.token) })).json();
const send = (p: P, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: auth(p.token), payload });
const kinds = async (p: P) => ((await app.inject({ url: '/v1/notifications', headers: auth(p.token) })).json().items as Array<{ kind: string }>).map((i) => i.kind);

describe('the world quilt', () => {
  it('takes a patch only from its maker, for a mission video everyone can watch, once for each mission', async () => {
    const ama = await person('ama.mensah');
    const kim = await person('kim.minjun');
    const meal = await post(ama, 'What we eat');
    const again = await post(ama, '  what WE eat ');
    const friends = await post(ama, 'Our traditions', 'connected');
    const other = await post(ama, 'Street food');
    const q = await get(ama);
    expect(q).toMatchObject({ number: 1, design: 'sunrise', finished: null, patches: [], earlier: [] });
    expect(q.canAdd).toEqual([{ videoId: again, title: 'Bread at six', mission: 'what-we-eat' }]);
    for (const id of [friends, other]) expect((await send(ama, '/v1/quilt', { videoId: id })).statusCode).toBe(422);
    expect((await send(kim, '/v1/quilt', { videoId: meal })).statusCode).toBe(422);
    expect((await send(ama, '/v1/quilt', { videoId: meal })).json()).toMatchObject({ patches: [{ place: 0, mission: 'what-we-eat', mine: true }], canAdd: [] });
    expect((await send(ama, '/v1/quilt', { videoId: again })).statusCode).toBe(422);
  });
  it('says who made a patch only while the video is open to whoever looks', async () => {
    const ama = await person('ama.mensah');
    const kim = await person('kim.minjun');
    const v = await post(ama, 'What we eat');
    await send(ama, '/v1/quilt', { videoId: v });
    expect(await get(kim, '/v1/quilt/1/0')).toMatchObject({ mine: false, made: { videoId: v, name: 'ama.mensah', country: 'GH' } });
    const seen = await get(kim);
    expect(seen.newest).toMatchObject([{ place: 0, videoId: v }]);
    expect(JSON.stringify(seen.patches)).not.toMatch(/usr_|\bama\b|"GH"/);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.id, kim.id, clock.toISOString()]);
    expect(await get(kim, '/v1/quilt/1/0')).toMatchObject({ mission: 'what-we-eat', made: null });
    expect((await get(kim)).newest).toEqual([]);
    await db.query('DELETE FROM blocks');
    await db.query("UPDATE video_posts SET visibility = 'connected' WHERE id = $1", [v]);
    expect(await get(kim, '/v1/quilt/1/0')).toMatchObject({ made: null });
    expect((await get(kim)).patches).toHaveLength(1);
  });
  it('gives a place free again when its maker takes the patch out, and nobody else can', async () => {
    const ama = await person('ama.mensah');
    const kim = await person('kim.minjun');
    await send(ama, '/v1/quilt', { videoId: await post(ama, 'What we eat') });
    await send(kim, '/v1/quilt', { videoId: await post(kim, 'Our traditions') });
    await send(kim, '/v1/quilt/1/0/out');
    expect((await get(kim)).patches).toHaveLength(2);
    await send(ama, '/v1/quilt/1/0/out');
    expect((await get(kim)).patches).toMatchObject([{ place: 1 }]);
    expect((await send(ama, '/v1/quilt', { videoId: await post(ama, 'My neighbourhood') })).json().patches.map((x: { place: number }) => x.place)).toEqual([0, 1]);
  });
  it('is kept when the last place is filled, tells everyone in it once, and the next one begins', async () => {
    const ama = await person('ama.mensah');
    const kim = await person('kim.minjun');
    await send(ama, '/v1/quilt', { videoId: await post(ama, 'What we eat') });
    for (let i = 1; i < QUILT_PLACES - 1; i++) await db.query("INSERT INTO quilt_patches (quilt, place, user_id, video_id, mission, hue, added_at) VALUES (1, $1, NULL, NULL, 'our-traditions', 1, $2)", [i, clock.toISOString()]);
    const after = (await send(kim, '/v1/quilt', { videoId: await post(kim, 'What we eat') })).json();
    expect(after).toMatchObject({ number: 2, design: 'rosette', patches: [], earlier: [1] });
    expect(await get(ama, '/v1/quilt?of=1')).toMatchObject({ number: 1, finished: clock.toISOString(), now: 2, canAdd: [] });
    for (const p of [ama, kim]) expect((await kinds(p)).filter((k) => k === 'quilt-finished')).toHaveLength(1);
    expect((await app.inject({ url: '/v1/quilt?of=9', headers: auth(ama.token) })).statusCode).toBe(404);
  });
});
