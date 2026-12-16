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
});
