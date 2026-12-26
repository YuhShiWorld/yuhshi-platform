/** Time Capsule, sunrise and sunset, shared curiosity (registers/exchanges.v1.json; Master Blueprint C7, C2, section 8). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { hoursApart, skyPlaces, sunriseMeetsSunset } from '@yuhshi/registers/sky';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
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
async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/ops',
    headers: auth(token),
    payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] },
  });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}


/** "Confirm it's you" for 10 minutes; the ways to confirm are tested in security.test.ts. */
const confirmed = (token: string) => app.inject({ method: 'POST', url: '/v1/auth/confirm/code/start', headers: auth(token), payload: { channel: 'email' } }).then(async (r) => {
  const code = mail.last()!.text.match(/\b(\d{6})\b/)![1]!;
  const done = await app.inject({ method: 'POST', url: '/v1/auth/confirm/code/finish', headers: auth(token), payload: { codeId: r.json().codeId, code } });
  expect(done.statusCode).toBe(200);
});
async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function mine(token: string) {
  return (await app.inject({ method: 'GET', url: '/v1/exchanges', headers: auth(token) })).json().exchanges as Array<Record<string, any>>;
}

const DAY = 24 * 3600_000;
/** Two people who keep in touch: one finished YuhShi and both said yes. */
async function friends() {
  const ama = await member('ama@example.com', 'ama.mensah');
  const ana = await member('ana@example.com', 'ana.souza');
  await inCountry(ama.sessionToken, 'NG');
  await inCountry(ana.sessionToken, 'BR');
  const ids = await db.query<{ owner_id: string; name: string }>("SELECT owner_id, name FROM usernames WHERE status = 'current'");
  const id = (n: string) => ids.find((x) => x.name === n)!.owner_id;
  for (const [a, b] of [['ama.mensah', 'ana.souza'], ['ana.souza', 'ama.mensah']] as const) await db.query('INSERT INTO keep_in_touch (user_id, other_id, exchange_id, at) VALUES ($1, $2, NULL, $3)', [id(a), id(b), clock.toISOString()]);
  return { ama: { token: ama.sessionToken, id: id('ama.mensah') }, ana: { token: ana.sessionToken, id: id('ana.souza') } };
}
async function capsule() {
  const f = await friends();
  const x = newId('exchange');
  expect(await op(f.ama.token, 'exchange.requested', x, { length: 'classic', matching: 'passport-friends', to: f.ana.id, capsule: true })).toMatchObject({ state: 'delivered' });
  expect(await op(f.ana.token, 'exchange.accepted', x, {})).toMatchObject({ state: 'delivered' });
  return { ...f, x };
}
const kinds = async (t: string) => ((await app.inject({ url: '/v1/notifications', headers: auth(t) })).json().items as Array<{ kind: string }>).map((i) => i.kind);

describe('a Time Capsule', () => {
  it('is only for someone you keep in touch with', async () => {
    const f = await friends();
    expect(await op(f.ama.token, 'exchange.requested', newId('exchange'), { matching: 'surprise-me', capsule: true })).toMatchObject({ state: 'failed', code: 'invalid' });
  });
  it('takes one share each in any order, tells nobody what is in it, and opens for both a year later', async () => {
    const { ama, ana, x } = await capsule();
    const pic = Buffer.from(await encodeJpeg({ width: 480, height: 640, data: new Uint8Array(480 * 640 * 4).fill(120) }, 80)).toString('base64');
    const photo = (await app.inject({ method: 'POST', url: `/v1/exchanges/${x}/photos`, headers: auth(ana.token), payload: { data: pic } })).json();
    expect(photo).toMatchObject({ ok: true, status: 'shown' });
    // The one who was asked may go first.
    expect((await mine(ana.token))[0]).toMatchObject({ next: 'share', capsule: { opensAt: null, theirsIn: false } });
    expect(await op(ana.token, 'exchange.turn', x, { step: 'share', words: 'By then I will have opened my bakery.', photo: photo.id })).toMatchObject({ state: 'delivered' });
    const seen = (await mine(ama.token))[0]!;
    expect(seen).toMatchObject({ next: 'share', turns: [], capsule: { theirsIn: true } });
    expect(JSON.stringify(seen)).not.toContain('bakery');
    expect((await app.inject({ url: `/v1/exchanges/${x}/photos/${photo.id}`, headers: auth(ama.token) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/exchanges/${x}/photos/${photo.id}`, headers: auth(ana.token) })).statusCode).toBe(200);
    expect(await op(ana.token, 'exchange.turn', x, { step: 'try', words: 'Again' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.token, 'exchange.turn', x, { step: 'share', words: 'I hope we have met by now.' })).toMatchObject({ state: 'delivered' });
    // Closed: each sees only their own share and the day it opens.
    for (const [who, own, not] of [[ama, 'met by now', 'bakery'], [ana, 'bakery', 'met by now']] as const) {
      const v = (await mine(who.token))[0]!;
      expect(v).toMatchObject({ status: 'sealed', next: null, capsule: { opensAt: '2027-12-01T10:00:00.000Z', theirsIn: true } });
      expect(JSON.stringify(v)).toContain(own);
      expect(JSON.stringify(v)).not.toContain(not);
    }
    // Half a year on, the 90-day rule has taken nothing out of it, and it is still closed.
    clock = new Date(clock.getTime() + 180 * DAY);
    await app.jobs.expireExchanges();
    await app.jobs.expireMedia();
    expect((await db.query<{ words: string | null }>('SELECT words FROM exchange_turns WHERE exchange_id = $1', [x])).every((t) => t.words)).toBe(true);
    expect((await db.query<{ status: string }>('SELECT status FROM exchanges WHERE id = $1', [x]))[0]!.status).toBe('sealed');
    // The day comes: it opens for both, once, and is told once.
    clock = new Date('2027-12-01T10:30:00.000Z');
    await app.jobs.expireExchanges();
    await app.jobs.expireExchanges();
    const row = (await db.query<{ status: string }>('SELECT status FROM exchanges WHERE id = $1', [x]))[0]!;
    expect(row.status).toBe('completed');
    expect(await db.query("SELECT user_id FROM notifications WHERE kind = 'capsule-open' AND subject = $1", [x])).toHaveLength(2);
    expect(await db.query('SELECT 1 FROM exchange_turns WHERE exchange_id = $1 AND words IS NOT NULL AND photo_id IS NOT NULL', [x])).toHaveLength(1);
    // Ninety days after that, like every YuhShi, unless both keep it.
    clock = new Date(clock.getTime() + 91 * DAY);
    await app.jobs.expireExchanges();
    expect((await db.query<{ words: string | null }>('SELECT words FROM exchange_turns WHERE exchange_id = $1', [x])).every((t) => t.words === null)).toBe(true);
  });
  it('can be taken back before it opens, and never opens between two people who blocked each other', async () => {
    const { ama, ana, x } = await capsule();
    await op(ama.token, 'exchange.turn', x, { step: 'share', words: 'One' });
    await op(ana.token, 'exchange.turn', x, { step: 'share', words: 'Two' });
    expect(await op(ana.token, 'exchange.left', x, {})).toMatchObject({ state: 'delivered' });
    const v = (await mine(ama.token))[0]!;
    expect(v.status).toBe('ended');
    expect(JSON.stringify(v)).not.toContain('Two');
    await db.query("UPDATE exchanges SET status = 'sealed', ended_at = NULL, ended_by = NULL WHERE id = $1", [x]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.id, ana.id, clock.toISOString()]);
    clock = new Date('2027-12-02T10:00:00.000Z');
    await app.jobs.expireExchanges();
    expect((await db.query<{ status: string }>('SELECT status FROM exchanges WHERE id = $1', [x]))[0]!.status).toBe('ended');
    expect(await db.query("SELECT 1 FROM notifications WHERE kind = 'capsule-open'")).toHaveLength(0);
  });
  it('lets both people be asked for their share, and only until it is in', async () => {
    const { ama, ana, x } = await capsule();
    const waits = async (t: string) => ((await app.inject({ url: '/v1/me/waiting', headers: auth(t) })).json().items as Array<{ kind: string }>).filter((i) => i.kind === 'turn').length;
    expect([await waits(ama.token), await waits(ana.token)]).toEqual([1, 1]);
    await op(ana.token, 'exchange.turn', x, { step: 'share', words: 'In' });
    expect([await waits(ama.token), await waits(ana.token)]).toEqual([1, 0]);
    expect(await kinds(ama.token)).toContain('turn');
  });
});

describe('two more ways to meet', () => {
  const ask = (t: string, payload: Record<string, unknown>) => op(t, 'exchange.requested', newId('exchange'), payload);
  it('shared curiosity pairs two people only about the same YuhTopic', async () => {
    const a = await member('ama@example.com', 'ama.mensah');
    const b = await member('ana@example.com', 'ana.souza');
    const c = await member('kofi@example.com', 'kofi.b');
    await inCountry(a.sessionToken, 'NG');
    await inCountry(b.sessionToken, 'BR');
    await inCountry(c.sessionToken, 'GH');
    expect(await ask(a.sessionToken, { matching: 'shared-curiosity' })).toMatchObject({ state: 'failed', code: 'invalid' });
    expect(await ask(a.sessionToken, { matching: 'shared-curiosity', topic: 'Music' })).toMatchObject({ state: 'delivered' });
    await ask(b.sessionToken, { matching: 'surprise-me', topic: 'Food' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await ask(c.sessionToken, { matching: 'surprise-me', topic: 'Music' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(a.sessionToken))[0]).toMatchObject({ status: 'active', partner: { username: 'kofi.b' } });
  });
  it('sunrise and sunset pairs countries about half a day apart, by country alone', async () => {
    const now = new Date('2026-12-01T10:00:00.000Z');
    expect(hoursApart('NG', 'BR', now)).toBe(4);
    expect(sunriseMeetsSunset('NG', 'NZ', now)).toBe(true);
    expect(sunriseMeetsSunset('NG', 'GH', now)).toBe(false);
    expect(skyPlaces('NG', now)).toContain('NZ');
    expect(skyPlaces('IN', now)).toContain('US');
    const a = await member('ama@example.com', 'ama.mensah');
    const b = await member('ana@example.com', 'ana.souza');
    const c = await member('mia@example.com', 'mia.t');
    await inCountry(a.sessionToken, 'NG');
    await inCountry(b.sessionToken, 'BR');
    await inCountry(c.sessionToken, 'NZ');
    await ask(a.sessionToken, { matching: 'sunrise-sunset' });
    await ask(b.sessionToken, { matching: 'explore-unknown' });
    expect((await app.jobs.pairExchanges()).paired).toBe(0);
    await ask(c.sessionToken, { matching: 'surprise-me' });
    expect((await app.jobs.pairExchanges()).paired).toBe(1);
    expect((await mine(a.sessionToken))[0]).toMatchObject({ status: 'active', partner: { country: 'NZ' } });
  });
});
