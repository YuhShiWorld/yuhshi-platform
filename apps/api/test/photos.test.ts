/** Profile and cover photos (L26, W4): metadata removed, checked before anyone sees them, who sees them, deleted when replaced. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageSafetyProvider, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { decidePhoto, photoVisibleTo, stripMetadata } from '../src/modules/photos';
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
let images: TestImageSafetyProvider;
let files: MemoryFileStore;
let clock = new Date('2026-12-01T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageSafetyProvider();
  files = new MemoryFileStore();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageSafety: images },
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

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
/** A JPEG with a JFIF header, an Exif block holding GPS, an XMP block and a comment, then the picture. */
const jpeg = Uint8Array.from([
  0xff, 0xd8,
  ...seg(0xe0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
  ...seg(0xe1, ascii('Exif\0\0GPSLatitude 4.05N GPSLongitude 9.70E')),
  ...seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Pixel 8</x:xmpmeta>')),
  ...seg(0xfe, ascii('taken at home')),
  ...seg(0xdb, new Array(65).fill(1)),
  0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0x11, 0x22, 0x33, 0xff, 0xd9,
]);
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff];
const chunk = (id: string, data: number[]) => [...ascii(id), ...le32(data.length), ...data, ...(data.length % 2 ? [0] : [])];
const webpBody = [...ascii('WEBP'), ...chunk('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...chunk('VP8L', [0x2f, 1, 2, 3, 4]), ...chunk('EXIF', ascii('GPSLatitude 4.05N')), ...chunk('XMP ', ascii('<x:xmpmeta/>'))];
const webp = Uint8Array.from([...ascii('RIFF'), ...le32(webpBody.length), ...webpBody]);
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const upload = (token: string, kind: string, bytes: Uint8Array = jpeg, contentType = 'image/jpeg') =>
  app.inject({ method: 'POST', url: '/v1/me/photos', headers: auth(token), payload: { kind, contentType, data: Buffer.from(bytes).toString('base64') } });

describe('metadata', () => {
  it('removes location, device data and comments from JPEG and keeps the picture', () => {
    const clean = stripMetadata(jpeg, 'image/jpeg')!;
    expect(text(clean)).not.toMatch(/GPS|Exif|xmpmeta|Pixel|taken at home/);
    expect(text(clean)).toContain('JFIF');
    expect(Array.from(clean.slice(-15))).toEqual(Array.from(jpeg.slice(-15)));
  });
  it('removes EXIF and XMP chunks from WebP, clears their flags and fixes the size', () => {
    const clean = stripMetadata(webp, 'image/webp')!;
    expect(text(clean)).not.toMatch(/GPS|xmpmeta|EXIF|XMP /);
    expect(text(clean)).toContain('VP8L');
    expect(clean[20]! & 0x0c).toBe(0);
    expect(clean[4]! | (clean[5]! << 8)).toBe(clean.length - 8);
  });
  it('refuses files that are not what they say', () => {
    expect(stripMetadata(webp, 'image/jpeg')).toBeNull();
    expect(stripMetadata(jpeg, 'image/webp')).toBeNull();
    expect(stripMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), 'image/jpeg')).toBeNull();
  });
});

describe('checks and who sees', () => {
  it('refuses nudity, gore, hate symbols, contact and payment details; sends children, violence and doubt to a person', () => {
    expect(decidePhoto([])).toEqual({ status: 'shown' });
    expect(decidePhoto(['nudity'])).toEqual({ status: 'refused', reason: 'nudity', rule: 'no-sexual-content' });
    expect(decidePhoto(['child', 'contact-details'])).toMatchObject({ status: 'refused', reason: 'contact-details' });
    expect(decidePhoto(['child'])).toEqual({ status: 'held', rule: 'adults-only' });
    expect(decidePhoto(['violence'])).toMatchObject({ status: 'held' });
  });
  it('shows to the owner always, never across a block, otherwise as the owner chose', () => {
    const f = { viewerId: 'a', ownerId: 'b', blocked: false, connected: false };
    expect(photoVisibleTo({ ...f, viewerId: 'b', setting: 'only-me' })).toBe(true);
    expect(photoVisibleTo({ ...f, setting: 'everyone' })).toBe(true);
    expect(photoVisibleTo({ ...f, setting: 'everyone', blocked: true })).toBe(false);
    expect(photoVisibleTo({ ...f, setting: 'connected' })).toBe(false);
    expect(photoVisibleTo({ ...f, setting: 'connected', connected: true })).toBe(true);
    expect(photoVisibleTo({ ...f, setting: 'only-me', connected: true })).toBe(false);
  });
});

describe('photos on the server', () => {
  it('stores a checked photo without its metadata and replaces the old one', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const first = (await upload(ama.sessionToken, 'profile')).json();
    expect(first.status).toBe('shown');
    const stored = await files.get(`photos/${ama.userId}/${first.id}`);
    expect(text(stored!.bytes)).not.toMatch(/GPS|Pixel/);
    const second = (await upload(ama.sessionToken, 'profile')).json();
    expect(await files.has(`photos/${ama.userId}/${first.id}`)).toBe(false);
    const mine = (await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json();
    expect(mine.photos.map((p: { id: string }) => p.id)).toEqual([second.id]);
    expect(mine.settings).toEqual({ profile: 'connected', cover: 'connected' });
    // Never in the event log.
    const stream = (await app.inject({ url: `/v1/streams/${ama.userId}`, headers: auth(ama.sessionToken) })).json();
    expect(JSON.stringify(stream)).not.toMatch(/pho_|photo/);
  });
  it('deletes a refused picture at once and keeps only the reason; holds others for a person', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    images.set(['payment-details']);
    const refused = (await upload(ama.sessionToken, 'cover')).json();
    expect(refused).toMatchObject({ status: 'refused', reason: 'payment-details', rule: 'no-scams' });
    expect(await files.has(`photos/${ama.userId}/${refused.id}`)).toBe(false);
    images.set(['child']);
    const held = await upload(ama.sessionToken, 'cover');
    expect(held.statusCode).toBe(202);
    expect(held.json().status).toBe('held');
    images.set('down');
    expect((await upload(ama.sessionToken, 'profile')).json().status).toBe('checking');
  });
  it('lets only allowed people see a photo, and answers like a missing photo otherwise', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const kofi = await member('kofi@example.com', 'kofi.b');
    await upload(ama.sessionToken, 'profile');
    const see = (who: { sessionToken: string }) => app.inject({ url: `/v1/people/${ama.userId}/photos/profile`, headers: auth(who.sessionToken) });
    expect((await see(ama)).statusCode).toBe(200);
    expect((await see(ama)).headers['x-robots-tag']).toBe('noindex, noimageindex');
    expect((await see(kofi)).statusCode).toBe(404);
    await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { profile: 'everyone' } });
    expect((await see(kofi)).statusCode).toBe(200);
    expect(await op(ama.sessionToken, 'block.added', newId('block'), { username: 'kofi.b' })).toMatchObject({ state: 'delivered' });
    expect((await see(kofi)).statusCode).toBe(404);
    expect((await app.inject({ url: `/v1/people/${ama.userId}/photos/profile` })).statusCode).toBe(401);
    expect((await app.inject({ url: `/v1/people/${kofi.userId}/photos/profile`, headers: auth(kofi.sessionToken) })).statusCode).toBe(404);
  });
  it('refuses wrong kinds, types, broken and oversized files, and removes photos on request', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    expect((await upload(ama.sessionToken, 'banner')).statusCode).toBe(422);
    expect((await upload(ama.sessionToken, 'profile', jpeg, 'image/gif')).statusCode).toBe(422);
    expect((await upload(ama.sessionToken, 'profile', webp, 'image/jpeg')).statusCode).toBe(422);
    expect((await upload(ama.sessionToken, 'profile', new Uint8Array(160_000).fill(0xff))).statusCode).toBe(422);
    const shown = (await upload(ama.sessionToken, 'profile', webp, 'image/webp')).json();
    expect(shown.status).toBe('shown');
    await app.inject({ method: 'DELETE', url: '/v1/me/photos/profile', headers: auth(ama.sessionToken) });
    expect(await files.has(`photos/${ama.userId}/${shown.id}`)).toBe(false);
    expect((await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json().photos).toEqual([]);
    expect((await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { cover: 'friends' } })).statusCode).toBe(422);
  });
});
