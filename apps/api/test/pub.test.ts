/** YuhPub, Public Live (registers/pub.v1.json): plans, audiences, minutes, guests, chat and safety. */
import { createHash, createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
let told: { url: string; body: unknown; auth: string }[];

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  told = [];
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
    // The group server's admin calls are recorded, never sent.
    httpFetch: async (url, init) => {
      told.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')), auth: String((init?.headers as Record<string, string>)?.authorization ?? '') });
      return new Response(String(url).endsWith('/StartRoomCompositeEgress') ? JSON.stringify({ egress_id: 'EG_1' }) : '{}', { status: 200 });
    },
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
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });
const later = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const tick = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

describe('YuhPub (registers/pub.v1.json)', () => {
  it('only a Public YuhPub has an address; its page says who is live, then that it is over, then nothing', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const open = (code: string) => app.inject({ method: 'GET', url: `/v1/public/items/live/${code}` });
    const hidden = (await post(ama.sessionToken, '/v1/pub', { audience: 'keepups' })).json().pub;
    expect(hidden.link).toBeNull();
    await post(ama.sessionToken, `/v1/pub/${hidden.id}/leave`, {});
    const live = (await post(ama.sessionToken, '/v1/pub', { title: 'Kente weaving live', audience: 'public' })).json().pub;
    const code = /^https:\/\/yuhshi\.com\/live\/([a-z0-9]{8})$/.exec(live.link)![1]!;
    const page = (await open(code.toUpperCase())).json();
    expect(page).toEqual({ ok: true, kind: 'live', code, private: false, title: 'Kente weaving live', creator: { displayName: 'ama.mensah', username: 'ama.mensah' }, ended: false, index: false, canonical: `/live/${code}` });
    expect((await get(kofi.sessionToken, `/v1/shared/live/${code}`)).json().id).toBe(live.id);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect((await get(kofi.sessionToken, `/v1/shared/live/${code}`)).statusCode).toBe(404);
    await post(ama.sessionToken, `/v1/pub/${live.id}/leave`, {});
    expect((await open(code)).json().ended).toBe(true);
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect((await open(code)).statusCode).toBe(410);
    expect((await open('zzzz2222')).statusCode).toBe(404);
  });

  it('only Plus and above go live; Keep ups only reaches people who keep up both ways; Except and blocks hold; nobody but the host sees numbers', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    const yaw = await person('yaw@example.com', 'yaw.d', 'GH');
    expect((await post(ama.sessionToken, '/v1/pub', {})).json().message).toMatch(/YuhPass Plus/);
    // With YuhShi's room server not set up, nobody is told and nothing starts.
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [ama.userId]);
    const vaulted = await app.inject({ method: 'GET', url: '/v1/pub/me', headers: auth(ama.sessionToken) });
    expect(vaulted.json().roomsOpen).toBe(true);
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [ama.userId]);
    const me = (await get(ama.sessionToken, '/v1/pub/me')).json();
    // Ghana is price band C: 30% of Plus's 10 hours.
    expect(me).toMatchObject({ plan: 'ok', minutesLeft: 180, live: null });
    for (const [a, b] of [[kofi, ama], [ama, kofi], [efua, ama], [ama, efua], [yaw, ama]] as const) await keepUp(a.userId, b.userId);
    const live = await post(ama.sessionToken, '/v1/pub', { title: 'Kente weaving live', audience: 'keepups', except: [efua.userId], important: true, place: 'CM' });
    // One important Live a week is noted with it; how many it reaches is never said.
    expect((await db.query<{ important: boolean }>('SELECT important FROM pub_streams'))[0]!.important).toBe(true);
    expect(live.body).not.toMatch(/important/);
    // The place the host chose is in the notice; nothing else about where anyone is.
    expect((await db.query<{ link: object }>("SELECT link FROM notifications WHERE kind = 'pub-live' LIMIT 1"))[0]!.link).toMatchObject({ country: 'CM' });
    expect(live.statusCode).toBe(200);
    const id = live.json().pub.id as string;
    expect(live.json().pub.counts).toMatchObject({ watching: 0, minutesLeft: 180 });
    // Kofi keeps up both ways: he may watch and was told; Efua is left out; Yaw keeps up one way only.
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).json().pub).toMatchObject({ title: 'Kente weaving live', counts: null, youAreHost: false });
    expect((await get(efua.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    expect((await get(yaw.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    expect((await db.query<{ user_id: string }>("SELECT user_id FROM notifications WHERE kind = 'pub-live'")).map((r) => r.user_id)).toEqual([kofi.userId]);
    expect((await get(kofi.sessionToken, '/v1/pub/live')).json().live.map((l: { id: string }) => l.id)).toEqual([id]);
    // The pass lets Kofi watch only; Ama sends.
    const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(claims((await get(kofi.sessionToken, `/v1/pub/${id}/pass`)).json().token).video).toMatchObject({ room: `pub-${id}`, canPublish: false, canSubscribe: true, canPublishData: false });
    expect(claims((await get(ama.sessionToken, `/v1/pub/${id}/pass`)).json().token).video).toMatchObject({ canPublish: true, canPublishData: true });
    // Already live: one at a time.
    expect((await post(ama.sessionToken, '/v1/pub', {})).statusCode).toBe(409);
    // A block either way ends watching.
    await post(kofi.sessionToken, `/v1/pub/${id}/block`, {});
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
  });

  it('shows a few of the newest reactions with who sent them, until the host turns them off or the live ends', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'CM');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'public' })).json().pub.id as string;
    for (const x of [kofi, efua]) await get(x.sessionToken, `/v1/pub/${id}`);
    const seen = async (t: string) => (await get(t, `/v1/pub/${id}/chat`)).json().reactions as Array<{ userId: string; id: string; country: string }>;
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'heart' })).statusCode).toBe(422);
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'wave' })).statusCode).toBe(200);
    await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'idea' });
    expect(await seen(ama.sessionToken)).toMatchObject([{ userId: kofi.userId, id: 'wave', country: 'CM' }]);
    // Your own is on your own screen already.
    expect(await seen(kofi.sessionToken)).toEqual([]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [efua.userId, kofi.userId, clock.toISOString()]);
    expect(await seen(efua.sessionToken)).toEqual([]);
    clock = new Date(clock.getTime() + 7000);
    expect(await seen(ama.sessionToken)).toEqual([]);
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/reactions`, { on: false })).statusCode).toBe(404);
    await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'hand' });
    expect((await post(ama.sessionToken, `/v1/pub/${id}/reactions`, { on: false })).json().pub.reactions).toBe(false);
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'wave' })).statusCode).toBe(409);
    await post(ama.sessionToken, `/v1/pub/${id}/reactions`, { on: true });
    clock = new Date(clock.getTime() + 1000);
    await post(kofi.sessionToken, `/v1/pub/${id}/react`, { react: 'wave' });
    await post(ama.sessionToken, `/v1/pub/${id}/leave`, {});
    expect((await db.query('SELECT 1 FROM pub_people WHERE reaction IS NOT NULL')).length).toBe(0);
  });

  it('counts minutes by people watching and ends when they run out; a private YuhPub reaches only the invited', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    expect((await get(ama.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(180);
    expect((await post(ama.sessionToken, '/v1/pub', { audience: 'private' })).json().message).toMatch(/Choose who you are inviting/);
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'private', invited: [kofi.userId] })).json().pub.id as string;
    expect((await get(efua.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    tick(30);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    const v = (await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub;
    expect(v.counts.minutesLeft).toBe(150);
    // Out of minutes: the YuhPub ends by itself.
    await db.query('UPDATE pub_streams SET used_minutes = 1000 WHERE id = $1', [id]);
    tick(1);
    const ended = (await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub;
    expect(ended).toMatchObject({ live: false, ended: { reason: 'out-of-minutes' } });
    expect((await post(ama.sessionToken, '/v1/pub', {})).json().message).toMatch(/minutes for this month are used/);
  });

  it('brings a guest on screen only once they say yes; chat, removing a line, Report and the host taking someone out', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'pro' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'public', title: 'Market day' })).json().pub.id as string;
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    expect((await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub.watchers).toMatchObject([{ userId: kofi.userId, username: 'kofi.boateng', invited: false }]);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/invite`, { userId: kofi.userId })).statusCode).toBe(200);
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).json().pub.youInvited).toBe(true);
    const yes = (await post(kofi.sessionToken, `/v1/pub/${id}/invite/answer`, { yes: true })).json().pub;
    expect(yes.youOnScreen).toBe(true);
    expect(yes.onScreen.map((p: { userId: string }) => p.userId)).toContain(kofi.userId);
    expect(told.some((t) => t.url.endsWith('/UpdateParticipant') && (t.body as { identity: string }).identity === kofi.userId)).toBe(true);
    // Chat: one line every few seconds; the host can take a line away.
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/chat`, { words: 'Akwaaba from Kumasi!' })).statusCode).toBe(200);
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/chat`, { words: 'Again' })).statusCode).toBe(409);
    const lines = (await get(ama.sessionToken, `/v1/pub/${id}/chat`)).json().lines;
    expect(lines).toMatchObject([{ words: 'Akwaaba from Kumasi!', isHost: false }]);
    expect((await app.inject({ method: 'DELETE', url: `/v1/pub/${id}/chat/${lines[0].id}`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await get(ama.sessionToken, `/v1/pub/${id}/chat`)).json().lines).toEqual([]);
    // Report the host; then the host takes Kofi out for good.
    const rep = await post(kofi.sessionToken, `/v1/pub/${id}/report`, { reason: 'spam' });
    expect(rep.statusCode).toBe(200);
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM reports'))[0]!.subject_kind).toBe('pub');
    await post(ama.sessionToken, `/v1/pub/${id}/remove`, { userId: kofi.userId });
    expect((await get(kofi.sessionToken, `/v1/pub/${id}`)).statusCode).toBe(404);
    // The host ends it.
    await post(ama.sessionToken, `/v1/pub/${id}/leave`);
    expect((await get(ama.sessionToken, `/v1/pub/${id}`)).json().pub.live).toBe(false);
    expect(told.some((t) => t.url.endsWith('/DeleteRoom'))).toBe(true);
  });
});

/** A short MP4 for the replay checks (FFmpeg makes it, as in the rights test). */
function sampleMp4(): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'pub-replay-'));
  try {
    execFileSync(process.env.YUHSHI_FFMPEG ?? 'ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x336699:s=720x1280:r=15:d=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', '-y', join(dir, 'out.mp4')]);
    return new Uint8Array(readFileSync(join(dir, 'out.mp4')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** A room server notice, signed the way LiveKit signs its webhooks. */
function notice(body: unknown, secret = 'test-rooms-secret', key = 'test-rooms-key') {
  const raw = JSON.stringify(body);
  const b = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(clock.getTime() / 1000);
  const head = b({ alg: 'HS256', typ: 'JWT' });
  const claims = b({ iss: key, nbf: now - 10, exp: now + 300, sha256: createHash('sha256').update(raw).digest('base64') });
  const sig = createHmac('sha256', secret).update(`${head}.${claims}`).digest('base64url');
  return { raw, authorization: `Bearer ${head}.${claims}.${sig}` };
}

describe('the live picture (owner, 2026-12-19: YuhHome filled like the agreed design)', () => {
  const still = async (w = 360, h = 640) => {
    const { encodeJpeg } = await import('@yuhshi/scan');
    const data = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) data.set([(i % w) % 255, Math.floor(i / w) % 255, 120, 255], i * 4);
    return Buffer.from(await encodeJpeg({ width: w, height: h, data })).toString('base64');
  };
  it('takes stills only from the host while live, shows the newest checked one to people who may watch, and clears them at the end', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const efua = await person('efua@example.com', 'efua.a', 'GH');
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [ama.userId]);
    for (const [a, b] of [[kofi, ama], [ama, kofi]] as const) await keepUp(a.userId, b.userId);
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'keepups' })).json().pub.id as string;
    expect((await get(kofi.sessionToken, '/v1/pub/live')).json().live[0]).toMatchObject({ id, picture: false });
    expect((await get(kofi.sessionToken, `/v1/pub/${id}/picture`)).statusCode).toBe(404);
    // Only the host sends one.
    expect((await post(kofi.sessionToken, `/v1/pub/${id}/picture`, { data: await still() })).statusCode).toBe(404);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/picture`, { data: await still() })).json()).toMatchObject({ ok: true, status: 'shown' });
    tick(0.5);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/picture`, { data: await still(640, 360) })).json()).toMatchObject({ ok: true, status: 'shown' });
    // Only the newest is kept.
    expect((await db.query("SELECT id FROM profile_photos WHERE live_id = $1 AND kind = 'live'", [id])).length).toBe(1);
    expect((await get(kofi.sessionToken, '/v1/pub/live')).json().live[0]).toMatchObject({ picture: true });
    const pic = await get(kofi.sessionToken, `/v1/pub/${id}/picture?w=360`);
    expect(pic.statusCode).toBe(200);
    expect(pic.headers['content-type']).toBe('image/webp');
    // Someone who may not watch never gets it.
    expect((await get(efua.sessionToken, `/v1/pub/${id}/picture`)).statusCode).toBe(404);
    // A still that fails the scan is never shown.
    images.set(['contact-details']);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/picture`, { data: await still() })).json()).toMatchObject({ status: 'refused' });
    expect((await get(kofi.sessionToken, `/v1/pub/${id}/picture`)).statusCode).toBe(200);
    // Ending takes every still away.
    expect((await post(ama.sessionToken, `/v1/pub/${id}/leave`)).statusCode).toBe(200);
    expect((await db.query("SELECT id FROM profile_photos WHERE live_id = $1", [id])).length).toBe(0);
    expect((await post(ama.sessionToken, `/v1/pub/${id}/picture`, { data: await still() })).statusCode).toBe(409);
  });
});

describe('YuhPub replays (registers/pub.v1.json replay)', () => {
  it('records when the host joins, stops at the end, takes only signed notices, checks the file and keeps it 30 days for the host', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'public', title: 'Market day', keepReplay: true })).json().pub.id as string;
    await get(ama.sessionToken, `/v1/pub/${id}/pass`);
    const start = told.find((t) => t.url.endsWith('/twirp/livekit.Egress/StartRoomCompositeEgress'))!;
    expect(start.body).toMatchObject({ room_name: `pub-${id}`, layout: 'speaker', file_outputs: [{ file_type: 'MP4', filepath: `pub-replays/raw/${id}.mp4` }] });
    // Only once, however often the host's pass is renewed.
    await get(ama.sessionToken, `/v1/pub/${id}/pass`);
    expect(told.filter((t) => t.url.endsWith('/StartRoomCompositeEgress'))).toHaveLength(1);
    await post(ama.sessionToken, `/v1/pub/${id}/leave`);
    expect(told.find((t) => t.url.endsWith('/twirp/livekit.Egress/StopEgress'))!.body).toEqual({ egress_id: 'EG_1' });
    expect((await get(ama.sessionToken, '/v1/pub/replays')).json().replays).toMatchObject([{ id, status: 'recording' }]);

    const ended = { event: 'egress_ended', egressInfo: { egressId: 'EG_1', roomName: `pub-${id}`, status: 'EGRESS_COMPLETE', fileResults: [{ filename: `pub-replays/raw/${id}.mp4` }] } };
    // Unsigned, wrongly signed or changed notices are refused.
    const bad = notice(ended, 'not-the-secret');
    expect((await app.inject({ method: 'POST', url: '/internal/v1/rooms/notices', headers: { authorization: bad.authorization, 'content-type': 'application/webhook+json' }, payload: bad.raw })).statusCode).toBe(403);
    const good = notice(ended);
    expect((await app.inject({ method: 'POST', url: '/internal/v1/rooms/notices', headers: { authorization: good.authorization, 'content-type': 'application/webhook+json' }, payload: good.raw.replace('EGRESS_COMPLETE', 'EGRESS_FAILED') })).statusCode).toBe(403);
    await files.put(`pub-replays/raw/${id}.mp4`, sampleMp4(), 'video/mp4');
    expect((await app.inject({ method: 'POST', url: '/internal/v1/rooms/notices', headers: { authorization: good.authorization, 'content-type': 'application/webhook+json' }, payload: good.raw })).statusCode).toBe(200);
    expect((await get(ama.sessionToken, '/v1/pub/replays')).json().replays[0].status).toBe('checking');

    expect(await app.jobs.checkPubReplays()).toMatchObject({ checked: 1 });
    const ready = (await get(ama.sessionToken, '/v1/pub/replays')).json().replays[0];
    expect(ready).toMatchObject({ id, status: 'ready', sound: [] });
    expect(ready.seconds).toBeGreaterThanOrEqual(5);
    expect(new Date(ready.until).getTime() - clock.getTime()).toBe(30 * 86_400_000);
    // The raw recording is gone; only the cleaned copy is kept, and only the host can play it.
    expect(await files.has(`pub-replays/raw/${id}.mp4`)).toBe(false);
    expect((await get(ama.sessionToken, `/v1/pub/replays/${id}/file`)).statusCode).toBe(200);
    expect((await get(kofi.sessionToken, `/v1/pub/replays/${id}/file`)).statusCode).toBe(404);
    expect((await get(kofi.sessionToken, '/v1/pub/replays')).json().replays).toEqual([]);

    // Kept: no end date. Not kept: gone after 30 days.
    await post(ama.sessionToken, `/v1/pub/replays/${id}/keep`);
    expect((await get(ama.sessionToken, '/v1/pub/replays')).json().replays[0].until).toBeNull();
    await app.inject({ method: 'DELETE', url: `/v1/pub/replays/${id}`, headers: auth(ama.sessionToken) });
    expect((await get(ama.sessionToken, '/v1/pub/replays')).json().replays).toEqual([]);
    expect(await files.has(`pub-replays/${ama.userId}/${id}.mp4`)).toBe(false);
  });

  it('says plainly when the recording never started, and deletes ready replays after 30 days', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const id = (await post(ama.sessionToken, '/v1/pub', { audience: 'public', keepReplay: true })).json().pub.id as string;
    await post(ama.sessionToken, `/v1/pub/${id}/leave`);
    expect((await get(ama.sessionToken, '/v1/pub/replays')).json().replays).toMatchObject([{ id, status: 'failed' }]);
    // A ready replay past its 30 days is deleted with its file.
    const id2 = (await post(ama.sessionToken, '/v1/pub', { audience: 'public', keepReplay: true })).json().pub.id as string;
    await files.put(`pub-replays/${ama.userId}/${id2}.mp4`, new Uint8Array([1]), 'video/mp4');
    await db.query("UPDATE pub_streams SET ended_at = $2, replay_status = 'ready', replay_key = $3, replay_until = $4 WHERE id = $1", [id2, clock.toISOString(), `pub-replays/${ama.userId}/${id2}.mp4`, later(-1)]);
    expect(await app.jobs.checkPubReplays()).toMatchObject({ expired: 1 });
    expect(await files.has(`pub-replays/${ama.userId}/${id2}.mp4`)).toBe(false);
  });
});

describe('YuhPub hours in YuhPass Fam, and bought hours that carry on (M2)', () => {
  it('pools the family on the owner\'s plan, spends bought minutes only past the included ones, and carries them into the next month', async () => {
    clock = new Date('2026-12-05T10:00:00.000Z');
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'fam' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH', { plan: 'fam' });
    const efua = await person('efua@example.com', 'efua.a', 'GH', { plan: 'fam' });
    const yaw = await person('yaw@example.com', 'yaw.d', 'GH', { plan: 'plus' });
    for (const m of [kofi, efua]) await db.query("INSERT INTO pay_family (owner_id, member_id, state, at) VALUES ($1, $2, 'in', $3)", [ama.userId, m.userId, clock.toISOString()]);
    // Ghana is price band C: 30% of Fam's 40 hours is 12 hours, one pool for all three.
    for (const m of [ama, kofi, efua]) expect((await get(m.sessionToken, '/v1/pub/me')).json()).toMatchObject({ minutesLeft: 720, shared: true });
    expect((await get(yaw.sessionToken, '/v1/pub/me')).json()).toMatchObject({ minutesLeft: 180, shared: false });
    // Kofi used 600 minutes this month: 120 left for the whole family. Efua buys 10 hours.
    await db.query("INSERT INTO pub_streams (id, host_id, audience, country, keep_replay, started_at, ended_at, counted_at, used_minutes) VALUES ('pub_old', $1, 'public', 'GH', false, $2, $2, $2, 600)", [kofi.userId, clock.toISOString()]);
    expect((await get(efua.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(120);
    await db.query("INSERT INTO pub_hour_credits (id, user_id, minutes, source, at) VALUES ('ord_h1', $1, 600, 'addon', $2)", [efua.userId, clock.toISOString()]);
    expect((await get(ama.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(720);
    // Kofi goes live for 200 minutes: 120 included, then 80 of the bought ones.
    const id = (await post(kofi.sessionToken, '/v1/pub', { audience: 'public' })).json().pub.id as string;
    tick(200);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    expect((await get(ama.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(520);
    await post(kofi.sessionToken, `/v1/pub/${id}/end`, {});
    // A new month: the included 720 are back, and the 520 bought minutes carry on.
    clock = new Date('2027-01-02T10:00:00.000Z');
    expect((await get(efua.sessionToken, '/v1/pub/me')).json().minutesLeft).toBe(1240);
    // Leaving the family takes what is left of your own bought minutes with you: the family used 80 of Efua's.
    await db.query('DELETE FROM pay_family WHERE member_id = $1', [efua.userId]);
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [efua.userId]);
    expect((await get(ama.sessionToken, '/v1/pub/me')).json()).toMatchObject({ minutesLeft: 720, shared: true });
    expect((await get(efua.sessionToken, '/v1/pub/me')).json()).toMatchObject({ minutesLeft: 180 + 520, shared: false });
  });
});

describe('YuhPub hours of a team (M5)', () => {
  it('are one pool of ten hours for each paid seat, counted for the team also when its host has left, and bought hours stay their buyer’s', async () => {
    clock = new Date('2026-12-05T10:00:00.000Z');
    const at = clock.toISOString();
    const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'team' });
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH', { plan: 'team' });
    const efua = await person('efua@example.com', 'efua.a', 'GH', { plan: 'team' });
    await db.query("INSERT INTO orgs (id, name, kind, country, owner_id, created_at) VALUES ('org1', 'Adom Foods', 'company', 'GH', $1, $2)", [ama.userId, at]);
    for (const m of [ama, kofi, efua]) await db.query("INSERT INTO org_people (org_id, user_id, role, state, at) VALUES ('org1', $1, $2, 'in', $3)", [m.userId, m === ama ? 'owner' : 'member', at]);
    await db.query(`INSERT INTO pay_orders (id, user_id, kind, item_id, title, amount_minor, currency, status, environment, client_key, created_at) VALUES ('ord_t', $1, 'org', 'org1|team|monthly', 'YuhOrg Team', 7500, 'USD', 'paid', 'test', 'k', $2)`, [ama.userId, at]);
    await db.query("INSERT INTO org_plans (org_id, tier, period, seats, seat_minor, started_at, ends_at, order_id) VALUES ('org1', 'team', 'monthly', 3, 2500, $1, '2027-03-01', 'ord_t')", [at]);
    const me = async (m: { sessionToken: string }) => (await get(m.sessionToken, '/v1/pub/me')).json();
    for (const m of [ama, kofi, efua]) expect(await me(m)).toMatchObject({ minutesLeft: 1800, shared: true, team: true });
    // What Kofi used before he had a seat isn't the team's.
    await db.query("INSERT INTO pub_streams (id, host_id, audience, country, keep_replay, started_at, ended_at, counted_at, used_minutes) VALUES ('pub_own', $1, 'public', 'GH', false, $2, $2, $2, 300)", [kofi.userId, at]);
    expect((await me(kofi)).minutesLeft).toBe(1800);
    // Efua buys ten hours for herself: only she has them.
    await db.query("INSERT INTO pub_hour_credits (id, user_id, minutes, source, at) VALUES ('ord_h1', $1, 600, 'addon', $2)", [efua.userId, at]);
    expect([(await me(ama)).minutesLeft, (await me(efua)).minutesLeft]).toEqual([1800, 2400]);
    const id = (await post(kofi.sessionToken, '/v1/pub', { audience: 'public' })).json().pub.id as string;
    tick(200);
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    await post(kofi.sessionToken, `/v1/pub/${id}/end`, {});
    expect([(await me(ama)).minutesLeft, (await me(efua)).minutesLeft]).toEqual([1600, 2200]);
    // Kofi leaves: his 200 minutes stay counted for the team, and his next plan starts without them.
    await db.query('DELETE FROM org_people WHERE user_id = $1', [kofi.userId]);
    await db.query("UPDATE users SET pass_plan = 'plus' WHERE id = $1", [kofi.userId]);
    expect((await me(ama)).minutesLeft).toBe(1600);
    expect(await me(kofi)).toMatchObject({ shared: false, team: false });
    clock = new Date('2027-01-02T10:00:00.000Z');
    expect((await me(ama)).minutesLeft).toBe(1800);
  });
});
