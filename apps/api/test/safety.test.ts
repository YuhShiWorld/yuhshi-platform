/** W4.1 YuhSafe end to end: report, block, decide, tell, appeal (Master Blueprint Part XVIII, Community Guidelines). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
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

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider() },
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
  await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(who.sessionToken), payload: { country: 'NG' } });
  return who;
}
async function reviewer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{safety}', now())", [first.userId]);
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

describe('report and block (W4.1)', () => {
  it('a report hides the person at once, reaches the urgent queue, gets a decision, tells both sides, and can be appealed', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const rpt = newId('report');
    expect(await op(ama.sessionToken, 'report.filed', rpt, { subjectKind: 'person', username: '@Kofi.B', reason: 'threat', note: 'He said he would find me.', alsoBlock: true })).toMatchObject({ state: 'delivered' });

    // Hidden and blocked for Ama at once; Kofi can no longer reach her.
    expect((await db.query<{ subject_kind: string }>('SELECT subject_kind FROM hidden_items WHERE user_id = $1', [ama.userId])).map((r) => r.subject_kind)).toEqual(['person']);
    expect((await app.inject({ url: '/v1/blocks', headers: auth(ama.sessionToken) })).json().blocked).toMatchObject([{ userId: kofi.userId, username: 'kofi.b', displayName: 'kofi.b' }]);
    expect(await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { to: ama.userId })).toMatchObject({ state: 'failed', message: "This person isn't available." });
    // The username never stays in the log: the event names the person by id.
    expect((await readStream(db, rpt))[0]!.payload).toMatchObject({ userId: kofi.userId, subjectId: kofi.userId });
    expect(JSON.stringify((await readStream(db, rpt))[0]!.payload)).not.toContain('kofi.b');

    const ana = await reviewer('ana@yuhshi.com');
    expect((await app.inject({ url: '/internal/v1/whoami', headers: auth(ana.sessionToken) })).json()).toMatchObject({ staff: true, passkey: true, roles: ['safety'] });
    const queue = (await app.inject({ url: '/internal/v1/safety/queue', headers: auth(ana.sessionToken) })).json();
    expect(queue.items).toHaveLength(1);
    expect(queue.items[0]).toMatchObject({ id: rpt, queue: 'urgent', reason: 'threat', person: { username: 'kofi.b', earlierDecisions: 0 } });
    expect(JSON.stringify(queue)).not.toContain(ama.userId);
    expect(JSON.stringify(queue)).not.toContain('Real');

    const decided = await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'limit', rule: 'no-threats' } });
    expect(decided.statusCode).toBe(200);
    expect((await readStream(db, rpt)).map((e) => e.type)).toEqual(['report.filed', 'moderation.decided']);

    expect((await app.inject({ url: '/v1/reports', headers: auth(ama.sessionToken) })).json().reports[0]).toMatchObject({ status: 'decided', outcome: 'limit', words: 'We limited what they can do.' });
    const mine = (await app.inject({ url: '/v1/me/decisions', headers: auth(kofi.sessionToken) })).json();
    expect(mine.decisions[0]).toMatchObject({ outcome: 'limit', rule: 'no-threats', words: expect.stringMatching(/7 days/) });
    expect(mine.limit).toMatchObject({ outcome: 'limit' });
    expect(JSON.stringify(mine)).not.toContain(ama.userId);

    // Limit: no new contact with anyone for 7 days.
    const bea = await member('bea@example.com', 'bea.s');
    expect(await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { to: bea.userId })).toMatchObject({ state: 'failed', code: 'forbidden' });

    // Kofi appeals; the reviewer who decided cannot decide the appeal, a different one can.
    const apl = newId('appeal');
    expect(await op(kofi.sessionToken, 'appeal.filed', apl, { decisionId: decided.json().decisionId, note: 'It was a joke between friends.' })).toMatchObject({ state: 'delivered' });
    expect(await op(kofi.sessionToken, 'appeal.filed', newId('appeal'), { decisionId: decided.json().decisionId })).toMatchObject({ state: 'failed', code: 'conflict' });
    expect((await app.inject({ url: '/internal/v1/safety/appeals', headers: auth(ana.sessionToken) })).json().items).toEqual([]);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/appeals/${apl}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'overturned' } })).statusCode).toBe(403);
    const ben = await reviewer('ben@yuhshi.com');
    expect((await app.inject({ url: '/internal/v1/safety/appeals', headers: auth(ben.sessionToken) })).json().items).toMatchObject([{ id: apl, by: 'person', outcome: 'limit' }]);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/appeals/${apl}/decide`, headers: auth(ben.sessionToken), payload: { outcome: 'overturned' } })).statusCode).toBe(200);
    const after = (await app.inject({ url: '/v1/me/decisions', headers: auth(kofi.sessionToken) })).json();
    expect(after.limit).toBeNull();
    expect(after.decisions[0].appeal).toMatchObject({ status: 'decided', outcome: 'overturned' });
    expect(await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { to: bea.userId })).toMatchObject({ state: 'delivered' });
  });

  it('blocking is silent and both-ways, works by username, and can be undone', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    expect(await op(ama.sessionToken, 'block.added', newId('block'), { username: 'kofi.b' })).toMatchObject({ state: 'delivered' });
    expect(await op(ama.sessionToken, 'exchange.requested', newId('exchange'), { to: kofi.userId })).toMatchObject({ state: 'failed' });
    expect(await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { to: ama.userId })).toMatchObject({ state: 'failed', message: "This person isn't available." });
    expect((await app.inject({ url: '/v1/blocks', headers: auth(kofi.sessionToken) })).json().blocked).toEqual([]);
    expect(await op(ama.sessionToken, 'block.removed', newId('block'), { userId: kofi.userId })).toMatchObject({ state: 'delivered' });
    expect(await op(kofi.sessionToken, 'exchange.requested', newId('exchange'), { to: ama.userId })).toMatchObject({ state: 'delivered' });
    // Same words for an unknown username, so nobody can test whether a name exists by blocking it.
    expect(await op(ama.sessionToken, 'block.added', newId('block'), { username: 'nobody.here' })).toMatchObject({ state: 'failed', code: 'notFound' });
    expect(await op(ama.sessionToken, 'block.added', newId('block'), { userId: ama.userId })).toMatchObject({ state: 'failed' });
  });

  it('refuses bad reports and limits floods, without losing them', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await member('kofi@example.com', 'kofi.b');
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'kofi.b', reason: 'made-up' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'ama.mensah', reason: 'spam' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'kofi.b', reason: 'spam', note: 'x'.repeat(1001) })).toMatchObject({ state: 'failed' });
    for (let i = 0; i < 20; i++) expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'message', subjectId: newId('message'), username: 'kofi.b', reason: 'spam' })).toMatchObject({ state: 'delivered' });
    // The 21st waits (needs attention) instead of being lost; it goes through later.
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'kofi.b', reason: 'spam' })).toMatchObject({ state: 'needs-attention', code: 'rateLimited' });
  });

  it('reports from a video name its creator or someone taking part in it, and nobody else (owner, 2026-12-11)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const bea = await member('bea@example.com', 'bea.s');
    const dan = await member('dan@example.com', 'dan.o');
    const vid = newId('video');
    await db.query(
      `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, seconds, width, height, copies, created_at)
       VALUES ($1, $2, 'glints', 'posted', 'everyone', 'everyone', 10, 720, 1280, '{}', $3)`,
      [vid, kofi.userId, clock.toISOString()],
    );
    await db.query("INSERT INTO video_comments (id, video_id, user_id, words, status, at) VALUES ($1, $2, $3, 'Hello', 'shown', $4)", [newId('comment'), vid, bea.userId, clock.toISOString()]);
    await db.query("INSERT INTO video_comments (id, video_id, user_id, words, status, at) VALUES ($1, $2, $3, 'Waiting', 'waiting', $4)", [newId('comment'), vid, dan.userId, clock.toISOString()]);
    const from = { kind: 'post', id: vid };

    // Quick check for the form: the creator and Bea take part; Dan's comment waits, so only Kofi (the creator) sees it.
    const taking = async (t: string, u: string) => (await app.inject({ url: `/v1/videos/${vid}/taking-part?username=${u}`, headers: auth(t) })).json().taking;
    expect(await taking(ama.sessionToken, 'kofi.b')).toBe(true);
    expect(await taking(ama.sessionToken, '@Bea.S')).toBe(true);
    expect(await taking(ama.sessionToken, 'dan.o')).toBe(false);
    expect(await taking(ama.sessionToken, 'nobody.here')).toBe(false);
    expect(await taking(kofi.sessionToken, 'dan.o')).toBe(true);

    // The creator: the video is reported and hidden with them.
    const one = newId('report');
    expect(await op(ama.sessionToken, 'report.filed', one, { subjectKind: 'post', subjectId: vid, userId: kofi.userId, reason: 'hate', from })).toMatchObject({ state: 'delivered' });
    // Someone else taking part: reported as a person, with the video noted; the creator's video stays.
    const two = newId('report');
    expect(await op(ama.sessionToken, 'report.filed', two, { subjectKind: 'person', username: 'bea.s', reason: 'harassment', from })).toMatchObject({ state: 'delivered' });
    const rows = await db.query<{ id: string; subject_kind: string; target_id: string; from_kind: string; from_id: string }>('SELECT id, subject_kind, target_id, from_kind, from_id FROM reports WHERE reporter_id = $1', [ama.userId]);
    expect(rows.find((r) => r.id === one)).toMatchObject({ subject_kind: 'post', target_id: kofi.userId, from_kind: 'post', from_id: vid });
    expect(rows.find((r) => r.id === two)).toMatchObject({ subject_kind: 'person', target_id: bea.userId, from_kind: 'post', from_id: vid });

    // Not taking part: refused with a pointer to Report someone, so a stranger can't be reported from this video.
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'dan.o', reason: 'spam', from })).toMatchObject({ state: 'failed', code: 'notTakingPart', message: expect.stringMatching(/Report someone in Safety/) });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'nobody.here', reason: 'spam', from })).toMatchObject({ state: 'failed', code: 'notFound' });
    // The video itself can only be reported as its creator's.
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'post', subjectId: vid, userId: bea.userId, reason: 'spam', from })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'bea.s', reason: 'spam', from: { kind: 'post', id: newId('video') } })).toMatchObject({ state: 'failed', code: 'notFound' });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'bea.s', reason: 'spam', from: { kind: 'game', id: vid } })).toMatchObject({ state: 'failed' });

    // The reviewer sees where it came from.
    const ana = await reviewer('ana@yuhshi.com');
    const queue = (await app.inject({ url: '/internal/v1/safety/queue', headers: auth(ana.sessionToken) })).json();
    expect(queue.items.find((i: { id: string }) => i.id === two)).toMatchObject({ subjectKind: 'person', from: { kind: 'post', id: vid } });
  });

  it('a report from a YuhShi names only the other person in it', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await member('bea@example.com', 'bea.s');
    const xch = newId('exchange');
    await db.query("INSERT INTO exchanges (id, asker_id, partner_id, status, length, matching, created_at, due_at) VALUES ($1, $2, $3, 'completed', 'short', 'surprise-me', $4, $4)", [xch, ama.userId, kofi.userId, clock.toISOString()]);
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'kofi.b', reason: 'scam', from: { kind: 'exchange', id: xch } })).toMatchObject({ state: 'delivered' });
    expect(await op(ama.sessionToken, 'report.filed', newId('report'), { subjectKind: 'person', username: 'bea.s', reason: 'scam', from: { kind: 'exchange', id: xch } })).toMatchObject({ state: 'failed', code: 'notTakingPart' });
  });

  it('a suspended person can still read, report, block and appeal, but nothing else', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const rpt = newId('report');
    await op(ama.sessionToken, 'report.filed', rpt, { subjectKind: 'person', username: 'kofi.b', reason: 'scam' });
    const ana = await reviewer('ana@yuhshi.com');
    const d = (await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'suspension', rule: 'no-scams' } })).json();
    expect(await op(kofi.sessionToken, 'phrase.saved', newId('phrase'), { text: 'Akwaaba' })).toMatchObject({ state: 'failed', code: 'forbidden' });
    expect(await op(kofi.sessionToken, 'block.added', newId('block'), { username: 'ama.mensah' })).toMatchObject({ state: 'delivered' });
    expect(await op(kofi.sessionToken, 'appeal.filed', newId('appeal'), { decisionId: d.decisionId })).toMatchObject({ state: 'delivered' });
    // After 30 days the suspension ends by itself; appeals close after 30 days too.
    clock = new Date(clock.getTime() + 31 * 24 * 60 * 60 * 1000);
    const kofiAgain = await signIn('kofi@example.com');
    const amaAgain = await signIn('ama@example.com');
    expect(await op(kofiAgain.sessionToken, 'phrase.saved', newId('phrase'), { text: 'Akwaaba' })).toMatchObject({ state: 'delivered' });
    expect(await op(amaAgain.sessionToken, 'appeal.filed', newId('appeal'), { decisionId: d.decisionId })).toMatchObject({ state: 'failed', message: expect.stringMatching(/30 days/) });
  });

  it('keeps the review queue private and never lets anyone decide their own case', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    expect((await app.inject({ url: '/internal/v1/safety/queue', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    const ana = await reviewer('ana@yuhshi.com');
    expect((await app.inject({ url: '/internal/v1/safety/queue', headers: auth(ana.emailToken) })).statusCode).toBe(403);
    const rpt = newId('report');
    await op(ama.sessionToken, 'report.filed', rpt, { subjectKind: 'person', userId: ana.userId, reason: 'harassment' });
    expect((await app.inject({ url: '/internal/v1/safety/queue', headers: auth(ana.sessionToken) })).json().items).toEqual([]);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'no-breach', rule: 'no-harassment' } })).statusCode).toBe(403);
    const ben = await reviewer('ben@yuhshi.com');
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ben.sessionToken), payload: { outcome: 'banned', rule: 'no-harassment' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ben.sessionToken), payload: { outcome: 'reminder', rule: 'Be nicer please' } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ben.sessionToken), payload: { outcome: 'no-breach', rule: 'no-harassment' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ben.sessionToken), payload: { outcome: 'reminder', rule: 'no-harassment' } })).statusCode).toBe(409);
    // "No breach" is not shown as a decision about the person; the reporter is told and may appeal.
    expect((await app.inject({ url: '/v1/me/decisions', headers: auth(ana.sessionToken) })).json().decisions).toEqual([]);
    expect((await app.inject({ url: '/v1/reports', headers: auth(ama.sessionToken) })).json().reports[0]).toMatchObject({ outcome: 'no-breach', words: expect.stringMatching(/stay hidden/) });
  });

  it('closing an account takes two people, then has no end date', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const kofi = await member('kofi@example.com', 'kofi.b');
    const rpt = newId('report');
    await op(ama.sessionToken, 'report.filed', rpt, { subjectKind: 'person', username: 'kofi.b', reason: 'child-safety' });
    const ana = await reviewer('ana@yuhshi.com');
    const d = (await app.inject({ method: 'POST', url: `/internal/v1/safety/reports/${rpt}/decide`, headers: auth(ana.sessionToken), payload: { outcome: 'removal', rule: 'never-allowed' } })).json();
    // Paused at once; closed only when someone else agrees.
    expect(d).toMatchObject({ outcome: 'suspension', until: expect.any(String) });
    expect((await app.inject({ url: '/internal/v1/safety/closings', headers: auth(ana.sessionToken) })).json().items).toEqual([]);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/closings/${d.decisionId}`, headers: auth(ana.sessionToken), payload: { yes: true } })).statusCode).toBe(403);
    const ben = await reviewer('ben@yuhshi.com');
    expect((await app.inject({ url: '/internal/v1/safety/closings', headers: auth(ben.sessionToken) })).json().items).toMatchObject([{ id: d.decisionId, rule: 'never-allowed', person: { username: 'kofi.b' } }]);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/safety/closings/${d.decisionId}`, headers: auth(ben.sessionToken), payload: { yes: true } })).statusCode).toBe(200);
    clock = new Date(clock.getTime() + 20 * 24 * 60 * 60 * 1000);
    expect(await op(kofi.sessionToken, 'phrase.saved', newId('phrase'), { text: 'Akwaaba' })).toMatchObject({ state: 'failed', message: expect.stringMatching(/can't do this now/) });
    expect((await app.inject({ url: '/v1/me/decisions', headers: auth(kofi.sessionToken) })).json().limit).toEqual({ outcome: 'removal', until: null });
  });
});

describe('violations from a report (registers/violations.v1.json)', () => {
  const post = (w: { sessionToken: string }, url: string, payload: object = {}) => app.inject({ method: 'POST', url, headers: auth(w.sessionToken), payload });
  const get = async (w: { sessionToken: string }, url: string) => (await app.inject({ url, headers: auth(w.sessionToken) })).json();
  async function kin(...people: Array<{ sessionToken: string }>) {
    const id = (await get(people[0]!, '/v1/kin')).groups[0].id as string;
    for (const p of people) await post(p, `/v1/kin/${id}/join`);
    return id;
  }

  it('takes the post away for everyone, answers all who reported it, counts once, and an appeal brings it back', async () => {
    const [ama, kofi, esi] = [await member('ama@example.com', 'ama.mensah'), await member('kofi@example.com', 'kofi.b'), await member('esi@example.com', 'esi.k')];
    const group = await kin(ama, kofi, esi);
    const pid = (await post(kofi, `/v1/kin/${group}/posts`, { body: 'Buy my cheap watches' })).json().id;
    for (const w of [ama, esi]) expect((await post(w, `/v1/kin/${group}/posts/${pid}/report`, { reason: 'spam' })).statusCode).toBe(200);
    const [ana, ben] = [await reviewer('ana@yuhshi.com'), await reviewer('ben@yuhshi.com')];
    const queue = (await get(ana, '/internal/v1/safety/queue')).items;
    expect(queue).toHaveLength(2);
    // The reviewer sees what the person will get before deciding.
    expect((await get(ana, `/internal/v1/safety/reports/${queue[0].id}/brings`)).brings).toMatchObject({ 'no-spam': { outcome: 'warning', number: 1 }, 'no-scams': { outcome: 'limit', days: 30 }, 'never-allowed': { closing: true } });
    const d = (await post(ana, `/internal/v1/safety/reports/${queue[0].id}/decide`, { outcome: 'violation', rule: 'no-spam' })).json();
    expect(d).toMatchObject({ ok: true, outcome: 'warning' });
    expect((await get(ana, '/internal/v1/safety/queue')).items).toEqual([]);
    for (const w of [ama, esi]) expect((await get(w, '/v1/reports')).reports[0]).toMatchObject({ status: 'decided', outcome: 'warning' });
    const seenBy = async (w: { sessionToken: string }) => ((await get(w, `/v1/kin/${group}/posts`)).posts as Array<{ id: string; removed: boolean }>).find((p) => p.id === pid);
    expect(await seenBy(kofi)).toBeUndefined();
    expect((await get(kofi, '/v1/me/decisions')).decisions).toMatchObject([{ id: d.decisionId, taken: true, what: 'kin-post', its: 'Buy my cheap watches', number: 1 }]);

    const apl = newId('appeal');
    expect(await op(kofi.sessionToken, 'appeal.filed', apl, { decisionId: d.decisionId })).toMatchObject({ state: 'delivered' });
    expect((await post(ana, `/internal/v1/safety/appeals/${apl}/decide`, { outcome: 'overturned' })).statusCode).toBe(403);
    expect((await post(ben, `/internal/v1/safety/appeals/${apl}/decide`, { outcome: 'overturned' })).statusCode).toBe(200);
    expect(await seenBy(kofi)).toMatchObject({ body: 'Buy my cheap watches', removed: false });
    expect(await get(kofi, '/v1/me/decisions')).toMatchObject({ standing: 'good', counts: {}, decisions: [{ reversed: true }] });
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind IN ('violation', 'appeal-answered')", [kofi.userId])).map((x) => x.kind).sort()).toEqual(['appeal-answered', 'violation']);
  });

  it('gives a person the words that wait: cleared, kept covered, or a violation', async () => {
    const [ama, kofi] = [await member('ama@example.com', 'ama.mensah'), await member('kofi@example.com', 'kofi.b')];
    const group = await kin(ama, kofi);
    const write = async (body: string) => (await post(kofi, `/v1/kin/${group}/posts`, { body })).json().id as string;
    const [threat, insult, other] = [await write('I will find you and hurt you'), await write('You are an idiot'), await write('Shut up, you loser')];
    const ana = await reviewer('ana@yuhshi.com');
    const words = async () => (await get(ana, '/internal/v1/safety/words')).items as Array<Record<string, any>>;
    // The most serious first, with what it would bring.
    expect((await words()).map((x) => [x.id, x.level])).toEqual([[threat, 3], [insult, 2], [other, 2]]);
    expect((await words())[0]).toMatchObject({ held: true, guideline: 'no-threats', brings: { outcome: 'limit', limits: ['live', 'messages'] } });
    const seen = async (id: string) => ((await get(ama, `/v1/kin/${group}/posts`)).posts as Array<Record<string, any>>).find((p) => p.id === id);
    expect(await seen(threat)).toMatchObject({ body: '' });
    await post(ana, `/internal/v1/safety/words/kin-post/${threat}`, { did: 'clear' });
    expect(await seen(threat)).toMatchObject({ body: 'I will find you and hurt you', kindWords: { state: 'clear' } });
    await post(ana, `/internal/v1/safety/words/kin-post/${insult}`, { did: 'keep' });
    expect(await seen(insult)).toMatchObject({ kindWords: { state: 'breaks' } });
    expect((await post(ana, `/internal/v1/safety/words/kin-post/${other}`, { did: 'violation' })).json()).toMatchObject({ outcome: 'warning', number: 1 });
    expect(await seen(other)).toBeUndefined();
    expect(await words()).toEqual([]);
    expect((await post(ana, `/internal/v1/safety/words/kin-post/${other}`, { did: 'clear' })).statusCode).toBe(409);
    expect((await db.query<{ kind: string }>("SELECT kind FROM notifications WHERE user_id = $1 AND kind = 'words-cleared'", [kofi.userId]))).toHaveLength(1);
  });

  it('never lets a name hurt someone', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    expect((await post(ama, '/v1/me/names', { displayName: 'You idiot' })).json()).toMatchObject({ ok: false, field: 'displayName' });
  });
});
