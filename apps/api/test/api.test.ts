import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestEmailProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let clock = new Date('2026-11-28T12:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-11-28T12:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  app = await buildServer({ db, providers: { email: mail }, siteOrigin: 'https://yuhshi.com', now: () => clock });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function signIn(email = 'ama@example.com') {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const res = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } });
  return res.json() as { userId: string; sessionToken: string; isNew: boolean };
}
const auth = (t: string) => ({ authorization: `Bearer ${t}` });

describe('platform', () => {
  it('reports health and every country as not open yet', async () => {
    expect((await app.inject('/health')).json()).toEqual({ ok: true });
    const cm = (await app.inject('/v1/countries/cm')).json();
    expect(cm).toMatchObject({ country: 'CM', status: 'notOpenYet', moneyAllowed: false });
    const bad = await app.inject('/v1/countries/xx');
    expect(bad.statusCode).toBe(404);
    expect(bad.json()).toMatchObject({ ok: false, code: 'notFound' });
  });
  it('sends the API version and never caches', async () => {
    const res = await app.inject('/health');
    expect(res.headers['yuhshi-api-version']).toBeTruthy();
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('sign-in by email link', () => {
  it('sends a link from the no-reply sending address and signs in once', async () => {
    const start = await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: ' Ama@Example.com ' } });
    expect(start.statusCode).toBe(202);
    expect(mail.last()!.from).toBe('no-reply@mail.yuhshi.com');
    expect(mail.last()!.to).toBe('ama@example.com');
    const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
    const first = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } });
    expect(first.json()).toMatchObject({ ok: true, isNew: true });
    const again = await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } });
    expect(again.statusCode).toBe(422);
  });
  it('keeps only hashes of links and sessions', async () => {
    const s = await signIn();
    const links = await db.query<{ token_hash: string }>('SELECT token_hash FROM email_links');
    const sessions = await db.query<{ token_hash: string }>('SELECT token_hash FROM sessions');
    expect(links[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sessions[0]!.token_hash).not.toContain(s.sessionToken);
  });
  it('expires links after 15 minutes', async () => {
    await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com' } });
    const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
    clock = new Date(clock.getTime() + 16 * 60 * 1000);
    expect((await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).statusCode).toBe(422);
  });
  it('limits sign-in emails per address', async () => {
    for (let i = 0; i < 5; i++) await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com' } });
    const sixth = await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'ama@example.com' } });
    expect(sixth.statusCode).toBe(429);
    expect(sixth.json()).toMatchObject({ code: 'rateLimited', retryable: true });
  });
  it('records user.registered on the account stream, written by the server', async () => {
    const s = await signIn();
    const res = await app.inject({ url: `/v1/streams/${s.userId}`, headers: auth(s.sessionToken) });
    expect(res.json().events[0]).toMatchObject({ type: 'user.registered', actor: { kind: 'server' } });
  });
  it('signs out and refuses the old session', async () => {
    const s = await signIn();
    expect((await app.inject({ url: '/v1/me', headers: auth(s.sessionToken) })).statusCode).toBe(200);
    await app.inject({ method: 'POST', url: '/v1/auth/signout', headers: auth(s.sessionToken) });
    expect((await app.inject({ url: '/v1/me', headers: auth(s.sessionToken) })).statusCode).toBe(401);
  });
  it('asks for a valid email in plain words', async () => {
    const res = await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email: 'nope' } });
    expect(res.json()).toMatchObject({ ok: false, code: 'invalid', field: 'email', message: 'Enter an email address like name@example.com.' });
  });
});

describe('outbox operations', () => {
  const exchange = newId('exchange');
  const op = (type: string, extra: Record<string, unknown> = {}) => ({
    opId: newId('operation'),
    type,
    subject: exchange,
    occurredAt: '2026-11-28T11:59:00.000Z',
    payload: { mode: 'audio' },
    ...extra,
  });

  it('needs sign-in', async () => {
    expect((await app.inject({ method: 'POST', url: '/v1/ops', payload: { ops: [op('exchange.requested')] } })).statusCode).toBe(401);
  });
  it('applies each operation once, even when retried', async () => {
    const s = await signIn();
    const o = op('exchange.requested');
    const first = (await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(s.sessionToken), payload: { ops: [o] } })).json();
    const retry = (await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(s.sessionToken), payload: { ops: [o] } })).json();
    expect(first.results[0]).toMatchObject({ state: 'delivered', seq: 1 });
    expect(retry.results[0]).toEqual(first.results[0]);
    const stream = (await app.inject({ url: `/v1/streams/${exchange}`, headers: auth(s.sessionToken) })).json();
    expect(stream.events).toHaveLength(1);
    expect(stream.chainOk).toBe(true);
  });
  it('refuses server-only events from devices', async () => {
    const s = await signIn();
    const res = (await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(s.sessionToken), payload: { ops: [op('stamp.awarded'), op('payment.confirmed'), op('age.check_passed')] } })).json();
    expect(res.results.map((r: { code: string }) => r.code)).toEqual(['forbidden', 'forbidden', 'forbidden']);
  });
  it('refuses unknown events, bad IDs, missing subjects and future times', async () => {
    const s = await signIn();
    const res = (await app.inject({
      method: 'POST',
      url: '/v1/ops',
      headers: auth(s.sessionToken),
      payload: { ops: [op('made.up'), op('exchange.requested', { opId: 'x' }), op('exchange.requested', { subject: 'nope' }), op('exchange.requested', { occurredAt: '2027-01-01T00:00:00Z' })] },
    })).json();
    expect(res.results.map((r: { state: string; code: string }) => `${r.state}:${r.code}`)).toEqual(['failed:invalid', 'failed:invalid', 'failed:invalid', 'failed:invalid']);
  });
  it("never lets one person reuse another person's operation ID or read their streams", async () => {
    const a = await signIn('a@example.com');
    const b = await signIn('b@example.com');
    const o = op('exchange.requested');
    await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(a.sessionToken), payload: { ops: [o] } });
    const res = (await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(b.sessionToken), payload: { ops: [o] } })).json();
    expect(res.results[0]).toMatchObject({ state: 'failed', code: 'conflict' });
    expect((await app.inject({ url: `/v1/streams/${exchange}`, headers: auth(b.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/streams/${a.userId}`, headers: auth(b.sessionToken) })).statusCode).toBe(404);
  });
  it('keeps the chain across several people writing to one stream', async () => {
    const a = await signIn('a@example.com');
    const b = await signIn('b@example.com');
    await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(a.sessionToken), payload: { ops: [op('exchange.requested')] } });
    await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(b.sessionToken), payload: { ops: [op('exchange.accepted')] } });
    const stream = (await app.inject({ url: `/v1/streams/${exchange}`, headers: auth(a.sessionToken) })).json();
    expect(stream.events.map((e: { seq: number }) => e.seq)).toEqual([1, 2]);
    expect(stream.chainOk).toBe(true);
  });
  it('limits batch size', async () => {
    const s = await signIn();
    const ops = Array.from({ length: 101 }, () => op('phrase.saved'));
    expect((await app.inject({ method: 'POST', url: '/v1/ops', headers: auth(s.sessionToken), payload: { ops } })).statusCode).toBe(422);
  });
});

describe('errors', () => {
  it('answers unknown routes and broken requests in plain words', async () => {
    expect((await app.inject('/nope')).json()).toMatchObject({ ok: false, code: 'notFound', message: 'There is nothing here.' });
    const broken = await app.inject({ method: 'POST', url: '/v1/auth/email/start', headers: { 'content-type': 'application/json' }, payload: '{bad' });
    expect(broken.json()).toMatchObject({ ok: false, code: 'invalid' });
  });
});
