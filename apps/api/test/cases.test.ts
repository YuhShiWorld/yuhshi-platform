/** Cases from outside the in-app reports (W4): mail, copyright, trademark, brand and username review. */
/** W4.1 YuhSafe end to end: report, block, decide, tell, appeal (Master Blueprint Part XVIII, Community Guidelines). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { createHmac } from 'node:crypto';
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
let clock = new Date('2026-12-01T10:00:00.000Z');
let vault: MemoryVault;

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  vault = new MemoryVault();
  await vault.put('mail-inbound-secret', 'test-mail-secret');
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() },
    vault,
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
async function reviewer(email: string, role = 'safety') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())', [first.userId, [role]]);
  return { userId: first.userId, sessionToken: done.sessionToken as string, emailToken: first.sessionToken };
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

const signed = (body: Record<string, unknown>, secret = 'test-mail-secret') => ({ 'x-yuhshi-signature': createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex') });
const inbound = (body: Record<string, unknown>, secret?: string) => app.inject({ method: 'POST', url: '/internal/v1/mail/inbound', headers: signed(body, secret), payload: body });
const notice = (payload: Record<string, unknown>) => app.inject({ method: 'POST', url: '/v1/legal/notices', payload });
const copyright = { kind: 'copyright-notice', work: 'My photograph "Lagos Dawn" (2025)', where: '@kofi.b', name: 'Ada Obi', email: 'ada@studio.example', goodFaith: true, accurate: true, signature: 'Ada Obi' };

describe('mail into cases', () => {
  it('opens a case for each YuhShi address, urgent when the words say so, and drops anything unsigned or unknown', async () => {
    const mailIn = { to: 'Safety@yuhshi.com', from: 'worried@example.com', subject: 'A child is in danger', text: 'Please help, someone is threatening a child.', attachments: [{}, {}] };
    const r = await inbound(mailIn);
    expect(r.statusCode).toBe(202);
    expect((await inbound(mailIn, 'wrong')).statusCode).toBe(404);
    expect((await inbound({ to: 'random@yuhshi.com', text: 'hi' })).json()).toEqual({ ok: true });
    await inbound({ to: 'lawenforcement@cruxomni.com', from: 'officer@police.example', subject: 'Records request', text: 'Subpoena attached.' });
    const ana = await reviewer('ana@yuhshi.com');
    const items = (await app.inject({ url: '/internal/v1/cases?role=safety', headers: auth(ana.sessionToken) })).json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'safety-mail', urgent: true, contact: 'worried@example.com', details: { subject: 'A child is in danger', attachments: 2 } });
    // Law-enforcement mail is for legal reviewers only.
    expect(JSON.stringify(items)).not.toContain('Subpoena');
    const lee = await reviewer('lee@yuhshi.com', 'legal');
    const legal = (await app.inject({ url: '/internal/v1/cases?role=legal', headers: auth(lee.sessionToken) })).json().items;
    expect(legal.map((i: { kind: string }) => i.kind)).toEqual(['law-enforcement']);
    expect(legal[0].outcomes).toContain('asked-for-valid-process');
  });
});

describe('copyright notices and counter-notices (G6)', () => {
  it('withholds the named photo, tells the member, and puts it back after a counter-notice and the wait', async () => {
    const kofi = await member('kofi@example.com', 'kofi.b');
    const photo = newId('photo');
    await db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, sizes, bytes, created_at) VALUES ($1, $2, 'profile', 'shown', $3, '512', 10, now())", [photo, kofi.userId, `photos/${kofi.userId}/${photo}/`]);
    // Missing statements are refused with the field to fix.
    expect((await notice({ ...copyright, goodFaith: false })).json()).toMatchObject({ field: 'goodFaith' });
    const filed = (await notice({ ...copyright, where: `@kofi.b ${photo}` })).json();
    expect(filed.caseId).toMatch(/^cas_/);
    // Same answer when the place named does not exist.
    expect((await notice({ ...copyright, where: '@nobody.here' })).statusCode).toBe(201);

    const lee = await reviewer('lee@yuhshi.com', 'legal');
    const items = (await app.inject({ url: '/internal/v1/cases?role=legal', headers: auth(lee.sessionToken) })).json().items;
    const mine = items.find((i: { id: string }) => i.id === filed.caseId);
    expect(mine).toMatchObject({ kind: 'copyright-notice', memberFound: true, repeatInfringer: false });
    expect(items.find((i: { id: string }) => i.id !== filed.caseId)).toMatchObject({ memberFound: false });
    expect((await app.inject({ method: 'POST', url: `/internal/v1/cases/${filed.caseId}/decide`, headers: auth(lee.sessionToken), payload: { outcome: 'banned' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/cases/${filed.caseId}/decide`, headers: auth(lee.sessionToken), payload: { outcome: 'removed' } })).statusCode).toBe(200);
    expect((await db.query<{ status: string }>('SELECT status FROM profile_photos WHERE id = $1', [photo]))[0]!.status).toBe('withheld');

    // Kofi sees the decision and answers it.
    const decisions = (await app.inject({ url: '/v1/me/decisions', headers: auth(kofi.sessionToken) })).json().decisions;
    expect(decisions[0]).toMatchObject({ outcome: 'warning', rule: 'intellectual-property', track: 'copyright', number: 1, what: 'photo', taken: true });
    const counter = { decisionId: decisions[0].id, name: 'Kofi Boateng', email: 'kofi@example.com', mistake: true, consent: true, signature: 'Kofi Boateng', explanation: 'I took this photo myself.' };
    expect((await app.inject({ method: 'POST', url: '/v1/legal/counter-notices', headers: auth(kofi.sessionToken), payload: { ...counter, consent: false } })).statusCode).toBe(422);
    const ans = (await app.inject({ method: 'POST', url: '/v1/legal/counter-notices', headers: auth(kofi.sessionToken), payload: counter })).json();
    const lea = await reviewer('lea@yuhshi.com', 'legal');
    const decided = (await app.inject({ method: 'POST', url: `/internal/v1/cases/${ans.caseId}/decide`, headers: auth(lea.sessionToken), payload: { outcome: 'restore-after-wait' } })).json();
    // Ten business days from Tuesday 1 December 2026: Tuesday 15 December.
    expect(decided.actAt).toBe('2026-12-15T10:00:00.000Z');
    expect(await app.jobs.caseTimers()).toEqual({ restored: 0, deleted: 0 });
    clock = new Date('2026-12-15T11:00:00.000Z');
    expect(await app.jobs.caseTimers()).toMatchObject({ restored: 1 });
    expect((await db.query<{ status: string }>('SELECT status FROM profile_photos WHERE id = $1', [photo]))[0]!.status).toBe('shown');
    expect((await app.inject({ url: '/v1/me/decisions', headers: auth(kofi.sessionToken) })).json().decisions[0].until).toBeUndefined();
  });
  it('limits notices per email each day and never lets a reviewer decide a case about themselves', async () => {
    for (let i = 0; i < 5; i += 1) expect((await notice({ ...copyright, where: `@someone${i}` })).statusCode).toBe(201);
    expect((await notice(copyright)).statusCode).toBe(429);
    const lee = await reviewer('lee@yuhshi.com', 'legal');
    await db.query("INSERT INTO usernames (name, owner_id, status, claimed_at) VALUES ('lee.legal', $1, 'current', now())", [lee.userId]);
    const about = (await app.inject({ method: 'POST', url: '/v1/legal/notices', payload: { ...copyright, email: 'other@studio.example', where: '@lee.legal' } })).json();
    expect((await app.inject({ url: '/internal/v1/cases?role=legal', headers: auth(lee.sessionToken) })).json().items.some((i: { id: string }) => i.id === about.caseId)).toBe(false);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/cases/${about.caseId}/decide`, headers: auth(lee.sessionToken), payload: { outcome: 'no-breach' } })).statusCode).toBe(403);
    // Safety reviewers cannot open legal cases.
    const ana = await reviewer('ana@yuhshi.com');
    expect((await app.inject({ method: 'POST', url: `/internal/v1/cases/${about.caseId}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'no-breach' } })).statusCode).toBe(404);
  });
});

describe('trademark claims, brand reports and username review', () => {
  it('holds a claimed username for its owner and keeps look-alike names for a person to allow', async () => {
    const tm = (await notice({ kind: 'trademark-claim', mark: 'Lagos Lens', registration: 'NG/TM/2024/1234', country: 'NG', where: '@lagoslens', name: 'Lagos Lens Ltd', email: 'legal@lagoslens.example', signature: 'B. Ade' })).json();
    const lee = await reviewer('lee@yuhshi.com', 'legal');
    await app.inject({ method: 'POST', url: `/internal/v1/cases/${tm.caseId}/decide`, headers: auth(lee.sessionToken), payload: { outcome: 'name-held-for-owner' } });
    const ama = await member('ama@example.com', 'ama.mensah');
    expect((await app.inject({ url: '/v1/usernames/check?name=lagoslens', headers: auth(ama.sessionToken) })).json()).toMatchObject({ free: false, reason: 'taken' });
    expect((await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(ama.sessionToken), payload: { username: 'lagoslens' } })).statusCode).toBe(409);

    expect((await notice({ kind: 'brand-report', where: '@yuhshi.helpdesk', what: 'Says it is YuhShi support and asks for codes', email: 'me@example.com' })).statusCode).toBe(201);

    const kofi = await signIn('kofi@example.com');
    const review = await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(kofi.sessionToken), payload: { username: 'yuhsh1' } });
    expect(review.json().message).toMatch(/check this username/);
    const ana = await reviewer('ana@yuhshi.com');
    const items = (await app.inject({ url: '/internal/v1/cases?role=safety', headers: auth(ana.sessionToken) })).json().items;
    const nameCase = items.find((i: { kind: string }) => i.kind === 'name-review');
    expect(items.map((i: { kind: string }) => i.kind).sort()).toEqual(['brand-report', 'name-review']);
    await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(kofi.sessionToken), payload: { username: 'yuhsh1' } });
    expect((await app.inject({ url: '/internal/v1/cases?role=safety', headers: auth(ana.sessionToken) })).json().items).toHaveLength(2);
    await app.inject({ method: 'POST', url: `/internal/v1/cases/${nameCase.id}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'allowed' } });
    expect((await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(kofi.sessionToken), payload: { username: 'yuhsh1' } })).statusCode).toBe(200);
  });
});

describe('shared-phone sign-in', () => {
  it('ends the session after 12 hours and the web cookie when the browser closes; own phones keep 30 days', async () => {
    await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com', shared: true } });
    const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
    const done = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token, cookie: true } });
    expect(done.json().shared).toBe(true);
    expect(String(done.headers['set-cookie'])).not.toMatch(/Max-Age/);
    const row = (await db.query<{ expires_at: Date; shared: boolean }>('SELECT expires_at, shared FROM sessions WHERE id = $1', [done.json().sessionId]))[0]!;
    expect(row.shared).toBe(true);
    expect(new Date(row.expires_at).getTime() - clock.getTime()).toBe(12 * 60 * 60 * 1000);
    await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'kofi@example.com' } });
    const own = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token: mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!, cookie: true } });
    expect(own.json().shared).toBe(false);
    expect(String(own.headers['set-cookie'])).toMatch(/Max-Age=2592000/);
  });
});
