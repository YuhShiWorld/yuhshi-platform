/** Profile and cover photos (L26, W4): metadata removed, checked before anyone sees them, who sees them, deleted when replaced. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { decidePhoto, photoVisibleTo } from '../src/modules/photos';
import { inspect, sizeProblem, sniffType, stripMetadata } from '../src/pictures';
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

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
const le24 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff];
/** A JPEG of the given size with JFIF, an Exif block with GPS, XMP from a phone and a comment, then the picture. */
const jpegOf = (w: number, h: number, after: number[] = []) => Uint8Array.from([
  0xff, 0xd8,
  ...seg(0xe0, ascii('JFIF\0\x01\x01\0\0\x01\0\x01\0\0')),
  ...seg(0xe1, ascii('Exif\0\0GPSLatitude 4.05N GPSLongitude 9.70E')),
  ...seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Pixel 8</x:xmpmeta>')),
  ...seg(0xfe, ascii('taken at home')),
  ...seg(0xdb, new Array(65).fill(1)),
  ...seg(0xc0, [8, ...be16(h), ...be16(w), 1, 1, 0x11, 0]),
  0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x11, 0x22, 0x33, 0xff, 0xd9, ...after,
]);
const chunk = (id: string, data: number[]) => [...ascii(id), ...le32(data.length), ...data, ...(data.length % 2 ? [0] : [])];
const webpOf = (w: number, h: number, extra: number[] = [], flags = 0x0c) => {
  const body = [...ascii('WEBP'), ...chunk('VP8X', [flags, 0, 0, 0, ...le24(w - 1), ...le24(h - 1)]), ...chunk('VP8L', [0x2f, 1, 2, 3, 4]), ...chunk('EXIF', ascii('GPSLatitude 4.05N')), ...chunk('XMP ', ascii('<x:xmpmeta/>')), ...extra];
  return Uint8Array.from([...ascii('RIFF'), ...le32(body.length), ...body]);
};
const pngChunk = (id: string, data: number[]) => [...be32(data.length), ...ascii(id), ...data, 0, 0, 0, 0];
const pngOf = (w: number, h: number, extra: number[] = []) => Uint8Array.from([
  0x89, ...ascii('PNG\r\n\x1a\n'),
  ...pngChunk('IHDR', [...be32(w), ...be32(h), 8, 6, 0, 0, 0]),
  ...pngChunk('tEXt', ascii('Location\0Douala home')),
  ...pngChunk('eXIf', ascii('GPS 4.05N')),
  ...extra,
  ...pngChunk('IDAT', [1, 2, 3]),
  ...pngChunk('IEND', []),
]);
const jpeg = jpegOf(400, 400);
const webp = webpOf(300, 300);
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const upload = (token: string, kind: string, bytes: Uint8Array = jpeg) =>
  app.inject({ method: 'POST', url: '/v1/me/photos', headers: auth(token), payload: { kind, data: Buffer.from(bytes).toString('base64') } });

describe('checks 1 and 2: type from the bytes, nothing hidden or moving', () => {
  it('reads PNG, JPEG and WebP from their bytes and nothing else', () => {
    expect(sniffType(jpeg)).toBe('image/jpeg');
    expect(sniffType(webp)).toBe('image/webp');
    expect(sniffType(pngOf(200, 200))).toBe('image/png');
    expect(sniffType(Uint8Array.from(ascii('GIF89a........')))).toBeNull();
    expect(sniffType(Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>')))).toBeNull();
    expect(sniffType(Uint8Array.from(ascii('PK\x03\x04archive....')))).toBeNull();
  });
  it('reads the real size of each picture', () => {
    expect(inspect(jpegOf(640, 480))).toEqual({ ok: true, type: 'image/jpeg', width: 640, height: 480 });
    expect(inspect(webpOf(1200, 400))).toEqual({ ok: true, type: 'image/webp', width: 1200, height: 400 });
    expect(inspect(pngOf(256, 256))).toEqual({ ok: true, type: 'image/png', width: 256, height: 256 });
  });
  it('refuses data hidden after the picture and moving pictures', () => {
    expect(inspect(jpegOf(400, 400, ascii('PK\x03\x04zip')))).toEqual({ ok: false, reason: 'hidden-data' });
    expect(inspect(Uint8Array.from([...pngOf(200, 200), ...ascii('<script>')]))).toEqual({ ok: false, reason: 'hidden-data' });
    expect(inspect(Uint8Array.from([...webpOf(300, 300), 1, 2, 3, 4]))).toEqual({ ok: false, reason: 'hidden-data' });
    expect(inspect(pngOf(200, 200, pngChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])))).toEqual({ ok: false, reason: 'moving' });
    expect(inspect(webpOf(300, 300, chunk('ANIM', [0, 0, 0, 0, 0, 0])))).toEqual({ ok: false, reason: 'moving' });
    expect(inspect(webpOf(300, 300, [], 0x02))).toEqual({ ok: false, reason: 'moving' });
    expect(inspect(Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]))).toEqual({ ok: false, reason: 'broken' });
  });
});

describe('check 3: size and shape for each kind', () => {
  it('gives the exact limit', () => {
    expect(sizeProblem('profile', 400, 400, 50_000)).toBeNull();
    expect(sizeProblem('profile', 100, 100, 5_000)).toEqual({ reason: 'too-small', limit: 128 });
    expect(sizeProblem('profile', 800, 800, 50_000)).toEqual({ reason: 'too-large', limit: 512 });
    expect(sizeProblem('profile', 400, 300, 50_000)).toEqual({ reason: 'wrong-shape', limit: '1:1' });
    expect(sizeProblem('profile', 400, 400, 200_000)).toMatchObject({ reason: 'file-too-large' });
    expect(sizeProblem('cover', 1200, 400, 100_000)).toBeNull();
    expect(sizeProblem('cover', 450, 150, 50_000)).toEqual({ reason: 'too-small', limit: 600 });
    expect(sizeProblem('logo', 512, 128, 20_000)).toBeNull();
    expect(sizeProblem('logo', 512, 100, 20_000)).toEqual({ reason: 'wrong-shape', limit: '1:1' });
    expect(sizeProblem('listing', 7000, 7000, 100)).toEqual({ reason: 'too-many-pixels', limit: 36 });
  });
});

describe('check 5: private data removed', () => {
  it('removes location, device data and comments from JPEG and keeps the picture', () => {
    const clean = stripMetadata(jpeg, 'image/jpeg');
    expect(text(clean)).not.toMatch(/GPS|Exif|xmpmeta|Pixel|taken at home/);
    expect(text(clean)).toContain('JFIF');
    expect(inspect(clean)).toEqual({ ok: true, type: 'image/jpeg', width: 400, height: 400 });
  });
  it('removes text, Exif, time and colour-profile chunks from PNG', () => {
    const clean = stripMetadata(pngOf(200, 200, pngChunk('iCCP', ascii('Douala profile\0\0'))), 'image/png');
    expect(text(clean)).not.toMatch(/Douala|GPS|Location/);
    expect(inspect(clean)).toMatchObject({ ok: true, width: 200 });
  });
  it('removes EXIF and XMP chunks from WebP, clears their flags and fixes the size', () => {
    const clean = stripMetadata(webp, 'image/webp');
    expect(text(clean)).not.toMatch(/GPS|xmpmeta|EXIF|XMP /);
    expect(clean[20]! & 0x0c).toBe(0);
    expect(inspect(clean)).toEqual({ ok: true, type: 'image/webp', width: 300, height: 300 });
  });
});

describe('scan decisions and who sees', () => {
  it('refuses nudity, gore, hate symbols, contact, payment and sensitive numbers; sends children, violence, weapons, drugs, brands, copies and doubt to a person', () => {
    expect(decidePhoto([])).toEqual({ status: 'shown' });
    expect(decidePhoto(['nudity'])).toEqual({ status: 'refused', reason: 'nudity', rule: 'no-sexual-content' });
    expect(decidePhoto(['child', 'contact-details'])).toMatchObject({ status: 'refused', reason: 'contact-details' });
    expect(decidePhoto(['sensitive-numbers'])).toMatchObject({ status: 'refused', rule: 'privacy' });
    for (const l of ['child', 'violence', 'weapons', 'drugs', 'brand', 'copy', 'uncertain'] as const) expect(decidePhoto([l]).status, l).toBe('held');
    expect(decidePhoto(['nudity', 'child-sexual'])).toEqual({ status: 'escalated', rule: 'never-allowed' });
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
    const second = (await upload(ama.sessionToken, 'profile', pngOf(256, 256))).json();
    expect(second.status).toBe('shown');
    expect(await files.has(`photos/${ama.userId}/${first.id}`)).toBe(false);
    expect((await files.get(`photos/${ama.userId}/${second.id}`))!.contentType).toBe('image/png');
    const mine = (await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json();
    expect(mine.photos.map((p: { id: string }) => p.id)).toEqual([second.id]);
    expect(mine.settings).toEqual({ profile: 'connected', cover: 'connected' });
    const stream = (await app.inject({ url: `/v1/streams/${ama.userId}`, headers: auth(ama.sessionToken) })).json();
    expect(JSON.stringify(stream)).not.toMatch(/pho_|photo/);
  });
  it('deletes a refused picture at once and keeps only the reason; holds others for a person', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    images.set(['payment-details']);
    const refused = (await upload(ama.sessionToken, 'cover', webpOf(1200, 400))).json();
    expect(refused).toMatchObject({ status: 'refused', reason: 'payment-details', rule: 'no-scams' });
    expect(await files.has(`photos/${ama.userId}/${refused.id}`)).toBe(false);
    images.set(['child']);
    const held = await upload(ama.sessionToken, 'cover', webpOf(1200, 400));
    expect(held.statusCode).toBe(202);
    expect(held.json().status).toBe('held');
    images.set('down');
    expect((await upload(ama.sessionToken, 'profile')).json().status).toBe('checking');
  });
  it('keeps the most serious case out of view, under a restricted key, and pauses new pictures', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    images.set(['child-sexual']);
    const res = (await upload(ama.sessionToken, 'profile')).json();
    expect(res.status).toBe('held');
    expect(await files.has(`photos/${ama.userId}/${res.id}`)).toBe(false);
    expect(await files.has(`evidence/${ama.userId}/${res.id}`)).toBe(true);
    expect((await upload(ama.sessionToken, 'profile')).statusCode).toBe(403);
    await app.inject({ method: 'DELETE', url: '/v1/me/photos/profile', headers: auth(ama.sessionToken) });
    expect(await files.has(`evidence/${ama.userId}/${res.id}`)).toBe(true);
    expect((await app.inject({ url: `/v1/people/${ama.userId}/photos/profile`, headers: auth(ama.sessionToken) })).statusCode).toBe(404);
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
  it('refuses with plain reasons: not a picture, moving, hidden data, wrong size or shape, Org kinds not yet', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const why = async (kind: string, bytes: Uint8Array) => (await upload(ama.sessionToken, kind, bytes)).json().message as string;
    expect(await why('profile', Uint8Array.from(ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')))).toMatch(/not a picture/);
    expect(await why('profile', webpOf(300, 300, chunk('ANIM', [0, 0, 0, 0, 0, 0])))).toMatch(/Moving pictures/);
    expect(await why('profile', jpegOf(400, 400, ascii('PK\x03\x04')))).toMatch(/hidden inside/);
    expect(await why('profile', jpegOf(100, 100))).toMatch(/at least 128 pixels/);
    expect(await why('cover', jpegOf(900, 900))).toMatch(/Crop it to 3:1/);
    expect((await upload(ama.sessionToken, 'logo')).statusCode).toBe(422);
    expect((await upload(ama.sessionToken, 'banner')).statusCode).toBe(422);
    const shown = (await upload(ama.sessionToken, 'profile', webp)).json();
    expect(shown.status).toBe('shown');
    await app.inject({ method: 'DELETE', url: '/v1/me/photos/profile', headers: auth(ama.sessionToken) });
    expect(await files.has(`photos/${ama.userId}/${shown.id}`)).toBe(false);
    expect((await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json().photos).toEqual([]);
    expect((await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { cover: 'friends' } })).statusCode).toBe(422);
  });
});
