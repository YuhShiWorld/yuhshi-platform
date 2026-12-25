/** YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { helpFind, helpGroups, support as S } from '@yuhshi/registers/support';
import { assist } from '@yuhshi/registers/assist';
import { siteLanguages } from '@yuhshi/registers';
import { words } from '@yuhshi/i18n';
import { resetSupportMemory, sweepSupport } from '../src/modules/support';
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
async function staff(email: string, role = 'support') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await post('/v1/passkeys/register/options', {}, first.sessionToken)).json();
  await post('/v1/passkeys/register/verify', { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' }, first.sessionToken);
  const opts = (await post('/v1/auth/passkey/options', {})).json();
  const done = (await post('/v1/auth/passkey/finish', { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())", [first.userId, [role]]);
  return done.sessionToken as string;
}
it('opens for the support role alone: YuhFeedback’s readers don’t see what people write to YuhSupport', async () => {
  const at = (token: string) => app.inject({ url: '/internal/v1/support', headers: { authorization: `Bearer ${token}` } });
  expect((await at(await staff('reader@example.com', 'feedback'))).statusCode).toBe(404);
  const desk = await staff('desk@example.com');
  expect((await at(desk)).statusCode).toBe(200);
  expect((await app.inject({ url: '/internal/v1/feedback', headers: { authorization: `Bearer ${desk}` } })).statusCode).toBe(404);
  expect((await app.inject({ url: '/internal/v1/whoami', headers: { authorization: `Bearer ${desk}` } })).json()).toMatchObject({ staff: true, roles: ['support'] });
});
const open = (t: string, more: object = {}) => post('/v1/me/support', { topic: 'videos', words: 'My video stays at Checking since this morning', lang: 'en', details: { device: 'web', country: 'CM', secret: 'x' }, ...more }, t);
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

describe('a conversation with YuhShi', () => {
  it('goes both ways, with honest signs, one notice, and never a staff name', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    const made = (await open(ama.sessionToken)).json();
    expect(made.number).toMatch(/^YS-[2-9A-HJKMNP-TV-Z]{6}$/);
    const list = await get('/internal/v1/support', desk);
    expect(list.cases).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('Checking');
    expect((await get(`/v1/me/support/${made.id}`, ama.sessionToken)).messages[0].sign).toBe('sent');
    const seen = await get(`/internal/v1/support/${made.id}`, desk);
    expect(seen.details).toEqual({ device: 'web', country: 'CM' });
    expect((await db.query('SELECT what FROM support_looks'))).toEqual([{ what: 'case' }]);
    expect((await get(`/v1/me/support/${made.id}`, ama.sessionToken)).messages[0].sign).toBe('read');
    await post(`/internal/v1/support/${made.id}/writing`, { on: true }, desk);
    expect((await get(`/v1/me/support/${made.id}`, ama.sessionToken)).writing).toBe(true);
    await post(`/internal/v1/support/${made.id}/messages`, { words: 'It is checked now.' }, desk);
    await post(`/internal/v1/support/${made.id}/messages`, { words: 'Please look again.' }, desk);
    const notes = (await get('/v1/notifications', ama.sessionToken)).items.filter((n: { kind: string }) => n.kind === 'support');
    expect(notes).toHaveLength(1);
    expect(notes[0].link).toEqual({ supportId: made.id });
    expect((await get('/v1/me/support', ama.sessionToken)).cases[0]).toMatchObject({ state: 'answered', unread: true, theirs: true, last: 'Please look again.' });
    const mine = await get(`/v1/me/support/${made.id}`, ama.sessionToken);
    expect(mine.messages.map((m: { fresh: boolean }) => m.fresh)).toEqual([false, true, true]);
    expect(mine.writing).toBe(false);
    expect(JSON.stringify(mine)).not.toMatch(/staff|desk@/);
    expect((await get('/v1/me/support', ama.sessionToken)).cases[0].unread).toBe(false);
  });
  it('is closed to everyone else', async () => {
    const ama = await signIn('ama@example.com');
    const kofi = await signIn('kofi@example.com');
    const { id } = (await open(ama.sessionToken)).json();
    expect((await get(`/v1/me/support/${id}`, kofi.sessionToken)).code).toBe('notFound');
    expect((await post(`/v1/me/support/${id}/messages`, { words: 'hi' }, kofi.sessionToken)).statusCode).toBe(404);
    expect((await get(`/internal/v1/support/${id}`, kofi.sessionToken)).code).toBe('notFound');
    expect((await get('/v1/me/support')).ok).toBe(false);
  });
  it('says a person is here only while one is', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    const here = async () => (await get('/v1/me/support', ama.sessionToken)).here;
    expect(await here()).toBe(false);
    await post('/internal/v1/support/me', { status: 'here', name: 'John' }, desk);
    expect(await here()).toBe(true);
    later(S.live.awaySeconds / 60 + 0.1);
    expect(await here()).toBe(false);
  });
  it('puts danger first and never keeps a card number', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    await open(ama.sessionToken);
    later(1);
    expect((await open(ama.sessionToken, { topic: 'other', words: 'Someone is threatening me and I am scared' })).json().urgent).toBe(true);
    expect((await get('/internal/v1/support', desk)).cases.map((c: { urgent: boolean }) => c.urgent)).toEqual([true, false]);
    const card = await open(ama.sessionToken, { words: 'My card is 4111 1111 1111 1111' });
    expect(card.statusCode).toBe(422);
    expect((await open(ama.sessionToken, { topic: 'payments', words: 'Can I pay with PayPal?' })).statusCode).toBe(201);
    expect((await open(ama.sessionToken, { topic: 'nonsense' })).statusCode).toBe(422);
  });
  it('shows a YuhCart only in an open case about it, and logs each look', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    await db.query('INSERT INTO pay_carts (user_id, changed_at) VALUES ($1, now())', [ama.userId]);
    await db.query("INSERT INTO pay_cart_items (user_id, kind, item_id, qty, state, title, added_at, changed_at) VALUES ($1, 'listing', 'lst_1', 1, 'in', 'Basket patterns', now(), now())", [ama.userId]);
    const other = (await open(ama.sessionToken)).json();
    expect((await get(`/internal/v1/support/${other.id}/cart`, desk)).code).toBe('forbidden');
    const about = (await open(ama.sessionToken, { topic: 'cart' })).json();
    expect((await get(`/internal/v1/support/${about.id}/cart`, desk)).items).toEqual([{ kind: 'listing', title: 'Basket patterns', qty: 1, later: false }]);
    expect(await db.query("SELECT case_id FROM support_looks WHERE what = 'cart'")).toEqual([{ case_id: about.id }]);
  });
  it('is rated by the person, opens again when they write, and has a limit', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    const { id } = (await open(ama.sessionToken)).json();
    expect((await post(`/internal/v1/support/${id}/close`, {}, desk)).statusCode).toBe(409);
    await post(`/internal/v1/support/${id}/messages`, { words: 'Done.' }, desk);
    await post(`/v1/me/support/${id}/close`, { stars: 4 }, ama.sessionToken);
    expect(await get(`/v1/me/support/${id}`, ama.sessionToken)).toMatchObject({ state: 'closed', stars: 4 });
    expect((await get('/internal/v1/support?state=closed', desk)).rating).toBeNull();
    await post(`/v1/me/support/${id}/messages`, { words: 'It came back' }, ama.sessionToken);
    expect(await get(`/v1/me/support/${id}`, ama.sessionToken)).toMatchObject({ state: 'open', stars: null });
    for (let i = 1; i < S.limits.openCases; i++) expect((await open(ama.sessionToken)).statusCode).toBe(201);
    expect((await open(ama.sessionToken)).statusCode).toBe(409);
  });
  it('emails once about an unread answer without its words, closes quiet cases and deletes old ones', async () => {
    const ama = await signIn('ama@example.com');
    const desk = await staff('desk@example.com');
    const { id, number } = (await open(ama.sessionToken)).json();
    await post(`/internal/v1/support/${id}/messages`, { words: 'Your private answer' }, desk);
    const ctx = { db, now: () => clock, siteOrigin: 'https://yuhshi.com', providers: { email: mail }, files } as unknown as AppContext;
    expect((await sweepSupport(ctx)).mailed).toBe(0);
    later(11);
    expect((await sweepSupport(ctx)).mailed).toBe(1);
    expect((await sweepSupport(ctx)).mailed).toBe(0);
    expect(mail.last()!.subject).toContain(number);
    expect(mail.last()!.text).not.toContain('private');
    later(8 * 1440);
    expect((await sweepSupport(ctx)).closed).toBe(1);
    later(2 * 366 * 1440);
    expect((await sweepSupport(ctx)).deleted).toBe(1);
    expect(await db.query('SELECT 1 FROM support_messages')).toEqual([]);
  });
});

describe('someone who can’t sign in', () => {
  it('gives the Help centre’s answers to the website, with every word filled in', async () => {
    for (const lang of ['en', 'ar', 'xx']) {
      const h = (await app.inject({ method: 'GET', url: `/v1/public/help?lang=${lang}` })).json();
      expect(h.topics.length).toBeGreaterThan(5);
      expect(h.groups.flatMap((g: { answers: unknown[] }) => g.answers).length).toBeGreaterThan(20);
      expect(JSON.stringify(h)).not.toMatch(/\{\w+\}|assist\.|support\.(topic|group)/);
    }
  });
  it('writes, comes back with a private link, and is marked as nobody checked', async () => {
    const desk = await staff('desk@example.com');
    const start = await post('/v1/public/support', { topic: 'account', words: 'I lost my phone and can’t sign in', lang: 'en', email: 'Lost@Example.com' });
    expect(start.statusCode).toBe(201);
    const { key, number } = start.json();
    const list = await get('/internal/v1/support', desk);
    expect(list.cases[0]).toMatchObject({ number, signedIn: false });
    const id = list.cases[0].id;
    const seen = await get(`/internal/v1/support/${id}`, desk);
    expect(seen).toMatchObject({ signedIn: false, username: null, cart: false });
    expect(JSON.stringify(seen)).not.toContain(key);
    await post(`/internal/v1/support/${id}/messages`, { words: 'Use Can’t sign in? on the sign-in page.' }, desk);
    const ctx = { db, now: () => clock, siteOrigin: 'https://yuhshi.com', providers: { email: mail }, files } as unknown as AppContext;
    later(11);
    expect((await sweepSupport(ctx)).mailed).toBe(1);
    expect(mail.last()!.to).toBe('lost@example.com');
    expect(mail.last()!.text).toContain(`https://yuhshi.com/en/support/case?key=${key}`);
    const back = (await post('/v1/public/support/open', { key })).json();
    expect(back.messages.map((m: { mine: boolean }) => m.mine)).toEqual([true, false]);
    expect((await post('/v1/public/support/messages', { key, words: 'Thank you' })).statusCode).toBe(201);
    expect((await post('/v1/public/support/open', { key: 'x'.repeat(43) })).statusCode).toBe(404);
    expect((await post('/v1/public/support', { topic: 'account', words: 'hi', email: 'nope' })).statusCode).toBe(422);
  });
});

describe('the Help centre', () => {
  it('has every answer of YuhAssist once, except those about YuhAssist itself', () => {
    const shown = helpGroups.flatMap((g) => g.facts.map((f) => f.id));
    expect([...shown, ...S.helpCentre.notHere].sort()).toEqual(assist.facts.map((f) => f.id).sort());
    expect(new Set(shown).size).toBe(shown.length);
  });
  it('finds by title from the start of words, then by what is asked', () => {
    const w = (k: string) => words('en').t(k as never);
    expect(helpFind('pass', w).map((f) => f.id)).toContain('security');
    expect(helpFind('how do I sign out', w)[0]!.id).toBe('signOut');
    expect(helpFind('zzz', w)).toEqual([]);
  });
});

describe('the YuhSupport desk (owner, 2026-12-24)', () => {
  it('lets one person take a case, and another answer only after taking it over, noted', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const two = await staff('two@example.com');
    const { id } = (await open(ama.sessionToken)).json();
    expect((await post(`/internal/v1/support/${id}/take`, {}, one)).json().taken).toBe('you');
    expect((await get(`/internal/v1/support/${id}`, two)).taken).toBe('other');
    expect((await get('/internal/v1/support', two)).cases[0].taken).toBe('other');
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'Hello' }, two)).statusCode).toBe(409);
    expect((await post(`/internal/v1/support/${id}/take`, {}, two)).statusCode).toBe(409);
    expect((await post(`/internal/v1/support/${id}/release`, {}, two)).statusCode).toBe(409);
    expect((await post(`/internal/v1/support/${id}/take`, { over: true }, two)).statusCode).toBe(200);
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'Hello' }, two)).statusCode).toBe(201);
    const seen = await get(`/internal/v1/support/${id}`, one);
    expect(seen.taken).toBe('other');
    expect(seen.notes.map((n: { words: string }) => n.words)).toEqual(['Took this case over.']);
    // People never see who took it, or the notes.
    expect(JSON.stringify(await get(`/v1/me/support/${id}`, ama.sessionToken))).not.toMatch(/Took this|taken|usr_/);
    expect((await get('/internal/v1/support?view=mine', two)).cases.map((c: { id: string }) => c.id)).toEqual([id]);
    expect((await get('/internal/v1/support?view=mine', one)).cases).toEqual([]);
  });
  it('takes an untaken case by answering it, and hands it back', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const { id } = (await open(ama.sessionToken)).json();
    await post(`/internal/v1/support/${id}/messages`, { words: 'On it.' }, one);
    expect((await get(`/internal/v1/support/${id}`, one)).taken).toBe('you');
    expect((await post(`/internal/v1/support/${id}/release`, {}, one)).json().taken).toBeNull();
  });
  it('keeps notes for staff only, without card numbers, and gives them in Download my data', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const { id } = (await open(ama.sessionToken)).json();
    expect((await post(`/internal/v1/support/${id}/notes`, { words: 'Their card is 4111 1111 1111 1111' }, one)).statusCode).toBe(422);
    expect((await post(`/internal/v1/support/${id}/notes`, { words: '' }, one)).statusCode).toBe(422);
    expect((await post(`/internal/v1/support/${id}/notes`, { words: 'Upload service was slow at 09:00; asked the video team.' }, one)).statusCode).toBe(201);
    const mine = await get(`/v1/me/support/${id}`, ama.sessionToken);
    expect(JSON.stringify(mine)).not.toContain('video team');
    const { gather } = await import('../src/leave/download');
    const all = await gather(db, ama.userId);
    expect(all.support_notes).toEqual([expect.objectContaining({ written_by: 'YuhShi', words: 'Upload service was slow at 09:00; asked the video team.' })]);
    expect(JSON.stringify(all.support_cases)).not.toContain('taken_by');
  });
  it('reopens for 30 days within the open-case limit, then follows with a new one', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const { id, number } = (await open(ama.sessionToken)).json();
    await post(`/internal/v1/support/${id}/messages`, { words: 'Done.' }, one);
    await post(`/v1/me/support/${id}/close`, { stars: 5 }, ama.sessionToken);
    expect((await get(`/v1/me/support/${id}`, ama.sessionToken)).reopen).toBe(true);
    for (let i = 0; i < S.limits.openCases; i++) await open(ama.sessionToken);
    expect((await post(`/v1/me/support/${id}/reopen`, {}, ama.sessionToken)).statusCode).toBe(409);
    expect((await post(`/v1/me/support/${id}/messages`, { words: 'It came back' }, ama.sessionToken)).statusCode).toBe(409);
    await db.query("UPDATE support_cases SET state = 'closed' WHERE id <> $1", [id]);
    expect((await post(`/v1/me/support/${id}/reopen`, {}, ama.sessionToken)).json().state).toBe('open');
    expect(await get(`/v1/me/support/${id}`, ama.sessionToken)).toMatchObject({ state: 'open', stars: null, reopen: false });
    await post(`/internal/v1/support/${id}/messages`, { words: 'Fixed again.' }, one);
    await post(`/v1/me/support/${id}/close`, {}, ama.sessionToken);
    // Sessions end sooner than that, so the close is moved back instead of the clock forward.
    await db.query("UPDATE support_cases SET closed_at = closed_at - make_interval(days => $2) WHERE id = $1", [id, S.desk.reopenDays + 1]);
    expect((await get(`/v1/me/support/${id}`, ama.sessionToken)).reopen).toBe(false);
    expect((await post(`/v1/me/support/${id}/reopen`, {}, ama.sessionToken)).statusCode).toBe(409);
    const next = (await open(ama.sessionToken, { follows: id })).json();
    expect((await get(`/v1/me/support/${next.id}`, ama.sessionToken)).follows).toBe(number);
    expect((await get(`/internal/v1/support/${next.id}`, one)).linked).toEqual([expect.objectContaining({ id, why: 'follows' })]);
    // Someone else's case can't be followed.
    const kofi = await signIn('kofi@example.com');
    const theirs = (await open(kofi.sessionToken, { follows: id })).json();
    expect((await get(`/v1/me/support/${theirs.id}`, kofi.sessionToken)).follows).toBeNull();
  });
  it('joins two cases of the same person into one, and never across people or signed-out cases', async () => {
    const ama = await signIn('ama@example.com');
    const kofi = await signIn('kofi@example.com');
    const one = await staff('one@example.com');
    const a = (await open(ama.sessionToken)).json();
    later(1);
    const b = (await open(ama.sessionToken, { words: 'Also my video has no sound' })).json();
    const k = (await open(kofi.sessionToken)).json();
    await post('/v1/public/support', { topic: 'account', words: 'I can’t sign in', lang: 'en' });
    const signedOut = (await db.query<{ id: string }>('SELECT id FROM support_cases WHERE user_id IS NULL'))[0]!.id;
    expect((await get(`/internal/v1/support/${a.id}`, one)).joinable.map((c: { id: string }) => c.id)).toEqual([b.id]);
    expect((await post(`/internal/v1/support/${a.id}/merge`, { from: k.id }, one)).statusCode).toBe(403);
    expect((await post(`/internal/v1/support/${signedOut}/merge`, { from: a.id }, one)).statusCode).toBe(403);
    expect((await post(`/internal/v1/support/${a.id}/merge`, { from: b.id }, one)).statusCode).toBe(200);
    const into = await get(`/internal/v1/support/${a.id}`, one);
    expect(into.messages.map((m: { words: string }) => m.words)).toEqual(['My video stays at Checking since this morning', 'Also my video has no sound']);
    expect(into.notes[0].words).toBe(`Joined ${b.number} into this case.`);
    expect(into.linked).toEqual([expect.objectContaining({ id: b.id, why: 'joined' })]);
    expect((await get(`/v1/me/support/${b.id}`, ama.sessionToken)).merged).toEqual({ id: a.id, number: a.number });
    expect((await get('/v1/me/support', ama.sessionToken)).cases.map((c: { id: string }) => c.id)).toEqual([a.id]);
    expect((await post(`/v1/me/support/${b.id}/messages`, { words: 'hi' }, ama.sessionToken)).statusCode).toBe(404);
    expect((await post(`/internal/v1/support/${b.id}/messages`, { words: 'hi' }, one)).statusCode).toBe(409);
    expect((await post(`/internal/v1/support/${a.id}/merge`, { from: b.id }, one)).statusCode).toBe(409);
  });
  it('offers saved replies with YuhAssist’s first, in English and in the person’s language', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const { id } = (await open(ama.sessionToken, { topic: 'account', words: 'How do I sign out of YuhShi?' })).json();
    const r = await get(`/internal/v1/support/${id}/replies`, one);
    expect(r.replies[0]).toMatchObject({ id: 'signOut', fits: true, theirs: null });
    expect(r.replies.some((x: { id: string }) => x.id === 'safety')).toBe(false);
    const rest = r.replies.filter((x: { fits: boolean }) => !x.fits).map((x: { question: string }) => x.question);
    expect(rest).toEqual([...rest].sort(new Intl.Collator('en').compare));
    expect(JSON.stringify(r)).not.toMatch(/\{\w+\}|assist\./);
    const ar = (await open(ama.sessionToken, { topic: 'account', words: 'كيف أخرج من حسابي', lang: 'ar' })).json();
    const rAr = await get(`/internal/v1/support/${ar.id}/replies`, one);
    // The person's own words only once their language has passed the full translation testing (rule 21).
    const released = siteLanguages.includes('ar');
    expect(rAr.lang).toBe(released ? 'ar' : 'en');
    if (released) expect(rAr.replies[0].theirs).toMatch(/[\u0600-\u06FF]/);
    else expect(rAr.replies[0].theirs).toBeNull();
  });
  it('closes as solved by YuhAssist only before YuhSupport answered, unrated, and counts it for staff', async () => {
    const ama = await signIn('ama@example.com');
    const one = await staff('one@example.com');
    const a = (await open(ama.sessionToken)).json();
    await post(`/v1/me/support/${a.id}/close`, { solvedBy: 'assist', stars: 5 }, ama.sessionToken);
    expect(await get(`/v1/me/support/${a.id}`, ama.sessionToken)).toMatchObject({ state: 'closed', solvedBy: 'assist', stars: null });
    const b = (await open(ama.sessionToken)).json();
    await post(`/internal/v1/support/${b.id}/messages`, { words: 'Here you go.' }, one);
    await post(`/v1/me/support/${b.id}/close`, { solvedBy: 'assist' }, ama.sessionToken);
    expect((await get(`/v1/me/support/${b.id}`, ama.sessionToken)).solvedBy).toBeNull();
    const t = await get('/internal/v1/support/totals', one);
    expect(t).toMatchObject({ opened: 2, solvedByAssist: 1, waiting: 0 });
  });
  it('shows totals with small groups as Other and never per staff member, and low ratings to review', async () => {
    const one = await staff('one@example.com');
    for (let i = 0; i < 7; i++) {
      const p = await signIn(`p${i}@example.com`);
      await open(p.sessionToken, { topic: i < 5 ? 'videos' : 'payments', lang: 'en', details: { country: i < 5 ? 'CM' : 'GH' } });
      later(10);
    }
    const t = await get('/internal/v1/support/totals', one);
    expect(t.waiting).toBe(7);
    expect(t.untaken).toBe(7);
    expect(t.oldestMinutes).toBe(70);
    expect(t.byTopic).toEqual([{ id: 'videos', n: 5 }, { id: 'other', n: 2 }]);
    expect(t.byCountry).toEqual([{ id: 'CM', n: 5 }, { id: 'other', n: 2 }]);
    expect(JSON.stringify(t)).not.toMatch(/usr_|staff/);
    const id = (await get('/internal/v1/support', one)).cases[0].id;
    await post(`/internal/v1/support/${id}/messages`, { words: 'Answer' }, one);
    expect((await get('/internal/v1/support/totals', one)).firstAnswerMinutes).toBe(70);
    await db.query('UPDATE support_cases SET stars = 1, state = $2 WHERE id = $1', [id, 'closed']);
    expect((await get('/internal/v1/support?view=low', one)).cases).toEqual([expect.objectContaining({ id, stars: 1 })]);
  });
});
