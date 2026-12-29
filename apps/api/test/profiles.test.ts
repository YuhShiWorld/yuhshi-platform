/** Profiles, their modes and first messages (registers/profile-modes.v1.json; owner, 2026-12-29). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { endModes, waitsWhileAway } from '../src/profile-mode';
import { maySee, postFor } from '../src/modules/posts';
import { buildServer, type AppContext } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock: Date;
const ctx = () => ({ db, now: () => clock, providers: {}, environment: 'test' }) as unknown as AppContext;
const wait = (hours: number) => void (clock = new Date(clock.getTime() + hours * 3_600_000));
beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z'); // a Tuesday
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ ownerUserIds: [], db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, environment: 'test', files: new MemoryFileStore() });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

type Who = { userId: string; name: string; h: { authorization: string } };
async function member(name: string): Promise<Who> {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: `${name}@example.com` } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const r = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await db.query("UPDATE users SET display_name = $2, real_name = 'Real', country = 'GH', languages = '{en}', email_confirmed_at = $3, phone_confirmed_at = $3, age_checked_at = $3, created_at = '2026-10-01', findable = true, meet_visible = true, signup_completed_at = $3 WHERE id = $1", [r.userId, name, clock.toISOString()]);
  await db.query('DELETE FROM usernames WHERE owner_id = $1', [r.userId]);
  await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ($1, $2, 'current', $3)", [name, r.userId, clock.toISOString()]);
  return { userId: r.userId, name, h: { authorization: `Bearer ${r.sessionToken}` } };
}
const call = (w: Who | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) => app.inject({ method, url, headers: w?.h ?? {}, ...(method === 'GET' ? {} : { payload: payload ?? {} }) });
const op = async (w: Who, type: string, subject: string, payload: object) => (await call(w, 'POST', '/v1/ops', { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] })).json().results[0] as { state: string };
const keep = (a: Who, b: Who) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a.userId, b.userId, clock.toISOString()]);
const mode = (w: Who, body: object) => call(w, 'PUT', '/v1/me/profile-mode', body);
const profile = async (viewer: Who, who: Who) => (await call(viewer, 'GET', `/v1/profiles/@${who.name}`)).json();
const say = (a: Who, b: Who, words: string, more: object = {}) => call(a, 'POST', `/v1/chat/with/${b.userId}/messages`, { id: newId('message', clock.getTime()), words, ...more });
async function video(w: Who, visibility: string): Promise<string> {
  const id = newId('video', clock.getTime());
  await db.query("INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at) VALUES ($1, $2, 'glints', 'posted', $3, 'everyone', 10, 720, 1280, '{}', $4, $4)", [id, w.userId, visibility, clock.toISOString()]);
  return id;
}
const sees = async (w: Who, id: string) => maySee(db, w.userId, (await postFor(db, id))!);
const vis = async (id: string) => (await db.query<{ visibility: string }>('SELECT visibility FROM video_posts WHERE id = $1', [id]))[0]!.visibility;
const kinds = async (w: Who) => (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1 ORDER BY at, id', [w.userId])).map((r) => r.kind);

describe('a profile', () => {
  it('opens for anyone, and says what can be done by who keeps up with whom', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    expect(await profile(ben, ama)).toMatchObject({ ok: true, person: { displayName: 'ama', country: 'GH' }, keepsUp: false, withYou: false, write: 'no', call: false, closed: false, languages: ['en'] });
    await keep(ama, ben);
    expect(await profile(ben, ama)).toMatchObject({ withYou: true, write: 'first', call: false });
    await keep(ben, ama);
    expect(await profile(ben, ama)).toMatchObject({ write: 'yes', call: true });
    expect(await profile(ama, ama)).toMatchObject({ self: true });
    expect(JSON.stringify(await profile(ben, ama))).not.toContain('Real');
  });
  it('reads the same for a block, a hidden person and nobody', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    const nobody = (await call(ben, 'GET', '/v1/profiles/@nobody')).json();
    await mode(ama, { state: 'hidden', length: 'back' });
    expect(await profile(ben, ama)).toEqual(nobody);
    expect((await call(ben, 'GET', '/v1/people/by-username/ama')).statusCode).toBe(404);
    expect((await call(null, 'GET', '/v1/public/people/ama')).statusCode).toBe(404);
    await mode(ama, { state: 'here' });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, ben.userId, clock.toISOString()]);
    expect(await profile(ben, ama)).toEqual(nobody);
  });
  it('shows each part to whom its owner chose', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await mode(ama, { parts: { country: 'keep-ups', languages: 'me' } });
    expect(await profile(ben, ama)).toMatchObject({ person: { country: null }, languages: [], lists: true });
    await keep(ben, ama);
    expect(await profile(ben, ama)).toMatchObject({ person: { country: 'GH' }, languages: [] });
    expect((await mode(ama, { parts: { shoes: 'me' } })).statusCode).toBe(422);
  });
  it('lets someone stop another from keeping up, quietly', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await keep(ben, ama);
    expect((await call(ama, 'POST', `/v1/people/${ben.userId}/stop-them`)).statusCode).toBe(200);
    expect(await profile(ben, ama)).toMatchObject({ keepsUp: false });
    expect(await kinds(ben)).toEqual([]);
  });
});

describe('a private profile', () => {
  it('is asked first; a no is never told and can’t be asked again for a month', async () => {
    const [ama, ben, eve] = [await member('ama'), await member('ben'), await member('eve')];
    await mode(ama, { private: true });
    await op(ben, 'keep_up.started', ben.userId, { creator: ama.userId });
    expect(await profile(ben, ama)).toMatchObject({ closed: true, keepsUp: false, asked: true, videos: false, person: { country: null } });
    expect(await kinds(ama)).toEqual(['keep-ask']);
    // Asked twice is one ask.
    await op(ben, 'keep_up.started', ben.userId, { creator: ama.userId });
    expect(await kinds(ama)).toEqual(['keep-ask']);
    expect((await call(ama, 'GET', '/v1/me/profile-mode')).json().asks).toMatchObject([{ person: { displayName: 'ben' } }]);
    await call(ama, 'POST', `/v1/me/keep-asks/${ben.userId}`, { yes: true });
    expect(await profile(ben, ama)).toMatchObject({ closed: false, keepsUp: true, videos: true });
    expect(await kinds(ben)).toEqual(['keep-yes']);
    await op(eve, 'keep_up.started', eve.userId, { creator: ama.userId });
    await call(ama, 'POST', `/v1/me/keep-asks/${eve.userId}`, { yes: false });
    expect(await profile(eve, ama)).toMatchObject({ asked: true, keepsUp: false });
    expect(await kinds(eve)).toEqual([]);
    await op(eve, 'keep_up.stopped', eve.userId, { creator: ama.userId });
    await op(eve, 'keep_up.started', eve.userId, { creator: ama.userId });
    expect(await kinds(ama)).toEqual([]);
    await db.query("UPDATE keep_asks SET no_at = no_at - interval '31 days'");
    await op(eve, 'keep_up.started', eve.userId, { creator: ama.userId });
    expect(await kinds(ama)).toEqual(['keep-ask']);
  });
  it('keeps videos for everyone to Keep ups, and gives them back as they were', async () => {
    const [ama, ben, eve] = [await member('ama'), await member('ben'), await member('eve')];
    const [open, both, own] = [await video(ama, 'everyone'), await video(ama, 'connected'), await video(ama, 'only-me')];
    await keep(ben, ama);
    await mode(ama, { private: true });
    // Ben keeps up one way: what was for everyone, never what was only for people who keep up both ways.
    expect([await sees(ben, open), await sees(ben, both), await sees(eve, open)]).toEqual([true, false, false]);
    await mode(ama, { state: 'hidden', length: '1d' });
    expect([await vis(open), await vis(both), await vis(own), await sees(ben, open)]).toEqual(['only-me', 'only-me', 'only-me', false]);
    wait(25);
    expect(await endModes(ctx())).toEqual({ ended: 1 });
    expect([await vis(open), await vis(both)]).toEqual(['connected', 'connected']);
    expect(await sees(ben, open)).toBe(true);
    await op(eve, 'keep_up.started', eve.userId, { creator: ama.userId });
    await mode(ama, { private: false });
    expect([await vis(open), await vis(both), await vis(own)]).toEqual(['everyone', 'connected', 'only-me']);
    expect(await sees(eve, open)).toBe(true);
    // Whoever still waited keeps up now.
    expect(await profile(eve, ama)).toMatchObject({ keepsUp: true, asked: false });
  });
  it('keeps a choice made for one video while it is private', async () => {
    const ama = await member('ama');
    const id = await video(ama, 'everyone');
    await db.query('UPDATE video_posts SET reviewed_by = $2 WHERE id = $1', [id, ama.userId]);
    await mode(ama, { private: true });
    await op(ama, 'video.visibility_changed', id, { visibility: 'only-me' });
    await mode(ama, { private: false });
    expect(await vis(id)).toBe('only-me');
  });
});

describe('unavailable', () => {
  it('doesn’t ring, except for the people chosen, and says until when', async () => {
    const [ama, ben, eve] = [await member('ama'), await member('ben'), await member('eve')];
    for (const x of [ben, eve]) (await keep(ama, x), await keep(x, ama));
    expect((await mode(ama, { state: 'away', length: '8h', reason: 'studying', reach: [eve.userId] })).json()).toMatchObject({ state: 'away', mode: { until: '2026-12-01T18:00:00.000Z', reason: 'studying' } });
    expect(await profile(ben, ama)).toMatchObject({ state: 'away', away: { until: '2026-12-01T18:00:00.000Z', reason: 'studying' }, write: 'yes', call: false });
    expect((await call(ben, 'POST', '/v1/go/calls', { to: ama.userId })).statusCode).toBe(409);
    expect((await say(ben, ama, 'See you later')).statusCode).toBe(201);
    expect(await profile(eve, ama)).toMatchObject({ call: true });
    expect((await call(eve, 'POST', '/v1/go/calls', { to: ama.userId })).statusCode).toBe(200);
    wait(9);
    expect(await profile(ben, ama)).toMatchObject({ state: 'here', away: null, call: true });
  });
  it('holds alerts back, never safety, money or the people chosen', () => {
    const m = { now: 'away' as const, reach: ['eve'] };
    expect(waitsWhileAway(m, 'chat', 'ben')).toBe(true);
    expect(waitsWhileAway(m, 'chat', 'eve')).toBe(false);
    for (const k of ['new-sign-in', 'order-moved', 'renew-failed', 'support']) expect(waitsWhileAway(m, k, null)).toBe(false);
    expect(waitsWhileAway({ now: 'here', reach: [] }, 'chat', 'ben')).toBe(false);
  });
  it('can be the same hours every week, on the person’s own clock', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await db.query("UPDATE users SET push_zone = 'Asia/Tokyo' WHERE id = $1", [ama.userId]);
    // 10:00 UTC on Tuesday is 19:00 in Tokyo.
    await mode(ama, { week: { from: 18, to: 7, days: ['tuesday'] } });
    expect(await profile(ben, ama)).toMatchObject({ state: 'away' });
    wait(13); // Wednesday 08:00 in Tokyo
    expect(await profile(ben, ama)).toMatchObject({ state: 'here' });
    expect((await mode(ama, { week: { from: 5, to: 5, days: ['monday'] } })).statusCode).toBe(422);
  });
  it('refuses what can’t be: no length, a day gone by, a stranger let through', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    expect((await mode(ama, { state: 'away' })).json().field ?? 'length').toBe('length');
    expect((await mode(ama, { state: 'away', length: 'day', day: '2026-11-01' })).statusCode).toBe(422);
    expect((await mode(ama, { state: 'away', length: 'day', day: '2028-11-01' })).statusCode).toBe(422);
    expect((await mode(ama, { reach: [ben.userId] })).statusCode).toBe(403);
  });
});

describe('a first message', () => {
  it('goes once to someone who keeps up with you, and opens both ways when it is answered', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    expect((await say(ben, ama, 'Hello')).statusCode).toBe(403);
    await keep(ama, ben);
    expect((await say(ben, ama, 'See https://example.com')).statusCode).toBe(422);
    expect((await say(ben, ama, 'x'.repeat(501))).statusCode).toBe(422);
    expect((await say(ben, ama, 'Hello Ama')).statusCode).toBe(201);
    expect((await say(ben, ama, 'Are you there?')).statusCode).toBe(403);
    expect((await call(ben, 'GET', `/v1/chat/with/${ama.userId}`)).json()).toMatchObject({ how: 'waiting', canWrite: false });
    expect((await call(ama, 'GET', '/v1/chat/list')).json().chats).toMatchObject([{ first: true, person: { displayName: 'ben' } }]);
    // Reading it is not told.
    await call(ama, 'POST', `/v1/chat/with/${ben.userId}/read`);
    expect((await call(ben, 'GET', `/v1/chat/with/${ama.userId}`)).json().messages[0].sign).not.toBe('read');
    expect((await call(ben, 'GET', '/v1/go/people')).json().people).toEqual([]);
    expect((await say(ama, ben, 'Hi Ben')).statusCode).toBe(201);
    expect((await say(ben, ama, 'Good to hear from you')).statusCode).toBe(201);
    expect((await call(ben, 'GET', '/v1/go/people')).json().people).toMatchObject([{ displayName: 'ama' }]);
    // When the one written to stops keeping up, it closes again.
    await op(ama, 'keep_up.stopped', ama.userId, { creator: ben.userId });
    expect((await say(ben, ama, 'Still there?')).statusCode).toBe(403);
  });
  it('can be let go without a word to the one who wrote', async () => {
    const [ama, ben] = [await member('ama'), await member('ben')];
    await keep(ama, ben);
    await say(ben, ama, 'Hello Ama');
    await call(ama, 'POST', `/v1/chat/with/${ben.userId}/no`);
    expect((await call(ama, 'GET', '/v1/chat/list')).json().chats).toEqual([]);
    expect((await call(ben, 'GET', `/v1/chat/with/${ama.userId}`)).json()).toMatchObject({ how: 'waiting' });
    expect(await kinds(ben)).toEqual([]);
  });
});

it('finds nobody who is hidden, and brings up nobody who is away', async () => {
  const [ama, ben] = [await member('ama'), await member('ben')];
  const found = async () => (await call(ben, 'POST', '/v1/search', { words: 'ama' })).json().people.length;
  expect(await found()).toBe(1);
  await mode(ama, { state: 'away', length: 'back' });
  expect(await found()).toBe(1);
  await mode(ama, { state: 'hidden', length: 'back' });
  expect(await found()).toBe(0);
});

it('says who can’t be called now, and never that someone is hidden', async () => {
  const [ama, ben, chi] = [await member('ama'), await member('ben'), await member('chi')];
  for (const [a, b] of [[ama, ben], [ben, ama], [chi, ben], [ben, chi]] as const) await keep(a, b);
  const list = async () => ((await call(ben, 'GET', '/v1/go/people')).json().people as { displayName: string; away?: boolean }[]).map((p) => `${p.displayName}${p.away ? ' away' : ''}`).sort();
  expect(await list()).toEqual(['ama', 'chi']);
  await mode(ama, { state: 'away', length: 'back' });
  expect(await list()).toEqual(['ama away', 'chi']);
  const r = await call(ben, 'POST', '/v1/go/rooms', { people: [ama.userId, chi.userId] });
  expect(r.json()).toMatchObject({ ok: true, away: [ama.userId] });
  await mode(ama, { reach: [ben.userId] });
  expect(await list()).toEqual(['ama', 'chi']);
  await mode(ama, { state: 'hidden', length: 'back' });
  expect(await list()).toEqual(['chi']);
});

it('tells only the owner what a held back video goes back to', async () => {
  const ama = await member('ama');
  const id = await video(ama, 'everyone');
  const mine = async () => ((await call(ama, 'GET', '/v1/me/videos')).json().items as { id: string; visibility: string; chosen?: string }[]).find((v) => v.id === id)!;
  expect((await mine()).chosen).toBeUndefined();
  await mode(ama, { private: true });
  expect(await mine()).toMatchObject({ visibility: await vis(id), chosen: 'everyone' });
  expect((await mine()).visibility).not.toBe('everyone');
  await mode(ama, { private: false });
  expect(await mine()).toMatchObject({ visibility: 'everyone' });
  expect((await mine()).chosen).toBeUndefined();
});

it('names what goes on before someone hides, and nothing that is over', async () => {
  const [ama, ben] = [await member('ama'), await member('ben')];
  const goes = async (w: Who) => (await call(w, 'GET', '/v1/me/profile-mode/goes-on')).json();
  expect(await goes(ama)).toMatchObject({ items: [], more: false });
  const soon = new Date(clock.getTime() + 86_400_000).toISOString();
  const event = (id: string, title: string, over: string | null) =>
    db.query("INSERT INTO yuh_events (id, host_id, title, topic, starts_at, minutes, audience, created_at, updated_at, cancelled_at) VALUES ($1, $2, $3, 'culture', $4, 60, 'public', $5, $5, $6)", [id, ama.userId, title, soon, clock.toISOString(), over]);
  await event('evt_1', 'Tea with the world', null);
  await event('evt_2', 'Called off', clock.toISOString());
  expect((await goes(ama)).items).toMatchObject([{ kind: 'event', title: 'Tea with the world', with: null, at: soon }]);
  expect((await goes(ben)).items).toEqual([]);
  await db.query("INSERT INTO work_services (id, owner_id, code, category, created_at, updated_at) VALUES ('wsv_1', $1, 'logo', 'design', $2, $2)", [ama.userId, clock.toISOString()]);
  const job = (id: string, title: string, state: string) =>
    db.query("INSERT INTO work_jobs (id, service_id, buyer_id, seller_id, title, category, brief, state, moved_at, created_at) VALUES ($1, 'wsv_1', $2, $3, $4, 'design', 'A logo', $5, $6, $6)", [id, ben.userId, ama.userId, title, state, clock.toISOString()]);
  await job('wjb_1', 'A logo for a bakery', 'agreed');
  await job('wjb_2', 'Finished already', 'done');
  expect((await goes(ama)).items).toMatchObject([{ kind: 'work', title: 'A logo for a bakery', with: 'ben' }, { kind: 'event' }]);
  expect((await goes(ben)).items).toMatchObject([{ kind: 'work', with: 'ama' }]);
  expect((await call(null, 'GET', '/v1/me/profile-mode/goes-on')).statusCode).toBe(401);
});
