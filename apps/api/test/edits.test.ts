/** Editing and change rules on the server (owner, 2026-12-09; registers/edits.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { encodeJpeg } from '@yuhshi/scan';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { video } from '@yuhshi/registers/video';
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
async function member(email: string, username: string) {
  const who = await signIn(email);
  await app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(who.sessionToken), payload: { realName: `${username} Real`, displayName: username } });
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  const { checkId } = (await app.inject({ method: 'POST', url: '/v1/age-check', headers: auth(who.sessionToken), payload: { method: 'mobile-network' } })).json();
  age.set(age.lastRef(), 'adult');
  await app.inject({ method: 'POST', url: `/v1/age-check/${checkId}/finish`, headers: auth(who.sessionToken) });
  return who;
}
async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/ops',
    headers: auth(token),
    payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] },
  });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}


async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function reviewer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [first.userId]);
  return done.sessionToken as string;
}

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name));
const upload = (token: string, name: string, format = 'glints', copy = 'main') =>
  app.inject({ method: 'POST', url: `/v1/videos/uploads?format=${format}&copy=${copy}`, headers: { ...auth(token), 'content-type': 'video/mp4' }, payload: fixture(name) });
/** Sends the copies and posts them; returns the video id. */
async function postVideo(token: string, extra: Record<string, unknown> = {}, small = false) {
  const main = (await upload(token, 'glint.mp4')).json();
  const s = small ? (await upload(token, 'glint-small.mp4', 'glints', 'small')).json() : null;
  const id = newId('video');
  const r = await op(token, 'video.submitted', id, { format: 'glints', upload: main.id, ...(s ? { small: s.id } : {}), visibility: 'everyone', title: 'Jollof at home', ...extra });
  return { id, r };
}
const setFor = async (token: string, q = '') => (await app.inject({ url: `/v1/videos/sets?format=glints${q}`, headers: auth(token) })).json().set;
const myVideos = async (token: string) => (await app.inject({ url: '/v1/me/videos', headers: auth(token) })).json().items as Array<Record<string, any>>;
const connect = (a: string, b: string) => db.query('INSERT INTO keep_in_touch (user_id, other_id, at) VALUES ($1, $2, now()), ($2, $1, now())', [a, b]);


/** "Confirm it's you" for 10 minutes; the ways to confirm are tested in security.test.ts. */
const confirmed = (token: string) => app.inject({ method: 'POST', url: '/v1/auth/confirm/code/start', headers: auth(token), payload: { channel: 'email' } }).then(async (r) => {
  const code = mail.last()!.text.match(/\b(\d{6})\b/)![1]!;
  await app.inject({ method: 'POST', url: '/v1/auth/confirm/code/finish', headers: auth(token), payload: { codeId: r.json().codeId, code } });
});
const later = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

describe('editing and change rules', () => {
  it('edits a comment for 15 minutes, at most 5 times, with Edited only once someone had seen it', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    const cid = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', cid, { video: id, words: 'Lovely jolof' })).toMatchObject({ state: 'delivered' });
    const edit = (words: string, token = ana.sessionToken) => app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${cid}`, headers: auth(token), payload: { action: 'edit', words, editedAt: clock.toISOString() } });
    // Fixed before anyone saw it: no Edited label.
    expect((await edit('Lovely jollof')).json()).toMatchObject({ ok: true, edited: false, editsLeft: 4 });
    expect((await edit('Nope', ama.sessionToken)).statusCode).toBe(403);
    const seen = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ama.sessionToken) })).json();
    expect(seen.comments[0]).toMatchObject({ words: 'Lovely jollof', edited: false });
    later(1);
    expect((await edit('Lovely jollof!')).json()).toMatchObject({ edited: true });
    const mine = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).json().comments[0];
    expect(mine).toMatchObject({ edited: true, editsLeft: 3, mine: true });
    expect(mine.editSeconds).toBeGreaterThan(0);
    expect((await edit('Call me on +234 803 000 0000')).statusCode).toBe(422);
    await edit('a');
    await edit('b');
    await edit('c');
    expect((await edit('d')).json().message).toContain('5 times');
    // The earlier words are kept for safety review only.
    expect((await db.query("SELECT count(*)::int AS n FROM word_versions WHERE subject_id = $1", [cid]))[0]).toEqual({ n: 5 });
    later(20);
    const cid2 = newId('comment');
    await op(ana.sessionToken, 'video.commented', cid2, { video: id, words: 'Second' });
    later(16);
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${cid2}`, headers: auth(ana.sessionToken), payload: { action: 'edit', words: 'Late' } })).json().message).toContain('15 minutes');
  });

  it('changes a video’s words any time, restores the creator’s own earlier version, edits many at once and keeps creator translations', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me', topic: 'Street food', hashtags: ['streetfood'] });
    const two = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    const words = (b: Record<string, unknown>) => app.inject({ method: 'POST', url: `/v1/me/videos/${id}/words`, headers: auth(ama.sessionToken), payload: b });
    expect((await words({ description: 'Sunday rice #jollof' })).statusCode).toBe(422);
    // At most 5 hashtags, on one video or many (owner, 2026-12-11).
    expect((await words({ hashtags: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'] })).json().message).toContain('up to 5');
    const tooMany = await app.inject({ method: 'POST', url: '/v1/me/videos/bulk', headers: auth(ama.sessionToken), payload: { ids: [id], addHashtags: ['a1', 'b2', 'c3', 'd4', 'e5'] } });
    expect(tooMany.json().message).toContain('up to 5');
    expect((await words({ title: 'Jollof at Grandma’s', topic: 'morning rituals' })).json()).toMatchObject({ changed: true, words: { title: 'Jollof at Grandma’s', topic: 'Morning rituals' } });
    const versions = (await app.inject({ url: `/v1/me/videos/${id}/versions`, headers: auth(ama.sessionToken) })).json().versions;
    expect(versions[0].words).toMatchObject({ title: 'Jollof at home', topic: 'Street food' });
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/restore`, headers: auth(ama.sessionToken), payload: { version: versions[0].id } })).json()).toMatchObject({ ok: true });
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)).toMatchObject({ title: 'Jollof at home', topic: 'Street food' });
    const bulk = await app.inject({ method: 'POST', url: '/v1/me/videos/bulk', headers: auth(ama.sessionToken), payload: { ids: [id, two.id], topic: 'Hometown', addHashtags: ['Lagos'], removeHashtags: ['streetfood'] } });
    expect(bulk.json()).toMatchObject({ changed: 2 });
    expect((await myVideos(ama.sessionToken)).map((v) => ({ topic: v.topic, hashtags: v.hashtags }))).toEqual([{ topic: 'Hometown', hashtags: ['lagos'] }, { topic: 'Hometown', hashtags: ['lagos'] }]);
    const tr = await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/translations`, headers: auth(ama.sessionToken), payload: { lang: 'fr', title: 'Jollof à la maison' } });
    expect(tr.json()).toMatchObject({ ok: true });
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)!.translations).toEqual({ fr: { title: 'Jollof à la maison', description: null, by: 'creator' } });
    // Earlier versions go after 30 days.
    later(31 * 24 * 60);
    expect((await app.jobs.sweepVersions()).removed).toBeGreaterThan(0);
    expect((await db.query("SELECT count(*)::int AS n FROM word_versions WHERE subject_id = $1", [id]))[0]).toEqual({ n: 0 });
  });

  it('changes the display name every 7 days with Confirm it’s you, shows Changed name recently, and keeps a name in your own script and its pronunciation', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    await db.query('UPDATE users SET signup_completed_at = $2 WHERE id = ANY($1)', [[ama.userId, ana.userId], clock.toISOString()]);
    const rename = (name: string) => app.inject({ method: 'POST', url: '/v1/me/names', headers: auth(ama.sessionToken), payload: { displayName: name } });
    expect((await rename('Ama S.')).json().code).toBe('confirmNeeded');
    await confirmed(ama.sessionToken);
    expect((await rename('Ama S.')).json()).toMatchObject({ ok: true, changed: ['displayName'] });
    expect((await rename('Ama Serwaa')).json()).toMatchObject({ code: 'rateLimited' });
    expect((await app.inject({ url: '/v1/me', headers: auth(ama.sessionToken) })).json().changes.displayNameNext).toBe('2026-12-08');
    expect((await app.inject({ method: 'POST', url: '/v1/me/names/script', headers: auth(ama.sessionToken), payload: { script: 'أما' } })).json()).toMatchObject({ ok: true, script: 'أما' });
    const clip = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64');
    expect((await app.inject({ method: 'POST', url: '/v1/me/pronunciation', headers: auth(ama.sessionToken), payload: { data: clip } })).statusCode).toBe(201);
    expect((await app.inject({ url: `/v1/people/${ama.userId}/pronunciation`, headers: auth(ana.sessionToken) })).statusCode).toBe(200);
    await app.inject({ method: 'DELETE', url: '/v1/me/pronunciation', headers: auth(ama.sessionToken) });
    expect((await app.inject({ url: `/v1/people/${ama.userId}/pronunciation`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    // Others see "Changed name recently" for 7 days.
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)!.creator).toMatchObject({ changedName: true, nameScript: 'أما' });
  });

  it('a reply always works, a new @ needs a keep-up, and blocked people are always refused (owner, 2026-12-09)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    const top = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', top, { video: id, words: 'Which rice do you use?' })).toMatchObject({ state: 'delivered' });
    // Kofi doesn't keep up with Ana, but a reply in the thread works and starts with her @.
    const reply = newId('comment');
    expect(await op(kofi.sessionToken, 'video.commented', reply, { video: id, parent: top, words: '@ana.souza jasmine, always' })).toMatchObject({ state: 'delivered' });
    // A reply to a reply joins the same thread, answering Kofi.
    const again = newId('comment');
    expect(await op(ama.sessionToken, 'video.commented', again, { video: id, parent: reply, words: 'Same here' })).toMatchObject({ state: 'delivered' });
    // Ana hears about Kofi's reply; Kofi hears about Ama's.
    expect((await app.inject({ url: '/v1/notifications', headers: auth(ana.sessionToken) })).json().items).toMatchObject([{ kind: 'reply', subject: reply, link: { videoId: id, commentId: reply }, person: { username: 'kofi.b' } }]);
    expect((await app.inject({ url: '/v1/notifications', headers: auth(kofi.sessionToken) })).json().items[0]).toMatchObject({ kind: 'reply', subject: again });
    const list = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ama.sessionToken) })).json().comments;
    expect(list.find((c: { id: string }) => c.id === reply)).toMatchObject({ parentId: top, replyTo: { username: 'ana.souza' } });
    expect(list.find((c: { id: string }) => c.id === again)).toMatchObject({ parentId: top, replyTo: { username: 'kofi.b' } });
    // A new @ to someone neither keeps up with is refused; with a keep-up it works.
    expect(await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'So good, @ana.souza' })).toMatchObject({ state: 'failed', code: 'forbidden' });
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [ana.userId, kofi.userId, clock.toISOString()]);
    expect(await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'So good, @ana.souza' })).toMatchObject({ state: 'delivered' });
    // Blocked: no reply and no mention, even with the keep-up.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, kofi.userId, clock.toISOString()]);
    expect(await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: id, parent: top, words: 'Hello' })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'So good, @ana.souza' })).toMatchObject({ state: 'failed', code: 'forbidden' });
    // Removing the top comment keeps the replies, shown as "Comment removed".
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${top}`, headers: auth(ana.sessionToken), payload: { action: 'remove' } })).statusCode).toBe(200);
    const after = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ama.sessionToken) })).json().comments;
    expect(after.find((c: { id: string }) => c.id === top)).toMatchObject({ status: 'removed', words: '', person: null });
    expect(after.some((c: { id: string }) => c.id === reply)).toBe(true);
  });

  it('lists comments newest first, lights up only @names that will reach someone, and shows no public comment count (owner, 2026-12-11)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    const first = newId('comment');
    await op(ana.sessionToken, 'video.commented', first, { video: id, words: 'First' });
    later(5);
    const second = newId('comment');
    await op(kofi.sessionToken, 'video.commented', second, { video: id, words: 'Second' });
    const list = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).json().comments;
    expect(list.map((c: { id: string }) => c.id)).toEqual([second, first]);
    // Kofi keeps up with nobody: a new @ana.souza wouldn't reach her, but in a reply to her comment it does.
    const ask = (token: string, payload: object) => app.inject({ method: 'POST', url: `/v1/videos/${id}/mentions`, headers: auth(token), payload });
    // Names that find someone but can't be used come back as cannot (shown with the reason before sending); names
    // that find nobody are in neither list.
    expect((await ask(kofi.sessionToken, { names: ['ana.souza', 'nobody.here', 'Bad Name!'] })).json()).toEqual({ ok: true, names: [], cannot: ['ana.souza'] });
    expect((await ask(kofi.sessionToken, { names: ['ana.souza'], replyTo: first })).json()).toEqual({ ok: true, names: ['ana.souza'], cannot: [] });
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [ana.userId, kofi.userId, clock.toISOString()]);
    expect((await ask(kofi.sessionToken, { names: ['ana.souza'] })).json().names).toEqual(['ana.souza']);
    // Blocked: never lit, and the answer never says why.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, kofi.userId, clock.toISOString()]);
    expect((await ask(kofi.sessionToken, { names: ['ana.souza'], replyTo: first })).json()).toEqual({ ok: true, names: [], cannot: ['ana.souza'] });
    // No public numerical comment count (owner, 2026-12-11): the set carries the YuhComment word, never a number.
    const shown = async (token: string) => (await setFor(token)).items.find((v: { id: string }) => v.id === id);
    const leo = await member('leo@example.com', 'leo.k');
    expect(await shown(leo.sessionToken)).not.toHaveProperty('commentCount');
    expect((await shown(leo.sessionToken)).engagement).toEqual({ like: null, comment: null, date: null, mineral: null });
    // The creator still sees the count and how many people took part (from 5 only, so nobody can be picked out).
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)!.totals).toMatchObject({ comments: null, commentPeople: null });
  });

  it('shows the public words and a mineral, never numbers, worked out every hour (owner, 2026-12-11)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    const fans: Array<{ userId: string; sessionToken: string }> = [];
    for (let i = 0; i < 6; i++) fans.push(await member(`fan${i}@example.com`, `fan.${i}x`));
    for (const f of fans.slice(0, 5)) {
      await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(f.sessionToken) });
      await op(f.sessionToken, 'video.reacted', f.userId, { video: id, kind: (video.reactions.list as Array<{ id: string }>)[0]!.id });
    }
    // Watching twice counts once; the creator's own plays never count.
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(fans[0]!.sessionToken) });
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(ama.sessionToken) });
    expect((await db.query<{ viewers: number }>('SELECT viewers FROM video_posts WHERE id = $1', [id]))[0]!.viewers).toBe(5);
    // Nothing shows until the hourly job has worked it out.
    const levels = async () => (await setFor(fans[5]!.sessionToken)).items.find((v: { id: string }) => v.id === id)?.engagement;
    expect(await levels()).toEqual({ like: null, comment: null, date: null, mineral: null });
    await app.jobs.engagementSweep();
    expect(await levels()).toEqual({ like: 'warmly-received', comment: null, date: 'fresh', mineral: 'stone' });
    // Clearing history keeps the count; the creator sees the real numbers and the same words.
    await app.inject({ method: 'DELETE', url: '/v1/me/video-history', headers: auth(fans[1]!.sessionToken) });
    const mine = (await myVideos(ama.sessionToken)).find((v) => v.id === id)!;
    expect(mine.totals).toMatchObject({ views: 5, reactions: 5 });
    expect(mine.engagement).toMatchObject({ like: 'warmly-received', mineral: 'stone' });
    // Blocked either way: no longer counted, but the level only falls after 7 days below.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, fans[2]!.userId, clock.toISOString()]);
    later(60);
    await app.jobs.engagementSweep();
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)!.engagement).toMatchObject({ like: 'warmly-received', mineral: 'stone' });
    later(8 * 24 * 60);
    await app.jobs.engagementSweep();
    later(1);
    await app.jobs.engagementSweep();
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === id)!.engagement).toMatchObject({ like: null, mineral: null });
  });

  it('keeps reactions on comments private: you see your own, the writer sees totals from 5, never who (owner, 2026-12-11; L23)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    const said = newId('comment');
    await op(ana.sessionToken, 'video.commented', said, { video: id, words: 'Lovely' });
    const comments = async (token: string) => (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(token) })).json().comments;
    // Never on your own comment, never a kind that isn't in the list.
    expect(await op(ana.sessionToken, 'comment.reacted', ana.userId, { comment: said, kind: 'beautiful' })).toMatchObject({ state: 'failed', code: 'notFound' });
    expect(await op(ama.sessionToken, 'comment.reacted', ama.userId, { comment: said, kind: 'dislike' })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await op(ama.sessionToken, 'comment.reacted', ana.userId, { comment: said, kind: 'beautiful' })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await op(ama.sessionToken, 'comment.reacted', ama.userId, { comment: said, kind: 'beautiful' })).toMatchObject({ state: 'delivered' });
    expect((await comments(ama.sessionToken))[0]).toMatchObject({ id: said, reaction: 'beautiful' });
    // Four reactions: Ana sees nothing yet. Five: a total and kinds, with no one named.
    const others = [];
    for (const n of [1, 2, 3, 4]) others.push(await member(`p${n}@example.com`, `person.${n}`));
    for (const p of others.slice(0, 3)) await op(p.sessionToken, 'comment.reacted', p.userId, { comment: said, kind: 'thank-you' });
    let mine = (await comments(ana.sessionToken))[0];
    expect(mine.reactions).toBeNull();
    expect(mine).not.toHaveProperty('reaction');
    await op(others[3]!.sessionToken, 'comment.reacted', others[3]!.userId, { comment: said, kind: 'thank-you' });
    mine = (await comments(ana.sessionToken))[0];
    expect(mine.reactions).toEqual({ total: 5, kinds: { 'thank-you': 4, beautiful: 1 } });
    expect(JSON.stringify(mine)).not.toContain(ama.userId);
    // Nobody else sees a total.
    expect((await comments(others[0]!.sessionToken))[0]).not.toHaveProperty('reactions');
    // Taking one back drops below 5.
    await op(ama.sessionToken, 'comment.reacted', ama.userId, { comment: said, kind: null });
    expect((await comments(ama.sessionToken))[0].reaction).toBeNull();
    expect((await comments(ana.sessionToken))[0].reactions).toBeNull();
    // Across a block: refused.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, clock.toISOString()]);
    expect(await op(ama.sessionToken, 'comment.reacted', ama.userId, { comment: said, kind: 'beautiful' })).toMatchObject({ state: 'failed', code: 'notFound' });
    // Removing the comment takes its reactions with it.
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${said}`, headers: auth(ana.sessionToken), payload: { action: 'remove' } });
    expect((await db.query('SELECT 1 FROM comment_reactions WHERE comment_id = $1', [said])).length).toBe(0);
  });

  it('lets a comment carry one photo, voice note, short video or YuhShi sticker, checked like turn media and kept with the comment (owner, 2026-12-11)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    const comments = async (token: string) => (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(token) })).json().comments as Array<Record<string, any>>;
    const one = async (token: string, cid: string) => (await comments(token)).find((c) => c.id === cid)!;
    const up = (token: string, kind: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: `/v1/videos/${id}/comment-media/${kind}`, headers: auth(token), payload });
    const open = (token: string, kind: string, mid: string) => app.inject({ url: `/v1/videos/${id}/comment-media/${kind}/${mid}`, headers: auth(token) });
    const photo = async (w = 640, h = 480) => {
      const data = new Uint8Array(w * h * 4);
      for (let i = 0; i < data.length; i += 4) [data[i], data[i + 1], data[i + 2], data[i + 3]] = [(i / 4) % 255, 90, 160, 255];
      return Buffer.from(await encodeJpeg({ data, width: w, height: h })).toString('base64');
    };

    // A photo is rebuilt and scanned before it is used; until it is in a comment only its writer can open it.
    const p = (await up(ana.sessionToken, 'photos', { data: await photo() })).json();
    expect(p).toMatchObject({ ok: true, status: 'shown' });
    expect((await open(ana.sessionToken, 'photos', p.id)).statusCode).toBe(200);
    expect((await open(kofi.sessionToken, 'photos', p.id)).statusCode).toBe(404);
    // A sticker from YuhShi's own set, or a photo, with no words; never a sticker that isn't in the set.
    const stuck = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', stuck, { video: id, words: '', attachment: { kind: 'sticker', id: 'thank-you' } })).toMatchObject({ state: 'delivered' });
    expect(await op(ana.sessionToken, 'video.commented', newId('comment'), { video: id, words: '', attachment: { kind: 'sticker', id: 'dislike' } })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await op(ana.sessionToken, 'video.commented', newId('comment'), { video: id, words: '' })).toMatchObject({ state: 'failed', code: 'invalid' });
    // Someone else's photo can't be used; your own only once.
    expect(await op(kofi.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'Mine', attachment: { kind: 'photo', id: p.id } })).toMatchObject({ state: 'failed', code: 'invalid' });
    const pictured = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', pictured, { video: id, words: 'From the market', attachment: { kind: 'photo', id: p.id } })).toMatchObject({ state: 'delivered' });
    expect(await op(ana.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'Again', attachment: { kind: 'photo', id: p.id } })).toMatchObject({ state: 'failed', code: 'invalid' });
    // Everyone who can read the comment sees it.
    expect((await one(kofi.sessionToken, stuck)).attachment).toEqual({ kind: 'sticker', id: 'thank-you' });
    expect((await one(kofi.sessionToken, pictured)).attachment).toEqual({ kind: 'photo', id: p.id, status: 'shown', mine: false });
    expect((await open(kofi.sessionToken, 'photos', p.id)).statusCode).toBe(200);

    // A photo the scan holds stays "checking" for others and can't be opened.
    images.set(['child']);
    const held = (await up(ana.sessionToken, 'photos', { data: await photo(800, 600) })).json();
    images.set([]);
    expect(held.status).toBe('held');
    const waiting = newId('comment');
    await op(ana.sessionToken, 'video.commented', waiting, { video: id, words: '', attachment: { kind: 'photo', id: held.id } });
    expect((await one(kofi.sessionToken, waiting)).attachment).toMatchObject({ kind: 'photo', status: 'checking' });
    expect((await open(kofi.sessionToken, 'photos', held.id)).statusCode).toBe(404);

    // A voice note, read from its bytes.
    expect((await up(ana.sessionToken, 'voice', { data: Buffer.from('not audio at all').toString('base64') })).json()).toMatchObject({ ok: false, code: 'invalid' });
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(4000, 7)]).toString('base64');
    const voice = (await up(ana.sessionToken, 'voice', { data: webm })).json();
    const spoken = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', spoken, { video: id, words: '', attachment: { kind: 'voice', id: voice.id } })).toMatchObject({ state: 'delivered' });
    expect((await open(kofi.sessionToken, 'voice', voice.id)).statusCode).toBe(200);

    // A sound file (owner, 2026-12-11; registers/media.v1.json audioFile): read from its bytes, made into a small clean
    // AAC file without its title or artist, kept as long as the comment.
    const sound = (body: Buffer) => app.inject({ method: 'POST', url: `/v1/videos/${id}/comment-media/audio`, headers: { ...auth(ana.sessionToken), 'content-type': 'application/octet-stream' }, payload: body });
    expect((await sound(Buffer.from('%PDF-1.7 not a sound file at all'))).json()).toMatchObject({ ok: false, code: 'invalid' });
    expect((await sound(fixture('long-tone.mp3'))).json()).toMatchObject({ ok: false, message: expect.stringContaining('4 minutes') });
    const song = (await sound(fixture('tone.mp3'))).json();
    expect(song).toMatchObject({ ok: true, seconds: 3 });
    const kept = (await db.query<{ storage_key: string; content_type: string; kind: string }>('SELECT storage_key, content_type, kind FROM media_items WHERE id = $1', [song.id]))[0]!;
    expect(kept).toMatchObject({ content_type: 'audio/mp4', kind: 'audio' });
    const keptBytes = Buffer.from((await files.get(kept.storage_key))!.bytes);
    expect(keptBytes.subarray(4, 8).toString('latin1')).toBe('ftyp');
    expect(keptBytes.includes(Buffer.from('Secret title'))).toBe(false);
    expect((await sound(fixture('tone.wav'))).json()).toMatchObject({ ok: true, seconds: 2 });
    const played = newId('comment');
    expect(await op(ana.sessionToken, 'video.commented', played, { video: id, words: 'Listen', attachment: { kind: 'audio', id: song.id } })).toMatchObject({ state: 'delivered' });
    expect((await one(kofi.sessionToken, played)).attachment).toMatchObject({ kind: 'audio', status: 'shown', seconds: 3 });
    expect((await open(kofi.sessionToken, 'audio', song.id)).statusCode).toBe(200);

    // A short video: a clean copy, checked frame by frame before others see it.
    const clip = (await app.inject({ method: 'POST', url: `/v1/videos/${id}/comment-media/video`, headers: { ...auth(ana.sessionToken), 'content-type': 'video/mp4' }, payload: fixture('portrait.mp4') })).json();
    expect(clip).toMatchObject({ ok: true, status: 'checking', seconds: 3 });
    const filmed = newId('comment');
    await op(ana.sessionToken, 'video.commented', filmed, { video: id, words: 'Look', attachment: { kind: 'video', id: clip.id } });
    expect((await one(kofi.sessionToken, filmed)).attachment).toMatchObject({ kind: 'video', status: 'checking', seconds: 3 });
    expect((await one(ana.sessionToken, filmed)).attachment).toMatchObject({ kind: 'video', status: 'checking', mine: true });
    expect((await open(kofi.sessionToken, 'video', clip.id)).statusCode).toBe(404);
    expect((await open(ana.sessionToken, 'video', clip.id)).statusCode).toBe(200);
    await app.jobs.checkVideos();
    expect((await one(kofi.sessionToken, filmed)).attachment.status).toBe('shown');
    expect((await open(kofi.sessionToken, 'video', clip.id)).statusCode).toBe(200);

    // Never across a block.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ana.userId, clock.toISOString()]);
    expect((await open(kofi.sessionToken, 'photos', p.id)).statusCode).toBe(404);
    await db.query('DELETE FROM blocks');

    // Kept as long as the comment: removing it deletes the photo and its files.
    const key = (await db.query<{ file_key: string }>('SELECT file_key FROM profile_photos WHERE id = $1', [p.id]))[0]!.file_key;
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${pictured}`, headers: auth(ana.sessionToken), payload: { action: 'remove' } });
    expect((await db.query('SELECT 1 FROM profile_photos WHERE id = $1', [p.id])).length).toBe(0);
    expect([...files.keys()].some((k) => k.startsWith(key))).toBe(false);
    // Not under the 90-day exchange rule.
    const was = clock;
    later(100 * 24 * 60);
    await app.jobs.expireMedia();
    clock = was;
    expect((await db.query('SELECT 1 FROM media_items WHERE id = $1 AND deleted_at IS NULL', [voice.id])).length).toBe(1);
    // Sent but never used: cleared after a day.
    const unsent = (await up(ana.sessionToken, 'photos', { data: await photo() })).json();
    later(25 * 60);
    await app.jobs.checkVideoPosts();
    expect((await db.query('SELECT 1 FROM profile_photos WHERE id = $1', [unsent.id])).length).toBe(0);
    // Deleting the video deletes every comment's media.
    expect(await op(ama.sessionToken, 'video.deleted', id, {})).toMatchObject({ state: 'delivered' });
    expect((await db.query('SELECT 1 FROM media_items WHERE video_id = $1', [id])).length).toBe(0);
    expect((await db.query("SELECT 1 FROM profile_photos WHERE video_id = $1 AND status <> 'escalated'", [id])).length).toBe(0);
  });
});

describe('web addresses, @mentions and Except… (owner, 2026-12-09)', () => {
  it('gives every video a code and a yuhshi.com link; the public lookup shows only public facts and 410 once deleted', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    const mine = (await myVideos(ama.sessionToken)).find((v) => v.id === id)!;
    expect(mine.code).toMatch(/^[2-9a-hjkmnp-z]{8}$/);
    expect(mine.link).toBe(`https://yuhshi.com/glint/${mine.code}`);
    // Not public yet: the link says private, nothing else.
    expect((await app.inject({ url: `/v1/public/items/glint/${mine.code}` })).json()).toEqual({ ok: true, kind: 'glint', code: mine.code, private: true, canonical: `/glint/${mine.code}` });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    expect((await app.inject({ url: `/v1/public/items/glint/${mine.code.toUpperCase()}` })).json()).toMatchObject({ private: false, title: 'Jollof at home', creator: { username: 'ama.mensah' }, index: false });
    expect(JSON.stringify((await app.inject({ url: `/v1/public/items/glint/${mine.code}` })).json())).not.toContain('Real');
    await op(ama.sessionToken, 'video.deleted', id, {});
    expect((await app.inject({ url: `/v1/public/items/glint/${mine.code}` })).statusCode).toBe(410);
  });

  it('links @mentions only to people the viewer can reach, old handles included', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect(await op(ama.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'Thanks @kofi.b and @nobody.here' })).toMatchObject({ state: 'delivered' });
    const links = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).json().links;
    expect(links).toEqual({ 'kofi.b': 'kofi.b' });
    expect((await app.inject({ url: '/v1/people/by-username/kofi.b', headers: auth(ana.sessionToken) })).json()).toMatchObject({ person: { username: 'kofi.b' }, keepingUp: false });
    // An old handle finds the current one, on the site too.
    await db.query("UPDATE usernames SET status = 'previous' WHERE name = 'kofi.b'");
    await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ('kofi.boateng', $1, 'current', now())", [kofi.userId]);
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).json().links).toEqual({ 'kofi.b': 'kofi.boateng' });
    expect((await app.inject({ url: '/v1/public/people/kofi.b' })).json()).toEqual({ ok: true, moved: 'kofi.boateng' });
    expect((await app.inject({ url: '/v1/public/people/kofi.boateng' })).json()).toMatchObject({ username: 'kofi.boateng', index: false });
    // Blocked: plain words, and no profile.
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ana.userId, clock.toISOString()]);
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).json().links).toEqual({});
    expect((await app.inject({ url: '/v1/people/by-username/kofi.boateng', headers: auth(ana.sessionToken) })).statusCode).toBe(404);
  });

  it('keeps a video from the people the creator left out, without telling them', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'connected', except: [kofi.userId] });
    await db.query("UPDATE video_posts SET status = 'posted', visibility = 'everyone' WHERE id = $1", [id]);
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(ana.sessionToken) })).statusCode).toBe(200);
    expect((await setFor(kofi.sessionToken)).items.map((v: { id: string }) => v.id)).not.toContain(id);
    expect(await op(ama.sessionToken, 'video.visibility_changed', id, { visibility: 'everyone', except: [ama.userId] })).toMatchObject({ state: 'failed' });
  });
});
