/** One word, fifty voices (registers/voices.v1.json): in by a tap, one for each language, out the moment the video closes. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { voices, wordsShown } from '@yuhshi/registers/voices';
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
async function person(username: string, languages: string[]): Promise<P> {
  const m = await member(`${username}@example.com`, username);
  await db.query('UPDATE users SET languages = $2 WHERE id = $1', [m.userId, languages]);
  return { token: m.sessionToken, id: m.userId };
}
let n = 0;
async function post(p: P, topic: string, seconds = 9): Promise<string> {
  const id = newId('video');
  const at = new Date(clock.getTime() + ++n * 1000).toISOString();
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, topic, country, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', $3, 'everyone', 'Bread at six', $4, 'GH', $6, 720, 1280, '[]', $5, $5)", [id, p.id, 'everyone', topic, at, seconds]);
  return id;
}
const get = async (p: P, url = '/v1/voices') => (await app.inject({ url, headers: auth(p.token) })).json();
const send = (p: P, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: auth(p.token), payload });
const TOPIC = 'Thank you in fifty voices';
const film = async (p: P) => (await get(p)).films.find((x: { id: string }) => x.id === 'thank-you');
const put = (p: P, videoId: string, lang: string) => send(p, '/v1/voices/thank-you', { videoId, lang });

describe('one word, fifty voices', () => {
  it('shows the next words and every one that can be watched', () => {
    expect(wordsShown({}).map((x) => x.id)).toEqual(['thank-you', 'hello', 'welcome']);
    expect(wordsShown({ 'thank-you': voices.most, hello: voices.playsFrom }).map((x) => [x.id, x.whole])).toEqual([['thank-you', true], ['hello', false], ['welcome', false], ['good-morning', false], ['friend', false]]);
  });
  it('takes only a short video for the word, by its maker, in a language they speak, once for each language', async () => {
    const ama = await person('ama.mensah', ['tw', 'en']);
    const kofi = await person('kofi.boateng', ['tw']);
    const mine = await post(ama, TOPIC);
    const long = await post(ama, TOPIC, 40);
    const his = await post(kofi, TOPIC);
    expect(await film(ama)).toMatchObject({ plays: false, languages: [], free: ['tw', 'en'], ready: [{ videoId: mine }] });
    expect((await put(ama, long, 'tw')).statusCode).toBe(422);
    expect((await put(ama, his, 'tw')).statusCode).toBe(422);
    expect((await put(ama, mine, 'fr')).json()).toMatchObject({ field: 'lang' });
    expect((await put(ama, mine, 'tw')).statusCode).toBe(200);
    expect(await film(ama)).toMatchObject({ languages: ['tw'], mine: [{ videoId: mine, lang: 'tw' }], free: ['en'], ready: [] });
    expect(await film(kofi)).toMatchObject({ free: [], ready: [] });
    expect((await put(kofi, his, 'tw')).statusCode).toBe(422);
    // Closed to everyone, it is out, and its language is free again.
    await db.query("UPDATE video_posts SET visibility = 'connected' WHERE id = $1", [mine]);
    expect(await film(kofi)).toMatchObject({ languages: [], free: ['tw'] });
    expect((await put(kofi, his, 'tw')).statusCode).toBe(200);
    await send(ama, `/v1/voices/out/${his}`);
    expect((await film(kofi)).languages).toEqual(['tw']);
    await send(kofi, `/v1/voices/out/${his}`);
    expect((await film(kofi)).languages).toEqual([]);
  });
  it('plays in the order the voices came, without anyone across a block', async () => {
    const langs = ['tw', 'fr', 'pt', 'ko', 'sw'];
    const people: P[] = [];
    for (const [i, l] of langs.entries()) {
      const p = await person(`voice.${['one', 'two', 'three', 'four', 'five'][i]}`, [l]);
      people.push(p);
      expect((await put(p, await post(p, TOPIC), l)).statusCode).toBe(200);
      clock = new Date(clock.getTime() + 60_000);
    }
    expect(await film(people[0]!)).toMatchObject({ plays: true, whole: false, languages: langs });
    const items = async (p: P) => (await get(p, '/v1/voices/thank-you')).items.map((x: { voice: string }) => x.voice);
    expect(await items(people[0]!)).toEqual(langs);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [people[2]!.id, people[0]!.id, clock.toISOString()]);
    expect(await items(people[0]!)).toEqual(['tw', 'fr', 'ko', 'sw']);
    expect((await app.inject({ url: '/v1/voices/nothing', headers: auth(people[0]!.token) })).statusCode).toBe(404);
  });
});
