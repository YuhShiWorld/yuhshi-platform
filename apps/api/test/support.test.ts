/** YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { helpFind, helpGroups, support as S } from '@yuhshi/registers/support';
import { assist } from '@yuhshi/registers/assist';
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
async function staff(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await post('/v1/passkeys/register/options', {}, first.sessionToken)).json();
  await post('/v1/passkeys/register/verify', { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' }, first.sessionToken);
  const opts = (await post('/v1/auth/passkey/options', {})).json();
  const done = (await post('/v1/auth/passkey/finish', { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{feedback}', now())", [first.userId]);
  return done.sessionToken as string;
}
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
    expect(JSON.stringify(mine)).not.toContain('staff');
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
    await post('/internal/v1/support/here', { on: true }, desk);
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
