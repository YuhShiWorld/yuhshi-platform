/** YuhMeet and YuhSpotlight (MVP2, owner 2026-12-16; registers/meet.v1.json). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { encodeJpeg } from '@yuhshi/scan';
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
async function editor(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [first.userId]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
async function shown(email: string, username: string, country: string, over: { interests?: string[]; languages?: string[] } = {}) {
  const who = await member(email, username);
  await db.query('UPDATE users SET signup_completed_at = $2, country = $3, languages = $4 WHERE id = $1', [who.userId, clock.toISOString(), country, over.languages ?? ['en']]);
  const r = await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(who.sessionToken), payload: { visible: true, interests: over.interests ?? [] } });
  expect(r.statusCode).toBe(200);
  return who;
}
const meetList = async (t: string, q = '') => (await app.inject({ url: `/v1/meet${q}`, headers: auth(t) })).json() as { people: Array<{ userId: string; username: string; country: string; interests: string[]; intro: string | null } & Record<string, unknown>> };

describe('YuhMeet', () => {
  it('shows nobody until they choose to be shown, and never the viewer', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await db.query('UPDATE users SET signup_completed_at = $2 WHERE id = $1', [kofi.userId, clock.toISOString()]);
    expect((await meetList(ama.sessionToken)).people).toEqual([]);
    expect((await app.inject({ url: '/v1/me/meet', headers: auth(kofi.sessionToken) })).json()).toMatchObject({ visible: false, interests: [], intro: '' });
    await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(kofi.sessionToken), payload: { visible: true } });
    await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(ama.sessionToken), payload: { visible: true } });
    const list = (await meetList(ama.sessionToken)).people;
    expect(list.map((p) => p.username)).toEqual(['kofi.b']);
    // Never the real name.
    expect(JSON.stringify(list)).not.toContain('Real');
  });

  it('needs an age check before showing someone', async () => {
    const who = await signIn('young@example.com');
    const r = await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(who.sessionToken), payload: { visible: true } });
    expect(r.statusCode).toBe(403);
    expect(r.json().code).toBe('ageCheckNeeded');
  });

  it('filters by country, language and interest, shared interests first, never anyone blocked either way', async () => {
    const ama = await shown('ama@example.com', 'ama.mensah', 'GH', { interests: ['food', 'music'] });
    await shown('kofi@example.com', 'kofi.b', 'NG', { interests: ['music'], languages: ['en', 'yo'] });
    const bea = await shown('bea@example.com', 'bea.s', 'BR', { interests: ['food', 'music'], languages: ['pt'] });
    const dan = await shown('dan@example.com', 'dan.o', 'NG', { interests: [] });
    expect((await meetList(ama.sessionToken)).people[0]!.username).toBe('bea.s');
    expect((await meetList(ama.sessionToken, '?country=NG')).people.map((p) => p.username).sort()).toEqual(['dan.o', 'kofi.b']);
    expect((await meetList(ama.sessionToken, '?language=yo')).people.map((p) => p.username)).toEqual(['kofi.b']);
    expect((await meetList(ama.sessionToken, '?interest=food')).people.map((p) => p.username)).toEqual(['bea.s']);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [dan.userId, ama.userId, clock.toISOString()]);
    expect((await meetList(ama.sessionToken)).people.map((p) => p.username)).not.toContain('dan.o');
    expect((await meetList(bea.sessionToken)).people.map((p) => p.username)).toContain('dan.o');
    expect((await app.inject({ url: '/v1/meet?interest=nonsense', headers: auth(ama.sessionToken) })).statusCode).toBe(422);
  });

  it('keeps only known interests and an intro without contact details', async () => {
    const ama = await shown('ama@example.com', 'ama.mensah', 'GH');
    await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(ama.sessionToken), payload: { interests: ['food', 'nonsense', 'food'], intro: 'I cook jollof on Sundays.' } });
    expect((await app.inject({ url: '/v1/me/meet', headers: auth(ama.sessionToken) })).json()).toMatchObject({ interests: ['food'], intro: 'I cook jollof on Sundays.' });
    const bad = await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(ama.sessionToken), payload: { intro: 'Call me on +233 24 123 4567' } });
    expect(bad.statusCode).toBe(422);
  });
});

async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(token), payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] } });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}

describe('asking someone from YuhMeet', () => {
  it('asks only someone who chose to be shown, in another country, never across a block; they may say yes or pass', async () => {
    const ama = await shown('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await shown('kofi@example.com', 'kofi.b', 'NG');
    const kwame = await shown('kwame@example.com', 'kwame.a', 'GH');
    const hidden = await member('hid@example.com', 'hid.den');
    await db.query("UPDATE users SET country = 'BR' WHERE id = $1", [hidden.userId]);
    const ask = (to: string) => op(ama.sessionToken, 'exchange.requested', newId('exchange'), { matching: 'yuhmeet', to, length: 'mini' });
    expect(await ask(kofi.userId)).toMatchObject({ state: 'delivered' });
    const theirs = (await app.inject({ url: '/v1/exchanges', headers: auth(kofi.sessionToken) })).json().exchanges;
    expect(theirs[0]).toMatchObject({ status: 'asked', role: 'invited' });
    expect((await ask(hidden.userId)).state).not.toBe('delivered');
    expect((await ask(kwame.userId)).message).toMatch(/different country/);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect((await ask(kofi.userId)).state).not.toBe('delivered');
  });
});

describe('reporting from YuhMeet', () => {
  it('reports someone shown there, and only while they are shown', async () => {
    const ama = await shown('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await shown('kofi@example.com', 'kofi.b', 'NG');
    const report = () => op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'kofi.b', reason: 'harassment', from: { kind: 'meet', id: kofi.userId } });
    expect((await report()).state).toBe('delivered');
    await app.inject({ method: 'PUT', url: '/v1/me/meet', headers: auth(kofi.sessionToken), payload: { visible: false } });
    expect((await report()).state).not.toBe('delivered');
  });
});

describe('YuhSpotlight', () => {
  it('shows a chosen video only after its creator says yes, until they take it out', async () => {
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ama = await member('ama@example.com', 'ama.mensah');
    const vid = newId('video');
    await db.query(
      `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, topic)
       VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3, 'What we eat')`,
      [vid, kofi.userId, clock.toISOString()],
    );
    const staff = await editor('staff@example.com');
    const chose = await app.inject({ method: 'POST', url: '/internal/v1/spotlight', headers: auth(staff.sessionToken), payload: { videoId: vid, reason: 'A warm family meal, clearly explained' } });
    expect(chose.statusCode).toBe(200);
    const listed = (await app.inject({ url: '/internal/v1/spotlight', headers: auth(staff.sessionToken) })).json();
    expect(listed.items[0]).toMatchObject({ videoId: vid, reason: 'A warm family meal, clearly explained', creator: 'kofi.b', state: 'asked' });
    // Members can't see the private side at all.
    expect((await app.inject({ url: '/internal/v1/spotlight', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    const available = async () => (await app.inject({ url: '/v1/spotlight', headers: auth(ama.sessionToken) })).json().available;
    expect(await available()).toBe(false);
    const notes = await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [kofi.userId]);
    expect(notes.map((n) => n.kind)).toContain('spotlight');
    // Someone else can't answer for the creator.
    expect((await app.inject({ method: 'POST', url: `/v1/videos/${vid}/spotlight`, headers: auth(ama.sessionToken), payload: { answer: 'yes' } })).statusCode).toBe(404);
    await app.inject({ method: 'POST', url: `/v1/videos/${vid}/spotlight`, headers: auth(kofi.sessionToken), payload: { answer: 'yes' } });
    expect(await available()).toBe(true);
    const set = (await app.inject({ url: '/v1/videos/sets?format=glints&kind=spotlight', headers: auth(ama.sessionToken) })).json();
    expect(set.set.items.map((i: { id: string }) => i.id)).toEqual([vid]);
    await app.inject({ method: 'POST', url: `/v1/videos/${vid}/spotlight`, headers: auth(kofi.sessionToken), payload: { answer: 'out' } });
    expect(await available()).toBe(false);
  });

  it('plays videos on a mission or interest YuhTopic, in any case and spacing', async () => {
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ama = await member('ama@example.com', 'ama.mensah');
    const vid = newId('video');
    await db.query(
      `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, topic)
       VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3, 'What  we eat')`,
      [vid, kofi.userId, clock.toISOString()],
    );
    const set = (await app.inject({ url: '/v1/videos/sets?format=glints&kind=topic&topics=What%20We%20Eat,Street%20Food', headers: auth(ama.sessionToken) })).json();
    expect(set.set.items.map((i: { id: string }) => i.id)).toEqual([vid]);
    expect((await app.inject({ url: '/v1/videos/sets?format=glints&kind=topic', headers: auth(ama.sessionToken) })).statusCode).toBe(422);
    // YuhAtlas: a topic set narrowed to one place (MVP2).
    await db.query("UPDATE video_posts SET country = 'GH' WHERE id = $1", [vid]);
    const here = (await app.inject({ url: '/v1/videos/sets?format=glints&kind=topic&topics=What%20We%20Eat&country=GH', headers: auth(ama.sessionToken) })).json();
    expect(here.set.items.map((i: { id: string }) => i.id)).toEqual([vid]);
    const elsewhere = (await app.inject({ url: '/v1/videos/sets?format=glints&kind=topic&topics=What%20We%20Eat&country=NG', headers: auth(ama.sessionToken) })).json();
    expect(elsewhere.set.items).toEqual([]);
  });

  it('Discover\'s two sections: Glints gets upright and square videos, Watch wide ones; a call kind narrows a set (NEW UPDATE, 2026-12-18)', async () => {
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ama = await member('ama@example.com', 'ama.mensah');
    const put = async (w: number, h: number, source: object | null = null) => {
      const id = newId('video');
      await db.query(
        `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, source)
         VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, $4, $5, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3, $6)`,
        [id, kofi.userId, clock.toISOString(), w, h, source ? JSON.stringify(source) : null],
      );
      return id;
    };
    const upright = await put(720, 1280);
    const square = await put(1080, 1080);
    const wide = await put(1920, 1080, { kind: 'yuhgo', countries: ['MX', 'KE'], dropCode: null });
    const ids = async (q: string) => ((await app.inject({ url: `/v1/videos/sets?format=glints&kind=fresh${q}`, headers: auth(ama.sessionToken) })).json().set.items as { id: string }[]).map((i) => i.id).sort();
    expect(await ids('&shape=vertical')).toEqual([upright, square].sort());
    expect(await ids('&shape=wide')).toEqual([wide]);
    expect(await ids('&source=yuhgo')).toEqual([wide]);
    // YuhHome's YuhDrops (HOME, 2026-12-19): every video cut from a call, whatever its kind.
    const hop = await put(720, 1280, { kind: 'yuhhop', countries: ['NG', 'BR'], dropCode: null });
    expect(await ids('&source=any')).toEqual([wide, hop].sort());
    // YuhHome's YuhLearn row may ask for YuhLessons before YuhLearn opens: none yet, so the row says Opening soon.
    const lessons = await app.inject({ url: '/v1/videos/sets?format=lessons&kind=fresh', headers: auth(ama.sessionToken) });
    expect(lessons.statusCode).toBe(200);
    expect(lessons.json().set.items).toEqual([]);
    // Cards say what helps you watch (the agreed YuhHome design): Sign language when the creator marks it, and New
    // voice for a creator's first 5 videos, for 30 days.
    await db.query('UPDATE video_posts SET signed = true WHERE id = $1', [upright]);
    const items = async () => (await app.inject({ url: '/v1/videos/sets?format=glints&kind=fresh&shape=vertical', headers: auth(ama.sessionToken) })).json().set.items as { id: string; signed: boolean; newVoice: boolean }[];
    expect((await items()).find((i) => i.id === upright)).toMatchObject({ signed: true, newVoice: true });
    for (let n = 0; n < 5; n++) {
      await db.query(
        `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at)
         VALUES ($1, $2, 'glints', 'posted', 'only-me', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3)`,
        [newId('video'), kofi.userId, new Date(clock.getTime() - (n + 1) * 86_400_000).toISOString()],
      );
    }
    expect((await items()).find((i) => i.id === upright)).toMatchObject({ signed: true, newVoice: false });
    // The YuhYarns rows keep a YuhYarn you watched, marked seen (a grey ring), next to new ones.
    await db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [ama.userId, kofi.userId, clock.toISOString()]);
    const yarn = async () => {
      const id = newId('video');
      await db.query(
        `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at)
         VALUES ($1, $2, 'yarns', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3)`,
        [id, kofi.userId, clock.toISOString()],
      );
      return id;
    };
    const [y1, y2] = [await yarn(), await yarn()];
    await db.query('INSERT INTO video_views (user_id, video_id, at) VALUES ($1, $2, $3)', [ama.userId, y1, clock.toISOString()]);
    const row = (await app.inject({ url: '/v1/videos/sets?kind=keep-up&format=yarns', headers: auth(ama.sessionToken) })).json().set.items as { id: string; seen?: boolean }[];
    expect(row.find((i) => i.id === y2)?.seen).toBeUndefined();
    expect(row.find((i) => i.id === y1)?.seen).toBe(true);
    // See fewer from this YuhTopic: a hidden topic leaves the person's sets, without case or spaces.
    await db.query("UPDATE video_posts SET topic = 'Street Food' WHERE id = $1", [upright]);
    expect((await app.inject({ method: 'POST', url: '/v1/videos/hide', headers: auth(ama.sessionToken), payload: { target: 'topic:streetfood' } })).statusCode).toBe(200);
    expect(await ids('&shape=vertical')).toEqual([square, hop].sort());
    expect((await app.inject({ method: 'POST', url: '/v1/videos/hide', headers: auth(ama.sessionToken), payload: { target: 'topic:<b>' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/v1/videos/unhide', headers: auth(ama.sessionToken), payload: { target: 'topic:streetfood' } })).statusCode).toBe(200);
    expect(await db.query("SELECT 1 FROM video_hidden WHERE target = 'topic:streetfood'")).toEqual([]);
    // An unknown shape is ignored, never an error.
    expect((await app.inject({ url: '/v1/videos/sets?format=glints&kind=fresh&shape=other', headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    const one = (await app.inject({ url: '/v1/videos/sets?format=glints&kind=fresh&shape=wide', headers: auth(ama.sessionToken) })).json().set.items[0];
    expect(one.source).toEqual({ kind: 'yuhgo', countries: ['MX', 'KE'], dropCode: null });
  });

  it('the Similar line finds videos by YuhTopic or any hashtag, and fills with watched ones when too few are new (owner, 2026-12-18)', async () => {
    const kofi = await member('kofi@example.com', 'kofi.b');
    const ama = await member('ama@example.com', 'ama.mensah');
    const add = async (topic: string | null, tags: string[], visibility = 'everyone') => {
      const id = newId('video');
      await db.query(
        `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at, topic, hashtags)
         VALUES ($1, $2, 'glints', 'posted', $5, 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3, $4, $6)`,
        [id, kofi.userId, clock.toISOString(), topic, visibility, tags],
      );
      return id;
    };
    const tagged = await add(null, ['womenempowerment', 'strongwomen']);
    const topical = await add('Women Empowerment', []);
    const hidden = await add(null, ['womenempowerment'], 'only-me');
    const ids = async (q: string) => ((await app.inject({ url: `/v1/videos/sets?format=glints&kind=topic&topics=${q}`, headers: auth(ama.sessionToken) })).json().set.items as { id: string }[]).map((i) => i.id).sort();
    // A hashtag matches the hashtags, and the YuhTopic written without spaces; case, spaces and # don't matter.
    expect(await ids('womenempowerment')).toEqual([tagged, topical].sort());
    expect(await ids('%23StrongWomen')).toEqual([tagged]);
    expect(await ids('Women%20%20empowerment')).toEqual([tagged, topical].sort());
    expect(await ids('womenempowerment')).not.toContain(hidden);
    // Watched: still offered when nothing new is left, never past a block.
    await db.query('INSERT INTO video_views (user_id, video_id, at) VALUES ($1, $2, $3), ($1, $4, $3)', [ama.userId, tagged, clock.toISOString(), topical]);
    expect(await ids('womenempowerment')).toEqual([tagged, topical].sort());
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, kofi.userId, clock.toISOString()]);
    expect(await ids('womenempowerment')).toEqual([]);
  });
});
