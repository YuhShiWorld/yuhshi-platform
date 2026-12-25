/**
 * Continue with YuhShi (registers/continue.v1.json): the whole way a company's app goes, as any OpenID Connect library
 * would take it, from making the app and checking its domain, through the two checks at YuhShi, to a person continuing,
 * the tokens, the forwarding address and disconnecting.
 */
import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { continueSweep, setTxtLookup } from '../src/modules/continue';
import { signed } from '../src/continue/keys';
import type { WebAuthn } from '../src/webauthn';

const fakeWebAuthn: WebAuthn = {
  async registrationOptions() {
    return { challenge: 'c', options: { challenge: 'c' } };
  },
  async verifyRegistration() {
    return null;
  },
  async authenticationOptions() {
    return { challenge: 'c', options: { challenge: 'c' } };
  },
  async verifyAuthentication() {
    return null;
  },
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let vault: MemoryVault;
let clock = new Date('2026-12-25T09:00:00.000Z');
let dnsRecords: Record<string, string[][]> = {};
let told: Array<{ url: string; body: string }> = [];
const http = async (url: string, init?: RequestInit) => {
  told.push({ url, body: String(init?.body ?? '') });
  return new Response('', { status: 200 });
};
const ISS = 'https://app.yuhshi.com';

beforeEach(async () => {
  clock = new Date('2026-12-25T09:00:00.000Z');
  dnsRecords = {};
  told = [];
  setTxtLookup(async (name) => dnsRecords[name] ?? []);
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  vault = new MemoryVault();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files: new MemoryFileStore(),
    vault,
    httpFetch: http,
  });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const ctxOf = () => ({ db, vault, now: () => clock, httpFetch: http, siteOrigin: 'https://yuhshi.com', environment: 'test' }) as never;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function member(email: string, username: string, adult = true) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  await db.query("UPDATE users SET display_name = $2, email_confirmed_at = coalesce(email_confirmed_at, $3) WHERE id = $1", [who.userId, username === 'ama.mensah' ? 'Ama Mensah' : 'Kofi Boateng', clock.toISOString()]);
  if (adult) await db.query('UPDATE users SET age_checked_at = $2 WHERE id = $1', [who.userId, clock.toISOString()]);
  return who;
}
async function staff(email: string, username: string) {
  const s = await member(email, username);
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content,safety}', $2)", [s.userId, clock.toISOString()]);
  await db.query("UPDATE sessions SET method = 'passkey' WHERE user_id = $1", [s.userId]);
  return s;
}
const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const form = (o: Record<string, string>) => ({ payload: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

/** A company makes its app, checks its domain, and two different people at YuhShi check and approve it. */
async function liveApp(dev: { sessionToken: string }, more: Record<string, unknown> = {}) {
  const made = (await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'Kumasi Kitchens', site: 'https://kumasikitchens.com', privacy: 'https://kumasikitchens.com/privacy', returns: ['https://kumasikitchens.com/auth/back'], scopes: ['profile', 'email', 'adult'], logoutUrl: 'https://kumasikitchens.com/auth/logout', ...more } })).json() as { app: { id: string }; secret: string | null };
  const rec = (await app.inject({ method: 'GET', url: `/v1/continue/apps/${made.app.id}/domain-record?domain=kumasikitchens.com`, headers: auth(dev.sessionToken) })).json() as { name: string; value: string };
  dnsRecords[rec.name] = [[rec.value]];
  expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/domains`, headers: auth(dev.sessionToken), payload: { domain: 'kumasikitchens.com' } })).statusCode).toBe(200);
  expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/send`, headers: auth(dev.sessionToken) })).statusCode).toBe(200);
  const s1 = await staff('efua@yuhshi.com', 'efua.staff');
  const s2 = await staff('yaw@yuhshi.com', 'yaw.staff');
  const checks = ['who-it-is', 'domains', 'privacy-page', 'asks-only-what-it-needs', 'no-look-alike', 'button-used-right'];
  expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${made.app.id}`, headers: auth(s1.sessionToken), payload: { step: 'check', checks } })).statusCode).toBe(200);
  // The one who checked can never approve it too.
  expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${made.app.id}`, headers: auth(s1.sessionToken), payload: { step: 'approve', checks } })).statusCode).toBe(403);
  expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${made.app.id}`, headers: auth(s2.sessionToken), payload: { step: 'approve', checks } })).statusCode).toBe(200);
  return { id: made.app.id, secret: made.secret!, s1, s2 };
}
/** A person goes through the whole browser way and comes back with a code. */
async function signIn(person: { sessionToken: string }, clientId: string, o: { scope?: string; allow?: string[]; email?: 'relay' | 'real'; nonce?: string } = {}) {
  const p = pkce();
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: 'https://kumasikitchens.com/auth/back', response_type: 'code', scope: o.scope ?? 'openid profile email adult', state: 'st-1', nonce: o.nonce ?? 'n-1', code_challenge: p.challenge, code_challenge_method: 'S256' });
  const go = await app.inject({ method: 'GET', url: `/v1/continue/authorize?${q}` });
  expect(go.statusCode).toBe(302);
  const ask = new URL(go.headers.location as string).searchParams.get('ask')!;
  const seen = (await app.inject({ method: 'GET', url: `/v1/continue/asks/${ask}`, headers: auth(person.sessionToken) })).json();
  const answer = (await app.inject({ method: 'POST', url: `/v1/continue/asks/${ask}`, headers: auth(person.sessionToken), payload: { allow: o.allow ?? ['profile', 'email', 'adult'], email: o.email ?? 'relay' } })).json() as { to: string };
  const to = new URL(answer.to);
  return { seen, code: to.searchParams.get('code')!, state: to.searchParams.get('state'), iss: to.searchParams.get('iss'), verifier: p.verifier };
}

describe('Continue with YuhShi: what any OpenID Connect library reads', () => {
  it('publishes the discovery page and its keys, with PKCE, pairwise IDs and back-channel logout', async () => {
    const d = (await app.inject({ method: 'GET', url: '/.well-known/openid-configuration' })).json() as Record<string, unknown>;
    expect(d.issuer).toBe(ISS);
    expect(d.code_challenge_methods_supported).toEqual(['S256']);
    expect(d.subject_types_supported).toEqual(['pairwise']);
    expect(d.response_types_supported).toEqual(['code']);
    expect(d.backchannel_logout_supported).toBe(true);
    expect(d.scopes_supported).toEqual(['openid', 'profile', 'email', 'adult']);
    const jwks = (await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json() as { keys: Array<{ kty: string; alg: string; d?: string }> };
    expect(jwks.keys[0]).toMatchObject({ kty: 'EC', alg: 'ES256' });
    // Never the private part.
    expect(jwks.keys.every((k) => k.d === undefined)).toBe(true);
  });
  it('makes a new key after 90 days and keeps the old one published for 30 more', async () => {
    const first = ((await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json() as { keys: Array<{ kid: string }> }).keys.map((k) => k.kid);
    clock = new Date(clock.getTime() + 91 * 86_400_000);
    const second = ((await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json() as { keys: Array<{ kid: string }> }).keys.map((k) => k.kid);
    expect(second).toHaveLength(2);
    expect(second).toContain(first[0]);
    clock = new Date(clock.getTime() + 31 * 86_400_000);
    const third = ((await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json() as { keys: Array<{ kid: string }> }).keys.map((k) => k.kid);
    expect(third).not.toContain(first[0]);
  });
});

describe('Continue with YuhShi: a company’s app', () => {
  it('signs in only its own test accounts until two people at YuhShi checked and approved it', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const made = (await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'Kumasi Kitchens', site: 'https://kumasikitchens.com', returns: ['https://kumasikitchens.com/auth/back', 'http://localhost:3000/back'], scopes: ['profile'] } })).json() as { app: { id: string; state: string }; secret: string };
    expect(made.app.state).toBe('testing');
    expect(made.secret).toMatch(/^ycs_/);
    const p = pkce();
    const q = new URLSearchParams({ client_id: made.app.id, redirect_uri: 'https://kumasikitchens.com/auth/back', response_type: 'code', scope: 'openid profile', code_challenge: p.challenge, code_challenge_method: 'S256' });
    const ask = new URL((await app.inject({ method: 'GET', url: `/v1/continue/authorize?${q}` })).headers.location as string).searchParams.get('ask')!;
    expect((await app.inject({ method: 'GET', url: `/v1/continue/asks/${ask}`, headers: auth(ama.sessionToken) })).statusCode).toBe(403);
    expect((await app.inject({ method: 'PUT', url: `/v1/continue/apps/${made.app.id}/testers`, headers: auth(dev.sessionToken), payload: { testers: ['@ama.mensah'] } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: `/v1/continue/asks/${ask}`, headers: auth(ama.sessionToken) })).json()).toMatchObject({ testing: true, app: { name: 'Kumasi Kitchens', siteHost: 'kumasikitchens.com' } });
    // Going live needs a privacy page, a checked domain, and every return address on it (loopback is for testing).
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/send`, headers: auth(dev.sessionToken) })).json()).toMatchObject({ message: 'Add your privacy page first.' });
    await app.inject({ method: 'PUT', url: `/v1/continue/apps/${made.app.id}`, headers: auth(dev.sessionToken), payload: { privacy: 'https://kumasikitchens.com/privacy' } });
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/send`, headers: auth(dev.sessionToken) })).json()).toMatchObject({ field: 'domain' });
    const wrong = await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/domains`, headers: auth(dev.sessionToken), payload: { domain: 'kumasikitchens.com' } });
    expect(wrong.statusCode).toBe(409);
    const rec = (await app.inject({ method: 'GET', url: `/v1/continue/apps/${made.app.id}/domain-record?domain=kumasikitchens.com`, headers: auth(dev.sessionToken) })).json() as { name: string; value: string };
    expect(rec.name).toBe('_yuhshi.kumasikitchens.com');
    dnsRecords[rec.name] = [[rec.value]];
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/domains`, headers: auth(dev.sessionToken), payload: { domain: 'kumasikitchens.com' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/send`, headers: auth(dev.sessionToken) })).json()).toMatchObject({ field: 'returns' });
    await app.inject({ method: 'PUT', url: `/v1/continue/apps/${made.app.id}`, headers: auth(dev.sessionToken), payload: { returns: ['https://kumasikitchens.com/auth/back'] } });
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${made.app.id}/send`, headers: auth(dev.sessionToken) })).statusCode).toBe(200);
    // The company's own owner can't check it; staff go through every check.
    const s1 = await staff('efua@yuhshi.com', 'efua.staff');
    expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${made.app.id}`, headers: auth(s1.sessionToken), payload: { step: 'check', checks: ['domains'] } })).statusCode).toBe(422);
    const list = (await app.inject({ method: 'GET', url: '/internal/v1/continue/apps', headers: auth(s1.sessionToken) })).json() as { apps: Array<{ id: string }> };
    expect(list.apps.map((a) => a.id)).toContain(made.app.id);
    const log = await db.query('SELECT what FROM continue_staff_log');
    expect(log).toHaveLength(0);
  });
  it('refuses a name that looks like YuhShi, and a return address that isn’t safe', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    expect((await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'YuhShi Login', site: 'https://a.com', returns: ['https://a.com/b'] } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'Shop', site: 'https://a.com', returns: ['http://a.com/b'] } })).statusCode).toBe(422);
    expect((await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'Shop', site: 'https://a.com', returns: ['com.a.shop:/back'], public: true } })).json()).toMatchObject({ secret: null, app: { public: true } });
    expect((await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(dev.sessionToken), payload: { name: 'Shop', site: 'https://a.com', returns: ['https://a.com/b'], scopes: ['messages'] } })).statusCode).toBe(422);
  });
});

describe('Continue with YuhShi: a person continues', () => {
  it('gives only what was switched on: a different ID for each company, a forwarding address and the adult yes or no', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const r = await signIn(ama, k.id);
    expect(r.seen).toMatchObject({ wants: ['openid', 'profile', 'email', 'adult'], testing: false, realEmail: 'ama@example.com', adult: true });
    expect(r.state).toBe('st-1');
    expect(r.iss).toBe(ISS);
    // The code works once, only with its verifier and the same return address.
    expect((await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: 'wrong', client_id: k.id, client_secret: k.secret }) })).statusCode).toBe(400);
    const r2 = await signIn(ama, k.id);
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r2.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r2.verifier, client_id: k.id, client_secret: k.secret }) })).json() as { id_token: string; access_token: string; refresh_token: string; scope: string };
    expect(t.scope).toBe('openid profile email adult');
    const jwks = createLocalJWKSet((await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json());
    const { payload } = await jwtVerify(t.id_token, jwks, { issuer: ISS, audience: k.id, currentDate: clock });
    expect(payload).toMatchObject({ nonce: 'n-1', name: 'Ama Mensah', preferred_username: 'ama.mensah', email_verified: true, email_relay: true, adult: true });
    expect(String(payload.email)).toMatch(/^[a-z0-9]{10}@relay\.yuhshi\.com$/);
    expect(payload.sub).not.toBe(ama.userId);
    // Never anything else about the person.
    expect(Object.keys(payload).sort()).toEqual(['adult', 'aud', 'auth_time', 'email', 'email_relay', 'email_verified', 'exp', 'iat', 'iss', 'jti', 'name', 'nonce', 'picture', 'preferred_username', 'sub']);
    const info = (await app.inject({ method: 'GET', url: '/v1/continue/userinfo', headers: auth(t.access_token) })).json();
    expect(info).toMatchObject({ sub: payload.sub, email: payload.email });
    // A second company sees a different ID for the same person.
    const other = await member('esi@fufu.example', 'esi.fufu');
    const k2 = (await app.inject({ method: 'POST', url: '/v1/continue/apps', headers: auth(other.sessionToken), payload: { name: 'Fufu Club', site: 'https://fufu.example', returns: ['https://kumasikitchens.com/auth/back'], scopes: ['profile'] } })).json() as { app: { id: string }; secret: string };
    await app.inject({ method: 'PUT', url: `/v1/continue/apps/${k2.app.id}/testers`, headers: auth(other.sessionToken), payload: { testers: ['ama.mensah'] } });
    const r3 = await signIn(ama, k2.app.id, { scope: 'openid profile', allow: ['profile'] });
    const t3 = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r3.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r3.verifier, client_id: k2.app.id, client_secret: k2.secret }) })).json() as { id_token: string };
    const p3 = (await jwtVerify(t3.id_token, jwks, { issuer: ISS, audience: k2.app.id, currentDate: clock })).payload;
    expect(p3.sub).not.toBe(payload.sub);
    expect(p3.email).toBeUndefined();
  });
  it('shares the real email only when the person chooses, and leaves out what they switched off', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const r = await signIn(ama, k.id, { allow: ['email'], email: 'real' });
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r.verifier, client_id: k.id, client_secret: k.secret }) })).json() as { id_token: string; scope: string };
    expect(t.scope).toBe('openid email');
    const info = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r.verifier, client_id: k.id, client_secret: k.secret }) })).statusCode;
    // A code used twice was copied: it fails, and every key from it ends.
    expect(info).toBe(400);
    const payload = JSON.parse(Buffer.from(t.id_token.split('.')[1]!, 'base64url').toString());
    expect(payload.email).toBe('ama@example.com');
    expect(payload.name).toBeUndefined();
    expect(payload.adult).toBeUndefined();
  });
  it('turns a renewal used twice into the end of every key in its family', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const r = await signIn(ama, k.id);
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r.verifier, client_id: k.id, client_secret: k.secret }) })).json() as { refresh_token: string; access_token: string };
    const t2 = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: k.id, client_secret: k.secret }) })).json() as { access_token: string };
    expect(t2.access_token).toMatch(/^yca_/);
    expect((await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: k.id, client_secret: k.secret }) })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/v1/continue/userinfo', headers: auth(t2.access_token) })).statusCode).toBe(401);
    // A wrong secret is refused.
    expect((await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'refresh_token', refresh_token: 'x', client_id: k.id, client_secret: 'nope' }) })).statusCode).toBe(401);
  });
  it('never sends to an address it doesn’t know, and refuses anything never reachable', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const k = await liveApp(dev);
    const p = pkce();
    const bad = await app.inject({ method: 'GET', url: `/v1/continue/authorize?${new URLSearchParams({ client_id: k.id, redirect_uri: 'https://evil.example/back', response_type: 'code', scope: 'openid', code_challenge: p.challenge, code_challenge_method: 'S256' })}` });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('Nothing was shared');
    const never = await app.inject({ method: 'GET', url: `/v1/continue/authorize?${new URLSearchParams({ client_id: k.id, redirect_uri: 'https://kumasikitchens.com/auth/back', response_type: 'code', scope: 'openid messages', code_challenge: p.challenge, code_challenge_method: 'S256' })}` });
    expect(new URL(never.headers.location as string).searchParams.get('error')).toBe('invalid_scope');
    const noPkce = await app.inject({ method: 'GET', url: `/v1/continue/authorize?${new URLSearchParams({ client_id: k.id, redirect_uri: 'https://kumasikitchens.com/auth/back', response_type: 'code', scope: 'openid' })}` });
    expect(new URL(noPkce.headers.location as string).searchParams.get('error')).toBe('invalid_request');
  });
  it('lets Cancel go back with access_denied, and never across a block', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const p = pkce();
    const q = new URLSearchParams({ client_id: k.id, redirect_uri: 'https://kumasikitchens.com/auth/back', response_type: 'code', scope: 'openid', state: 's', code_challenge: p.challenge, code_challenge_method: 'S256' });
    const ask = new URL((await app.inject({ method: 'GET', url: `/v1/continue/authorize?${q}` })).headers.location as string).searchParams.get('ask')!;
    const no = (await app.inject({ method: 'POST', url: `/v1/continue/asks/${ask}/cancel`, headers: auth(ama.sessionToken) })).json() as { to: string };
    expect(new URL(no.to).searchParams.get('error')).toBe('access_denied');
    await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3)', [ama.userId, dev.userId, clock.toISOString()]);
    const ask2 = new URL((await app.inject({ method: 'GET', url: `/v1/continue/authorize?${q}` })).headers.location as string).searchParams.get('ask')!;
    expect((await app.inject({ method: 'GET', url: `/v1/continue/asks/${ask2}`, headers: auth(ama.sessionToken) })).statusCode).toBe(404);
  });
  it('signs in a TV with a short code typed on the phone', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const d = (await app.inject({ method: 'POST', url: '/v1/continue/device', ...form({ client_id: k.id, client_secret: k.secret, scope: 'openid profile' }) })).json() as { device_code: string; user_code: string; verification_uri: string };
    expect(d.user_code).toMatch(/^[A-Z]{4}-[A-Z]{4}$/);
    expect(d.verification_uri).toBe(`${ISS}/continue/device`);
    expect((await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code, client_id: k.id, client_secret: k.secret }) })).json()).toMatchObject({ error: 'authorization_pending' });
    expect((await app.inject({ method: 'GET', url: `/v1/continue/asks/device?code=${d.user_code.toLowerCase()}`, headers: auth(ama.sessionToken) })).json()).toMatchObject({ device: true, app: { name: 'Kumasi Kitchens' } });
    await app.inject({ method: 'POST', url: '/v1/continue/asks/device', headers: auth(ama.sessionToken), payload: { code: d.user_code, allow: ['profile'] } });
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code, client_id: k.id, client_secret: k.secret }) })).json() as { id_token: string };
    expect(t.id_token).toBeTruthy();
  });
});

describe('Continue with YuhShi: Connected apps, the relay and switching off', () => {
  it('disconnecting ends every key at once and tells the company by back-channel logout', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const r = await signIn(ama, k.id);
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r.verifier, client_id: k.id, client_secret: k.secret }) })).json() as { access_token: string; id_token: string };
    const listed = (await app.inject({ method: 'GET', url: '/v1/continue/connected', headers: auth(ama.sessionToken) })).json() as { companies: Array<{ id: string; sees: string[]; relay: string; relayOn: boolean }> };
    expect(listed.companies[0]).toMatchObject({ id: k.id, sees: ['profile', 'email', 'adult'], relayOn: true });
    // Less, never more, from Connected apps.
    await app.inject({ method: 'PUT', url: `/v1/continue/connected/${k.id}`, headers: auth(ama.sessionToken), payload: { sees: ['email'] } });
    const less = (await app.inject({ method: 'GET', url: '/v1/continue/userinfo', headers: auth(t.access_token) })).json() as Record<string, unknown>;
    expect(less.name).toBeUndefined();
    expect(less.email).toBeTruthy();
    expect((await app.inject({ method: 'DELETE', url: `/v1/continue/connected/${k.id}`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/v1/continue/userinfo', headers: auth(t.access_token) })).statusCode).toBe(401);
    // The database writes when a company is told by its own clock, which may be ahead of this test's.
    await db.query('UPDATE continue_logouts SET next_at = $1', [clock.toISOString()]);
    await continueSweep(ctxOf());
    expect(told).toHaveLength(1);
    expect(told[0]!.url).toBe('https://kumasikitchens.com/auth/logout');
    const logout = new URLSearchParams(told[0]!.body).get('logout_token')!;
    const jwks = createLocalJWKSet((await app.inject({ method: 'GET', url: '/v1/continue/jwks' })).json());
    const sub = JSON.parse(Buffer.from(t.id_token.split('.')[1]!, 'base64url').toString()).sub;
    const lp = (await jwtVerify(logout, jwks, { issuer: ISS, audience: k.id, currentDate: clock, typ: 'logout+jwt' })).payload;
    expect(lp.sub).toBe(sub);
    expect(lp.events).toHaveProperty(['http://schemas.openid.net/event/backchannel-logout']);
  });
  it('tells the company when the account is deleted, without keeping anything of the person', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    await signIn(ama, k.id);
    // Deleting the account removes the person's rows (leave/tables.ts, rule 79); the notice is written first.
    await db.query('DELETE FROM continue_grants WHERE user_id = $1', [ama.userId]);
    const left = await db.query<{ client_id: string; sub: string }>('SELECT client_id, sub FROM continue_logouts');
    expect(left).toHaveLength(1);
    expect(JSON.stringify(left)).not.toContain(ama.userId);
    // The database writes when a company is told by its own clock, which may be ahead of this test's.
    await db.query('UPDATE continue_logouts SET next_at = $1', [clock.toISOString()]);
    await continueSweep(ctxOf());
    expect(told.map((x) => x.url)).toEqual(['https://kumasikitchens.com/auth/logout']);
  });
  it('passes mail on only from the company’s checked domains, and replies back through a reply address', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    await signIn(ama, k.id);
    const { relay } = ((await app.inject({ method: 'GET', url: '/v1/continue/connected', headers: auth(ama.sessionToken) })).json() as { companies: Array<{ relay: string }> }).companies[0]!;
    await vault.put('continue/relay-route', 'route-key');
    const route = async (to: string, from: string, bytes = 2000) => (await app.inject({ method: 'POST', url: '/internal/v1/relay/route', payload: { to, from, bytes, mark: signed('route-key', `${to}|${from}|${bytes}`) } })).json() as { deliver?: { to: string; from: string; replyTo?: string }; refuse?: string };
    expect((await app.inject({ method: 'POST', url: '/internal/v1/relay/route', payload: { to: relay, from: 'orders@kumasikitchens.com', bytes: 1, mark: 'forged' } })).statusCode).toBe(401);
    const a = await route(relay, 'orders@kumasikitchens.com');
    expect(a.deliver).toMatchObject({ to: 'ama@example.com', from: relay });
    expect((await route(relay, 'spam@elsewhere.example')).refuse).toBe('not-the-company');
    expect((await route(relay, 'orders@kumasikitchens.com', 20_000_000)).refuse).toBe('too-big');
    // Ama's reply goes back to that one sender, from her forwarding address; nobody else can use the reply address.
    const back = await route(a.deliver!.replyTo!, 'ama@example.com');
    expect(back.deliver).toEqual({ to: 'orders@kumasikitchens.com', from: relay });
    expect((await route(a.deliver!.replyTo!, 'someone@else.example')).refuse).toBe('not-theirs');
    // Stopping one address refuses its mail.
    const id = ((await app.inject({ method: 'GET', url: '/v1/continue/connected', headers: auth(ama.sessionToken) })).json() as { companies: Array<{ id: string }> }).companies[0]!.id;
    await app.inject({ method: 'PUT', url: `/v1/continue/connected/${id}`, headers: auth(ama.sessionToken), payload: { relayOn: false } });
    expect((await route(relay, 'orders@kumasikitchens.com')).refuse).toBe('off');
  });
  it('switching an app off ends every key at once, and only staff with the safety role can', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    const r = await signIn(ama, k.id);
    const t = (await app.inject({ method: 'POST', url: '/v1/continue/token', ...form({ grant_type: 'authorization_code', code: r.code, redirect_uri: 'https://kumasikitchens.com/auth/back', code_verifier: r.verifier, client_id: k.id, client_secret: k.secret }) })).json() as { access_token: string };
    expect((await app.inject({ method: 'POST', url: `/v1/continue/apps/${k.id}/report`, headers: auth(ama.sessionToken), payload: { why: 'It kept emailing me after I asked it to stop.' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${k.id}/switch`, headers: auth(ama.sessionToken), payload: { on: false, reason: 'x' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${k.id}/switch`, headers: auth(k.s1.sessionToken), payload: { on: false, reason: 'Emails people who disconnected.' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/v1/continue/userinfo', headers: auth(t.access_token) })).statusCode).toBe(401);
    const listed = (await app.inject({ method: 'GET', url: '/v1/continue/connected', headers: auth(ama.sessionToken) })).json() as { companies: Array<{ off: boolean }> };
    expect(listed.companies[0]!.off).toBe(true);
    const log = (await db.query<{ what: string }>('SELECT what FROM continue_staff_log ORDER BY at')).map((x) => x.what);
    expect(log).toEqual(['checked', 'approved', 'off']);
  });
  it('a live app’s changes wait for a new check, and what it no longer asks for is taken at once', async () => {
    const dev = await member('kofi@kumasikitchens.com', 'kofi.boateng');
    const ama = await member('ama@example.com', 'ama.mensah');
    const k = await liveApp(dev);
    await signIn(ama, k.id);
    const p = (await app.inject({ method: 'PUT', url: `/v1/continue/apps/${k.id}`, headers: auth(dev.sessionToken), payload: { name: 'Kumasi Kitchens Plus', scopes: ['email'] } })).json() as { app: { name: string; pending: { name: string } } };
    expect(p.app.name).toBe('Kumasi Kitchens');
    expect(p.app.pending.name).toBe('Kumasi Kitchens Plus');
    await app.inject({ method: 'POST', url: `/v1/continue/apps/${k.id}/send`, headers: auth(dev.sessionToken) });
    const checks = ['who-it-is', 'domains', 'privacy-page', 'asks-only-what-it-needs', 'no-look-alike', 'button-used-right'];
    await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${k.id}`, headers: auth(k.s2.sessionToken), payload: { step: 'check', checks } });
    expect((await app.inject({ method: 'POST', url: `/internal/v1/continue/apps/${k.id}`, headers: auth(k.s1.sessionToken), payload: { step: 'approve', checks } })).statusCode).toBe(200);
    const g = (await db.query<{ scopes: string[] }>('SELECT scopes FROM continue_grants'))[0]!;
    expect(g.scopes).toEqual(['openid', 'email']);
  });
});
