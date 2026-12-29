/** YuhLive Support: who gets a chat, every change as a line, and YuhAssist on both sides (owner, 2026-12-24; registers/support.v1.json assigning). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { foldLines, support as S } from '@yuhshi/registers/support';
import { resetSupportMemory } from '../src/modules/support';
import { assignSupport, cleanName } from '../src/modules/support-live';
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
const A = S.assigning;
const ctx = () => ({ db, now: () => clock, ownerUserIds: [], providers: {}, siteOrigin: 'https://yuhshi.com', files }) as unknown as AppContext;
const later = async (seconds: number, ...beat: string[]) => {
  // Time passes in steps a desk would ask in, so helpers who are there stay there.
  for (let left = seconds; left > 0; left -= 30) {
    clock = new Date(clock.getTime() + Math.min(30, left) * 1000);
    for (const t of beat) await get('/internal/v1/support/live', t);
    await assignSupport(ctx());
  }
};
type Ask = { topic?: string; words?: string; lang?: string };
const open = async (t: string, more: Ask = {}) => (await post('/v1/me/support', { topic: 'videos', words: 'My video stays at Checking since this morning', lang: 'en', ...more }, t)).json() as { id: string };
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
const seen = (id: string, t: string) => get(`/v1/me/support/${id}`, t);
/** The lines as "kind name>to team". */
const lines = async (id: string, t: string) => ((await seen(id, t)).events as Array<{ kind: string; name: string | null; to: string | null; team: string | null }>).map((e) => [e.kind, e.name && (e.to ? `${e.name}>${e.to}` : e.name), e.team].filter(Boolean).join(' '));

describe('who gets the chat', () => {
  it('John joins, passes on to payments, Mercy joins, and the person reads every step', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John');
    const mercy = await helper('Mercy', { teams: ['payments'] });
    const { id } = await open(ama);
    expect((await seen(id, ama)).live).toMatchObject({ state: 'next', leave: true });
    const [first, second] = (await rings(john)).length ? [john, mercy] : [mercy, john];
    expect(first).toBe(john); // Mercy is only in payments.
    expect(await rings(second)).toEqual([]);
    expect((await accept(id, john)).statusCode).toBe(200);
    expect((await seen(id, ama)).live).toMatchObject({ state: 'on', names: ['John'], other: true });
    await post(`/internal/v1/support/${id}/messages`, { words: 'Hello, I am John.' }, john);
    expect((await seen(id, ama)).messages.at(-1)).toMatchObject({ mine: false, by: 'John' });
    // The note is needed, private, and never holds a card number.
    expect((await post(`/internal/v1/support/${id}/pass`, { team: 'payments' }, john)).statusCode).toBe(422);
    expect((await post(`/internal/v1/support/${id}/pass`, { team: 'payments', words: 'Card 4111 1111 1111 1111' }, john)).statusCode).toBe(422);
    expect((await post(`/internal/v1/support/${id}/pass`, { team: 'payments', words: 'Paid twice, please check.' }, john)).statusCode).toBe(200);
    // John stays until Mercy accepts, and can still answer.
    expect((await seen(id, ama)).live).toMatchObject({ state: 'passing', names: ['John'] });
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'One moment.' }, john)).statusCode).toBe(201);
    const offer = (await live(mercy)).offers[0];
    expect(offer).toMatchObject({ id, from: 'John', team: 'payments', note: 'Passed on to the payments team: Paid twice, please check.' });
    await accept(id, mercy);
    expect((await seen(id, ama)).live).toMatchObject({ state: 'on', names: ['Mercy'] });
    expect(await lines(id, ama)).toEqual(['looking', 'next', 'joined John', 'passing John payments', 'moved John>Mercy payments', 'fresh Mercy']);
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'Still me' }, john)).statusCode).toBe(409);
    // The private reason and who is who never reach the person.
    expect(JSON.stringify(await seen(id, ama))).not.toMatch(/Paid twice|staff_id|@example/);
    expect((await lines(id, ama)).length).toBe((await seen(id, ama)).events.length);
  });

  it('ends a live chat for hurtful words only after the warning, keeps the conversation open, and never in danger', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John');
    const { id } = await open(ama);
    await accept(id, john);
    const write = (words: string) => post(`/v1/me/support/${id}/messages`, { words }, ama);
    const end = () => post(`/internal/v1/support/${id}/unkind`, {}, john);
    expect((await end()).statusCode).toBe(403);
    expect((await write('You idiot, fix it')).statusCode).toBe(201);
    expect((await end()).statusCode).toBe(403);
    expect((await write('You are useless')).statusCode).toBe(201);
    expect((await get(`/internal/v1/support/${id}`, john)).hurt).toBe(2);
    // A helper keeps kind words too.
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'You are stupid' }, john)).statusCode).toBe(422);
    expect((await end()).statusCode).toBe(200);
    // The person reads who ended it; what is noted for staff stays with staff. Help goes on in writing.
    expect(await lines(id, ama)).toContain('unkind John');
    expect((await lines(id, ama)).some((l) => l.startsWith('hurt'))).toBe(false);
    expect((await seen(id, ama)).live).toMatchObject({ state: 'idle', tell: false });
    expect((await write('Please, my video')).statusCode).toBe(201);
    expect(await rings(john)).toEqual([]);
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'Your video is ready now.' }, john)).statusCode).toBe(201);
    // Danger always gets a person at once, whatever was said before.
    await write('Someone is going to kill me, help me now');
    expect((await get(`/internal/v1/support/${id}`, john)).urgent).toBe(true);
    expect((await end()).statusCode).toBeGreaterThanOrEqual(403);
  });

  it('gives one chat to one helper, even when two accept at the same moment', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John');
    const { id } = await open(ama);
    const mercy = await helper('Mercy');
    await Promise.all([assignSupport(ctx()), assignSupport(ctx()), assignSupport(ctx())]);
    expect((await rings(john)).length + (await rings(mercy)).length).toBe(1);
    const both = await Promise.all([accept(id, john), accept(id, mercy)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await lines(id, ama)).filter((l) => l.startsWith('joined'))).toHaveLength(1);
  });

  it('goes to the fewest chats, their language, and the same helper as before', async () => {
    const [ama, kofi, lea] = [await signIn('ama@example.com'), await signIn('kofi@example.com'), await signIn('lea@example.com')].map((x) => x.sessionToken) as [string, string, string];
    const john = await helper('John');
    const a = await open(ama);
    await accept(a.id, john);
    const mercy = await helper('Mercy', { langs: ['en', 'fr'] });
    const b = await open(kofi);
    expect(await rings(mercy)).toEqual([b.id]);
    await accept(b.id, mercy);
    // Both have one chat now: French goes to the one who speaks it.
    const c = await open(lea, { lang: 'fr', words: 'Ma vidéo ne marche pas' });
    expect(await rings(mercy)).toEqual([c.id]);
    await accept(c.id, mercy);
    // Kofi comes back within a week: Mercy again, though John has fewer chats.
    await post(`/v1/me/support/${b.id}/close`, {}, kofi);
    const again = await open(kofi);
    expect((await live(mercy)).offers).toEqual([expect.objectContaining({ id: again.id, again: true })]);
  });

  it('keeps to the limit, says who waits, and takes danger first', async () => {
    const people = await Promise.all(['a', 'b', 'c'].map(async (n) => (await signIn(`${n}@example.com`)).sessionToken));
    const john = await helper('John', { max: 1 });
    const a = await open(people[0]!);
    await accept(a.id, john);
    const b = await open(people[1]!);
    expect(await rings(john)).toEqual([]);
    expect((await seen(b.id, people[1]!)).live.state).toBe('next');
    clock = new Date(clock.getTime() + 1000);
    const c = await open(people[2]!);
    expect(await lines(c.id, people[2]!)).toEqual(['looking', 'queue']);
    // Never how many, never how long.
    expect(JSON.stringify((await seen(c.id, people[2]!)).live)).not.toMatch(/\d/);
    await post(`/v1/me/support/${c.id}/messages`, { words: 'Someone is threatening me and I am scared' }, people[2]!);
    expect(await rings(john)).toEqual([c.id]);
    await accept(c.id, john);
    await post(`/v1/me/support/${a.id}/close`, {}, people[0]!);
    // One chat about danger is all a helper has.
    expect(await rings(john)).toEqual([]);
    await post(`/internal/v1/support/${c.id}/messages`, { words: 'I am here with you.' }, john);
    await post(`/internal/v1/support/${c.id}/close`, {}, john);
    // And a short rest after it.
    expect((await live(john)).me.resting).toBe(true);
    expect(await rings(john)).toEqual([]);
    await later(A.restMinutesAfterDanger * 60 + 1, john);
    expect(await rings(john)).toEqual([b.id]);
  });

  it('sends money, account and privacy only to that team or a lead', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John');
    const { id } = await open(ama, { topic: 'payments', words: 'I paid twice' });
    expect(await rings(john)).toEqual([]);
    expect(await lines(id, ama)).toEqual(['looking', 'nobody']);
    const aisha = await helper('Aisha', { lead: true });
    await assignSupport(ctx());
    expect(await rings(aisha)).toEqual([id]);
  });

  it('never goes to the person themselves, or to someone they blocked', async () => {
    const ama = await signIn('ama@example.com');
    const john = await helper('John');
    const his = await open(john);
    expect(await rings(john)).toEqual([]);
    await post(`/v1/me/support/${his.id}/close`, {}, john);
    await db.query("INSERT INTO blocks (blocker_id, blocked_id, created_at) SELECT $1, staff_id, now() FROM support_helpers WHERE name = 'John'", [ama.userId]);
    await open(ama.sessionToken);
    expect(await rings(john)).toEqual([]);
  });
});

describe('when something changes', () => {
  it('goes to the next helper after 45 seconds, and sets one who misses twice to Away', async () => {
    const [ama, kofi] = [(await signIn('ama@example.com')).sessionToken, (await signIn('kofi@example.com')).sessionToken];
    const john = await helper('John');
    const a = await open(ama);
    const mercy = await helper('Mercy');
    expect(await rings(john)).toEqual([a.id]);
    await later(A.acceptSeconds + 1, john, mercy);
    expect(await rings(john)).toEqual([]);
    expect(await rings(mercy)).toEqual([a.id]);
    await accept(a.id, mercy);
    await open(kofi);
    expect(await rings(john)).toHaveLength(1);
    await later(A.acceptSeconds + 1, john, mercy);
    expect((await live(john)).me.status).toBe('away');
    expect(await rings(mercy)).toHaveLength(1);
  });

  it('finds someone else when a helper is lost, first of all, and says so', async () => {
    const [ama, kofi] = [(await signIn('ama@example.com')).sessionToken, (await signIn('kofi@example.com')).sessionToken];
    const john = await helper('John');
    const a = await open(ama);
    await accept(a.id, john);
    await post(`/internal/v1/support/${a.id}/messages`, { words: 'Hello' }, john);
    await post('/internal/v1/support/me', { status: 'finishing' }, john);
    const k = await open(kofi);
    await later(S.live.awaySeconds + 5);
    expect(await lines(a.id, ama)).toEqual(['looking', 'next', 'joined John', 'lost John', 'nobody']);
    expect((await seen(a.id, ama)).live.state).toBe('away');
    const mercy = await helper('Mercy', { max: 1 });
    expect(await rings(mercy)).toEqual([a.id]);
    await accept(a.id, mercy);
    expect((await lines(a.id, ama)).slice(-2)).toEqual(['next', 'fresh Mercy']);
    expect(await rings(mercy)).toEqual([]);
    expect((await seen(k.id, kofi)).live.state).toBe('next');
  });

  it('lets a specialist and a senior join without losing the first helper', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John');
    const { id } = await open(ama);
    await accept(id, john);
    const mercy = await helper('Mercy', { teams: ['calls'] });
    const aisha = await helper('Aisha', { lead: true, status: 'here', max: 1 });
    await post(`/internal/v1/support/${id}/ask`, { team: 'calls', words: 'Is this the call fault?' }, john);
    // A lead may take it too; whoever it rings for accepts.
    const who = (await rings(mercy)).length ? mercy : aisha;
    await accept(id, who);
    expect((await seen(id, ama)).live.names).toHaveLength(2);
    expect((await post(`/internal/v1/support/${id}/messages`, { words: 'Yes, it is.' }, who)).statusCode).toBe(201);
    await post('/internal/v1/support/me', { status: 'away' }, who);
    expect((await lines(id, ama)).at(-1)).toMatch(/^out /);
    if (who === aisha) await post('/internal/v1/support/me', { status: 'here' }, aisha);
    await post(`/internal/v1/support/${id}/ask`, { purpose: 'senior', words: 'Needs a decision' }, john);
    await accept(id, aisha);
    expect((await seen(id, ama)).live.names).toEqual(['Aisha', 'John']);
    expect((await lines(id, ama)).at(-1)).toBe('senior Aisha');
    // The lead goes: John is still there, and nobody new is looked for.
    await post('/internal/v1/support/me', { status: 'away' }, aisha);
    expect((await lines(id, ama)).at(-1)).toBe('stays Aisha>John');
    expect((await seen(id, ama)).live).toMatchObject({ state: 'on', names: ['John'] });
  });

  it('moves up to a senior by itself when the time is over, and shows a lead what is close', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const { id } = await open(ama, { words: 'Someone is threatening me and I am scared' });
    clock = new Date(clock.getTime() + 50 * 60_000);
    const aisha = await helper('Aisha', { lead: true, status: 'finishing' });
    expect((await live(aisha)).lead.waiting).toEqual([expect.objectContaining({ id, urgent: true, close: true })]);
    await later(11 * 60, aisha);
    expect((await live(aisha)).lead.waiting.map((w: { purpose: string }) => w.purpose).sort()).toEqual(['helper', 'senior']);
    await post('/internal/v1/support/me', { status: 'here' }, aisha);
    await accept(id, aisha);
    await accept(id, aisha);
    expect((await live(aisha)).lead.waiting).toEqual([]);
  });

  it('lets the person ask for someone else once, leave the queue and come back', async () => {
    const [ama, kofi] = [(await signIn('ama@example.com')).sessionToken, (await signIn('kofi@example.com')).sessionToken];
    const john = await helper('John');
    const a = await open(ama);
    await accept(a.id, john);
    const mercy = await helper('Mercy');
    expect((await post(`/v1/me/support/${a.id}/other`, {}, kofi)).statusCode).toBe(404);
    expect((await post(`/v1/me/support/${a.id}/other`, {}, ama)).statusCode).toBe(200);
    expect(await rings(john)).toEqual([]);
    expect(await rings(mercy)).toEqual([a.id]);
    await accept(a.id, mercy);
    expect(await lines(a.id, ama)).toEqual(['looking', 'next', 'joined John', 'other John', 'fresh Mercy']);
    expect((await seen(a.id, ama)).live.other).toBe(false);
    expect((await post(`/v1/me/support/${a.id}/other`, {}, ama)).statusCode).toBe(409);
    await post('/internal/v1/support/me', { status: 'break' }, john);
    await post('/internal/v1/support/me', { status: 'break' }, mercy);
    const k = await open(kofi);
    expect((await post(`/v1/me/support/${k.id}/leave`, {}, kofi)).statusCode).toBe(200);
    expect((await seen(k.id, kofi)).live).toMatchObject({ state: 'idle', tell: true });
    await post(`/v1/me/support/${k.id}/tell`, {}, kofi);
    clock = new Date(clock.getTime() + 60_000);
    await live(john);
    await post('/internal/v1/support/me', { status: 'here' }, john);
    await accept(k.id, john);
    // They weren't looking: one alert, without a word of the conversation.
    const news = (await get('/v1/notifications', kofi)).items.filter((n: { kind: string }) => n.kind === 'support-joined');
    expect(news).toEqual([expect.objectContaining({ link: { supportId: k.id } })]);
  });

  it('says nobody is here, keeps the chat, and rings the first helper who comes', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const { id } = await open(ama);
    expect(await lines(id, ama)).toEqual(['nobody']);
    for (let i = 0; i < 3; i++) await assignSupport(ctx());
    expect(await lines(id, ama)).toEqual(['nobody']);
    const john = await helper('John');
    expect(await rings(john)).toEqual([id]);
    await accept(id, john);
    expect(await lines(id, ama)).toEqual(['nobody', 'next', 'joined John']);
  });

  it('frees the helper of a chat gone quiet, which stays open, and says who closed it', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const john = await helper('John', { max: 1 });
    const { id } = await open(ama);
    await accept(id, john);
    await post(`/internal/v1/support/${id}/messages`, { words: 'Is it fixed?' }, john);
    await later(A.quietMinutes * 60 + 31, john);
    expect((await lines(id, ama)).at(-1)).toBe('quiet');
    expect((await live(john)).chats).toEqual([]);
    await post(`/v1/me/support/${id}/messages`, { words: 'Yes, thank you' }, ama);
    expect((await live(john)).chats).toEqual([expect.objectContaining({ id, unread: true })]);
    await post(`/internal/v1/support/${id}/messages`, { words: 'Good!' }, john);
    await post(`/internal/v1/support/${id}/close`, {}, john);
    expect((await lines(id, ama)).at(-1)).toBe('closedBy John');
    await post(`/v1/me/support/${id}/reopen`, {}, ama);
    expect((await lines(id, ama)).at(-1)).toBe('reopened');
    expect((await seen(id, ama)).live).toMatchObject({ state: 'on', names: ['John'] });
    await post(`/v1/me/support/${id}/close`, {}, ama);
    expect((await lines(id, ama)).at(-1)).toBe('closedYou');
  });
});

describe('YuhAssist in YuhLive Support', () => {
  it('tells helpers what it reads, which team fits and what didn’t help, and the person never sees that', async () => {
    const ama = (await signIn('ama@example.com')).sessionToken;
    const aisha = await helper('Aisha', { lead: true });
    const { id } = await open(ama, { topic: 'other', words: 'How do I sign out on my sister’s tablet?' });
    expect((await post(`/v1/me/support/${id}/tried`, { fact: 'nonsense' }, ama)).statusCode).toBe(422);
    await post(`/v1/me/support/${id}/tried`, { fact: 'signOut' }, ama);
    await post(`/v1/me/support/${id}/tried`, { fact: 'signOut' }, ama);
    const offer = (await live(aisha)).offers[0];
    expect(offer.assist).toMatchObject({ fact: 'signOut' });
    expect(offer.tried).toHaveLength(1);
    expect(JSON.stringify(offer)).not.toContain('sister');
    expect((await get(`/internal/v1/support/${id}`, aisha)).assist).toMatchObject({ fact: 'signOut', team: 'account' });
    expect((await lines(id, ama)).join()).not.toContain('assist');
    await post(`/v1/me/support/${id}/close`, { solvedBy: 'assist' }, ama);
    expect(await rings(aisha)).toEqual([]);
  });
});

describe('the lead', () => {
  it('sets teams, shows one line about a known fault, and nobody else can', async () => {
    const people = await Promise.all(Array.from({ length: A.faults.casesFrom }, async (_, i) => (await signIn(`p${i}@example.com`)).sessionToken));
    const john = await helper('John', { status: 'break' });
    const aisha = await helper('Aisha', { lead: true, status: 'finishing' });
    const ids = [];
    for (const p of people) ids.push((await open(p, { topic: 'calls', words: 'My call has no sound' })).id);
    const l = await live(aisha);
    expect(l.lead.faults).toEqual([{ topic: 'calls', n: A.faults.casesFrom }]);
    expect((await live(john)).lead).toBeNull();
    expect((await post('/internal/v1/support/known', { topic: 'calls', on: true }, john)).statusCode).toBe(403);
    await post('/internal/v1/support/known', { topic: 'calls', on: true }, aisha);
    expect((await seen(ids[0]!, people[0]!)).known).toBe(true);
    const him = l.helpers.find((h: { name: string }) => h.name === 'John').id;
    expect((await post(`/internal/v1/support/helpers/${him}`, { teams: ['payments'] }, john)).statusCode).toBe(403);
    expect((await post(`/internal/v1/support/helpers/${him}`, { teams: ['payments', 'nonsense'] }, aisha)).statusCode).toBe(200);
    expect((await live(john)).me.teams).toEqual(['payments']);
    // A lead can move a waiting chat to one helper.
    await post('/internal/v1/support/me', { status: 'here' }, john);
    await post(`/internal/v1/support/${ids[1]}/pass`, { to: him, words: 'John knows this one' }, aisha);
    expect(await rings(john)).toContain(ids[1]);
  });
  it('shows no totals or scores of a helper', async () => {
    const aisha = await helper('Aisha', { lead: true });
    expect(Object.keys((await live(aisha)).helpers[0]).sort()).toEqual(['id', 'langs', 'lead', 'load', 'max', 'name', 'status', 'teams', 'you']);
  });
});

describe('names and folding', () => {
  it('takes a first name or work name in any script, and nothing that could find a person', () => {
    expect(['John', 'Aïcha', 'محمد', 'O’Neil', 'Anne-Marie'].map(cleanName)).toEqual(['John', 'Aïcha', 'محمد', 'O’Neil', 'Anne-Marie']);
    expect(['', 'John Smith', 'john@x.com', '+237600', 'A'.repeat(21), '@john'].map(cleanName)).toEqual([null, null, null, null, null, null]);
  });
  it('folds five or more lines in a row and keeps the newest three', () => {
    expect(foldLines([1, 2, 3, 4], false)).toEqual({ hidden: 0, shown: [1, 2, 3, 4] });
    expect(foldLines([1, 2, 3, 4, 5], false)).toEqual({ hidden: 2, shown: [3, 4, 5] });
    expect(foldLines([1, 2, 3, 4, 5], true).shown).toHaveLength(5);
  });
});
