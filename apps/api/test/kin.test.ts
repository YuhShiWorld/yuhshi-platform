/** YuhKin on the server (MVP2; owner 2026-12-16; registers/kin.v1.json). */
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
/** A staff member with the content role, signed in with a passkey (L21). */
async function staffer(email: string, roles = '{content,safety}') {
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

describe('YuhKin', () => {
  it('has one worldwide group per YuhInterest from the first look; joining needs the age check; no counts', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const young = await signIn('young@example.com');
    const groups = (await get(ama.sessionToken, '/v1/kin')).json().groups;
    expect(groups.map((g: { id: string }) => g.id)).toEqual(['kin_languages', 'kin_music', 'kin_food', 'kin_education', 'kin_technology', 'kin_arts', 'kin_culture', 'kin_sports', 'kin_hobbies', 'kin_learning', 'kin_collaboration']);
    expect(groups[1]).toEqual({ id: 'kin_music', interest: 'music', core: true, name: null, about: null, joined: false });
    expect((await post(young.sessionToken, '/v1/kin/kin_music/join')).statusCode).toBe(403);
    expect((await post(young.sessionToken, '/v1/kin/kin_music/posts', { body: 'Hi' })).statusCode).toBe(403);
    expect((await post(ama.sessionToken, '/v1/kin/kin_music/join')).json().group.joined).toBe(true);
    expect((await post(ama.sessionToken, '/v1/kin/kin_music/posts', { body: 'Highlife or Afrobeats?' })).statusCode).toBe(200);
    // Anyone signed in reads; blocked people never appear.
    expect((await get(young.sessionToken, '/v1/kin/kin_music/posts')).json().posts.map((p: { body: string }) => p.body)).toEqual(['Highlife or Afrobeats?']);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [young.userId, ama.userId, clock.toISOString()]);
    expect((await get(young.sessionToken, '/v1/kin/kin_music/posts')).json().posts).toEqual([]);
    expect(JSON.stringify((await get(ama.sessionToken, '/v1/kin/kin_music')).json())).not.toMatch(/count|members/);
  });

  it('proposals: members propose, the content team approves or declines with a reason, and the person is told', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const staff = await staffer('staff@example.com');
    expect((await post(ama.sessionToken, '/v1/kin/proposals', { interest: 'party', name: 'Afrobeats' })).json().field).toBe('interest');
    const id = (await post(ama.sessionToken, '/v1/kin/proposals', { interest: 'music', name: 'Afrobeats', about: 'From Lagos to the world.' })).json().id;
    await post(ama.sessionToken, '/v1/kin/proposals', { interest: 'hobbies', name: 'Chess' });
    const bad = (await post(ama.sessionToken, '/v1/kin/proposals', { interest: 'food', name: 'Buy gold' })).json().id;
    expect((await post(ama.sessionToken, '/v1/kin/proposals', { interest: 'food', name: 'Spices' })).statusCode).toBe(429);
    expect((await get(ama.sessionToken, '/v1/kin/kin_music')).statusCode).toBe(200);
    expect((await get(ama.sessionToken, `/v1/kin/${id}`)).statusCode).toBe(404);
    expect((await get(ama.sessionToken, '/internal/v1/kin/proposals')).statusCode).toBe(404);
    expect((await get(staff.sessionToken, '/internal/v1/kin/proposals')).json().items.map((x: { name: string }) => x.name)).toEqual(['Afrobeats', 'Chess', 'Buy gold']);
    expect((await post(staff.sessionToken, `/internal/v1/kin/proposals/${bad}`, { approve: false })).json().field).toBe('reason');
    await post(staff.sessionToken, `/internal/v1/kin/proposals/${bad}`, { approve: false, reason: 'Selling is not what YuhKin is for.' });
    await post(staff.sessionToken, `/internal/v1/kin/proposals/${id}`, { approve: true });
    expect((await get(ama.sessionToken, '/v1/kin?interest=music')).json().groups.map((g: { name: string | null }) => g.name)).toEqual([null, 'Afrobeats']);
    expect((await get(ama.sessionToken, '/v1/kin/proposals/mine')).json().proposals.map((p: { state: string }) => p.state)).toEqual(['declined', 'waiting', 'approved']);
    expect((await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [ama.userId])).map((n) => n.kind)).toEqual(['kin-answered', 'kin-answered']);
  });

  it('a group shows the spaces linked to it (never invitation-only) and public events on its interest', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await db.query("UPDATE users SET created_at = '2026-10-01' WHERE id = $1", [ama.userId]);
    const base = { about: '', type: 'interest', places: [], languages: [], rules: [] };
    const open = (await app.inject({ method: 'POST', url: '/v1/spaces', headers: auth(ama.sessionToken), payload: { ...base, name: 'Lagos Music Lovers', access: 'open', kinId: 'kin_music' } })).json().space;
    expect(open.kinId).toBe('kin_music');
    await app.inject({ method: 'POST', url: '/v1/spaces', headers: auth(ama.sessionToken), payload: { ...base, name: 'Secret Band', access: 'invitation', kinId: 'kin_music' } });
    expect((await app.inject({ method: 'POST', url: '/v1/spaces', headers: auth(ama.sessionToken), payload: { ...base, name: 'Nowhere', access: 'open', kinId: 'kin_nothing' } })).json().field).toBe('kinId');
    const later = new Date(clock.getTime() + 3600_000).toISOString();
    await app.inject({ method: 'POST', url: '/v1/events', headers: auth(ama.sessionToken), payload: { title: 'Drum circle', topic: 'music', minutes: 60, startsAt: later, audience: 'public' } });
    await app.inject({ method: 'POST', url: '/v1/events', headers: auth(ama.sessionToken), payload: { title: 'Jollof night', topic: 'food', minutes: 60, startsAt: later, audience: 'public' } });
    const g = (await get(ama.sessionToken, '/v1/kin/kin_music')).json();
    expect(g.spaces.map((s: { name: string }) => s.name)).toEqual(['Lagos Music Lovers']);
    expect(g.events.map((e: { title: string }) => e.title)).toEqual(['Drum circle']);
  });

  it('reports reach the safety team; staff hide posts and remove members\' groups, never the core ones', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const staff = await staffer('staff@example.com');
    await post(kofi.sessionToken, '/v1/kin/kin_food/join');
    const pid = (await post(kofi.sessionToken, '/v1/kin/kin_food/posts', { body: 'Buy cheap gold' })).json().id;
    expect((await post(kofi.sessionToken, `/v1/kin/kin_food/posts/${pid}/report`, { reason: 'spam' })).statusCode).toBe(422);
    expect((await post(ama.sessionToken, `/v1/kin/kin_food/posts/${pid}/report`, { reason: 'spam' })).statusCode).toBe(200);
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM reports')).map((r) => r.subject_kind)).toEqual(['kin-post']);
    await post(staff.sessionToken, `/internal/v1/kin/posts/${pid}/hide`);
    expect((await get(ama.sessionToken, '/v1/kin/kin_food/posts')).json().posts).toEqual([]);
    expect((await post(staff.sessionToken, '/internal/v1/kin/kin_food/remove')).statusCode).toBe(404);
    // Your own posts can be deleted, not anyone else's.
    const mine = (await post(kofi.sessionToken, '/v1/kin/kin_food/posts', { body: 'Egusi tonight' })).json().id;
    expect((await post(ama.sessionToken, `/v1/kin/kin_food/posts/${mine}/delete`)).statusCode).toBe(404);
    expect((await post(kofi.sessionToken, `/v1/kin/kin_food/posts/${mine}/delete`)).statusCode).toBe(200);
  });

  it('answers: only members, one thread, who is told, and what a removed post keeps', async () => {
    const [ama, kofi, lin] = [await member('ama@example.com', 'ama.mensah'), await member('kofi@example.com', 'kofi.boateng'), await member('lin@example.com', 'lin.wei')];
    for (const x of [ama, kofi]) await post(x.sessionToken, '/v1/kin/kin_food/join');
    const pid = (await post(ama.sessionToken, '/v1/kin/kin_food/posts', { body: 'Which rice for jollof?' })).json().id as string;
    const url = `/v1/kin/kin_food/posts/${pid}/replies`;
    expect((await post(lin.sessionToken, url, { body: 'Basmati' })).statusCode).toBe(403);
    await post(lin.sessionToken, '/v1/kin/kin_food/join');
    expect((await post(kofi.sessionToken, url, { body: 'Call me on +233 24 123 4567' })).json().field).toBe('body');
    expect((await post(kofi.sessionToken, '/v1/kin/kin_food/posts', { body: 'Call me on +233 24 123 4567' })).json().field).toBe('body');
    const first = (await post(kofi.sessionToken, url, { body: '@ama.mensah Long grain, always' })).json().id as string;
    clock = new Date(clock.getTime() + 60_000);
    const second = (await post(lin.sessionToken, url, { body: '@kofi.boateng Why?', to: first })).json().id as string;
    expect((await post(lin.sessionToken, url, { body: 'x', to: 'krp_01JD3Z8K7Q2M4N5P6R7S8TKRP1' })).statusCode).toBe(404);
    const read = async (t: string) => (await get(t, url)).json().replies as { id: string; body: string; replyTo: { username: string } | null }[];
    expect((await read(ama.sessionToken)).map((r) => [r.id, r.replyTo?.username ?? null])).toEqual([[first, null], [second, 'kofi.boateng']]);
    // Both are told: whose post it is, and who was answered; by name, with the way to the post. Nobody about their own.
    const told = async (x: { userId: string }) => (await db.query<{ actor_id: string; subject: string; link: { postId: string } }>("SELECT actor_id, subject, link FROM notifications WHERE user_id = $1 AND kind = 'kin-reply' ORDER BY at", [x.userId])).map((n) => [n.actor_id, n.link.postId]);
    expect(await told(ama)).toEqual([[kofi.userId, pid], [lin.userId, pid]]);
    expect(await told(kofi)).toEqual([[lin.userId, pid]]);
    expect(await told(lin)).toEqual([]);
    // Across a block neither the answer nor its number is there.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [lin.userId, ama.userId, clock.toISOString()]);
    expect((await read(ama.sessionToken)).map((r) => r.id)).toEqual([first]);
    expect((await get(ama.sessionToken, '/v1/kin/kin_food/posts')).json().posts[0]).toMatchObject({ id: pid, replies: 1 });
    expect((await get(lin.sessionToken, url)).statusCode).toBe(404);
    await db.query('DELETE FROM blocks');
    // The post goes; what others wrote under it stays, and people already talking may go on.
    await post(ama.sessionToken, `/v1/kin/kin_food/posts/${pid}/delete`);
    expect((await get(kofi.sessionToken, '/v1/kin/kin_food/posts')).json().posts).toEqual([expect.objectContaining({ id: pid, removed: true, author: null, body: '', replies: 2 })]);
    expect((await post(kofi.sessionToken, url, { body: 'Anyone else?' })).statusCode).toBe(404);
    expect((await post(kofi.sessionToken, url, { body: 'It stays loose', to: second })).statusCode).toBe(200);
    expect((await told(ama)).length).toBe(2);
    // Only your own can be deleted, and the last one takes the empty post with it.
    expect((await post(lin.sessionToken, `${url}/${first}/delete`)).statusCode).toBe(404);
    for (const r of await read(kofi.sessionToken)) await db.query('DELETE FROM kin_replies WHERE id = $1', [r.id]);
    expect((await get(kofi.sessionToken, '/v1/kin/kin_food/posts')).json().posts).toEqual([]);
  });

  it('a long thread comes a page at a time; an old post a notice opens is there; Nothing and leaving mean no notice', async () => {
    const [ama, kofi] = [await member('ama@example.com', 'ama.mensah'), await member('kofi@example.com', 'kofi.boateng')];
    for (const x of [ama, kofi]) await post(x.sessionToken, '/v1/kin/kin_food/join');
    const pid = (await post(ama.sessionToken, '/v1/kin/kin_food/posts', { body: 'The oldest' })).json().id as string;
    const put = (table: string, id: string, i: number, more: string) => db.query(`INSERT INTO ${table} VALUES ${more}`, [id, new Date(clock.getTime() + i * 1000).toISOString()]);
    for (let i = 1; i <= 51; i++) await put('kin_posts (id, group_id, author_id, body, created_at)', `kpo_${i}`, i, `($1, 'kin_food', '${kofi.userId}', 'More', $2)`);
    for (let i = 1; i <= 52; i++) await put('kin_replies (id, post_id, author_id, body, created_at)', `krp_01JD3Z8K7Q2M4N5P6R7S8T00${String(i).padStart(2, '0')}`, i, `($1, '${pid}', '${kofi.userId}', 'n${i}', $2)`);
    const ids = async (q = '') => ((await get(ama.sessionToken, `/v1/kin/kin_food/posts${q}`)).json().posts as { id: string }[]).map((p) => p.id);
    expect(await ids()).not.toContain(pid);
    expect(await ids(`?post=${pid}`)).toContain(pid);
    const url = `/v1/kin/kin_food/posts/${pid}/replies`;
    const page = (await get(ama.sessionToken, url)).json();
    expect([page.more, page.replies.length, page.replies[0].body, page.replies.at(-1).body]).toEqual([true, 50, 'n3', 'n52']);
    const before = (await get(ama.sessionToken, `${url}?before=${page.replies[0].id}`)).json();
    expect([before.more, before.replies.map((r: { body: string }) => r.body)]).toEqual([false, ['n1', 'n2']]);
    const count = async () => (await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'kin-reply'", [ama.userId])).length;
    await db.query("INSERT INTO keep_up_settings (user_id, target_kind, target_id, setting, updated_at) VALUES ($1, 'kin', 'kin_food', $2, now())", [ama.userId, JSON.stringify({ level: 'nothing', kinds: {}, roundUp: 'daily', where: ['app'], pausedUntil: null, liveThroughQuiet: false })]);
    await post(kofi.sessionToken, url, { body: 'Quiet' });
    expect(await count()).toBe(0);
    await db.query('DELETE FROM keep_up_settings');
    await post(ama.sessionToken, '/v1/kin/kin_food/leave');
    await post(kofi.sessionToken, url, { body: 'Gone' });
    expect(await count()).toBe(0);
    await post(ama.sessionToken, '/v1/kin/kin_food/join');
    await post(kofi.sessionToken, url, { body: 'Back' });
    expect(await count()).toBe(1);
  });

  it('a report hides an answer from who reported it at once, and staff hide it from everyone', async () => {
    const [ama, kofi] = [await member('ama@example.com', 'ama.mensah'), await member('kofi@example.com', 'kofi.boateng')];
    const staff = await staffer('staff@example.com');
    for (const x of [ama, kofi]) await post(x.sessionToken, '/v1/kin/kin_food/join');
    const pid = (await post(ama.sessionToken, '/v1/kin/kin_food/posts', { body: 'Hello' })).json().id as string;
    const url = `/v1/kin/kin_food/posts/${pid}/replies`;
    const rid = (await post(kofi.sessionToken, url, { body: 'Buy cheap gold' })).json().id as string;
    const now = clock.toISOString();
    await db.query("INSERT INTO hidden_items (user_id, subject_kind, subject_id, created_at) VALUES ($1, 'kin-reply', $2, $3)", [ama.userId, rid, now]);
    expect((await get(ama.sessionToken, url)).json().replies).toEqual([]);
    expect((await get(ama.sessionToken, '/v1/kin/kin_food/posts')).json().posts[0].replies).toBe(0);
    expect((await get(kofi.sessionToken, url)).json().replies.length).toBe(1);
    expect((await post(ama.sessionToken, `/internal/v1/kin/replies/${rid}/hide`)).statusCode).toBe(404);
    expect((await post(staff.sessionToken, `/internal/v1/kin/replies/${rid}/hide`)).statusCode).toBe(200);
    expect((await get(kofi.sessionToken, url)).json().replies).toEqual([]);
  });

  it('announcements: written by one, approved by another, signed YuhShi, two at a time, and over by themselves', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const [one, two] = [await staffer('one@example.com', '{content}'), await staffer('two@example.com', '{content}')];
    const all = '/internal/v1/kin/announcements';
    expect((await post(ama.sessionToken, all, { group: 'kin_food', words: 'Hi', days: 7 })).statusCode).toBe(404);
    expect((await post(one.sessionToken, all, { group: 'kin_nothing', words: 'Hi', days: 7 })).json().field).toBe('group');
    expect((await post(one.sessionToken, all, { group: 'kin_food', words: '  ', days: 7 })).json().field).toBe('words');
    expect((await post(one.sessionToken, all, { group: 'kin_food', words: 'Hi', days: 8 })).json().field).toBe('days');
    const write = async (words: string) => (await post(one.sessionToken, all, { group: 'kin_food', words, days: 3 })).json().id as string;
    const seen = async () => (await get(ama.sessionToken, '/v1/kin/kin_food/posts')).json().announcements as Record<string, string>[];
    const a = await write('You can answer posts now.');
    expect(await seen()).toEqual([]);
    expect((await post(one.sessionToken, `${all}/${a}`, { do: 'approve' })).statusCode).toBe(403);
    expect((await post(two.sessionToken, `${all}/${a}`, { do: 'approve' })).statusCode).toBe(200);
    expect((await post(two.sessionToken, `${all}/${a}`, { do: 'approve' })).statusCode).toBe(409);
    expect(await seen()).toEqual([{ id: a, body: 'You can answer posts now.', at: clock.toISOString() }]);
    const [b, c] = [await write('Second'), await write('Third')];
    await post(two.sessionToken, `${all}/${b}`, { do: 'approve' });
    expect((await post(two.sessionToken, `${all}/${c}`, { do: 'approve' })).json().message).toContain('at most 2');
    expect((await get(two.sessionToken, all)).json().items.map((x: { words: string; open: boolean; yours: boolean }) => [x.words, x.open, x.yours])).toEqual([['Third', false, false], ['You can answer posts now.', true, false], ['Second', true, false]]);
    await post(one.sessionToken, `${all}/${b}`, { do: 'end' });
    await post(one.sessionToken, `${all}/${c}`, { do: 'end' });
    expect((await seen()).map((x) => x.id)).toEqual([a]);
    clock = new Date(clock.getTime() + 3 * 86_400_000);
    expect(await seen()).toEqual([]);
  });
});
