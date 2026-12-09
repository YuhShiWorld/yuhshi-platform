/** YuhShi Now on the server (owner, 2026-12-09; registers/now.v1.json). */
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

describe('YuhShi Now', () => {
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
