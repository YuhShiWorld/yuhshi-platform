/** YuhBlog (B25, owner 2026-12-17): two-person approval, schedule and embargo, corrections, 410, preview links. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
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
  await post(writer, '/internal/v1/blog/topics', { name: 'Product news' });
  const p = (await post(writer, '/internal/v1/blog/posts', { title, authorName: 'Ama from YuhShi' })).json().post;
  await put(writer, `/internal/v1/blog/posts/${p.id}`, { title, summary: 'Every video on YuhShi now fills the screen, and a swipe moves on from anywhere on it.', words: WORDS, cover: { id: 'pic_01ABC', alt: 'A phone playing a video edge to edge' }, topics: ['product-news'] });
  return p.id as string;
}

describe('YuhBlog (B25)', () => {
  it('only Blog staff reach the Console side; the checks say what to fix in plain words', async () => {
    const member = await signIn('member@example.com');
    expect((await get(member.sessionToken, '/internal/v1/blog/posts')).statusCode).toBe(404);
    const ama = await staffer('ama@example.com');
    const p = (await post(ama.sessionToken, '/internal/v1/blog/posts', { title: 'new post', authorName: 'Ama' })).json().post;
    expect(p.status).toBe('draft');
    const ids = p.checks.map((c: { id: string }) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['title-length', 'sentence-case', 'summary-length', 'cover', 'topics', 'words']));
    expect((await post(ama.sessionToken, `/internal/v1/blog/posts/${p.id}/submit`)).statusCode).toBe(422);
  });

  it('a second staff member approves every post: never the writer, never the sender; then it is public', async () => {
    const ama = await staffer('ama@example.com');
    const kofi = await staffer('kofi@example.com');
    const id = await ready(ama.sessionToken);
    expect((await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`)).json().post.status).toBe('review');
    expect((await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/approve`)).statusCode).toBe(403);
    expect((await app.inject({ url: '/v1/public/blog/posts/videos-now-fill-the-whole-screen' })).statusCode).toBe(404);
    const done = (await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`)).json().post;
    expect(done).toMatchObject({ status: 'published', approvedBy: kofi.userId, slug: 'videos-now-fill-the-whole-screen' });
    const pub = (await app.inject({ url: '/v1/public/blog/posts/videos-now-fill-the-whole-screen' })).json();
    expect(pub.post).toMatchObject({ title: 'Videos now fill the whole screen', author: 'Ama from YuhShi', topics: ['product-news'], minutes: 1, correction: null });
    expect(JSON.stringify(pub)).not.toContain(ama.userId);
    expect((await app.inject({ url: '/v1/public/blog' })).json().posts).toHaveLength(1);
  });

  it('a scheduled or embargoed post stays hidden until its time in UTC', async () => {
    const ama = await staffer('ama@example.com');
    const kofi = await staffer('kofi@example.com');
    const id = await ready(ama.sessionToken);
    await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`);
    const p = (await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`, { publishAt: '2026-12-02T08:00:00.000Z', embargoUntil: '2026-12-03T00:00:00.000Z' })).json().post;
    expect(p.status).toBe('scheduled');
    const look = () => app.inject({ url: `/v1/public/blog/posts/${p.slug}` });
    expect((await look()).statusCode).toBe(404);
    clock = new Date('2026-12-02T09:00:00.000Z');
    expect((await look()).statusCode).toBe(404);
    expect((await app.inject({ url: '/v1/public/blog' })).json().posts).toHaveLength(0);
    clock = new Date('2026-12-03T00:00:01.000Z');
    expect((await look()).statusCode).toBe(200);
  });

  it('readers keep the approved words while a correction waits; it shows "Updated on" once approved; unpublished answers 410', async () => {
    const ama = await staffer('ama@example.com');
    const kofi = await staffer('kofi@example.com');
    const id = await ready(ama.sessionToken);
    await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`);
    const { slug } = (await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`)).json().post;
    await put(ama.sessionToken, `/internal/v1/blog/posts/${id}`, { summary: 'Every video on YuhShi now fills the screen, and a swipe moves on from anywhere at all on it.' });
    expect((await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`)).statusCode).toBe(422);
    await put(ama.sessionToken, `/internal/v1/blog/posts/${id}`, { correction: 'Clearer summary.' });
    await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`);
    expect((await app.inject({ url: `/v1/public/blog/posts/${slug}` })).json().post.summary).toContain('from anywhere on it');
    clock = new Date('2026-12-01T12:00:00.000Z');
    await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`);
    const fixed = (await app.inject({ url: `/v1/public/blog/posts/${slug}` })).json().post;
    expect(fixed).toMatchObject({ correction: 'Clearer summary.', updatedAt: '2026-12-01T12:00:00.000Z' });
    expect((await app.inject({ url: '/v1/public/blog/corrections' })).json().corrections).toHaveLength(1);
    expect((await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/unpublish`)).statusCode).toBe(422);
    await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/unpublish`, { note: 'Out of date.' });
    expect((await app.inject({ url: `/v1/public/blog/posts/${slug}` })).statusCode).toBe(410);
    const steps = (await get(ama.sessionToken, `/internal/v1/blog/posts/${id}`)).json().steps.map((s: { step: string }) => s.step);
    expect(steps).toEqual(['created', 'review', 'approved', 'review', 'correction-approved', 'unpublished']);
  });

  it('preview links end by themselves; search matches from the start of words; helpful answers are totals for staff only', async () => {
    const ama = await staffer('ama@example.com');
    const kofi = await staffer('kofi@example.com');
    const id = await ready(ama.sessionToken);
    const { path } = (await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/preview`)).json();
    expect((await app.inject({ url: `/v1/public${path}` })).json().post.title).toBe('Videos now fill the whole screen');
    clock = new Date(clock.getTime() + 73 * 3_600_000);
    expect((await app.inject({ url: `/v1/public${path}` })).statusCode).toBe(404);
    await post(ama.sessionToken, `/internal/v1/blog/posts/${id}/submit`);
    const { slug } = (await post(kofi.sessionToken, `/internal/v1/blog/posts/${id}/approve`)).json().post;
    expect((await app.inject({ url: '/v1/public/blog?q=swi' })).json().posts).toHaveLength(1);
    expect((await app.inject({ url: '/v1/public/blog?q=wipe' })).json().posts).toHaveLength(0);
    await app.inject({ method: 'POST', url: `/v1/public/blog/posts/${slug}/helpful`, payload: { answer: 'yes', lang: 'fr' } });
    expect((await get(kofi.sessionToken, `/internal/v1/blog/posts/${id}/helpful`)).json().totals).toEqual({ yes: 1 });
    expect(JSON.stringify((await app.inject({ url: `/v1/public/blog/posts/${slug}` })).json())).not.toMatch(/helpful|yes/i);
  });
});
