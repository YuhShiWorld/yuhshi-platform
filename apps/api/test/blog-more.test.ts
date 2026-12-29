/** YuhBlog, the rest (B25): every language, the next YuhLetter issue, the From YuhShi card, YuhAtlas links. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, testTranslator } from '@yuhshi/providers';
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
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images, translate: testTranslator() },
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
/** A staff member signed in with a passkey (L21). */
async function staffer(email: string, roles = '{blog}') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, roles]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });


const put = (t: string, url: string, payload: Record<string, unknown>) => app.inject({ method: 'PUT', url, headers: auth(t), payload });
const WORDS = '## What changes\n\nVideos now fill the screen, edge to edge.\n\n- A swipe works from anywhere\n- A tap answers at once\n\n> Built for every phone.\n\nRead more on [Help](/help).';
async function ready(writer: string, title = 'Videos now fill the whole screen') {
  await post(writer, '/internal/v1/blog/topics', { name: 'Product News' });
  const p = (await post(writer, '/internal/v1/blog/posts', { title, authorName: 'Ama from YuhShi' })).json().post;
  await put(writer, `/internal/v1/blog/posts/${p.id}`, { title, summary: 'Every video on YuhShi now fills the screen, and a swipe moves on from anywhere on it.', words: WORDS, cover: { id: 'pic_01ABC', alt: 'A phone playing a video edge to edge' }, topics: ['product-news'] });
  return p.id as string;
}

describe('YuhBlog, the rest: every language, YuhLetter, the From YuhShi card and YuhAtlas', () => {
  async function published(title = 'Videos now fill the whole screen', topics = ['product-news']) {
    const ama = await staffer(`ama${Math.random()}@example.com`);
    const kofi = await staffer(`kofi${Math.random()}@example.com`);
    const id = await ready(ama.sessionToken, title);
    if (topics[0] !== 'product-news') await put(ama.sessionToken, `/internal/v1/blog/posts/${id}`, { topics });
    await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`);
    const p = (await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`)).json().post;
    return { id, slug: p.slug as string, ama };
  }
  it('approval translates the post line by line, keeping its shape; a reader in that language gets it, others English', async () => {
    const { slug } = await published();
    const ar = (await app.inject({ url: `/v1/public/blog/posts/${slug}?lang=ar` })).json().post;
    expect(ar).toMatchObject({ lang: 'ar', title: '[ar] Videos now fill the whole screen', translated: { from: 'en' } });
    expect(ar.words.split('\n')[0]).toBe('## [ar] What changes');
    expect(ar.words).toContain('- [ar] A swipe works from anywhere');
    // A language without a passing translation shows English, said honestly.
    expect((await app.inject({ url: `/v1/public/blog/posts/${slug}?lang=sw` })).json().post).toMatchObject({ lang: 'en', notInLanguage: true });
    expect((await app.inject({ url: `/v1/public/blog?lang=ar` })).json().posts[0].title).toBe('[ar] Videos now fill the whole screen');
  });
  it('the next YuhLetter issue gathers the posts approved for it', async () => {
    const { ama } = await published();
    const next = (await get(ama.sessionToken, '/internal/v1/blog/letter-next')).json();
    expect(next.posts.map((p: { title: string }) => p.title)).toEqual(['Videos now fill the whole screen']);
  });
  it('the From YuhShi card offers a recent important post; posts about a place reach its YuhAtlas page', async () => {
    const reader = await member('reader@example.com', 'reader.one');
    expect((await get(reader.sessionToken, '/v1/blog/card')).json().post).toBeNull();
    const { id } = await published('Hello from Cameroon');
    expect((await get(reader.sessionToken, '/v1/blog/card')).json().post.title).toBe('Hello from Cameroon');
    await db.query("UPDATE blog_posts SET countries = '{CM}' WHERE id = $1", [id]);
    const cm = (await app.inject({ url: '/v1/public/blog?country=CM' })).json().posts;
    expect(cm.map((p: { title: string }) => p.title)).toEqual(['Hello from Cameroon']);
    expect((await app.inject({ url: '/v1/public/blog?country=GH' })).json().posts).toEqual([]);
    // After 14 days the card has nothing to offer.
    clock = new Date(clock.getTime() + 15 * 86_400_000);
    expect((await get(reader.sessionToken, '/v1/blog/card')).json().post).toBeNull();
  });

  it('Search in the app finds a post by the start of a word, in the reader’s language, only while readers may see it', async () => {
    const reader = await member('lee@example.com', 'lee.a');
    const find = async (words: string, lang?: string) => (await post(reader.sessionToken, '/v1/search', { words, ...(lang ? { lang } : {}) })).json().things as Array<{ kind: string; id: string; name: string }>;
    const { id, slug } = await published('Greetings in twelve languages');
    expect(await find('gree')).toEqual([expect.objectContaining({ kind: 'post', id: slug, name: 'Greetings in twelve languages' })]);
    expect((await find('twel')).map((p) => p.id)).toEqual([slug]);
    // A topic's name and the summary count too; the middle of a word never does.
    expect((await find('product')).map((p) => p.id)).toEqual([slug]);
    expect((await find('swipe')).map((p) => p.id)).toEqual([slug]);
    expect(await find('reetings')).toEqual([]);
    expect((await find('gree', 'ar'))[0]!.name).toBe('[ar] Greetings in twelve languages');
    // A translation of older words is never shown.
    await db.query("UPDATE blog_posts SET live_title = 'Greetings in many languages' WHERE id = $1", [id]);
    expect((await find('gree', 'ar'))[0]!.name).toBe('Greetings in many languages');
    await db.query("UPDATE blog_posts SET publish_at = $2 WHERE id = $1", [id, new Date(clock.getTime() + 3_600_000).toISOString()]);
    expect(await find('gree')).toEqual([]);
    await db.query("UPDATE blog_posts SET publish_at = NULL, status = 'unpublished' WHERE id = $1", [id]);
    expect(await find('gree')).toEqual([]);
  });
});
