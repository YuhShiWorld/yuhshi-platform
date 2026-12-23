/** YuhSpace part 1 on the server (MVP2 5.5, owner 2026-12-16; registers/spaces.v1.json). */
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

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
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
    httpFetch: async () => new Response('{}', { status: 200 }),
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

const create = (t: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/spaces', headers: auth(t), payload });
const sp = (t: string, id: string, what = '', method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', payload?: Record<string, unknown>) =>
  app.inject({ method, url: `/v1/spaces/${id}${what ? '/' + what : ''}`, headers: auth(t), ...(payload ? { payload } : {}) });
const accra = { name: 'Accra Weavers', about: 'Kente and more.', type: 'culture', access: 'open', places: ['GH'], languages: ['en'], rules: ['Be kind.', 'Credit the weaver.'] };

describe('YuhSpace', () => {
  it('any age-checked adult creates up to 5; the founder holds every power; lists carry no numbers', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const young = await signIn('young@example.com');
    expect((await create(young.sessionToken, accra)).statusCode).toBe(403);
    const r = await create(ama.sessionToken, accra);
    expect(r.statusCode).toBe(200);
    const s = r.json().space;
    expect(s).toMatchObject({ name: 'Accra Weavers', yourRole: 'founder', can: { manage: true, delete: true, post: true } });
    expect(s).not.toHaveProperty('members');
    for (let i = 2; i <= 5; i++) expect((await create(ama.sessionToken, { ...accra, name: `Space ${i}` })).statusCode).toBe(200);
    expect((await create(ama.sessionToken, { ...accra, name: 'Space 6' })).statusCode).toBe(429);
    for (const [bad, field] of [[{ name: 'Hi' }, 'name'], [{ type: 'party' }, 'type'], [{ access: 'secret' }, 'access'], [{ places: ['ZZ'] }, 'places'], [{ rules: Array(11).fill('x') }, 'rules']] as const) {
      const b = await create(ama.sessionToken, { ...accra, ...bad });
      expect(b.json().field, field).toBe(field);
    }
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const found = (await app.inject({ method: 'GET', url: '/v1/spaces?place=GH&type=culture', headers: auth(kofi.sessionToken) })).json().spaces;
    expect(found).toHaveLength(5);
    expect(found[0]).not.toHaveProperty('count');
    expect((await app.inject({ method: 'GET', url: '/v1/spaces?place=BR', headers: auth(kofi.sessionToken) })).json().spaces).toEqual([]);
  });

  it('open joins at once after agreeing to the rules; approval asks the moderators; read-only joins as a guest', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const open = (await create(ama.sessionToken, accra)).json().space;
    expect((await sp(kofi.sessionToken, open.id, 'posts')).statusCode).toBe(403);
    expect((await sp(kofi.sessionToken, open.id, 'join', 'POST', {})).json().field).toBe('acceptRules');
    expect((await sp(kofi.sessionToken, open.id, 'join', 'POST', { acceptRules: true })).json()).toMatchObject({ state: 'member', space: { yourRole: 'member' } });

    const asked = (await create(ama.sessionToken, { ...accra, name: 'Weavers Guild', access: 'approval', rules: [] })).json().space;
    expect((await sp(kofi.sessionToken, asked.id, 'join', 'POST', {})).json().state).toBe('requested');
    const notes = await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [ama.userId]);
    expect(notes.map((n) => n.kind)).toContain('space-request');
    const q = (await sp(ama.sessionToken, asked.id, 'moderation')).json();
    expect(q.requests.map((x: { person: { userId: string } }) => x.person.userId)).toEqual([kofi.userId]);
    await sp(ama.sessionToken, asked.id, `requests/${kofi.userId}`, 'POST', { yes: true });
    expect((await sp(kofi.sessionToken, asked.id)).json().space.yourRole).toBe('member');

    const notice = (await create(ama.sessionToken, { ...accra, name: 'Weaving Notices', access: 'read-only', rules: [] })).json().space;
    const j = (await sp(kofi.sessionToken, notice.id, 'join', 'POST', {})).json().space;
    expect(j).toMatchObject({ yourRole: 'guest', can: { read: true, post: false } });
    expect((await sp(kofi.sessionToken, notice.id, 'posts', 'POST', { body: 'Hello' })).statusCode).toBe(403);
    expect((await sp(ama.sessionToken, notice.id, 'posts', 'POST', { body: 'Market day moved to Friday.' })).statusCode).toBe(200);
  });

  it('invitation-only spaces are hidden from everyone but members and invitees; invitations go to mutual Keep ups', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const priv = (await create(ama.sessionToken, { ...accra, access: 'invitation', rules: [] })).json().space;
    expect((await sp(kofi.sessionToken, priv.id)).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/v1/spaces', headers: auth(kofi.sessionToken) })).json().spaces).toEqual([]);
    expect((await sp(ama.sessionToken, priv.id, 'invites', 'POST', { userId: kofi.userId })).statusCode).toBe(403);
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    expect((await sp(ama.sessionToken, priv.id, 'invites', 'POST', { userId: kofi.userId })).statusCode).toBe(200);
    expect((await sp(kofi.sessionToken, priv.id)).json().space).toMatchObject({ invited: true, yourRole: null });
    expect((await sp(esi.sessionToken, priv.id, 'join', 'POST', {})).statusCode).toBe(404);
    expect((await sp(kofi.sessionToken, priv.id, 'join', 'POST', {})).json().space.yourRole).toBe('member');
  });

  it('roles go only downwards; ownership is handed on; moderators remove and ban below their own role', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    for (const p of [kofi, esi]) await sp(p.sessionToken, s.id, 'join', 'POST', {});
    expect((await sp(ama.sessionToken, s.id, `members/${kofi.userId}/role`, 'POST', { role: 'moderator' })).statusCode).toBe(200);
    expect((await sp(kofi.sessionToken, s.id, `members/${esi.userId}/role`, 'POST', { role: 'contributor' })).statusCode).toBe(403);
    expect((await sp(kofi.sessionToken, s.id, `members/${ama.userId}/remove`, 'POST', {})).statusCode).toBe(403);
    expect((await sp(kofi.sessionToken, s.id, `members/${esi.userId}/remove`, 'POST', { ban: true })).statusCode).toBe(200);
    expect((await sp(esi.sessionToken, s.id, 'join', 'POST', {})).statusCode).toBe(403);
    expect((await sp(ama.sessionToken, s.id, 'leave', 'POST', {})).statusCode).toBe(409);
    expect((await sp(ama.sessionToken, s.id, `members/${kofi.userId}/role`, 'POST', { role: 'owner' })).statusCode).toBe(200);
    expect((await sp(ama.sessionToken, s.id)).json().space.yourRole).toBe('administrator');
    expect((await sp(kofi.sessionToken, s.id)).json().space.can.delete).toBe(true);
    const members = (await sp(kofi.sessionToken, s.id, 'members')).json().members;
    expect(members.map((x: { role: string }) => x.role)).toEqual(['owner', 'administrator']);
  });

  it('discussions: replies in order, the author told, locked ones refuse replies, hidden ones only moderators see; blocks hide words', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    for (const p of [kofi, esi]) await sp(p.sessionToken, s.id, 'join', 'POST', {});
    const d = (await sp(kofi.sessionToken, s.id, 'discussions', 'POST', { title: 'Best thread for Adinkra?', body: 'Asking for a friend.' })).json().id;
    await sp(esi.sessionToken, s.id, `discussions/${d}/replies`, 'POST', { body: 'Cotton from Bonwire.' });
    clock = new Date(clock.getTime() + 60_000);
    await sp(ama.sessionToken, s.id, `discussions/${d}/replies`, 'POST', { body: 'Silk if you can.' });
    const t = (await sp(kofi.sessionToken, s.id, `discussions/${d}`)).json();
    expect(t.replies.map((x: { body: string }) => x.body)).toEqual(['Cotton from Bonwire.', 'Silk if you can.']);
    expect((await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [kofi.userId])).map((n) => n.kind)).toContain('space-reply');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, esi.userId, clock.toISOString()]);
    expect((await sp(kofi.sessionToken, s.id, `discussions/${d}`)).json().replies).toHaveLength(1);
    expect((await sp(kofi.sessionToken, s.id, 'moderate', 'POST', { kind: 'discussion', itemId: d, action: 'lock' })).statusCode).toBe(403);
    await sp(ama.sessionToken, s.id, 'moderate', 'POST', { kind: 'discussion', itemId: d, action: 'lock' });
    expect((await sp(esi.sessionToken, s.id, `discussions/${d}/replies`, 'POST', { body: 'More.' })).statusCode).toBe(409);
    await sp(ama.sessionToken, s.id, 'moderate', 'POST', { kind: 'discussion', itemId: d, action: 'hide' });
    expect((await sp(esi.sessionToken, s.id, 'discussions')).json().discussions).toEqual([]);
    expect((await sp(ama.sessionToken, s.id, 'discussions')).json().discussions[0]).toMatchObject({ hidden: true, locked: true });
  });

  it('reports reach the safety team; moderators see what was reported, never who reported it; contact goes to the queue', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await sp(kofi.sessionToken, s.id, 'join', 'POST', {});
    const p = (await sp(ama.sessionToken, s.id, 'posts', 'POST', { body: 'Buy cheap gold here.' })).json().id;
    expect((await sp(kofi.sessionToken, s.id, 'report', 'POST', { kind: 'post', itemId: p, reason: 'spam' })).statusCode).toBe(200);
    expect((await sp(kofi.sessionToken, s.id, 'report', 'POST', { kind: 'space', reason: 'spam' })).statusCode).toBe(200);
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM reports ORDER BY created_at')).map((r) => r.subject_kind).sort()).toEqual(['space', 'space-post']);
    await sp(kofi.sessionToken, s.id, 'contact', 'POST', { body: 'Can we have a Twi channel?' });
    const q = (await sp(ama.sessionToken, s.id, 'moderation')).json();
    expect(q.reported).toEqual([{ kind: 'post', id: p, text: 'Buy cheap gold here.', author: expect.objectContaining({ userId: ama.userId }) }]);
    expect(JSON.stringify(q.reported)).not.toContain(kofi.userId);
    expect(q.messages[0]).toMatchObject({ body: 'Can we have a Twi channel?' });
  });

  it("a space's events: hosts create them; only members see them, and they stay out of the public list", async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await sp(kofi.sessionToken, s.id, 'join', 'POST', {});
    const night = { title: 'Weaving night', topic: 'workshop', minutes: 60, startsAt: new Date(clock.getTime() + 3600_000).toISOString(), spaceId: s.id };
    expect((await app.inject({ method: 'POST', url: '/v1/events', headers: auth(kofi.sessionToken), payload: night })).statusCode).toBe(403);
    const ev = (await app.inject({ method: 'POST', url: '/v1/events', headers: auth(ama.sessionToken), payload: night })).json().event;
    expect(ev).toMatchObject({ audience: 'space', spaceId: s.id });
    expect((await sp(kofi.sessionToken, s.id, 'events')).json().events.map((e: { id: string }) => e.id)).toEqual([ev.id]);
    expect((await app.inject({ method: 'GET', url: `/v1/events/${ev.id}`, headers: auth(kofi.sessionToken) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/v1/events/${ev.id}`, headers: auth(esi.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/v1/events', headers: auth(kofi.sessionToken) })).json().events).toEqual([]);
  });

  it('the library: contributors add, members only read; deleting the space cancels its events', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await sp(kofi.sessionToken, s.id, 'join', 'POST', {});
    expect((await sp(kofi.sessionToken, s.id, 'library', 'POST', { title: 'Pattern names', note: 'Fathia fata Nkrumah …' })).statusCode).toBe(403);
    await sp(ama.sessionToken, s.id, `members/${kofi.userId}/role`, 'POST', { role: 'contributor' });
    expect((await sp(kofi.sessionToken, s.id, 'library', 'POST', { title: 'Pattern names', note: 'Fathia fata Nkrumah …' })).statusCode).toBe(200);
    expect((await sp(kofi.sessionToken, s.id, 'library')).json().items[0]).toMatchObject({ title: 'Pattern names', yours: true });
    expect((await sp(kofi.sessionToken, s.id, '', 'DELETE')).statusCode).toBe(403);
    expect((await sp(ama.sessionToken, s.id, '', 'DELETE')).statusCode).toBe(200);
    expect((await sp(kofi.sessionToken, s.id)).statusCode).toBe(404);
  });
});

describe('YuhSpace chat and rooms (part 2)', () => {
  const chat = (t: string, id: string, what = '', method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', payload?: Record<string, unknown>) =>
    app.inject({ method, url: `/v1/spaces/${id}/${what}`, headers: auth(t), ...(payload ? { payload } : {}) });

  it('every space has General; moderators add up to 10 channels; members chat, guests in read-only spaces only read', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await chat(kofi.sessionToken, s.id, 'join', 'POST', {});
    const list = (await chat(kofi.sessionToken, s.id, 'channels')).json();
    expect(list).toMatchObject({ canWrite: true, canManage: false });
    expect(list.channels.map((c: { name: string }) => c.name)).toEqual(['General']);
    expect((await chat(kofi.sessionToken, s.id, 'channels', 'POST', { name: 'Twi practice' })).statusCode).toBe(403);
    for (let i = 1; i <= 10; i++) expect((await chat(ama.sessionToken, s.id, 'channels', 'POST', { name: `Topic ${i}` })).statusCode).toBe(200);
    expect((await chat(ama.sessionToken, s.id, 'channels', 'POST', { name: 'Topic 11' })).statusCode).toBe(429);
    expect((await chat(ama.sessionToken, s.id, 'channels', 'POST', { name: 'topic 1' })).statusCode).toBe(429);
    const gen = list.channels[0].id;
    expect((await chat(ama.sessionToken, s.id, `channels/${gen}`, 'DELETE')).statusCode).toBe(409);

    await chat(kofi.sessionToken, s.id, `channels/${gen}/messages`, 'POST', { body: 'Akwaaba!' });
    clock = new Date(clock.getTime() + 1000);
    await chat(ama.sessionToken, s.id, `channels/${gen}/messages`, 'POST', { body: 'Medaase, Kofi.' });
    const page = (await chat(kofi.sessionToken, s.id, `channels/${gen}/messages`)).json();
    expect(page.messages.map((x: { body: string }) => x.body)).toEqual(['Akwaaba!', 'Medaase, Kofi.']);
    const first = page.messages[0].id;
    expect((await chat(kofi.sessionToken, s.id, `channels/${gen}/messages?after=${first}`)).json().messages.map((x: { body: string }) => x.body)).toEqual(['Medaase, Kofi.']);
    // Your own messages go; someone else's can't be deleted.
    expect((await chat(ama.sessionToken, s.id, `messages/${first}/delete`, 'POST')).statusCode).toBe(404);
    expect((await chat(kofi.sessionToken, s.id, `messages/${first}/delete`, 'POST')).statusCode).toBe(200);
    expect((await chat(ama.sessionToken, s.id, `channels/${gen}/messages`)).json().messages).toHaveLength(1);
    // A block hides messages both ways.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect((await chat(kofi.sessionToken, s.id, `channels/${gen}/messages`)).json().messages).toEqual([]);

    const notice = (await create(ama.sessionToken, { ...accra, name: 'Weaving Notices', access: 'read-only', rules: [] })).json().space;
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    await chat(esi.sessionToken, notice.id, 'join', 'POST', {});
    const nGen = (await chat(esi.sessionToken, notice.id, 'channels')).json().channels[0].id;
    expect((await chat(esi.sessionToken, notice.id, `channels/${nGen}/messages`, 'POST', { body: 'Hi' })).statusCode).toBe(403);
    expect((await chat(esi.sessionToken, notice.id, `channels/${nGen}/messages`)).statusCode).toBe(200);
  });

  it('chat messages can be reported and hidden; moderators see them in the queue without who reported', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    for (const p of [kofi, esi]) await chat(p.sessionToken, s.id, 'join', 'POST', {});
    const gen = (await chat(kofi.sessionToken, s.id, 'channels')).json().channels[0].id;
    const mid = (await chat(kofi.sessionToken, s.id, `channels/${gen}/messages`, 'POST', { body: 'Buy cheap gold here' })).json().id;
    expect((await chat(esi.sessionToken, s.id, 'report', 'POST', { kind: 'message', itemId: mid, reason: 'spam' })).statusCode).toBe(200);
    const q = (await chat(ama.sessionToken, s.id, 'moderation')).json();
    expect(q.reported).toEqual([{ kind: 'message', id: mid, text: 'Buy cheap gold here', author: expect.objectContaining({ userId: kofi.userId }) }]);
    await chat(ama.sessionToken, s.id, 'moderate', 'POST', { kind: 'message', itemId: mid, action: 'hide' });
    expect((await chat(esi.sessionToken, s.id, `channels/${gen}/messages`)).json().messages).toEqual([]);
    expect((await chat(ama.sessionToken, s.id, `channels/${gen}/messages`)).json().messages[0]).toMatchObject({ hidden: true });
  });

  it('rooms: hosts open them; members come in listening and go on stage only after an invitation and a yes', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await chat(kofi.sessionToken, s.id, 'join', 'POST', {});
    expect((await chat(kofi.sessionToken, s.id, 'rooms', 'POST', { title: 'Weaving chat' })).statusCode).toBe(403);
    const opened = (await chat(ama.sessionToken, s.id, 'rooms', 'POST', { title: 'Weaving chat' })).json().room;
    expect(opened).toMatchObject({ title: 'Weaving chat', live: true, youAreHost: true, youOnStage: true, inRoom: 1 });
    const rid = opened.roomId;
    expect((await chat(kofi.sessionToken, s.id, 'rooms')).json()).toMatchObject({ canOpen: false, rooms: [{ id: rid, title: 'Weaving chat' }] });
    const k = (await chat(kofi.sessionToken, s.id, `rooms/${rid}/enter`, 'POST')).json().room;
    expect(k).toMatchObject({ youAreHost: false, youOnStage: false, inRoom: null, hands: [] });
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/pass`)).json()).toMatchObject({ speaks: false });
    await chat(kofi.sessionToken, s.id, `rooms/${rid}/hand`, 'POST', { up: true });
    const host = (await chat(ama.sessionToken, s.id, `rooms/${rid}/room`)).json().room;
    expect(host.hands.map((h: { userId: string }) => h.userId)).toEqual([kofi.userId]);
    await chat(ama.sessionToken, s.id, `rooms/${rid}/stage`, 'POST', { userId: kofi.userId });
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/room`)).json().room).toMatchObject({ youInvited: true, youOnStage: false });
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/stage/answer`, 'POST', { yes: true })).json().room.youOnStage).toBe(true);
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/pass`)).json().speaks).toBe(true);
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/end`, 'POST')).statusCode).toBe(403);
    // The last one out closes the room.
    await chat(kofi.sessionToken, s.id, `rooms/${rid}/leave`, 'POST');
    await chat(ama.sessionToken, s.id, `rooms/${rid}/leave`, 'POST');
    expect((await chat(kofi.sessionToken, s.id, 'rooms')).json().rooms).toEqual([]);
  });

  it('rooms close when quiet, a report takes you out at once, and outsiders never get in', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    await chat(kofi.sessionToken, s.id, 'join', 'POST', {});
    const rid = (await chat(ama.sessionToken, s.id, 'rooms', 'POST', { title: 'Evening chat' })).json().room.roomId;
    expect((await chat(esi.sessionToken, s.id, `rooms/${rid}/enter`, 'POST')).statusCode).toBe(403);
    await chat(kofi.sessionToken, s.id, `rooms/${rid}/enter`, 'POST');
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/report`, 'POST', { reason: 'harassment' })).statusCode).toBe(200);
    expect((await chat(kofi.sessionToken, s.id, `rooms/${rid}/room`)).json().room.youInRoom).toBe(false);
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM reports')).map((r) => r.subject_kind)).toEqual(['space-room']);
    expect(await app.jobs.sweepQuietRooms()).toBe(0);
    clock = new Date(clock.getTime() + 6 * 60_000);
    expect(await app.jobs.sweepQuietRooms()).toBe(1);
    expect((await chat(ama.sessionToken, s.id, 'rooms')).json().rooms).toEqual([]);
  });

  it('says who read your newest message by one name, never how many, and only among people who share Read', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const esi = await person('esi@example.com', 'esi.owusu', 'GH');
    const s = (await create(ama.sessionToken, { ...accra, rules: [] })).json().space;
    for (const p of [kofi, esi]) await chat(p.sessionToken, s.id, 'join', 'POST', {});
    const gen = (await chat(ama.sessionToken, s.id, 'channels')).json().channels[0].id;
    const look = async (t: string) => (await chat(t, s.id, `channels/${gen}/messages`)).json();
    const tick = () => (clock = new Date(clock.getTime() + 1000));
    const mid = (await chat(ama.sessionToken, s.id, `channels/${gen}/messages`, 'POST', { body: 'Akwaaba!' })).json().id;
    expect((await look(ama.sessionToken)).readBy).toBeNull();
    // Esi does not share Read: nobody is told.
    await app.inject({ method: 'PUT', url: '/v1/me/chat-signs', headers: auth(esi.sessionToken), payload: { read: false } });
    tick();
    await look(esi.sessionToken);
    expect((await look(ama.sessionToken)).readBy).toBeNull();
    tick();
    await look(kofi.sessionToken);
    expect((await look(ama.sessionToken)).readBy).toMatchObject({ message: mid, others: false });
    expect((await look(kofi.sessionToken)).readBy).toBeNull();
    // It works both ways: Ama stops sharing, so she stops seeing.
    await app.inject({ method: 'PUT', url: '/v1/me/chat-signs', headers: auth(ama.sessionToken), payload: { read: false } });
    expect((await look(ama.sessionToken)).readBy).toBeNull();
  });
});
