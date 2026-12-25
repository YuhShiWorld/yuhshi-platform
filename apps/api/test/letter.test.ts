/** YuhLetter (build session M1): confirmed by email first, a second staff member approves each issue, totals only. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { letterBounced, makeDayEdition, sendLetters } from '../src/modules/letter';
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

const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function staff(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{blog}', now())", [first.userId]);
  return done.sessionToken as string;
}
const ctx = () => ({ db, now: () => clock, siteOrigin: 'https://yuhshi.com', providers: { email: mail } }) as unknown as AppContext;
const post = (url: string, payload: object, token?: string) => app.inject({ method: 'POST', url, payload, headers: token ? auth(token) : {} });
const to = (email: string) => mail.outbox.filter((m) => m.to === email);
const count = async () => (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM letter_subscribers'))[0]!.n;
async function confirmed(email: string, choices: object = {}) {
  await post('/v1/public/letter', { email, topics: ['safety', 'culture'], timeZone: 'UTC', ...choices });
  const token = to(email).at(-1)!.text.match(/token=([A-Za-z0-9_-]+)/)![1]!;
  return (await post('/v1/public/letter/confirm', { token })).json() as { ok: boolean; key: string };
}
let n = 0;
async function article(title: string, topics: string[]) {
  const id = `bpo_${(n += 1)}`;
  const at = clock.toISOString();
  await db.query("INSERT INTO blog_posts (id, slug, status, author_id, author_name, updated_at, created_at, published_at, live_title, live_summary, live_words, live_in_short, live_topics) VALUES ($1, $2, 'published', 'usr_a', 'YuhShi', $3, $3, $3, $4, 'A summary.', 'Words.', '{One line}', $5)", [id, `post-${n}`, at, title, topics]);
  await db.query('INSERT INTO blog_letter_queue (post_id, queued_at) VALUES ($1, $2)', [id, at]);
  return id;
}
async function approvedIssue(a: string, b: string, note = '') {
  const { id } = (await post('/internal/v1/letter/issues', { note }, a)).json();
  await post(`/internal/v1/letter/issues/${id}`, { step: 'submit' }, a);
  expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, b)).statusCode).toBe(200);
  return id as string;
}
const MONDAY = new Date('2026-12-07T08:05:00.000Z');

describe('YuhLetter', () => {
  it('sends nothing but the confirming email until the person confirms, and says nothing about who is on it', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    expect((await post('/v1/public/letter', { email: 'not an address' })).statusCode).toBe(422);
    const first = await post('/v1/public/letter', { email: ' Ama@Example.com ' });
    expect(first.statusCode).toBe(202);
    expect(to('ama@example.com')).toHaveLength(1);
    expect(to('ama@example.com')[0]!.from).toBe('updates@news.yuhshi.com');
    await article('Safer calls', ['safety']);
    await approvedIssue(a, b);
    clock = MONDAY;
    await sendLetters(ctx());
    expect(to('ama@example.com')).toHaveLength(1);
    // Never confirmed: deleted when the link ended, and the link no longer works.
    expect(await count()).toBe(0);
    await confirmed('ama@example.com');
    const again = await post('/v1/public/letter', { email: 'ama@example.com', topics: ['company'] });
    expect([again.statusCode, again.body]).toEqual([first.statusCode, first.body]);
    expect(to('ama@example.com')).toHaveLength(2);
    expect((await db.query<{ topics: string[] }>('SELECT topics FROM letter_subscribers'))[0]!.topics).toEqual(['safety', 'culture']);
  });
  it('asks at most once every ten minutes for one address, and a link works once', async () => {
    await post('/v1/public/letter', { email: 'ama@example.com' });
    await post('/v1/public/letter', { email: 'ama@example.com' });
    expect(to('ama@example.com')).toHaveLength(1);
    const token = to('ama@example.com')[0]!.text.match(/token=([A-Za-z0-9_-]+)/)![1]!;
    expect((await post('/v1/public/letter/confirm', { token })).statusCode).toBe(200);
    expect((await post('/v1/public/letter/confirm', { token })).statusCode).toBe(404);
  });
  it('goes out only after a second staff member approves, never the one who made or sent it', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    const c = await staff('c@yuhshi.test');
    await confirmed('ama@example.com');
    expect((await post('/internal/v1/letter/issues', {}, a)).statusCode).toBe(409);
    await article('Safer calls', ['safety']);
    const { id } = (await post('/internal/v1/letter/issues', {}, a)).json();
    expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, b)).statusCode).toBe(409);
    await post(`/internal/v1/letter/issues/${id}`, { step: 'submit' }, b);
    clock = MONDAY;
    await sendLetters(ctx());
    expect(to('ama@example.com')).toHaveLength(1);
    expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, a)).statusCode).toBe(403);
    expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, b)).statusCode).toBe(403);
    expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, c)).statusCode).toBe(200);
    await sendLetters(ctx());
    expect(to('ama@example.com')).toHaveLength(2);
    expect((await post(`/internal/v1/letter/issues/${id}`, { step: 'save', note: 'Late' }, a)).statusCode).toBe(409);
    expect((await app.inject({ url: '/internal/v1/letter', headers: auth((await signIn('x@example.com')).sessionToken) })).statusCode).toBe(404);
  });
  it('gives each person their own topics on their own day and hour, once, never in quiet hours, and nothing when there is nothing', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    await confirmed('lagos@example.com', { timeZone: 'Africa/Lagos' });
    await confirmed('tokyo@example.com', { timeZone: 'Asia/Tokyo' });
    await confirmed('friday@example.com', { day: 'friday', hour: 18 });
    await confirmed('company@example.com', { topics: ['company'] });
    await article('Music of the coast', ['culture']);
    await approvedIssue(a, b, 'Happy December.');
    const got = (e: string) => to(e).length - 1;
    // Monday 08:05 in Lagos; in Tokyo it is 16:05, still their Monday and past their hour.
    clock = new Date('2026-12-07T07:05:00.000Z');
    await sendLetters(ctx());
    await sendLetters(ctx());
    expect([got('lagos@example.com'), got('tokyo@example.com'), got('friday@example.com'), got('company@example.com')]).toEqual([1, 1, 0, 0]);
    clock = MONDAY;
    await sendLetters(ctx());
    expect(got('company@example.com')).toBe(0);
    clock = new Date('2026-12-04T22:00:00.000Z');
    await sendLetters(ctx());
    expect(got('friday@example.com')).toBe(0);
    clock = new Date('2026-12-04T18:10:00.000Z');
    await sendLetters(ctx());
    expect(got('friday@example.com')).toBe(1);
    const mailText = to('lagos@example.com').at(-1)!;
    expect(mailText.subject).toBe('New from YuhShi: Music of the coast');
    expect(mailText.text).toContain('Happy December.');
    expect(mailText.text).toContain('Unsubscribe: https://yuhshi.com/letter/settings?key=');
    // Links to posts carry nothing about the person.
    expect(mailText.text).toMatch(/https:\/\/yuhshi\.com\/blog\/post-\d+\n/);
  });
  it('sends Safety to everyone and leaves out a post taken down since', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    await confirmed('company@example.com', { topics: ['company'] });
    await article('Safer calls', ['safety']);
    const gone = await article('Taken down', ['company']);
    await approvedIssue(a, b);
    await db.query("UPDATE blog_posts SET status = 'unpublished' WHERE id = $1", [gone]);
    clock = MONDAY;
    await sendLetters(ctx());
    const text = to('company@example.com').at(-1)!.text;
    expect(text).toContain('Safer calls');
    expect(text).not.toContain('Taken down');
  });
  it('unsubscribes at once from the link, deletes the address, and removes bounces; staff see totals only', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    const { key } = await confirmed('ama@example.com');
    await confirmed('bounce@example.com');
    expect((await post('/v1/public/letter/mine', { key, topics: [] })).statusCode).toBe(422);
    expect((await post('/v1/public/letter/mine', { key, topics: ['culture'], day: 'monday', hour: 3 })).json()).toMatchObject({ topics: ['culture'], hour: 8 });
    await article('Music', ['culture']);
    const id = await approvedIssue(a, b);
    clock = MONDAY;
    await sendLetters(ctx());
    expect((await app.inject({ url: `/v1/public/letter/issues/${id.toLowerCase()}?lang=en` })).json()).toMatchObject({ ok: true, posts: [{ title: 'Music' }] });
    expect((await post('/v1/public/letter/mine', { key, stop: true })).statusCode).toBe(200);
    expect((await post('/v1/public/letter/mine', { key, stop: true })).statusCode).toBe(200);
    await letterBounced(db, 'Bounce@example.com');
    expect(await count()).toBe(0);
    const desk = await app.inject({ url: '/internal/v1/letter', headers: auth(a) });
    expect(desk.json().issues[0]).toMatchObject({ sent: 2, opened: 1, unsubscribed: 2 });
    expect(desk.body).not.toContain('example.com');
  });
  it('tries again next hour when the email could not be sent, without sending twice', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    await confirmed('ama@example.com');
    await article('Music', ['culture']);
    await approvedIssue(a, b);
    clock = MONDAY;
    const broken = { ...ctx(), providers: { email: { name: 'down', send: async () => { throw new Error('down'); } } } } as unknown as AppContext;
    expect(await sendLetters(broken)).toEqual({ sent: 0, failed: 1 });
    expect(await sendLetters(ctx())).toEqual({ sent: 1, failed: 0 });
    expect(await sendLetters(ctx())).toEqual({ sent: 0, failed: 0 });
  });
  it('in the app: your own email, confirmed first, changed and stopped', async () => {
    const me = await signIn('ama@example.com');
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/v1/me/letter', headers: auth(me.sessionToken), payload });
    const get = async () => (await app.inject({ url: '/v1/me/letter', headers: auth(me.sessionToken) })).json();
    expect(await get()).toMatchObject({ email: 'ama@example.com', state: 'off' });
    expect((await put({ topics: ['culture'] })).json().state).toBe('waiting');
    const token = to('ama@example.com').at(-1)!.text.match(/token=([A-Za-z0-9_-]+)/)![1]!;
    await post('/v1/public/letter/confirm', { token });
    expect((await put({ topics: ['safety'], day: 'friday', hour: 18, timeZone: 'Africa/Kigali' })).json().state).toBe('on');
    expect(await get()).toMatchObject({ state: 'on', topics: ['safety'], day: 'friday', hour: 18, timeZone: 'Africa/Kigali' });
    expect((await put({ on: false })).json().state).toBe('off');
    expect(await count()).toBe(0);
  });
  it('carries a laid-out version and the mail app’s own Unsubscribe, and drops an address the partner says is gone', async () => {
    const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
    await confirmed('ama@example.com');
    await article('Safer <calls> & rooms', ['safety']);
    await approvedIssue(a, b, 'Hello\nfrom us');
    clock = MONDAY;
    await sendLetters(ctx());
    const sent = to('ama@example.com').at(-1)!;
    expect(sent.html).toContain('Safer &lt;calls&gt; &amp; rooms');
    expect(sent.html).not.toMatch(/<script|<calls>|https?:\/\/(?!yuhshi\.com)/);
    expect(sent.headers).toEqual({ 'List-Unsubscribe': expect.stringMatching(/^<https:\/\/yuhshi\.com\/api\/letter\/stop\?key=.+>$/), 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
    // Nothing without the partner's signature.
    expect((await app.inject({ method: 'POST', url: '/internal/v1/email/notices', headers: { 'content-type': 'application/json' }, payload: '{"x":1}' })).statusCode).toBe(403);
    Object.assign(mail, { readNotices: (n: { headers: Record<string, string | undefined>; body: string }) => (n.headers['x-sign'] === 'ok' ? JSON.parse(n.body) : null) });
    expect((await app.inject({ method: 'POST', url: '/internal/v1/email/notices', headers: { 'content-type': 'application/json', 'x-sign': 'ok' }, payload: JSON.stringify([{ email: 'Ama@example.com', kind: 'bounced' }]) })).statusCode).toBe(200);
    expect(await count()).toBe(0);
  });
  describe('the YuhShi Day edition (dayEdition; Master Blueprint L37)', () => {
    const issues = () => db.query<{ id: string; status: string; day_year: number | null; post_ids: string[]; made_by: string }>('SELECT * FROM letter_issues ORDER BY created_at');
    // YuhShi Day 2027 is Saturday 9 October; the world's first midnight is 8 October, 10:00 UTC.
    const early = new Date('2027-09-08T09:00:00.000Z');
    const opens = new Date('2027-09-08T11:00:00.000Z');
    it('makes itself once, 30 days before, and staff can’t delete it or send it without a second person', async () => {
      clock = early;
      expect(await makeDayEdition(ctx())).toEqual({ made: 0 });
      clock = opens;
      expect([await makeDayEdition(ctx()), await makeDayEdition(ctx())]).toEqual([{ made: 1 }, { made: 0 }]);
      const [i] = await issues();
      expect(i).toMatchObject({ status: 'draft', day_year: 2027, post_ids: [], made_by: 'yuhshi' });
      const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
      expect((await app.inject({ url: '/internal/v1/letter', headers: auth(a) })).json().issues[0].day).toBe('2027-10-09');
      const step = async (body: object, t: string) => (await post(`/internal/v1/letter/issues/${i!.id}`, body, t)).statusCode;
      expect([await step({ step: 'delete' }, a), await step({ step: 'submit' }, a), await step({ step: 'approve' }, a), await step({ step: 'approve' }, b)]).toEqual([409, 200, 403, 200]);
      clock = new Date('2027-10-08T10:00:00.000Z');
      await db.query('DELETE FROM letter_issues');
      expect(await makeDayEdition(ctx())).toEqual({ made: 0 });
    });
    it('goes to everyone whatever their topics, in their language, with the posts that waited', async () => {
      clock = opens;
      const [a, b] = [await staff('a@yuhshi.test'), await staff('b@yuhshi.test')];
      await confirmed('culture@example.com', { day: 'monday' });
      await confirmed('company@example.com', { topics: ['company'], lang: 'ar' });
      await article('Music of the coast', ['culture']);
      clock = opens;
      await makeDayEdition(ctx());
      const id = (await issues())[0]!.id;
      await post(`/internal/v1/letter/issues/${id}`, { step: 'submit' }, a);
      await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, b);
      clock = new Date('2027-09-13T08:05:00.000Z');
      expect(await sendLetters(ctx())).toEqual({ sent: 2, failed: 0 });
      const [one, other] = [to('culture@example.com').at(-1)!, to('company@example.com').at(-1)!];
      expect(one.subject).toBe('YuhShi Day is on October 9, 2027');
      expect(one.text).toContain('Meet anyone, anywhere, person to person.');
      expect(one.text.indexOf('YuhShi Day is on')).toBeLessThan(one.text.indexOf('Music of the coast'));
      expect(one.html).toContain('YuhShi Day is on October 9, 2027</h2>');
      expect(other.subject).toContain('YuhShi Day في');
      expect(other.text).not.toContain('Music of the coast');
      expect((await app.inject({ url: `/v1/public/letter/issues/${id.toLowerCase()}?lang=en` })).json().day).toMatchObject({ title: 'YuhShi Day is on October 9, 2027', label: 'See YuhShi Day' });
      // An ordinary issue says nothing about it.
      expect((await sendLetters(ctx())).sent).toBe(0);
    });
    it('never comes once the Day has begun where they are, nor alone to someone who had the email about it', async () => {
      clock = opens;
      const a = await staff('a@yuhshi.test');
      const member = await signIn('member@example.com');
      await confirmed('member@example.com', { day: 'friday' });
      await db.query("UPDATE letter_subscribers SET user_id = $1 WHERE email = 'member@example.com'", [member.userId]);
      await confirmed('kiribati@example.com', { day: 'saturday', timeZone: 'Pacific/Kiritimati' });
      await confirmed('honolulu@example.com', { day: 'friday', timeZone: 'Pacific/Honolulu' });
      await db.query("INSERT INTO post_log (id, user_id, kind, key, lang, content, state, at, next_at) VALUES ('pst_1', $1, 'day-soon', '2027:month:x', 'en', '{}', 'sent', $2, $2)", [member.userId, opens.toISOString()]);
      clock = opens;
      await makeDayEdition(ctx());
      const id = (await issues())[0]!.id;
      await post(`/internal/v1/letter/issues/${id}`, { step: 'submit' }, a);
      clock = new Date('2027-10-07T09:00:00.000Z');
      const b = await staff('b@yuhshi.test');
      await post(`/internal/v1/letter/issues/${id}`, { step: 'approve' }, b);
      const n = (e: string) => to(e).filter((m) => m.subject.includes('YuhShi Day')).length;
      // Friday 09:30 in Honolulu; Saturday 09:30, already the Day, in Kiribati; Friday evening in London.
      clock = new Date('2027-10-08T19:30:00.000Z');
      await sendLetters(ctx());
      expect([n('honolulu@example.com'), n('kiribati@example.com'), n('member@example.com')]).toEqual([1, 0, 0]);
    });
  });
});
