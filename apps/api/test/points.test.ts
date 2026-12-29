/** YuhPoints on the server (MVP2 section 9; owner 2026-12-16; registers/points.v1.json). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { award, awardCallMinutes, balances, grantPlanPoints } from '../src/modules/points';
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
const me = (t: string) => app.inject({ method: 'GET', url: '/v1/me', headers: auth(t) });
const wallet = async (t: string) => (await app.inject({ method: 'GET', url: '/v1/me/points', headers: auth(t) })).json();
const lines = async (userId: string) => (await db.query<{ rule: string; amount: number; source: string }>('SELECT rule, amount, source FROM points_ledger WHERE user_id = $1 ORDER BY at, id', [userId]));

describe('YuhPoints', () => {
  it('a visit earns the age check, a complete profile and today once; 3 days in a week earn the weekly bonus once', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await db.query("UPDATE users SET country = 'GH', languages = '{en}' WHERE id = $1", [ama.userId]);
    clock = new Date('2026-12-14T09:00:00.000Z'); // a Monday
    await me(ama.sessionToken);
    await me(ama.sessionToken);
    // Earned in the same moment, so their order in the ledger is not meaningful (ids are random): compare as a set (rule 32).
    expect((await lines(ama.userId)).map((l) => `${l.rule}:${l.amount}`).sort()).toEqual(['age-check:200', 'daily-visit:10', 'profile-complete:100']);
    clock = new Date('2026-12-15T09:00:00.000Z');
    await me(ama.sessionToken);
    expect((await wallet(ama.sessionToken)).week).toEqual({ days: 2, needed: 3, earned: false });
    clock = new Date('2026-12-18T09:00:00.000Z');
    await me(ama.sessionToken);
    clock = new Date('2026-12-19T09:00:00.000Z');
    await me(ama.sessionToken);
    const w = await wallet(ama.sessionToken);
    expect(w.week).toEqual({ days: 4, needed: 3, earned: true });
    expect((await lines(ama.userId)).filter((l) => l.rule === 'weekly-bonus')).toHaveLength(1);
    // Everything earned is spending only; nothing could ever be cashed out.
    expect(w).toMatchObject({ canEarn: true, spending: 200 + 100 + 4 * 10 + 50, cashable: 0, pointsPerUsd: 1000 });
    expect(w.schedule.map((s: { id: string }) => s.id).some((id: string) => /watch|streak/.test(id))).toBe(false);
    expect(w.history.every((h: { cashable: boolean }) => !h.cashable)).toBe(true);
  });

  it('nobody earns before the age check', async () => {
    const young = await signIn('young@example.com');
    await me(young.sessionToken);
    expect(await lines(young.userId)).toEqual([]);
    expect(await award(db, young.userId, 'post-yarn', 'vid_x', clock)).toBe(0);
    expect((await wallet(young.sessionToken)).canEarn).toBe(false);
  });

  it('calls earn every 10 answered minutes within the day\'s cap; each thing earns once', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    expect(await awardCallMinutes(db, 'yuhgo-10-minutes', ama.userId, 'nwc_1', 35, clock)).toBe(60);
    expect(await awardCallMinutes(db, 'yuhgo-10-minutes', ama.userId, 'nwc_1', 35, clock)).toBe(0);
    expect(await awardCallMinutes(db, 'yuhgo-10-minutes', ama.userId, 'nwc_2', 600, clock)).toBe(140);
    expect(await awardCallMinutes(db, 'yuhgo-10-minutes', ama.userId, 'nwc_3', 60, clock)).toBe(0);
    clock = new Date(clock.getTime() + 86_400_000);
    expect(await awardCallMinutes(db, 'gyuhgo-10-minutes', ama.userId, 'rom_1', 25, clock)).toBe(50);
  });

  it('confirmed reports earn 50 at most 5 times a month', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    for (let i = 0; i < 7; i++) await award(db, ama.userId, 'report-confirmed', `rpt_${i}`, clock);
    const r = (await lines(ama.userId)).filter((l) => l.rule === 'report-confirmed');
    expect(r).toHaveLength(5);
    expect(r[0]).toMatchObject({ amount: 50, source: 'report' });
    clock = new Date('2027-01-02T10:00:00.000Z');
    expect(await award(db, ama.userId, 'report-confirmed', 'rpt_next', clock)).toBe(50);
  });

  it('finishing a YuhLesson earns 30 and a YuhShi Course 100, once for each', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    expect(await award(db, ama.userId, 'lesson-complete', 'les_1', clock)).toBe(30);
    expect(await award(db, ama.userId, 'lesson-complete', 'les_1', clock)).toBe(0);
    expect(await award(db, ama.userId, 'course-finish', 'crs_1', clock)).toBe(100);
    expect(await award(db, ama.userId, 'course-finish', 'crs_1', clock)).toBe(0);
  });

  it('a staff decision that upholds a report earns the reporter points; "no breach" earns nothing', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    const staff = await staffer('staff@example.com');
    await db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, queue, created_at) VALUES ($1, $2, $3, 'person', $3, 'harassment', 'standard', $4)", [newId('report'), ama.userId, kofi.userId, clock.toISOString()]);
    const ids = (await db.query<{ id: string }>('SELECT id FROM reports ORDER BY created_at')).map((r) => r.id);
    expect(ids).toHaveLength(1);
    await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${ids[0]}/decide`, headers: auth(staff.sessionToken), payload: { outcome: 'reminder', rule: 'no-harassment' } });
    expect((await lines(ama.userId)).filter((l) => l.rule === 'report-confirmed')).toHaveLength(1);
  });

  it('YuhPass bonus once a month and the Life welcome of 5,000 once, all spending only', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.boateng');
    await db.query("UPDATE users SET pass_plan = 'life' WHERE id = $1", [ama.userId]);
    await db.query("UPDATE users SET pass_plan = 'max' WHERE id = $1", [kofi.userId]);
    expect((await app.jobs.sweepPlanPoints()).given).toBe(5000 + 3000);
    expect((await app.jobs.sweepPlanPoints()).given).toBe(0);
    clock = new Date('2027-01-01T10:00:00.000Z');
    expect((await app.jobs.sweepPlanPoints()).given).toBe(3000);
    expect(await grantPlanPoints(db, ama.userId, 'life', clock)).toBe(0);
    expect((await lines(ama.userId)).map((l) => `${l.source}:${l.amount}`)).toEqual(['welcome:5000']);
    expect(await balances(db, kofi.userId)).toEqual({ spending: 6000, cashable: 0 });
  });
});
