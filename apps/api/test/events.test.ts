/** YuhEvents on the server (MVP2, owner 2026-12-16; registers/events.v1.json). */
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
      return new Response('{}', { status: 200 });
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
const later = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const host = (t: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/events', headers: auth(t), payload });
const act = (t: string, id: string, what: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: `/v1/events/${id}/${what}`, headers: auth(t), payload });
const get = (t: string, id: string) => app.inject({ method: 'GET', url: `/v1/events/${id}`, headers: auth(t) });
const list = (t: string, view = 'upcoming', place?: string) => app.inject({ method: 'GET', url: `/v1/events?view=${view}${place ? `&place=${place}` : ''}`, headers: auth(t) }).then((r) => r.json().events);
const night = { title: 'Kente weaving night', about: 'Learn the patterns with us.', topic: 'workshop', place: 'GH', language: 'en', minutes: 60, audience: 'public' };

describe('YuhEvents', () => {
  it('any age-checked adult can host; the event shows in the reader\'s list with no numbers', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const young = await signIn('young@example.com');
    expect((await host(young.sessionToken, { ...night, startsAt: later(60) })).statusCode).toBe(403);
    const r = await host(ama.sessionToken, { ...night, startsAt: later(60) });
    expect(r.statusCode).toBe(200);
    const ev = r.json().event;
    expect(ev).toMatchObject({ title: 'Kente weaving night', youAreHost: true, live: false, counts: { going: 0, attended: 0, capacity: 100 } });
    const seen = await list(kofi.sessionToken);
    expect(seen.map((e: { id: string }) => e.id)).toEqual([ev.id]);
    expect(seen[0].counts).toBeNull();
    expect(seen[0]).not.toHaveProperty('going');
    expect(await list(kofi.sessionToken, 'upcoming', 'BR')).toEqual([]);
  });

  it('public events have a page anyone can read: no counts, never Keep ups only, cancelled answers 410', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const pub = (await host(ama.sessionToken, { ...night, startsAt: later(60) })).json().event;
    const mine = (await host(ama.sessionToken, { ...night, title: 'Only for my Keep ups', audience: 'keep-ups', startsAt: later(90) })).json().event;
    const all = (await app.inject({ method: 'GET', url: '/v1/public/events' })).json().events;
    expect(all.map((e: { id: string }) => e.id)).toEqual([pub.id]);
    expect(all[0]).toMatchObject({ title: 'Kente weaving night', host: { username: 'ama.mensah', country: 'GH' }, live: false });
    expect(all[0]).not.toHaveProperty('counts');
    expect(all[0].host).not.toHaveProperty('userId');
    expect((await app.inject({ method: 'GET', url: '/v1/public/events?topic=music' })).json().events).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/v1/public/events/${mine.id}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/v1/public/events/${pub.id}` })).json().event.id).toBe(pub.id);
    await act(ama.sessionToken, pub.id, 'cancel');
    const gone = await app.inject({ method: 'GET', url: `/v1/public/events/${pub.id}` });
    expect(gone.statusCode).toBe(410);
    expect((await app.inject({ method: 'GET', url: '/v1/public/events' })).json().events).toEqual([]);
  });

  it('checks what the host types: title, kind, time, length and who can see it', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    for (const [bad, field] of [
      [{ title: 'Hi' }, 'title'],
      [{ topic: 'party' }, 'topic'],
      [{ startsAt: later(2) }, 'startsAt'],
      [{ startsAt: later(91 * 1440) }, 'startsAt'],
      [{ minutes: 50 }, 'minutes'],
      [{ audience: 'everyone' }, 'audience'],
      [{ place: 'ZZ' }, 'place'],
    ] as const) {
      const r = await host(ama.sessionToken, { ...night, startsAt: later(60), ...bad });
      expect(r.statusCode, field).toBe(422);
      expect(r.json().field).toBe(field);
    }
  });

  it('Keep ups only events show only to people who keep up with the host both ways, never across a block', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    const id = (await host(ama.sessionToken, { ...night, audience: 'keep-ups', startsAt: later(60) })).json().event.id;
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    expect(await list(kofi.sessionToken)).toHaveLength(1);
    expect(await list(ana.sessionToken)).toHaveLength(0);
    expect((await get(ana.sessionToken, id)).statusCode).toBe(404);
    const pub = (await host(ama.sessionToken, { ...night, startsAt: later(90) })).json().event.id;
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, clock.toISOString()]);
    expect((await get(ana.sessionToken, pub)).statusCode).toBe(404);
  });

  it('is full at 100 for everyone but the host, said in words', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(60) })).json().event.id;
    // 100 people going (members made straight in the database: only the count matters here).
    for (let i = 0; i < 100; i++) await db.query('INSERT INTO users (id, email) VALUES ($1, $2)', [`usr_f${i}`, `f${i}@example.com`]);
    await db.query(`INSERT INTO yuh_event_people (event_id, user_id, going_at) SELECT $1, id, now() FROM users WHERE id LIKE 'usr_f%'`, [id]);
    expect((await get(ama.sessionToken, id)).json().event.counts.going).toBe(100);
    expect((await get(kofi.sessionToken, id)).json().event.full).toBe(true);
    expect((await act(kofi.sessionToken, id, 'going')).statusCode).toBe(409);
  });

  it('a cover from the host, checked and seen by everyone who can see the event; the live picture only while live (owner, 2026-12-19)', async () => {
    const { encodeJpeg } = await import('@yuhshi/scan');
    const pic = async (w: number, h: number) => {
      const data = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) data.set([(i % w) % 255, Math.floor(i / w) % 255, 90, 255], i * 4);
      return Buffer.from(await encodeJpeg({ width: w, height: h, data })).toString('base64');
    };
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(60) })).json().event.id;
    expect((await get(kofi.sessionToken, id)).json().event).toMatchObject({ cover: false, picture: false });
    expect((await act(kofi.sessionToken, id, 'cover', { data: await pic(640, 360) })).statusCode).toBe(403);
    expect((await act(ama.sessionToken, id, 'cover', { data: await pic(640, 360) })).json()).toMatchObject({ ok: true, status: 'shown' });
    expect((await act(ama.sessionToken, id, 'cover', { data: await pic(1280, 720) })).json()).toMatchObject({ ok: true, status: 'shown' });
    expect((await db.query("SELECT id FROM profile_photos WHERE live_id = $1 AND kind = 'event'", [id])).length).toBe(1);
    // Another event of the same host keeps its own cover, and takes nothing from this one.
    const second = (await host(ama.sessionToken, { ...night, startsAt: later(80) })).json().event.id;
    expect((await act(ama.sessionToken, second, 'cover', { data: await pic(640, 360) })).json()).toMatchObject({ ok: true, status: 'shown' });
    expect((await get(kofi.sessionToken, id)).json().event.cover).toBe(true);
    const cover = await app.inject({ method: 'GET', url: `/v1/events/${id}/cover?w=360`, headers: auth(kofi.sessionToken) });
    expect(cover.statusCode).toBe(200);
    expect(cover.headers['content-type']).toBe('image/webp');
    // Not live yet: no live picture taken.
    expect((await act(ama.sessionToken, id, 'picture', { data: await pic(360, 640) })).statusCode).toBe(409);
    clock = new Date(clock.getTime() + 60 * 60_000);
    expect((await act(ama.sessionToken, id, 'start')).statusCode).toBe(200);
    expect((await act(ama.sessionToken, id, 'picture', { data: await pic(360, 640) })).json()).toMatchObject({ ok: true, status: 'shown' });
    expect((await get(kofi.sessionToken, id)).json().event).toMatchObject({ live: true, picture: true });
    expect((await app.inject({ method: 'GET', url: `/v1/events/${id}/picture`, headers: auth(kofi.sessionToken) })).statusCode).toBe(200);
    // Ending clears the live stills; Remove takes the cover away.
    expect((await act(ama.sessionToken, id, 'end')).statusCode).toBe(200);
    expect((await db.query("SELECT id FROM profile_photos WHERE live_id = $1 AND kind = 'live'", [id])).length).toBe(0);
    expect((await app.inject({ method: 'DELETE', url: `/v1/events/${id}/cover`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await get(kofi.sessionToken, id)).json().event.cover).toBe(false);
  });

  it('going, a day and 10 minutes before reminders (each once), opening the room and coming in', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(2 * 1440) })).json().event.id;
    expect((await act(kofi.sessionToken, id, 'going')).json().event.youAreGoing).toBe(true);
    expect((await list(kofi.sessionToken, 'going')).map((e: { id: string }) => e.id)).toEqual([id]);
    expect((await app.jobs.sweepEventReminders()).sent).toBe(0);
    clock = new Date(clock.getTime() + 1440 * 60_000 + 60_000);
    expect((await app.jobs.sweepEventReminders()).sent).toBe(1);
    expect((await app.jobs.sweepEventReminders()).sent).toBe(0);
    clock = new Date(clock.getTime() + (1440 - 10) * 60_000);
    expect((await app.jobs.sweepEventReminders()).sent).toBe(1);
    const kinds = (await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [kofi.userId])).map((r) => r.kind);
    expect(kinds).toEqual(['event-reminder', 'event-reminder']);
    // Kofi can't come in before the host opens the room.
    expect((await act(kofi.sessionToken, id, 'enter')).statusCode).toBe(409);
    const open = await act(ama.sessionToken, id, 'start');
    expect(open.json().room).toMatchObject({ youAreHost: true, youOnStage: true, live: true });
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind = 'event-live'", [kofi.userId]))).toHaveLength(1);
    const k = (await act(kofi.sessionToken, id, 'enter')).json().room;
    expect(k).toMatchObject({ youInRoom: true, youOnStage: false, hands: [], inRoom: null });
    expect(k.stage.map((p: { username: string }) => p.username)).toEqual(['ama.mensah']);
    expect((await get(ama.sessionToken, id)).json().event.counts).toMatchObject({ going: 1, attended: 2 });
  });

  it('the audience only listens; a raised hand, an invitation and a yes put someone on stage with a speaking pass', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(12) })).json().event.id;
    await act(kofi.sessionToken, id, 'going');
    await act(ama.sessionToken, id, 'start');
    await act(kofi.sessionToken, id, 'enter');
    const pass = async (t: string) => JSON.parse(Buffer.from((await app.inject({ method: 'GET', url: `/v1/events/${id}/pass`, headers: auth(t) })).json().token.split('.')[1], 'base64url').toString());
    expect((await pass(kofi.sessionToken)).video).toMatchObject({ room: `event-${id}`, canPublish: false, canSubscribe: true });
    expect((await pass(ama.sessionToken)).video.canPublish).toBe(true);
    await act(kofi.sessionToken, id, 'hand', { up: true });
    const hostView = (await app.inject({ method: 'GET', url: `/v1/events/${id}/room`, headers: auth(ama.sessionToken) })).json().room;
    expect(hostView.hands.map((p: { userId: string }) => p.userId)).toEqual([kofi.userId]);
    expect(hostView.inRoom).toBe(2);
    // Only the host sees hands.
    expect((await app.inject({ method: 'GET', url: `/v1/events/${id}/room`, headers: auth(kofi.sessionToken) })).json().room.hands).toEqual([]);
    expect((await act(kofi.sessionToken, id, 'stage', { userId: ama.userId })).statusCode).toBe(403);
    await act(ama.sessionToken, id, 'stage', { userId: kofi.userId });
    expect((await app.inject({ method: 'GET', url: `/v1/events/${id}/room`, headers: auth(kofi.sessionToken) })).json().room.youInvited).toBe(true);
    const yes = (await act(kofi.sessionToken, id, 'stage/answer', { yes: true })).json().room;
    expect(yes).toMatchObject({ youOnStage: true, youInvited: false });
    expect(told.find((t) => t.url.endsWith('/UpdateParticipant'))?.body).toMatchObject({ room: `event-${id}`, identity: kofi.userId, permission: { canPublish: true } });
    expect((await pass(kofi.sessionToken)).video.canPublish).toBe(true);
    await act(ama.sessionToken, id, 'stage', { userId: kofi.userId, action: 'remove' });
    expect((await pass(kofi.sessionToken)).video.canPublish).toBe(false);
  });

  it('the host can take someone out; Report and Block take you out of the room at once', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(12) })).json().event.id;
    await act(kofi.sessionToken, id, 'going');
    await act(ana.sessionToken, id, 'going');
    await act(ama.sessionToken, id, 'start');
    await act(kofi.sessionToken, id, 'enter');
    await act(ana.sessionToken, id, 'enter');
    await act(ama.sessionToken, id, 'remove', { userId: kofi.userId });
    expect(told.find((t) => t.url.endsWith('/RemoveParticipant'))?.body).toEqual({ room: `event-${id}`, identity: kofi.userId });
    expect((await act(kofi.sessionToken, id, 'enter')).statusCode).toBe(403);
    expect((await act(kofi.sessionToken, id, 'going')).statusCode).toBe(403);
    const r = await act(ana.sessionToken, id, 'report', { reason: 'harassment', alsoBlock: true });
    expect(r.statusCode).toBe(200);
    expect((await db.query<{ subject_kind: string; target_id: string }>('SELECT subject_kind, target_id FROM reports WHERE subject_id = $1', [id]))[0]).toEqual({ subject_kind: 'event', target_id: ama.userId });
    expect((await app.inject({ method: 'GET', url: `/v1/events/${id}/room`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
  });

  it('a new time tells everyone going; cancelling does too; the host ends it for all', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(120) })).json().event.id;
    await act(kofi.sessionToken, id, 'going');
    expect((await app.inject({ method: 'PUT', url: `/v1/events/${id}`, headers: auth(kofi.sessionToken), payload: { startsAt: later(180) } })).statusCode).toBe(403);
    const moved = await app.inject({ method: 'PUT', url: `/v1/events/${id}`, headers: auth(ama.sessionToken), payload: { startsAt: later(180) } });
    expect(moved.json().event.startsAt).toBe(later(180));
    expect((await db.query("SELECT 1 FROM notifications WHERE user_id = $1 AND kind = 'event-changed'", [kofi.userId]))).toHaveLength(1);
    await act(ama.sessionToken, id, 'cancel');
    expect((await get(kofi.sessionToken, id)).json().event.cancelled).toBe(true);
    expect(await list(kofi.sessionToken)).toEqual([]);
    const other = (await host(ama.sessionToken, { ...night, startsAt: later(12) })).json().event.id;
    await act(ama.sessionToken, other, 'start');
    await act(ama.sessionToken, other, 'end');
    expect((await get(ama.sessionToken, other)).json().event).toMatchObject({ live: false, ended: true });
    expect(told.some((t) => t.url.endsWith('/DeleteRoom') && (t.body as { room: string }).room === `event-${other}`)).toBe(true);
  });

  it('a report with the last seconds of the picture reaches the safety team (it once failed and was lost)', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const id = (await host(ama.sessionToken, { ...night, startsAt: later(20) })).json().event.id;
    const frame = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`;
    expect((await act(kofi.sessionToken, id, 'report', { reason: 'harassment', frames: [frame] })).json()).toMatchObject({ ok: true, evidence: 1 });
    expect(await db.query("SELECT target_id FROM reports WHERE subject_kind = 'event'")).toEqual([{ target_id: ama.userId }]);
    expect(await db.query('SELECT call_id FROM now_evidence')).toEqual([{ call_id: id }]);
  });
});
