/** YuhGlints and YuhYarns end to end on the server (L28): posting, checks, a person's review, sets, Keep up with, reactions, comments. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

describe('thumbnails in YuhStudio (NEW UPDATE, owner 2026-12-18)', () => {
  const pixels = (w: number, h: number) => {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      data[i * 4] = Math.round((x * 255) / w);
      data[i * 4 + 1] = Math.round((y * 255) / h);
      data[i * 4 + 2] = 120;
      data[i * 4 + 3] = 255;
    }
    return { data, width: w, height: h };
  };

  it('makes the automatic thumbnail from the best frame while the video is checked, and serves it', async () => {
    const ama = await member('ama-thumb@example.com', 'ama.thumb');
    const { id } = await postVideo(ama.sessionToken);
    expect(await app.jobs.checkVideoPosts()).toMatchObject({ checked: 1 });
    const mine = (await myVideos(ama.sessionToken)).find((v) => v.id === id)!;
    expect(mine.thumb).toBe(true);
    const row = (await db.query<{ copies: { thumb?: { at: number } }; thumbnail: { kind: string } }>('SELECT copies, thumbnail FROM video_posts WHERE id = $1', [id]))[0]!;
    expect(row.thumbnail).toEqual({ kind: 'auto' });
    expect(row.copies.thumb!.at).toBeGreaterThan(0);
    const r = await app.inject({ url: `/v1/videos/${id}/thumbnail`, headers: auth(ama.sessionToken) });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('image/jpeg');
  });

  it('uses a chosen moment, refuses one outside the video, and can be changed later to the creator\'s own photo', async () => {
    const ama = await member('ama-thumb2@example.com', 'ama.thumb2');
    expect((await postVideo(ama.sessionToken, { thumbnail: { at: 60 } })).r).toMatchObject({ state: 'failed', message: expect.stringContaining('thumbnail') });
    const { id } = await postVideo(ama.sessionToken, { thumbnail: { at: 2.5 } });
    await app.jobs.checkVideoPosts();
    const row = (await db.query<{ copies: { thumb?: { at: number } } }>('SELECT copies FROM video_posts WHERE id = $1', [id]))[0]!;
    expect(row.copies.thumb!.at).toBe(2.5);
    const { encodePng } = await import('@yuhshi/scan');
    const png = await encodePng(pixels(360, 640));
    const photo = (await app.inject({ method: 'POST', url: '/v1/videos/thumbnails', headers: auth(ama.sessionToken), payload: { data: Buffer.from(png).toString('base64') } })).json();
    expect(photo, JSON.stringify(photo)).toMatchObject({ ok: true, status: 'shown' });
    const changed = await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/thumbnail`, headers: auth(ama.sessionToken), payload: { thumbnail: { photo: photo.id } } });
    expect(changed.json()).toMatchObject({ ok: true, thumbnail: { kind: 'photo', id: photo.id } });
    const shown = await app.inject({ url: `/v1/videos/${id}/thumbnail?w=360`, headers: auth(ama.sessionToken) });
    expect(shown.headers['content-type']).toBe('image/webp');
    // Someone else's photo can't be used.
    const kofi = await member('kofi-thumb@example.com', 'kofi.thumb');
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/thumbnail`, headers: auth(kofi.sessionToken), payload: { thumbnail: 'auto' } })).statusCode).toBe(404);
    // Back to a frame: made and checked at once.
    const back = await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/thumbnail`, headers: auth(ama.sessionToken), payload: { thumbnail: { at: 1 } } });
    expect(back.json()).toMatchObject({ ok: true, thumbnail: { kind: 'frame', at: 1 } });
  });
});

describe('YuhSagas, sent in pieces (NEW UPDATE, owner 2026-12-18)', () => {
  it('puts a long video together from its pieces on disk, posts it as a YuhSaga, and serves it by range', async () => {
    const ama = await member('ama-saga@example.com', 'ama.saga');
    const bytes = fixture('long.mp4');
    const cut = [0, 6000, 13000, bytes.length];
    const set = 'saga-test-0001';
    // The second piece arrives first and the third is missing: finishing then asks for the rest.
    const piece = (n: number) => app.inject({ method: 'POST', url: `/v1/videos/uploads/pieces?format=sagas&set=${set}&n=${n}`, headers: { ...auth(ama.sessionToken), 'content-type': 'application/x-yuhshi-piece' }, payload: bytes.subarray(cut[n]!, cut[n + 1]!) });
    expect((await piece(1)).statusCode).toBe(201);
    expect((await piece(0)).statusCode).toBe(201);
    const early = await app.inject({ method: 'POST', url: '/v1/videos/uploads/finish', headers: auth(ama.sessionToken), payload: { format: 'sagas', set, count: 3 } });
    expect(early.json()).toMatchObject({ ok: false, code: 'invalid', field: 'pieces' });
    expect((await app.inject({ url: `/v1/videos/uploads/pieces?set=${set}`, headers: auth(ama.sessionToken) })).json()).toEqual({ ok: true, have: [0, 1] });
    expect((await piece(2)).statusCode).toBe(201);
    // Nobody else can finish someone's pieces.
    const kofi = await member('kofi-saga@example.com', 'kofi.saga');
    expect((await app.inject({ method: 'POST', url: '/v1/videos/uploads/finish', headers: auth(kofi.sessionToken), payload: { format: 'sagas', set, count: 3 } })).json()).toMatchObject({ ok: false, field: 'pieces' });
    const done = (await app.inject({ method: 'POST', url: '/v1/videos/uploads/finish', headers: auth(ama.sessionToken), payload: { format: 'sagas', set, count: 3 } })).json();
    expect(done).toMatchObject({ ok: true, seconds: 185, width: 240, height: 240 });
    expect(files.keys().some((k) => k.startsWith(`pieces/`))).toBe(false);
    // A YuhGlint can't be 185 seconds; a YuhSaga can.
    const id = newId('video');
    const r = await op(ama.sessionToken, 'video.submitted', id, { format: 'sagas', upload: done.id, visibility: 'everyone', title: 'A day on the road' });
    expect(r).toMatchObject({ state: 'delivered' });
    const mine = (await myVideos(ama.sessionToken)).find((v) => v.id === id)!;
    expect(mine.format).toBe('sagas');
    await db.query("UPDATE video_posts SET status = 'posted', posted_at = $2 WHERE id = $1", [id, clock.toISOString()]);
    const part = await app.inject({ url: `/v1/videos/${id}/file`, headers: { ...auth(kofi.sessionToken), range: 'bytes=0-99' } });
    expect(part.statusCode).toBe(206);
    expect(part.headers['content-range']).toMatch(/^bytes 0-99\//);
    expect(part.rawPayload.length).toBe(100);
    // The square YuhSaga is a Glints video by shape; it shows in the Glints section, not in YuhVista.
    const vertical = (await app.inject({ url: '/v1/videos/sets?format=glints&shape=vertical', headers: auth(kofi.sessionToken) })).json().set.items.map((i: { id: string }) => i.id);
    const wide = (await app.inject({ url: '/v1/videos/sets?format=glints&shape=wide', headers: auth(kofi.sessionToken) })).json().set.items.map((i: { id: string }) => i.id);
    expect(vertical).toContain(id);
    expect(wide).not.toContain(id);
  });

  it('refuses a piece over the size or a set beyond the format\'s largest video', async () => {
    const ama = await member('ama-saga2@example.com', 'ama.saga2');
    const big = Buffer.alloc(16 * 1024 * 1024 + 10);
    const r = await app.inject({ method: 'POST', url: '/v1/videos/uploads/pieces?format=sagas&set=saga-test-0002&n=0', headers: { ...auth(ama.sessionToken), 'content-type': 'application/x-yuhshi-piece' }, payload: big });
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    const far = await app.inject({ method: 'POST', url: '/v1/videos/uploads/pieces?format=glints&set=saga-test-0002&n=99', headers: { ...auth(ama.sessionToken), 'content-type': 'application/x-yuhshi-piece' }, payload: Buffer.from('x') });
    expect(far.json()).toMatchObject({ ok: false, field: 'n' });
  });
});

describe('YuhGlints and YuhYarns (L28, W6)', () => {
  it('joins the clips of a camera recording in order before posting (＋ Create, owner 2026-12-09)', async () => {
    const ama = await member('ama-clips@example.com', 'ama.clips');
    const part = async () =>
      (await app.inject({ method: 'POST', url: '/v1/videos/uploads?format=glints&copy=part', headers: { ...auth(ama.sessionToken), 'content-type': 'video/webm' }, payload: fixture('clip.webm') })).json();
    // A clip may be shorter than a Glint; the joined video may not.
    const one = await part();
    expect(one).toMatchObject({ ok: true, seconds: 4 });
    const join = (uploads: string[]) => app.inject({ method: 'POST', url: '/v1/videos/uploads/join', headers: auth(ama.sessionToken), payload: { format: 'glints', uploads } });
    expect((await join([one.id])).json()).toMatchObject({ ok: false, message: expect.stringContaining('at least 5 seconds') });
    const two = await part();
    const joined = (await join([one.id, two.id])).json();
    expect(joined).toMatchObject({ ok: true, seconds: 8 });
    // The clips are used up; the joined video posts like any other.
    expect((await join([one.id, two.id])).json()).toMatchObject({ ok: false, message: expect.stringContaining('missing') });
    const id = newId('video');
    const r = await op(ama.sessionToken, 'video.submitted', id, { format: 'glints', upload: joined.id, visibility: 'only-me' });
    expect(r).toMatchObject({ state: 'delivered' });
  });

  it('keeps a YuhTopic in sentence case and hashtags lower case in their own field, never in the description', async () => {
    const ama = await member('ama-tags@example.com', 'ama.tags');
    const main = (await upload(ama.sessionToken, 'glint.mp4')).json();
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id, visibility: 'only-me', description: 'Sunday rice #Jollof' })).toMatchObject({ state: 'failed', message: expect.stringContaining('Hashtags field') });
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id, visibility: 'only-me', description: 'Sunday rice', topic: 'street  FOOD', hashtags: ['#StreetFood', 'jollof', 'Jollof'] })).toMatchObject({ state: 'delivered' });
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ topic: 'Street food', hashtags: ['streetfood', 'jollof'] });
    // At most 5 hashtags (owner, 2026-12-11).
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id, visibility: 'only-me', hashtags: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6'] })).toMatchObject({ state: 'failed', message: expect.stringContaining('up to 5') });
    // Rising YuhTopics need several different, established people: never a number, never one person alone.
    expect((await app.inject({ url: '/v1/topics/rising', headers: auth(ama.sessionToken) })).json()).toEqual({ rising: [] });
    // Drops: none anywhere until YuhDrop is built, so Discover opens on Glints (owner, 2026-12-10); signed-in only.
    expect((await app.inject({ url: '/v1/drops/available?country=NG', headers: auth(ama.sessionToken) })).json()).toEqual({ available: false });
    expect((await app.inject({ url: '/v1/drops/available' })).statusCode).toBe(401);
  });

  it('posts a Glint only after its frames pass and a person looks at a new account’s first 3 public videos', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const ana = await member('ana@example.com', 'ana.souza');
    const staff = await reviewer('staff@example.com');
    // Too short for a Glint, and no default for who can see it.
    expect((await upload(ama.sessionToken, 'portrait.mp4')).json()).toMatchObject({ ok: false, message: expect.stringContaining('at least 5 seconds') });
    const main = (await upload(ama.sessionToken, 'glint.mp4')).json();
    expect(main).toMatchObject({ ok: true, seconds: 6, width: 360, height: 640 });
    // Even volume: measured at intake (ITU-R BS.1770-4); a quiet video is never turned up.
    const measured = (await db.query<{ loudness: { integrated: number; shortTerm: number[] } }>('SELECT loudness FROM video_uploads WHERE id = $1', [main.id]))[0]!.loudness;
    expect(measured.integrated).toBeGreaterThan(-26);
    expect(measured.integrated).toBeLessThan(-16);
    expect(measured.shortTerm.length).toBeGreaterThanOrEqual(11);
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id })).toMatchObject({ state: 'failed', message: 'Choose who can see this video.' });
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id, visibility: 'everyone', title: 'WhatsApp me on +234 803 000 0000' })).toMatchObject({ state: 'failed', code: 'invalid' });
    // Someone else's file can't be posted.
    expect(await op(ana.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: main.id, visibility: 'everyone' })).toMatchObject({ state: 'failed' });
    const id = newId('video');
    expect(await op(ama.sessionToken, 'video.submitted', id, { format: 'glints', upload: main.id, visibility: 'everyone', title: 'Jollof at home', description: 'Our Sunday rice.' })).toMatchObject({ state: 'delivered' });
    // The log keeps that it was posted, never the title.
    const log = JSON.stringify(await readStream(db, id));
    expect(log).toContain('"format":"glints"');
    expect(log).not.toContain('Jollof');
    // Submitted: Ama sees it with an honest note; Ana can't, and the set is empty for her.
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ id, status: 'submitted', stage: 'checking' });
    expect((await app.inject({ url: `/v1/videos/${id}/file`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/videos/${id}/file`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect(await app.jobs.checkVideoPosts()).toEqual({ checked: 1, waiting: 0 });
    expect(images.seen).toBeGreaterThanOrEqual(6);
    // Clean, but a new account's first public videos wait for a person.
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ status: 'submitted', stage: 'person' });
    expect((await setFor(ana.sessionToken)).items).toEqual([]);
    const queue = (await app.inject({ url: '/internal/v1/videos/review', headers: auth(staff) })).json().items;
    expect(queue).toEqual([expect.objectContaining({ id, why: 'first-public', title: 'Jollof at home' })]);
    expect((await app.inject({ url: '/internal/v1/videos/review', headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/videos/${id}/review`, headers: auth(staff), payload: { outcome: 'post' } })).json()).toEqual({ ok: true });
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ status: 'posted', stage: null });
    expect(JSON.stringify(await readStream(db, id))).toContain('video.posted');
    const set = await setFor(ana.sessionToken);
    expect(set.items[0].loudness).toMatchObject({ gainDb: 0, music: false });
    expect(set).toMatchObject({ size: 20, complete: false, autoAdvance: false, startsMuted: false, end: { words: 'Set finished' } });
    expect(set.items).toEqual([expect.objectContaining({ id, title: 'Jollof at home', creator: expect.objectContaining({ username: 'ama.mensah' }), copies: { main: expect.objectContaining({ height: 360 }), small: null } })]);
    const part = await app.inject({ url: `/v1/videos/${id}/file`, headers: { ...auth(ana.sessionToken), range: 'bytes=0-99' } });
    expect(part.statusCode).toBe(206);
    // Seen videos leave the next set; history can be seen and cleared.
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(ana.sessionToken) });
    expect((await setFor(ana.sessionToken)).items).toEqual([]);
    expect((await app.inject({ url: '/v1/me/video-history', headers: auth(ana.sessionToken) })).json().items).toHaveLength(1);
    await app.inject({ method: 'DELETE', url: '/v1/me/video-history', headers: auth(ana.sessionToken) });
    expect((await setFor(ana.sessionToken)).items).toHaveLength(1);
    // After 3 reviewed public videos, the next one goes straight out once its frames pass.
    for (let i = 0; i < 2; i++) {
      const v = await postVideo(ama.sessionToken);
      await app.jobs.checkVideoPosts();
      await app.inject({ method: 'POST', url: `/internal/v1/videos/${v.id}/review`, headers: auth(staff), payload: { outcome: 'post' } });
    }
    const fourth = await postVideo(ama.sessionToken, {}, true);
    await app.jobs.checkVideoPosts();
    expect((await myVideos(ama.sessionToken)).find((v) => v.id === fourth.id)).toMatchObject({ status: 'posted', copies: { small: expect.objectContaining({ height: 200 }) } });
  });

  it('removes a video when a frame is refused, lets the owner ask once for a person to look again, and holds what a check holds', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const staff = await reviewer('staff@example.com');
    const v = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    images.set(['nudity']);
    await app.jobs.checkVideoPosts();
    const mine = (await myVideos(ama.sessionToken))[0]!;
    expect(mine).toMatchObject({ status: 'requires-attention', mayAskAgain: true });
    expect(JSON.stringify(await readStream(db, v.id))).toContain('video.removed');
    expect((await app.inject({ url: `/v1/videos/${v.id}/file`, headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${v.id}/look-again`, headers: auth(ama.sessionToken) })).json()).toMatchObject({ ok: true });
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${v.id}/look-again`, headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: '/internal/v1/videos/review', headers: auth(staff) })).json().items[0]).toMatchObject({ id: v.id, why: 'look-again' });
    expect((await app.inject({ method: 'POST', url: `/internal/v1/videos/${v.id}/review`, headers: auth(staff), payload: { outcome: 'remove' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/videos/${v.id}/review`, headers: auth(staff), payload: { outcome: 'remove', rule: 'made-up-rule' } })).statusCode).toBe(422);
    await app.inject({ method: 'POST', url: `/internal/v1/videos/${v.id}/review`, headers: auth(staff), payload: { outcome: 'remove', rule: 'no-sexual-content' } });
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ status: 'requires-attention', mayAskAgain: false, stage: 'stays', rule: 'no-sexual-content' });
    // 30 days later its files go.
    const key = (await db.query<{ copies: { main: { key: string } } }>('SELECT copies FROM video_posts WHERE id = $1', [v.id]))[0]!.copies.main.key;
    clock = new Date(clock.getTime() + 31 * 24 * 3600_000);
    await app.jobs.checkVideoPosts();
    expect(await files.has(key)).toBe(false);
    expect((await db.query<{ status: string }>('SELECT status FROM video_posts WHERE id = $1', [v.id]))[0]!.status).toBe('deleted');

    clock = new Date('2026-12-01T10:00:00.000Z');
    const held = await postVideo(ama.sessionToken, { visibility: 'only-me' });
    images.set(['child']);
    await app.jobs.checkVideoPosts();
    expect((await app.inject({ url: '/internal/v1/videos/review', headers: auth(staff) })).json().items[0]).toMatchObject({ id: held.id, why: 'held' });
  });

  it('keeps a child-safety match only as evidence and pauses new videos for review', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const v = await postVideo(ama.sessionToken);
    images.set(['child-sexual']);
    await app.jobs.checkVideoPosts();
    expect((await db.query<{ status: string }>('SELECT status FROM video_posts WHERE id = $1', [v.id]))[0]!.status).toBe('escalated');
    expect(await files.has(`evidence/${ama.userId}/${v.id}`)).toBe(true);
    // The owner sees no tip-off, and new videos wait.
    expect(await myVideos(ama.sessionToken)).toEqual([expect.objectContaining({ status: 'submitted' })]);
    expect((await upload(ama.sessionToken, 'glint.mp4')).json()).toMatchObject({ ok: false, code: 'forbidden' });
  });

  it('builds sets across countries with at most 2 per creator, and keeps connected-only videos to connected people', async () => {
    const viewer = await member('viewer@example.com', 'vee.viewer');
    const makers = [];
    for (const [n, c] of [['ama.mensah', 'NG'], ['ana.souza', 'BR'], ['raj.patel', 'IN'], ['lea.dube', 'ZA']] as const) {
      const m = await member(`${n}@example.com`, n);
      await inCountry(m.sessionToken, c);
      makers.push(m);
    }
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await postVideo(makers[0]!.sessionToken)).id);
    for (const m of makers.slice(1)) ids.push((await postVideo(m.sessionToken)).id);
    const connectedOnly = (await postVideo(makers[3]!.sessionToken, { visibility: 'connected' })).id;
    await app.jobs.checkVideoPosts();
    await app.jobs.checkVideoPosts();
    await db.query("UPDATE video_posts SET status = 'posted', posted_at = $1", [clock.toISOString()]);
    const set = await setFor(viewer.sessionToken);
    const owners = set.items.map((i: any) => i.creator.username);
    expect(owners.filter((o: string) => o === 'ama.mensah')).toHaveLength(2);
    expect(set.countries).toBe(4);
    expect(set.items.map((i: any) => i.id)).not.toContain(connectedOnly);
    await connect(viewer.userId, makers[3]!.userId);
    expect((await setFor(viewer.sessionToken)).items.map((i: any) => i.id)).toContain(connectedOnly);
    // One country only, and Not interested in a creator.
    expect((await setFor(viewer.sessionToken, '&kind=country&country=BR')).items.map((i: any) => i.creator.username)).toEqual(['ana.souza']);
    await app.inject({ method: 'POST', url: '/v1/videos/hide', headers: auth(viewer.sessionToken), payload: { target: makers[1]!.userId } });
    expect((await setFor(viewer.sessionToken, '&kind=country&country=BR')).items).toEqual([]);
    // Undo in the same row of More: the creator comes back.
    expect((await app.inject({ method: 'POST', url: '/v1/videos/unhide', headers: auth(viewer.sessionToken), payload: { target: makers[1]!.userId } })).json()).toEqual({ ok: true });
    expect((await setFor(viewer.sessionToken, '&kind=country&country=BR')).items.map((i: any) => i.creator.username)).toEqual(['ana.souza']);
    expect((await app.inject({ method: 'POST', url: '/v1/videos/unhide', headers: auth(viewer.sessionToken), payload: { target: 'nope' } })).statusCode).toBe(422);
    await app.inject({ method: 'POST', url: '/v1/videos/hide', headers: auth(viewer.sessionToken), payload: { target: makers[1]!.userId } });
    // Blocked either way: gone from sets and the profile.
    await op(viewer.sessionToken, 'block.added', newId('block'), { username: 'raj.patel' });
    expect((await setFor(viewer.sessionToken)).items.map((i: any) => i.creator.username)).not.toContain('raj.patel');
    expect((await app.inject({ url: `/v1/people/${makers[2]!.userId}/videos`, headers: auth(viewer.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/people/${makers[0]!.userId}/videos`, headers: auth(viewer.sessionToken) })).json().items).toHaveLength(5);
    expect(ids).toHaveLength(8);
    // Eight real videos go through the whole cleaning on the way in (about 1.4 s each here, three times that on a
    // shared CI machine), so this one test gets a minute.
  }, 60_000);

  it('ends Keep up both ways when either person blocks (owner, 2026-12-10)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    await op(ama.sessionToken, 'keep_up.started', ama.userId, { creator: kofi.userId });
    await op(kofi.sessionToken, 'keep_up.started', kofi.userId, { creator: ama.userId });
    expect(await db.query('SELECT 1 FROM keep_up')).toHaveLength(2);
    await op(ama.sessionToken, 'block.added', newId('block'), { username: 'kofi.boateng' });
    expect(await db.query('SELECT 1 FROM keep_up')).toHaveLength(0);
    expect(await op(kofi.sessionToken, 'keep_up.started', kofi.userId, { creator: ama.userId })).toMatchObject({ state: 'failed' });
  });

  it('keeps reactions and Keep up with private both ways, with totals only from 5, and checks comments', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'everyone' });
    await app.jobs.checkVideoPosts();
    await db.query("UPDATE video_posts SET status = 'posted', posted_at = $1", [clock.toISOString()]);
    const fans: Array<{ userId: string; sessionToken: string }> = [];
    for (let i = 0; i < 5; i++) fans.push(await member(`fan${i}@example.com`, `fan.${i}`));
    for (const f of fans.slice(0, 4)) {
      expect(await op(f.sessionToken, 'video.reacted', f.userId, { video: id, kind: 'learned-something' })).toMatchObject({ state: 'delivered' });
      expect(await op(f.sessionToken, 'keep_up.started', f.userId, { creator: ama.userId })).toMatchObject({ state: 'delivered' });
    }
    // Under 5: nothing to see, so nobody can be picked out.
    expect((await myVideos(ama.sessionToken))[0]!.reactions).toBeNull();
    expect((await app.inject({ url: '/v1/me/keep-up', headers: auth(ama.sessionToken) })).json().withYou).toBeNull();
    await op(fans[4]!.sessionToken, 'video.reacted', fans[4]!.userId, { video: id, kind: 'learned-something' });
    await op(fans[4]!.sessionToken, 'keep_up.started', fans[4]!.userId, { creator: ama.userId });
    expect((await myVideos(ama.sessionToken))[0]!.reactions).toEqual({ total: 5, kinds: { 'learned-something': 5 } });
    // Creator-only totals under the viewer's icons (owner, 2026-12-08): each only from 5.
    expect((await myVideos(ama.sessionToken))[0]!.totals).toEqual({ reactions: 5, comments: null, commentPeople: null, shares: null, saves: null, views: null });
    await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { saveable: true } });
    for (const f of fans) expect((await app.inject({ url: `/v1/videos/${id}/save`, headers: auth(f.sessionToken) })).statusCode).toBe(200);
    await app.inject({ url: `/v1/videos/${id}/save`, headers: auth(fans[0]!.sessionToken) });
    expect((await myVideos(ama.sessionToken))[0]!.totals.saves).toBe(5);
    // Never in what other people get.
    expect(JSON.stringify((await setFor(fans[0]!.sessionToken, '&kind=keep-up')).items)).not.toContain('totals');
    expect((await app.inject({ url: '/v1/me/keep-up', headers: auth(ama.sessionToken) })).json()).toMatchObject({ withYou: 5, keepingUpWith: [] });
    expect((await app.inject({ url: '/v1/me/keep-up', headers: auth(fans[0]!.sessionToken) })).json().keepingUpWith).toEqual([expect.objectContaining({ username: 'ama.mensah' })]);
    // Never in a stream the creator can read.
    expect((await app.inject({ url: `/v1/streams/${ama.userId}`, headers: auth(ama.sessionToken) })).json().events.map((e: any) => e.type)).not.toContain('keep_up.started');
    expect(JSON.stringify(await readStream(db, id))).not.toContain(fans[0]!.userId);
    expect(await op(fans[0]!.sessionToken, 'video.reacted', ama.userId, { video: id, kind: 'beautiful' })).toMatchObject({ state: 'failed' });
    expect(await op(fans[0]!.sessionToken, 'video.reacted', fans[0]!.userId, { video: id, kind: 'love' })).toMatchObject({ state: 'failed' });
    // Keep up from the set: Fan 0's next set from people they keep up with.
    expect((await setFor(fans[0]!.sessionToken, '&kind=keep-up')).items[0]).toMatchObject({ id, mine: { reaction: 'learned-something', keepingUp: true } });
    // One person's own videos (YuhYarns strip and Keep Ups, owner 2026-12-08): only theirs, even watched ones already seen are skipped.
    expect((await setFor(fans[0]!.sessionToken, `&kind=keep-up&creator=${ama.userId}`)).items.map((x: any) => x.id)).toEqual([id]);
    expect((await setFor(fans[0]!.sessionToken, `&kind=keep-up&creator=${fans[1]!.userId}`)).items).toEqual([]);
    expect((await app.inject({ url: '/v1/videos/sets?format=glints&kind=keep-up&creator=nobody', headers: auth(fans[0]!.sessionToken) })).statusCode).toBe(422);
    await op(fans[0]!.sessionToken, 'keep_up.stopped', fans[0]!.userId, { creator: ama.userId });
    expect((await setFor(fans[0]!.sessionToken, '&kind=keep-up')).items).toEqual([]);
    // More › More from @username: anyone's videos you may see, without keeping up; a person must be named.
    expect((await setFor(fans[0]!.sessionToken, `&kind=from&creator=${ama.userId}`)).items.map((x: any) => x.id)).toEqual([id]);
    expect((await app.inject({ url: '/v1/videos/sets?format=glints&kind=from', headers: auth(fans[0]!.sessionToken) })).statusCode).toBe(422);

    // Comments: words stay with the video, never contact details; held for approval when the creator asks.
    const c1 = newId('comment');
    expect(await op(fans[0]!.sessionToken, 'video.commented', c1, { video: id, words: 'I learned the word for rice!' })).toMatchObject({ state: 'delivered' });
    expect(JSON.stringify(await readStream(db, c1))).not.toContain('rice');
    expect(await op(fans[1]!.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'dm me on insta: @fan1' })).toMatchObject({ state: 'failed', code: 'invalid' });
    await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { holdComments: true } });
    const c2 = newId('comment');
    await op(fans[2]!.sessionToken, 'video.commented', c2, { video: id, words: 'Which region is this from?' });
    const asFan = (await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(fans[3]!.sessionToken) })).json().comments;
    expect(asFan.map((c: any) => c.id)).toEqual([c1]);
    expect((await myVideos(ama.sessionToken))[0]!.commentsWaiting).toBe(1);
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/comments/${c2}`, headers: auth(ama.sessionToken), payload: { action: 'approve' } });
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(fans[3]!.sessionToken) })).json().comments).toHaveLength(2);
    // Comments off, or connected only.
    await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { comments: 'connected' } });
    expect(await op(fans[3]!.sessionToken, 'video.commented', newId('comment'), { video: id, words: 'Lovely' })).toMatchObject({ state: 'failed', code: 'forbidden' });
    // YuhViews (owner, 2026-12-11): different people, each once, the creator's own plays never counted, from 5.
    for (const f of [...fans, fans[0]!]) await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(f.sessionToken) });
    await app.inject({ method: 'POST', url: `/v1/videos/${id}/seen`, headers: auth(ama.sessionToken) });
    expect((await myVideos(ama.sessionToken))[0]!.totals.views).toBe(5);
    // Downloads: available while it may be watched; gone from the app once deleted.
    const avail = () => app.inject({ method: 'POST', url: '/v1/videos/available', headers: auth(fans[3]!.sessionToken), payload: { ids: [id, 'vid_nothing'] } }).then((r) => r.json().available);
    expect(await avail()).toEqual([id]);
    // Deleting takes the video, its comments and reactions with it.
    expect(await op(ama.sessionToken, 'video.deleted', id, {})).toMatchObject({ state: 'delivered' });
    expect((await app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(fans[3]!.sessionToken) })).statusCode).toBe(404);
    expect((await db.query('SELECT 1 FROM video_reactions WHERE video_id = $1', [id])).length).toBe(0);
    expect(await avail()).toEqual([]);
  });

  it('turns a loud video down to -14 LUFS for every player, and keeps music out of Even volume', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const up = (await upload(ama.sessionToken, 'glint-loud.mp4')).json();
    const id = newId('video');
    expect(await op(ama.sessionToken, 'video.submitted', id, { format: 'glints', upload: up.id, visibility: 'only-me', music: true })).toMatchObject({ state: 'delivered' });
    await app.jobs.checkVideoPosts();
    const v = (await myVideos(ama.sessionToken))[0]!;
    expect(v.loudness.integrated).toBeGreaterThan(-10);
    expect(v.loudness.gainDb).toBeCloseTo(-14 - v.loudness.integrated, 1);
    expect(v.loudness.gainDb).toBeLessThan(0);
    expect(v.loudness).toMatchObject({ music: true, shortTerm: null });
  });

  it('keeps captions in two languages with the video, checked like titles, and lets the creator change them', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const captions = { tracks: [{ lang: 'yo', made: 'creator', cues: [{ s: 0, e: 2, t: 'Ẹ káàbọ̀' }] }, { lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Welcome' }] }] };
    const bad = { tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 2, t: 'Call me on +234 803 555 0101' }] }] };
    const up = (await upload(ama.sessionToken, 'glint.mp4')).json();
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: up.id, visibility: 'only-me', captions: bad })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await op(ama.sessionToken, 'video.submitted', newId('video'), { format: 'glints', upload: up.id, visibility: 'only-me', captions: { tracks: [{ lang: 'en', made: 'creator', cues: [{ s: 0, e: 0.2, t: 'Hi' }] }] } })).toMatchObject({ state: 'failed', message: expect.stringMatching(/seconds/) });
    const { id } = await postVideo(ama.sessionToken, { captions });
    await app.jobs.checkVideoPosts();
    expect((await myVideos(ama.sessionToken))[0]!.captions).toEqual(captions);
    const change = (c: unknown) => app.inject({ method: 'POST', url: `/v1/me/videos/${id}/captions`, headers: auth(ama.sessionToken), payload: { captions: c } });
    expect((await change(bad)).statusCode).toBe(422);
    expect((await change({ tracks: [captions.tracks[0]] })).json()).toMatchObject({ ok: true });
    expect((await myVideos(ama.sessionToken))[0]!.captions.tracks).toHaveLength(1);
    // Only the creator changes them.
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/captions`, headers: auth(kofi.sessionToken), payload: { captions: null } })).statusCode).toBe(404);
    expect((await change(null)).json()).toMatchObject({ ok: true, captions: null });
    // Deleting the video takes its captions with it.
    await change(captions);
    await op(ama.sessionToken, 'video.deleted', id, {});
    expect((await db.query<{ captions: unknown }>('SELECT captions FROM video_posts WHERE id = $1', [id]))[0]!.captions).toBeNull();
  });

  it('lets creators save their own videos, and others only when the creator allows it (off by default)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const { id } = await postVideo(ama.sessionToken);
    const save = (token: string) => app.inject({ url: `/v1/videos/${id}/save`, headers: auth(token) });
    // The creator can save while it is still being checked; nobody else can see it yet.
    expect((await save(ama.sessionToken)).statusCode).toBe(200);
    expect((await save(kofi.sessionToken)).statusCode).toBe(404);
    await app.jobs.checkVideoPosts();
    await db.query("UPDATE video_posts SET status = 'posted' WHERE id = $1", [id]);
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ saveable: false });
    // Off by default: a viewer who may watch it still can't save it.
    const refused = await save(kofi.sessionToken);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().message).toMatch(/Download it for later/);
    await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { saveable: true } });
    expect((await save(kofi.sessionToken)).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { saveable: 'yes' } })).statusCode).toBe(422);
    // Blocked people never can.
    await op(ama.sessionToken, 'block.added', newId('block'), { username: 'kofi.boateng' });
    expect((await save(kofi.sessionToken)).statusCode).toBe(404);
    // Chosen at posting.
    const second = await postVideo(ama.sessionToken, { saveable: true });
    expect((await db.query<{ saveable: boolean }>('SELECT saveable FROM video_posts WHERE id = $1', [second.id]))[0]!.saveable).toBe(true);
  });

  it('makes a small still for Data Saver, shown only to people who may watch, and removed with the video', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const { id } = await postVideo(ama.sessionToken);
    const still = (token: string) => app.inject({ url: `/v1/videos/${id}/still`, headers: auth(token) });
    const mine = await still(ama.sessionToken);
    expect(mine.statusCode).toBe(200);
    expect(mine.headers['content-type']).toBe('image/jpeg');
    expect(mine.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect((await myVideos(ama.sessionToken))[0]!.still.bytes).toBe(mine.rawPayload.length);
    // Its own colour goes with it, for cards before the picture loads (HOME).
    expect((await myVideos(ama.sessionToken))[0]!.still.tint).toMatch(/^#[0-9a-f]{6}$/);
    expect((await still(kofi.sessionToken)).statusCode).toBe(404);
    await app.jobs.checkVideoPosts();
    await db.query("UPDATE video_posts SET status = 'posted' WHERE id = $1", [id]);
    expect((await still(kofi.sessionToken)).statusCode).toBe(200);
    await op(ama.sessionToken, 'video.deleted', id, {});
    expect((await still(ama.sessionToken)).statusCode).toBe(404);
    expect(files.keys().some((k) => k.endsWith('.still'))).toBe(false);
  });

  it('records a Share Out of a posted video (the creator\'s own, or one they let people save) with only the platform, shape and parts', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const { id } = await postVideo(ama.sessionToken);
    expect(await op(ama.sessionToken, 'video.shared_out', id, { platform: 'whatsapp-status', parts: 1 })).toMatchObject({ state: 'failed', code: 'forbidden' });
    await app.jobs.checkVideoPosts();
    await db.query("UPDATE video_posts SET status = 'posted' WHERE id = $1", [id]);
    expect(await op(kofi.sessionToken, 'video.shared_out', id, { platform: 'whatsapp-status', parts: 1 })).toMatchObject({ state: 'failed', code: 'forbidden' });
    expect(await op(ama.sessionToken, 'video.shared_out', id, { platform: 'myspace', parts: 1 })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await op(ama.sessionToken, 'video.shared_out', id, { platform: 'whatsapp-status', parts: 1, where: '+234 803 555 0101' })).toMatchObject({ state: 'delivered' });
    // Once Ama lets people save it, Kofi may share it out too (her @username stays under the mark on the phone).
    await app.inject({ method: 'POST', url: `/v1/me/videos/${id}/settings`, headers: auth(ama.sessionToken), payload: { saveable: true } });
    expect(await op(kofi.sessionToken, 'video.shared_out', id, { platform: 'whatsapp-status', parts: 1 })).toMatchObject({ state: 'delivered' });
    const rows = await db.query<{ payload: Record<string, unknown> }>("SELECT payload FROM events WHERE type = 'video.shared_out'");
    expect(rows.map((r) => r.payload)).toEqual([{ platform: 'whatsapp-status', shape: 'tall', parts: 1 }, { platform: 'whatsapp-status', shape: 'tall', parts: 1 }]);
  });

  it('sends a video for a person to look at when it is opened to everyone for the first time', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'connected' });
    await app.jobs.checkVideoPosts();
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ status: 'posted' });
    expect(await op(ama.sessionToken, 'video.visibility_changed', id, { visibility: 'everyone' })).toMatchObject({ state: 'delivered' });
    expect((await myVideos(ama.sessionToken))[0]).toMatchObject({ status: 'submitted', visibility: 'everyone' });
    const ana = await member('ana@example.com', 'ana.souza');
    expect(await op(ana.sessionToken, 'video.visibility_changed', id, { visibility: 'only-me' })).toMatchObject({ state: 'failed', code: 'notFound' });
  });

  it('Keep ups only: people who keep up with each other see it; one-way keep up does not (owner, 2026-12-08)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'connected' });
    await app.jobs.checkVideoPosts();
    const open = () => app.inject({ url: `/v1/videos/${id}/comments`, headers: auth(kofi.sessionToken) });
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, now())', [kofi.userId, ama.userId]);
    expect((await open()).statusCode).toBe(404);
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, now())', [ama.userId, kofi.userId]);
    expect((await open()).statusCode).toBe(200);
  });

  it('YuhBits on longer videos, and a private YuhYarn archive that can be switched off (owner, 2026-12-08)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const { id } = await postVideo(ama.sessionToken, { visibility: 'connected' });
    await app.jobs.checkVideoPosts();
    expect((await myVideos(ama.sessionToken))[0]).toHaveProperty('bits', null);
    await db.query("UPDATE video_posts SET format = 'yarns', seconds = 150, posted_at = $2 WHERE id = $1", [id, new Date(clock.getTime() - 25 * 3_600_000).toISOString()]);
    expect((await myVideos(ama.sessionToken))[0]!.bits.map((b: { end: number }) => b.end)).toEqual([60, 120, 150]);
    const archive = async () => (await app.inject({ url: '/v1/me/yarns/archive', headers: auth(ama.sessionToken) })).json();
    expect((await archive()).items.map((x: { id: string }) => x.id)).toEqual([id]);
    await app.inject({ method: 'PUT', url: '/v1/me/yarns/archive', headers: auth(ama.sessionToken), payload: { on: false } });
    expect((await archive())).toMatchObject({ on: false, items: [] });
    expect(await app.jobs.sweepYarns()).toEqual({ removed: 1 });
  });
});
