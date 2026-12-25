/** W6.4 video turns: intake, cleaning, frame scan, who may watch, 90-day rule (registers/exchanges.v1.json video). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
async function op(token: string, type: string, subject: string, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/ops',
    headers: auth(token),
    payload: { ops: [{ opId: newId('operation'), type, subject, occurredAt: clock.toISOString(), payload }] },
  });
  return res.json().results[0] as { state: string; code?: string; message?: string };
}


async function mine(token: string) {
  return (await app.inject({ method: 'GET', url: '/v1/exchanges', headers: auth(token) })).json().exchanges as Array<Record<string, any>>;
}
async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function paired() {
  const ama = await member('ama@example.com', 'ama.mensah');
  const ana = await member('ana@example.com', 'ana.souza');
  await inCountry(ama.sessionToken, 'NG');
  await inCountry(ana.sessionToken, 'BR');
  const a = newId('exchange');
  await op(ama.sessionToken, 'exchange.requested', a, {});
  clock = new Date(clock.getTime() + 1000);
  await op(ana.sessionToken, 'exchange.requested', newId('exchange'), {});
  await app.jobs.pairExchanges();
  // Two people who already know each other: video is open between them (registers/meeting.v1.json).
  for (const [me, other] of [[ama, ana], [ana, ama]] as const) await db.query('INSERT INTO keep_in_touch (user_id, other_id, exchange_id, at) VALUES ($1, $2, $3, $4)', [me.userId, other.userId, a, clock.toISOString()]);
  return { ama, ana, a };
}


const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name));
const send = (token: string, a: string, bytes: Uint8Array | Buffer, type = 'application/octet-stream') =>
  app.inject({ method: 'POST', url: `/v1/exchanges/${a}/video`, headers: { ...auth(token), 'content-type': type }, payload: Buffer.from(bytes) });

describe('video and sign-language turns (W6.4, L27)', () => {
  it('cleans a video, checks its frames before the other person sees it, and keeps it with the 90-day rule', async () => {
    const { ama, ana, a } = await paired();
    const kofi = await member('kofi@example.com', 'kofi.b');
    // Not a video, and longer than three minutes: refused with the reason.
    expect((await send(ama.sessionToken, a, Buffer.from('this is not a video at all'))).json()).toMatchObject({ ok: false, code: 'invalid' });
    expect((await send(ama.sessionToken, a, fixture('long.mp4'))).json()).toMatchObject({ ok: false, code: 'invalid', message: expect.stringContaining('under 3 minutes') });
    // A portrait phone video with a location and a title: kept upright and clean.
    const v = (await send(ama.sessionToken, a, fixture('portrait.mp4'), 'video/mp4')).json();
    expect(v).toMatchObject({ ok: true, status: 'checking', seconds: 3, id: expect.stringMatching(/^med_/) });
    const row = (await db.query<{ storage_key: string; width: number; height: number }>('SELECT storage_key, width, height FROM media_items WHERE id = $1', [v.id]))[0]!;
    expect([row.width, row.height]).toEqual([270, 480]);
    const stored = Buffer.from((await files.get(row.storage_key))!.bytes).toString('latin1');
    for (const hidden of ['+06.5244', 'secret', 'Lavf']) expect(stored).not.toContain(hidden);
    // Someone else's video can't be used in a turn; a signed video turn is marked as signed.
    expect(await op(ana.sessionToken, 'exchange.turn', a, { step: 'try', video: v.id })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', video: v.id, signed: true })).toMatchObject({ state: 'delivered' });
    // Checking: Ama can watch her own; Ana can't yet.
    expect((await mine(ana.sessionToken))[0]!.turns[0].video).toMatchObject({ id: v.id, status: 'checking', seconds: 3, aspect: 0.563, signed: true });
    expect((await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    // Frames sampled and scanned: shown.
    expect(await app.jobs.checkVideos()).toEqual({ checked: 1, waiting: 0 });
    expect(images.seen).toBeGreaterThanOrEqual(3);
    expect((await mine(ana.sessionToken))[0]!.turns[0].video.status).toBe('shown');
    const got = await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: auth(ana.sessionToken) });
    expect(got.headers['content-type']).toBe('video/mp4');
    const part = await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: { ...auth(ana.sessionToken), range: 'bytes=0-99' } });
    expect(part.statusCode).toBe(206);
    expect(part.rawPayload.length).toBe(100);
    expect(part.headers['content-range']).toMatch(/^bytes 0-99\/\d+$/);
    // Nobody else, never across a block, and never in the event log.
    expect((await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
    expect(JSON.stringify(await readStream(db, a))).not.toContain(v.id);
    await op(ana.sessionToken, 'block.added', newId('block'), { username: 'ama.mensah' });
    expect((await app.inject({ url: `/v1/exchanges/${a}/video/${v.id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
    // 90 days later it goes, unless both keep it.
    clock = new Date(clock.getTime() + 91 * 24 * 3600_000);
    expect((await app.jobs.expireMedia()).removed).toBe(1);
    expect(await files.has(row.storage_key)).toBe(false);
  });

  it('refuses a video when any frame is refused, holds it when one is held, and waits when the scan is down', async () => {
    const { ama, ana, a } = await paired();
    const refusedOne = (await send(ama.sessionToken, a, fixture('clip.webm'), 'video/webm')).json();
    images.set(['nudity']);
    await app.jobs.checkVideos();
    const r = (await db.query<{ status: string; storage_key: string; deleted_at: string | null }>('SELECT status, storage_key, deleted_at FROM media_items WHERE id = $1', [refusedOne.id]))[0]!;
    expect(r.status).toBe('refused');
    expect(r.deleted_at).not.toBeNull();
    expect(await files.has(r.storage_key)).toBe(false);
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', video: refusedOne.id })).toMatchObject({ state: 'failed' });

    const down = (await send(ama.sessionToken, a, fixture('clip.webm'), 'video/webm')).json();
    images.set('down');
    expect(await app.jobs.checkVideos()).toEqual({ checked: 0, waiting: 1 });
    images.set(['child']);
    expect(await app.jobs.checkVideos()).toEqual({ checked: 1, waiting: 0 });
    expect(await op(ama.sessionToken, 'exchange.turn', a, { step: 'share', video: down.id })).toMatchObject({ state: 'delivered' });
    // Held stays "checking" for the other person and is never served to them.
    expect((await mine(ana.sessionToken))[0]!.turns[0].video.status).toBe('checking');
    expect((await app.inject({ url: `/v1/exchanges/${a}/video/${down.id}`, headers: auth(ana.sessionToken) })).statusCode).toBe(404);
  });

  it('keeps a child-safety match only as evidence and pauses new pictures and videos for review', async () => {
    const { ama, a } = await paired();
    const v = (await send(ama.sessionToken, a, fixture('clip.webm'), 'video/webm')).json();
    images.set(['child-sexual']);
    await app.jobs.checkVideos();
    const r = (await db.query<{ status: string; storage_key: string }>('SELECT status, storage_key FROM media_items WHERE id = $1', [v.id]))[0]!;
    expect(r).toMatchObject({ status: 'escalated', storage_key: `evidence/${ama.userId}/${v.id}` });
    expect(await files.has(`media/${a}/${v.id}`)).toBe(false);
    expect((await send(ama.sessionToken, a, fixture('clip.webm'), 'video/webm')).json()).toMatchObject({ ok: false, code: 'forbidden' });
    // Evidence is never removed by the 90-day rule.
    clock = new Date(clock.getTime() + 91 * 24 * 3600_000);
    expect((await app.jobs.expireMedia()).removed).toBe(0);
  });

  it('refuses video events that don\'t fit their rules, so no words can reach the permanent log (L28)', async () => {
    const { ama } = await paired();
    const subject = newId('media');
    for (const type of ['video.submitted', 'video.commented', 'video.reacted', 'comment.reacted', 'keep_up.started']) {
      expect(await op(ama.sessionToken, type, subject, { words: 'call me on +234 800 000 0000' })).toMatchObject({ state: 'failed', code: 'invalid' });
    }
    expect(JSON.stringify(await readStream(db, subject))).not.toContain('+234');
  });
});
