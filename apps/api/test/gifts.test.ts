/** Send YuhGift with YuhPoints, the receiver's choice and cash-out (owner 2026-12-16; registers/points.v1.json gifts, cashOut). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { balances } from '../src/modules/points';
import { newId } from '@yuhshi/contracts';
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
/** Countries whose Giving switches are on in these tests (the real switches are all off until the lawyer confirms). */
let openCountries = new Set(['GH', 'NG']);

beforeEach(async () => {
  openCountries = new Set(['GH', 'NG']);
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
    givingOpen: (country) => (country ? openCountries.has(country) : false),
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

/** An age-checked member in Ghana with gifts switched on, on a plan, with points to spend. */
async function giver(email: string, username: string, o: { plan?: string; spending?: number; cashable?: number; country?: string } = {}) {
  const who = await member(email, username);
  await db.query('UPDATE users SET country = $2, pass_plan = $3 WHERE id = $1', [who.userId, o.country ?? 'GH', o.plan ?? 'free']);
  await db.query("INSERT INTO giving_settings (user_id, receiving, updated_at) VALUES ($1, true, now())", [who.userId]);
  if (o.spending) await db.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, 'earned', 'daily-visit', $4, $5)", [newId('points'), who.userId, o.spending, `seed-${username}`, clock.toISOString()]);
  if (o.cashable) await db.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, $3, 'gift-paid', 'gift-received-paid', $4, $5)", [newId('points'), who.userId, o.cashable, `seed-paid-${username}`, clock.toISOString()]);
  return who;
}
async function glint(ownerId: string) {
  const vid = newId('video');
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at, posted_at)
     VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{"main":{"bytes":1000,"width":720,"height":1280}}', $3, $3)`,
    [vid, ownerId, clock.toISOString()],
  );
  return vid;
}
/** A G-YuhGo room with everyone in it. */
async function room(hostId: string, others: string[]) {
  const id = newId('room');
  await db.query('INSERT INTO go_rooms (id, host_id, started_at) VALUES ($1, $2, $3)', [id, hostId, clock.toISOString()]);
  for (const u of [hostId, ...others]) await db.query("INSERT INTO go_room_people (room_id, user_id, state, invited_at, joined_at) VALUES ($1, $2, 'in', $3, $3)", [id, u, clock.toISOString()]);
  return id;
}
const send = (t: string, payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/gifts/send', headers: auth(t), payload });
const lines = async (userId: string) => db.query<{ rule: string; amount: number; source: string }>("SELECT rule, amount, source FROM points_ledger WHERE user_id = $1 AND rule NOT LIKE 'seed%' AND ref NOT LIKE 'seed%' ORDER BY at, id", [userId]);

describe('Send YuhGift with YuhPoints', () => {
  it('a gift on a YuhGlint costs its value at 1,000 YuhPoints = $1, spending-only points first; the receiver gets their plan\'s share', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah', { spending: 300, cashable: 2000 });
    const kofi = await giver('kofi@example.com', 'kofi.b', { plan: 'max' });
    const vid = await glint(kofi.userId);
    // Wingmedal is $1; Ghana is in price band C, so it costs 35 cents there: 350 YuhPoints.
    const offer = (await app.inject({ url: '/v1/gifts/wingmedal/offer', headers: auth(ama.sessionToken) })).json();
    expect(offer).toMatchObject({ points: offer.eachCents * 10, balance: 2300, pointsOpen: true, confirm: false });
    const cost = offer.points as number;
    const r = await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ sent: true, gift: 'wingmedal', points: cost, held: false, balance: 2300 - cost });
    // The giver never sees what the receiver got.
    expect(JSON.stringify(r.json())).not.toMatch(/received|share/);
    expect(await balances(db, ama.userId)).toEqual({ spending: Math.max(0, 300 - cost), cashable: 2000 - Math.max(0, cost - 300) });
    // Max keeps 90%; what came from spending-only points stays spending only, what came from cashable points stays cashable.
    const fromSpending = Math.min(cost, 300);
    const fromCashable = cost - fromSpending;
    expect(await balances(db, kofi.userId)).toEqual({ spending: Math.floor(fromSpending * 0.9), cashable: Math.floor(fromCashable * 0.9) });
    const n = await db.query<{ kind: string }>('SELECT kind FROM notifications WHERE user_id = $1', [kofi.userId]);
    expect(n.map((x) => x.kind)).toEqual(['gift-received']);
  });

  it('is refused without enough points, to yourself, to someone not receiving, blocked, and where the country is closed', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah', { spending: 100 });
    const kofi = await giver('kofi@example.com', 'kofi.b');
    const vid = await glint(kofi.userId);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid })).statusCode).toBe(409);
    await db.query("INSERT INTO points_ledger (id, user_id, amount, source, rule, ref, at) VALUES ($1, $2, 5000, 'earned', 'daily-visit', 'more', $3)", [newId('points'), ama.userId, clock.toISOString()]);
    const own = await glint(ama.userId);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: own })).json()).toMatchObject({ field: 'own-gift' });
    await db.query('UPDATE giving_settings SET receiving = false WHERE user_id = $1', [kofi.userId]);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid })).json()).toMatchObject({ field: 'receiving-off' });
    await db.query('UPDATE giving_settings SET receiving = true WHERE user_id = $1', [kofi.userId]);
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, now())', [kofi.userId, ama.userId]);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid })).json()).toMatchObject({ field: 'blocked' });
    await db.query('DELETE FROM blocks');
    openCountries = new Set(['GH']);
    await db.query("UPDATE users SET country = 'CM' WHERE id = $1", [kofi.userId]);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid })).json()).toMatchObject({ field: 'country-closed' });
    openCountries = new Set();
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: vid })).json().message).toMatch(/your country/);
    expect((await balances(db, ama.userId)).spending).toBe(5100);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'chat', placeId: 'x' })).statusCode).toBe(403);
  });

  it('asks to confirm from $20, and Thanks is free, 5 a day', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah', { spending: 100_000 });
    const kofi = await giver('kofi@example.com', 'kofi.b');
    const vid = await glint(kofi.userId);
    await db.query("UPDATE users SET country = 'US' WHERE id = $1", [ama.userId]);
    openCountries.add('US');
    // Worldlet is $50 in band A (US$49.99): 49,990 YuhPoints.
    expect((await send(ama.sessionToken, { gift: 'worldlet', place: 'post', placeId: vid })).json()).toMatchObject({ sent: false, needsConfirm: true, points: 49_990 });
    expect((await balances(db, ama.userId)).spending).toBe(100_000);
    expect((await send(ama.sessionToken, { gift: 'worldlet', place: 'post', placeId: vid, confirm: true })).json()).toMatchObject({ sent: true, points: 49_990 });
    for (let i = 0; i < 5; i++) expect((await send(ama.sessionToken, { gift: 'thanks', place: 'post', placeId: vid })).json()).toMatchObject({ sent: true, points: 0 });
    expect((await send(ama.sessionToken, { gift: 'thanks', place: 'post', placeId: vid })).statusCode).toBe(429);
  });

  it('in G-YuhGo a room gift splits 50/50 between host and speaker; a named person gets it all; everyone in the call sees the moment', async () => {
    const host = await giver('host@example.com', 'host.h', { plan: 'pro' });
    const kofi = await giver('kofi@example.com', 'kofi.b');
    const ama = await giver('ama@example.com', 'ama.mensah', { spending: 10_000 });
    const rid = await room(host.userId, [kofi.userId, ama.userId]);
    const r = (await send(ama.sessionToken, { gift: 'wingmedal', place: 'group-call', placeId: rid, to: 'room', speakerId: kofi.userId })).json();
    expect(r).toMatchObject({ sent: true, to: [{ userId: host.userId, role: 'host' }, { userId: kofi.userId, role: 'speaker' }] });
    const half = Math.floor(r.points / 2);
    // Pro keeps 80%, Free 85%.
    expect((await balances(db, host.userId)).spending).toBe(Math.floor((r.points - half) * 0.8));
    expect((await balances(db, kofi.userId)).spending).toBe(Math.floor(half * 0.85));
    // Nobody speaking: the host gets it all.
    const solo = (await send(ama.sessionToken, { gift: 'wingmedal', place: 'group-call', placeId: rid, to: 'room' })).json();
    expect(solo.to).toEqual([{ userId: host.userId, role: 'host' }]);
    const named = (await send(ama.sessionToken, { gift: 'wingmedal', place: 'group-call', placeId: rid, to: kofi.userId })).json();
    expect(named.to).toEqual([{ userId: kofi.userId, role: null }]);
    const view = (await app.inject({ url: `/v1/go/rooms/${rid}`, headers: auth(kofi.sessionToken) })).json();
    expect(view.room?.gifts ?? view.gifts).toHaveLength(3);
    expect(JSON.stringify(view)).not.toMatch(/points|received/);
    // Not in the call: no gifts.
    const out = await giver('out@example.com', 'out.o', { spending: 10_000 });
    expect((await send(out.sessionToken, { gift: 'wingmedal', place: 'group-call', placeId: rid, to: 'room' })).statusCode).toBe(404);
  });

  it('a circle of gifts is held for a person; release gives the receiver points, return gives the giver back', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah', { spending: 10_000 });
    const kofi = await giver('kofi@example.com', 'kofi.b', { spending: 10_000 });
    const a = await glint(ama.userId);
    const k = await glint(kofi.userId);
    expect((await send(ama.sessionToken, { gift: 'wingmedal', place: 'post', placeId: k })).json()).toMatchObject({ held: false });
    const back = (await send(kofi.sessionToken, { gift: 'wingmedal', place: 'post', placeId: a })).json();
    expect(back).toMatchObject({ sent: true, held: true });
    const before = await balances(db, ama.userId);
    const staff = await staffer('staff@example.com');
    const held = (await app.inject({ url: '/internal/v1/gifts/held', headers: auth(staff.sessionToken) })).json();
    expect(held.items).toEqual([expect.objectContaining({ sendId: back.sendId, from: 'kofi.b', to: ['ama.mensah'], signals: ['circle'] })]);
    expect((await app.inject({ url: '/internal/v1/gifts/held', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/gifts/${back.sendId}/release`, headers: auth(staff.sessionToken) })).statusCode).toBe(200);
    expect((await balances(db, ama.userId)).spending).toBe(before.spending + Math.floor(back.points * 0.85));
    // Another held one, returned to the giver.
    const again = (await send(kofi.sessionToken, { gift: 'wingmedal', place: 'post', placeId: a })).json();
    const k0 = await balances(db, kofi.userId);
    await app.inject({ method: 'POST', url: `/internal/v1/gifts/${again.sendId}/return`, headers: auth(staff.sessionToken) });
    expect((await balances(db, kofi.userId)).spending).toBe(k0.spending + again.points);
  });
});

describe('The receiver\'s choice and cash-out', () => {
  it('Free and Plus keep gifts as points; Pro and above may choose cash', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah');
    expect((await app.inject({ method: 'POST', url: '/v1/me/gifts/choice', headers: auth(ama.sessionToken), payload: { choice: 'cash' } })).statusCode).toBe(422);
    await db.query("UPDATE users SET pass_plan = 'pro' WHERE id = $1", [ama.userId]);
    expect((await app.inject({ method: 'POST', url: '/v1/me/gifts/choice', headers: auth(ama.sessionToken), payload: { choice: 'cash' } })).json()).toEqual({ ok: true, choice: 'cash' });
    expect((await app.inject({ url: '/v1/me/points', headers: auth(ama.sessionToken) })).json()).toMatchObject({ plan: 'pro', giftChoice: 'cash', cashOut: { minimumPoints: 12000, pointsPer10Usd: 12000, open: true, thisMonth: null } });
  });

  it('cashes out only cashable points, on Pro and above, from $10, once a month', async () => {
    const ama = await giver('ama@example.com', 'ama.mensah', { plan: 'plus', spending: 50_000, cashable: 11_000 });
    const out = (pts: number) => app.inject({ method: 'POST', url: '/v1/me/points/cash-out', headers: auth(ama.sessionToken), payload: { points: pts } });
    expect((await out(12_000)).json().message).toMatch(/Pro and above/);
    await db.query("UPDATE users SET pass_plan = 'max', email_confirmed_at = now(), phone_confirmed_at = now() WHERE id = $1", [ama.userId]);
    expect((await out(9_999)).statusCode).toBe(422);
    expect((await out(10_000)).json().code).toBe('confirmNeeded');
    await db.query("UPDATE sessions SET confirmed_until = $2 WHERE user_id = $1", [ama.userId, new Date(clock.getTime() + 600_000).toISOString()]);
    // Activity points never count: only 11,000 are cashable.
    expect((await out(12_000)).statusCode).toBe(409);
    expect((await out(10_000)).json()).toMatchObject({ ok: true, points: 10_000, amountMinor: 1000, currency: 'USD', status: 'requested' });
    expect(await balances(db, ama.userId)).toEqual({ spending: 50_000, cashable: 1_000 });
    expect((await out(10_000)).json().message).toMatch(/this month/);
    openCountries = new Set();
    expect((await out(10_000)).json().message).toMatch(/isn’t open/);
  });
});
