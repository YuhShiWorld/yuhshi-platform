/** What each person shows as their picture (L26): photo, Yuhshi avatar or initials, chosen offline through the outbox. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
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
    files,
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


const parts = { head: 'human', background: 'fusion', wings: 'leaf-pair', ring: 'orbit', sparks: 'many', pattern: 'dots' };
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
const jpeg = Uint8Array.from([0xff, 0xd8, ...seg(0xdb, new Array(65).fill(1)), ...seg(0xc0, [8, ...be16(300), ...be16(300), 1, 1, 0x11, 0]), 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x11, 0xff, 0xd9]);
const picture = (viewer: { sessionToken: string }, of: { userId: string }) => app.inject({ url: `/v1/people/${of.userId}/picture`, headers: auth(viewer.sessionToken) });

describe('the picture a person shows', () => {
  it('starts as initials, and a made avatar is what everyone signed in sees', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const kofi = await member('kofi@example.com', 'kofi.b');
    expect((await picture(kofi, ama)).json()).toMatchObject({ shows: 'initials', avatar: null });
    expect(await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'avatar', avatar: parts })).toMatchObject({ state: 'delivered' });
    expect((await picture(kofi, ama)).json()).toMatchObject({ shows: 'avatar', avatar: parts });
    expect((await picture(ama, ama)).json()).toMatchObject({ chosen: 'avatar', shows: 'avatar' });
    expect((await app.inject({ url: `/v1/people/${ama.userId}/picture` })).statusCode).toBe(401);
  });
  it('shows the photo only to people allowed to see it; others see the avatar, never the photo', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'avatar', avatar: parts });
    expect((await app.inject({ method: 'POST', url: '/v1/me/photos', headers: auth(ama.sessionToken), payload: { kind: 'profile', data: Buffer.from(jpeg).toString('base64') } })).json().status).toBe('shown');
    await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'photo' });
    expect((await picture(ama, ama)).json()).toMatchObject({ chosen: 'photo', shows: 'photo' });
    expect((await picture(kofi, ama)).json()).toMatchObject({ shows: 'avatar', avatar: parts });
    await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { profile: 'everyone' } });
    expect((await picture(kofi, ama)).json()).toMatchObject({ shows: 'photo' });
    await op(ama.sessionToken, 'block.added', newId('block'), { username: 'kofi.b' });
    expect((await picture(kofi, ama)).statusCode).toBe(404);
  });
  it('refuses unknown parts, unknown choices, an avatar never made, and changing someone else', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const kofi = await member('kofi@example.com', 'kofi.b');
    expect(await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'avatar', avatar: { ...parts, crown: 'gold' } })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'avatar', avatar: { ...parts, head: 'gold' } })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'hologram' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'profile.picture_set', ama.userId, { use: 'avatar' })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'profile.picture_set', kofi.userId, { use: 'initials' })).toMatchObject({ state: 'failed' });
    expect((await picture(ama, kofi)).json().shows).toBe('initials');
  });

  it('covers: none by default, a Yuhshi cover for everyone signed in, the cover photo only for allowed viewers', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const kofi = await member('kofi@example.com', 'kofi.b');
    expect((await picture(kofi, ama)).json().cover).toMatchObject({ shows: 'none', spec: null });
    const cover = { base: 'fusion', paths: 'double', sparks: 'many', pattern: 'rays' };
    expect(await op(ama.sessionToken, 'profile.cover_set', ama.userId, { use: 'yuhshi', cover })).toMatchObject({ state: 'delivered' });
    expect((await picture(kofi, ama)).json().cover).toMatchObject({ shows: 'yuhshi', spec: cover });
    const wide = Uint8Array.from([0xff, 0xd8, ...seg(0xdb, new Array(65).fill(1)), ...seg(0xc0, [8, ...be16(300), ...be16(900), 1, 1, 0x11, 0]), 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x11, 0xff, 0xd9]);
    expect((await app.inject({ method: 'POST', url: '/v1/me/photos', headers: auth(ama.sessionToken), payload: { kind: 'cover', data: Buffer.from(wide).toString('base64') } })).json().status).toBe('shown');
    await op(ama.sessionToken, 'profile.cover_set', ama.userId, { use: 'photo' });
    expect((await picture(ama, ama)).json().cover).toMatchObject({ chosen: 'photo', shows: 'photo' });
    expect((await picture(kofi, ama)).json().cover).toMatchObject({ shows: 'yuhshi' });
    await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { cover: 'everyone' } });
    expect((await picture(kofi, ama)).json().cover).toMatchObject({ shows: 'photo' });
    expect(await op(ama.sessionToken, 'profile.cover_set', ama.userId, { use: 'yuhshi', cover: { ...cover, base: 'gold' } })).toMatchObject({ state: 'failed' });
    expect(await op(ama.sessionToken, 'profile.cover_set', kofi.userId, { use: 'none' })).toMatchObject({ state: 'failed' });
  });
});
