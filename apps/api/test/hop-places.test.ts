/** YuhHop's places across YuhShi (open build list B9): meeting someone from one country, and the notice when YuhHop opens in yours. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { hopOpenSweep } from '../src/modules/now';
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

describe('YuhHop places', () => {
  it('meets someone only from the country chosen, both ways', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    const lea = await person('lea@example.com', 'lea.martin', 'FR');
    // Ama wants someone from France: Ana (Brazil) is not matched with her, Léa is.
    expect((await ask(ama.sessionToken, { countries: ['FR'] })).state).toBe('waiting');
    expect((await ask(ana.sessionToken)).state).toBe('waiting');
    const m = await ask(lea.sessionToken);
    expect(m.state).toBe('matched');
    expect(m.call.other.username).toBe('ama.mensah');
  });

  it('refuses a made-up country quietly and meets anyone instead', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const ana = await person('ana@example.com', 'ana.souza', 'BR');
    expect((await ask(ama.sessionToken, { countries: ['ghana', 7, 'X'] })).state).toBe('waiting');
    expect((await ask(ana.sessionToken)).state).toBe('matched');
  });

  it('tells nobody until the notice is in the register, and keeps them on the list meanwhile', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    await db.query('INSERT INTO now_waitlist (user_id, country, asked_at) VALUES ($1, $2, $3)', [ama.userId, 'GH', clock.toISOString()]);
    const ctx = { db, now: () => clock, environment: 'live' } as unknown as Parameters<typeof hopOpenSweep>[0];
    const r = await hopOpenSweep(ctx, (c) => c === 'GH');
    const kinds = (await import('@yuhshi/registers/notifications')).NOTIFICATION_KINDS as readonly string[];
    const left = await db.query('SELECT 1 FROM now_waitlist WHERE user_id = $1', [ama.userId]);
    if (kinds.includes('hop-open')) {
      expect(r.told).toBe(1);
      expect(left.length).toBe(0);
    } else {
      expect(r.told).toBe(0);
      expect(left.length).toBe(1);
    }
  });

  it('keeps someone waiting while YuhHop is still closed in their country', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    await db.query('INSERT INTO now_waitlist (user_id, country, asked_at) VALUES ($1, $2, $3)', [ama.userId, 'GH', clock.toISOString()]);
    const ctx = { db, now: () => clock, environment: 'live' } as unknown as Parameters<typeof hopOpenSweep>[0];
    expect((await hopOpenSweep(ctx, () => false)).told).toBe(0);
    expect((await db.query('SELECT 1 FROM now_waitlist WHERE user_id = $1', [ama.userId])).length).toBe(1);
  });

  it('puts someone on the list when YuhHop is not open in their country yet, once', async () => {
    await app.close();
    app = await buildServer({
      db,
      providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
      siteOrigin: 'https://yuhshi.com',
      now: () => clock,
      webauthn: fakeWebAuthn,
      files,
      environment: 'live',
    });
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    const r = (await app.inject({ method: 'GET', url: '/v1/now', headers: auth(ama.sessionToken) })).json();
    expect(r.open).toBe(false);
    await app.inject({ method: 'GET', url: '/v1/now', headers: auth(ama.sessionToken) });
    const rows = await db.query<{ country: string }>('SELECT country FROM now_waitlist WHERE user_id = $1', [ama.userId]);
    expect(rows.map((x) => x.country)).toEqual(['GH']);
  });

  it('is taken off the list with the account', async () => {
    const ama = await person('ama@example.com', 'ama.mensah', 'GH');
    await db.query('INSERT INTO now_waitlist (user_id, country, asked_at) VALUES ($1, $2, $3)', [ama.userId, 'GH', clock.toISOString()]);
    const fk = await db.query<{ confdeltype: string }>("SELECT confdeltype FROM pg_constraint WHERE conrelid = 'now_waitlist'::regclass AND contype = 'f'");
    expect(fk[0]?.confdeltype).toBe('c');
  });
});
