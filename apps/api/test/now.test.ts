/** YuhHop on the server (owner, 2026-12-09; registers/now.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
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
const ask = (t: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: '/v1/now/queue', headers: auth(t), payload }).then((r) => r.json());
const call = (t: string) => app.inject({ method: 'GET', url: '/v1/now/call', headers: auth(t) }).then((r) => r.json());
const act = (t: string, id: string, what: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url: `/v1/now/calls/${id}/${what}`, headers: auth(t), payload });

describe('YuhHop', () => {
  it('matches two people from different countries and never the same country', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    expect((await ask(ama.sessionToken)).state).toBe('waiting');
    expect((await ask(kofi.sessionToken)).state).toBe('waiting');
    const m = await ask(ana.sessionToken);
    expect(m.state).toBe('matched');
    expect(m.call.other.username).toBe('ama.mensah');
    expect(m.call.other).not.toHaveProperty('gender');
    expect((await call(ama.sessionToken)).call.id).toBe(m.call.id);
  });

  it('needs the age check first', async () => {
    const who = await signIn('young@example.com');
    const r = await app.inject({ method: 'POST', url: '/v1/now/queue', headers: auth(who.sessionToken), payload: {} });
    expect(r.statusCode).toBe(403);
  });

  it('keeps the picture softened until both are ready, and passes only relay connection messages', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    const b = await person('b@example.com', 'ana.souza', 'BR');
    await ask(a.sessionToken);
    const id = (await ask(b.sessionToken)).call.id;
    const one = (await act(a.sessionToken, id, 'ready')).json();
    expect(one.call.youReady && !one.call.theyReady).toBe(true);
    expect((await act(b.sessionToken, id, 'ready')).json().call.theyReady).toBe(true);
    const host = await act(a.sessionToken, id, 'signal', { kind: 'candidate', body: { candidate: 'candidate:1 1 udp 2122260223 192.168.1.4 54321 typ host' } });
    expect(host.statusCode).toBe(422);
    expect((await act(a.sessionToken, id, 'signal', { kind: 'candidate', body: { candidate: 'candidate:2 1 udp 41885439 203.0.113.9 50000 typ relay raddr 0.0.0.0 rport 0' } })).statusCode).toBe(200);
    expect((await act(a.sessionToken, id, 'signal', { kind: 'offer', body: { type: 'offer', sdp: 'v=0' } })).statusCode).toBe(200);
    const got = await call(b.sessionToken);
    expect(got.signals.map((s: { kind: string }) => s.kind)).toEqual(['candidate', 'offer']);
    expect((await call(b.sessionToken)).signals).toEqual([]);
  });

  it('hands out short relay passwords and relay-only routing', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    const r = (await app.inject({ method: 'GET', url: '/v1/now/relay', headers: auth(a.sessionToken) })).json();
    expect(r.iceTransportPolicy).toBe('relay');
    expect(r.iceServers[0].username).toMatch(/^\d+:usr_/);
  });

  it('Next ends the call for both, and the same two are not matched again within 7 days', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    const b = await person('b@example.com', 'ana.souza', 'BR');
    await ask(a.sessionToken);
    const id = (await ask(b.sessionToken)).call.id;
    await act(b.sessionToken, id, 'next');
    expect((await call(a.sessionToken)).call).toBeNull();
    expect((await ask(a.sessionToken)).state).toBe('waiting');
    expect((await ask(b.sessionToken)).state).toBe('waiting');
    clock = new Date(clock.getTime() + 8 * 86_400_000);
    await ask(a.sessionToken);
    expect((await ask(b.sessionToken)).state).toBe('matched');
  });

  it('Report ends the call, keeps the evidence for the safety team and never matches them again', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    const b = await person('b@example.com', 'ana.souza', 'BR');
    await ask(a.sessionToken);
    const id = (await ask(b.sessionToken)).call.id;
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1]).toString('base64');
    const r = (await act(b.sessionToken, id, 'report', { reason: 'sexual', frames: [jpeg, jpeg, 'not a picture'] })).json();
    expect(r.evidence).toBe(2);
    expect(await files.has(`safety/now/${r.reportId}/0`)).toBe(true);
    const rep = (await db.query<{ subject_kind: string; queue: string }>('SELECT subject_kind, queue FROM reports WHERE id = $1', [r.reportId]))[0]!;
    expect(rep.subject_kind).toBe('call');
    expect((await call(a.sessionToken)).call).toBeNull();
    clock = new Date(clock.getTime() + 10 * 86_400_000);
    await ask(a.sessionToken);
    const again = await ask(b.sessionToken);
    expect(again.state, JSON.stringify(again)).toBe('waiting');
  });

  it('caps new accounts each day', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    await db.query('UPDATE users SET created_at = $2 WHERE id = $1', [a.userId, clock.toISOString()]);
    const b = await person('b@example.com', 'ana.souza', 'BR');
    for (let i = 0; i < 20; i++) await db.query("INSERT INTO now_calls (id, a_id, b_id, started_at, ended_at) VALUES ($1, $2, $3, $4, $4)", [`cal_${String(i).padStart(26, '0')}`, a.userId, b.userId, clock.toISOString()]);
    const r = await app.inject({ method: 'POST', url: '/v1/now/queue', headers: auth(a.sessionToken), payload: {} });
    expect(r.statusCode).toBe(429);
  });

  it('gender matching: both sides must agree, women-only free for women, and gender stays private', async () => {
    const woman = await person('w@example.com', 'ama.mensah', 'GH', { gender: 'woman' });
    const man = await person('m@example.com', 'joao.silva', 'BR', { gender: 'man' });
    const woman2 = await person('w2@example.com', 'ana.souza', 'BR', { gender: 'woman' });
    expect((await ask(woman.sessionToken, { wants: 'women' })).wants).toBe('women');
    expect((await ask(man.sessionToken)).state).toBe('waiting');
    const m = await ask(woman2.sessionToken);
    expect(m.state).toBe('matched');
    expect(m.call.other.username).toBe('ama.mensah');
    // A man asking for women without Plus gets anyone.
    expect((await ask(man.sessionToken, { wants: 'women' })).wants).toBe('anyone');
    const status = (await app.inject({ method: 'GET', url: '/v1/now', headers: auth(man.sessionToken) })).json();
    expect(status.gender).toBe('man');
    expect(status.ads).toBe(true);
  });

  it('language exchange matches native speakers of what you learn who learn yours', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH', { languages: ['en'] });
    const b = await person('b@example.com', 'joao.silva', 'BR', { languages: ['pt'] });
    const c = await person('c@example.com', 'ana.souza', 'FR', { languages: ['fr'] });
    await ask(a.sessionToken, { learning: 'pt' });
    expect((await ask(c.sessionToken, { learning: 'en' })).state).toBe('waiting');
    expect((await ask(b.sessionToken, { learning: 'en' })).call.other.username).toBe('ama.mensah');
  });

  it('gives Plus HD on Wi-Fi and Free 360p with ads', async () => {
    const plus = await person('p@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
    const s = (await app.inject({ method: 'GET', url: '/v1/now', headers: auth(plus.sessionToken) })).json();
    expect(s.quality.wifi).toBe(720);
    expect(s.ads).toBe(false);
  });
});

describe('YuhGo (owner 2026-12-08, MVP2; registers/calls.v1.json)', () => {
  const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a, b, clock.toISOString()]);
  const ring = (t: string, to: string) => app.inject({ method: 'POST', url: '/v1/go/calls', headers: auth(t), payload: { to } });

  it('rings only between people who keep up with each other', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    await keepUp(ama.userId, kofi.userId);
    const one = await ring(ama.sessionToken, kofi.userId);
    expect(one.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/v1/go/people', headers: auth(ama.sessionToken) })).json().people).toEqual([]);
    await keepUp(kofi.userId, ama.userId);
    const people = (await app.inject({ method: 'GET', url: '/v1/go/people', headers: auth(ama.sessionToken) })).json().people;
    expect(people.map((p: { userId: string }) => p.userId)).toEqual([kofi.userId]);
    const r = await ring(ama.sessionToken, kofi.userId);
    expect(r.statusCode).toBe(200);
    expect(r.json().call).toMatchObject({ kind: 'go', ringing: true, youCalled: true, youReady: true, theyReady: true });
    // Kofi sees it ringing on his side.
    expect((await call(kofi.sessionToken)).call).toMatchObject({ kind: 'go', ringing: true, youCalled: false });
  });

  it('starts when answered, never touches YuhHop limits, and only the person rung can answer', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    const before = (await app.inject({ method: 'GET', url: '/v1/now', headers: auth(ama.sessionToken) })).json().callsLeftToday;
    const id = (await ring(ama.sessionToken, kofi.userId)).json().call.id;
    expect((await act(ama.sessionToken, id, 'answer')).statusCode).toBe(403);
    const a = await act(kofi.sessionToken, id, 'answer');
    expect(a.json().call).toMatchObject({ ringing: false });
    expect(a.json().call.answeredAt).toBe(clock.toISOString());
    expect((await act(ama.sessionToken, id, 'signal', { kind: 'offer', body: { type: 'offer', sdp: 'x' } })).statusCode).toBe(200);
    expect((await call(kofi.sessionToken)).signals).toHaveLength(1);
    expect((await app.inject({ method: 'GET', url: '/v1/now', headers: auth(ama.sessionToken) })).json().callsLeftToday).toBe(before);
  });

  it('never tells the caller it was declined: it rings on, then reads as not answered; someone being rung is busy', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    for (const [x, y] of [[ama, kofi], [kofi, ama], [ana, kofi], [kofi, ana]] as const) await keepUp(x.userId, y.userId);
    const id = (await ring(ama.sessionToken, kofi.userId)).json().call.id;
    await act(kofi.sessionToken, id, 'decline');
    // Over at once for Kofi, who can be rung again; Ama hears it ring on.
    expect((await call(kofi.sessionToken)).call).toBeNull();
    expect((await call(ama.sessionToken)).call).toMatchObject({ id, ringing: true });
    expect((await act(kofi.sessionToken, id, 'answer')).statusCode).toBe(409);
    expect((await ring(ana.sessionToken, kofi.userId)).statusCode).toBe(200);
    clock = new Date(clock.getTime() + 31_000);
    expect((await call(ama.sessionToken)).lastCall).toMatchObject({ id, reason: 'no-answer' });
    expect((await app.inject({ method: 'GET', url: '/v1/notifications', headers: auth(kofi.sessionToken) })).json().items.filter((n: { person: { userId: string } | null }) => n.person?.userId === ama.userId)).toEqual([]);

    await ring(ama.sessionToken, kofi.userId);
    const busy = await ring(ana.sessionToken, kofi.userId);
    expect(busy.statusCode).toBe(409);
    expect(busy.json().field).toBe('to');
    clock = new Date(clock.getTime() + 31_000);
    expect((await call(ama.sessionToken)).lastCall).toMatchObject({ reason: 'no-answer' });
    expect((await call(kofi.sessionToken)).call).toBeNull();
  });

  it('never rings across a block', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [kofi.userId, ama.userId, clock.toISOString()]);
    expect((await ring(ama.sessionToken, kofi.userId)).statusCode).toBe(403);
  });

  it('shows a short break to the other side, and counts Free video from the answer (sound never runs out)', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH', { plan: 'plus' });
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    const id = (await ring(ama.sessionToken, kofi.userId)).json().call.id;
    await act(kofi.sessionToken, id, 'answer');
    await act(ama.sessionToken, id, 'break', { on: true });
    expect((await call(kofi.sessionToken)).call).toMatchObject({ theyBreak: true, youBreak: false });
    clock = new Date(clock.getTime() + 50 * 60_000);
    expect((await call(ama.sessionToken)).call.videoSecondsLeft).toBe(600);
    expect((await call(kofi.sessionToken)).call.videoSecondsLeft).toBeNull();
  });

  it('Wrap Up in 5 Minutes shows the same countdown to both and ends nothing', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    await keepUp(ama.userId, kofi.userId);
    await keepUp(kofi.userId, ama.userId);
    const id = (await ring(ama.sessionToken, kofi.userId)).json().call.id;
    await act(kofi.sessionToken, id, 'answer');
    const until = new Date(clock.getTime() + 5 * 60_000).toISOString();
    expect((await act(ama.sessionToken, id, 'wrap')).json().call.wrapUntil).toBe(until);
    expect((await call(kofi.sessionToken)).call.wrapUntil).toBe(until);
    clock = new Date(clock.getTime() + 6 * 60_000);
    expect((await call(kofi.sessionToken)).call).toMatchObject({ id, ended: null });
  });
});

describe('YuhGo and YuhHop leftovers (open build list B6, 2026-12-17)', () => {
  const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3)', [a, b, clock.toISOString()]);
  const ring = (t: string, to: string) => app.inject({ method: 'POST', url: '/v1/go/calls', headers: auth(t), payload: { to } });
  const notes = (t: string) => app.inject({ method: 'GET', url: '/v1/notifications', headers: auth(t) }).then((r) => r.json().items as Array<{ kind: string; person: { userId: string } | null; link: { country?: string } }>);
  const stamps = (t: string) => app.inject({ method: 'GET', url: '/v1/passport', headers: auth(t) }).then((r) => r.json().stamps as Array<{ country: string; kind: string }>);
  async function pair(aCountry = 'GH', bCountry = 'BR') {
    const ama = await person('ama@example.com', 'ama.mensah', aCountry);
    const ana = await person('ana@example.com', 'ana.souza', bCountry);
    await keepUp(ama.userId, ana.userId);
    await keepUp(ana.userId, ama.userId);
    return { ama, ana };
  }

  it('a YuhGo nobody answered, or the caller stopped ringing, is a missed call with the caller; a decline is not', async () => {
    const { ama, ana } = await pair();
    await ring(ama.sessionToken, ana.userId);
    clock = new Date(clock.getTime() + 31_000);
    await call(ama.sessionToken);
    let got = await notes(ana.sessionToken);
    expect(got.map((n) => n.kind)).toEqual(['missed-call']);
    expect(got[0]!.person!.userId).toBe(ama.userId);
    expect(await notes(ama.sessionToken)).toEqual([]);

    const second = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ama.sessionToken, second, 'end');
    got = await notes(ana.sessionToken);
    expect(got.filter((n) => n.kind === 'missed-call')).toHaveLength(2);

    const third = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, third, 'decline');
    expect((await notes(ana.sessionToken)).filter((n) => n.kind === 'missed-call')).toHaveLength(2);
  });

  it('a missed call follows the notification choice', async () => {
    const { ama, ana } = await pair();
    await db.query(`UPDATE users SET notify = '{"missed-call": false}'::jsonb WHERE id = $1`, [ana.userId]);
    await ring(ama.sessionToken, ana.userId);
    clock = new Date(clock.getTime() + 31_000);
    await call(ama.sessionToken);
    expect(await notes(ana.sessionToken)).toEqual([]);
  });

  it('a YuhGo of 3 minutes from the answer stamps each passport with the other country, once; shorter calls do not', async () => {
    const { ama, ana } = await pair();
    let id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    clock = new Date(clock.getTime() + 2 * 60_000);
    await act(ama.sessionToken, id, 'end');
    expect(await stamps(ama.sessionToken)).toEqual([]);

    id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    clock = new Date(clock.getTime() + 20_000);
    await act(ana.sessionToken, id, 'answer');
    clock = new Date(clock.getTime() + 3 * 60_000);
    await act(ana.sessionToken, id, 'end');
    expect(await stamps(ama.sessionToken)).toMatchObject([{ country: 'BR', kind: 'yuhgo' }]);
    expect(await stamps(ana.sessionToken)).toMatchObject([{ country: 'GH', kind: 'yuhgo' }]);
    expect((await notes(ama.sessionToken)).find((n) => n.kind === 'stamp')?.link.country).toBe('BR');
    // Once per country and kind.
    id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    clock = new Date(clock.getTime() + 4 * 60_000);
    await act(ana.sessionToken, id, 'end');
    expect(await stamps(ama.sessionToken)).toHaveLength(1);
  });

  it('goodbye: who was in the call, whether you keep up, and only the stamp this call gave; nothing after a Block', async () => {
    const bye = (t: string, id: string) => app.inject({ method: 'GET', url: `/v1/calls/${id}/goodbye`, headers: auth(t) });
    const { ama, ana } = await pair();
    let id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    expect((await bye(ama.sessionToken, id)).json()).toMatchObject({ people: [], stamp: null });
    clock = new Date(clock.getTime() + 4 * 60_000);
    await act(ama.sessionToken, id, 'end');
    expect((await bye(ama.sessionToken, id)).json()).toMatchObject({ people: [{ userId: ana.userId, country: 'BR', keeping: true }], stamp: 'BR' });
    const other = await person('o@example.com', 'o.mensah', 'GH');
    expect((await bye(other.sessionToken, id)).statusCode).toBe(404);
    // The second call gives no new stamp, and says none.
    clock = new Date(clock.getTime() + 60_000);
    id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    clock = new Date(clock.getTime() + 4 * 60_000);
    await act(ama.sessionToken, id, 'end');
    expect((await bye(ama.sessionToken, id)).json()).toMatchObject({ people: [{ keeping: true }], stamp: null });
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ana.userId, ama.userId, clock.toISOString()]);
    expect((await bye(ama.sessionToken, id)).json()).toMatchObject({ people: [], stamp: null });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect((await bye(ana.sessionToken, id)).json().people).toEqual([]);
  });

  it('no stamp between people of the same country', async () => {
    const { ama, ana } = await pair('GH', 'GH');
    const id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    clock = new Date(clock.getTime() + 5 * 60_000);
    await act(ana.sessionToken, id, 'end');
    expect(await stamps(ama.sessionToken)).toEqual([]);
  });

  it('a YuhHop counts from both pictures clear, and a Report or Block gives no stamp', async () => {
    const a = await person('a@example.com', 'ama.mensah', 'GH');
    const b = await person('b@example.com', 'ana.souza', 'BR');
    await ask(a.sessionToken);
    let id = (await ask(b.sessionToken)).call.id;
    clock = new Date(clock.getTime() + 2 * 60_000);
    await act(a.sessionToken, id, 'ready');
    await act(b.sessionToken, id, 'ready');
    clock = new Date(clock.getTime() + 2 * 60_000);
    await act(a.sessionToken, id, 'end');
    expect(await stamps(a.sessionToken)).toEqual([]);

    const c = await person('c@example.com', 'carlos.lima', 'BR');
    await ask(a.sessionToken);
    id = (await ask(c.sessionToken)).call.id;
    await act(a.sessionToken, id, 'ready');
    await act(c.sessionToken, id, 'ready');
    clock = new Date(clock.getTime() + 4 * 60_000);
    await act(c.sessionToken, id, 'block');
    expect(await stamps(c.sessionToken)).toEqual([]);

    const d = await person('d@example.com', 'diego.ruiz', 'MX');
    await ask(a.sessionToken);
    id = (await ask(d.sessionToken)).call.id;
    await act(a.sessionToken, id, 'ready');
    await act(d.sessionToken, id, 'ready');
    clock = new Date(clock.getTime() + 3 * 60_000);
    await act(d.sessionToken, id, 'end');
    expect(await stamps(a.sessionToken)).toMatchObject([{ country: 'MX', kind: 'yuhhop' }]);
  });

  it('a weak connection gives both phones the same countdown to sound only, and Video again clears it', async () => {
    const { ama, ana } = await pair();
    const id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    expect((await act(ama.sessionToken, id, 'connection', { weak: true })).statusCode).toBe(409);
    await act(ana.sessionToken, id, 'answer');
    expect((await act(ama.sessionToken, id, 'connection', { weak: 'yes' })).statusCode).toBe(422);
    const from = new Date(clock.getTime() + 5_000).toISOString();
    expect((await act(ama.sessionToken, id, 'connection', { weak: true })).json().call).toMatchObject({ youWeakFrom: from, theyWeakFrom: null });
    expect((await call(ana.sessionToken)).call).toMatchObject({ theyWeakFrom: from, youWeakFrom: null });
    // Saying it again keeps the first countdown.
    clock = new Date(clock.getTime() + 3_000);
    expect((await act(ama.sessionToken, id, 'connection', { weak: true })).json().call.youWeakFrom).toBe(from);
    expect((await act(ama.sessionToken, id, 'connection', { weak: false })).json().call.youWeakFrom).toBeNull();
    expect((await call(ana.sessionToken)).call.theyWeakFrom).toBeNull();
  });

  it('either person can Keep video during the countdown; the call is then not switched again', async () => {
    const { ama, ana } = await pair();
    const id = (await ring(ama.sessionToken, ana.userId)).json().call.id;
    await act(ana.sessionToken, id, 'answer');
    expect((await act(ana.sessionToken, id, 'connection', { keep: true })).statusCode).toBe(409);
    await act(ama.sessionToken, id, 'connection', { weak: true });
    const kept = (await act(ana.sessionToken, id, 'connection', { keep: true })).json().call;
    expect(kept).toMatchObject({ youWeakFrom: null, theyWeakFrom: null, videoKept: true });
    expect((await act(ama.sessionToken, id, 'connection', { weak: true })).json().call).toMatchObject({ youWeakFrom: null, videoKept: true });
    // Too late once it has switched.
    const other = await pair2();
    const id2 = (await ring(other.a.sessionToken, other.b.userId)).json().call.id;
    await act(other.b.sessionToken, id2, 'answer');
    await act(other.a.sessionToken, id2, 'connection', { weak: true });
    clock = new Date(clock.getTime() + 6_000);
    expect((await act(other.b.sessionToken, id2, 'connection', { keep: true })).statusCode).toBe(409);
  });
  async function pair2() {
    const a = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const b = await person('lin@example.com', 'lin.wei', 'CN');
    await keepUp(a.userId, b.userId);
    await keepUp(b.userId, a.userId);
    return { a, b };
  }
});
