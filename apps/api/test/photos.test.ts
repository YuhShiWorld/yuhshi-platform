/** Profile and cover photos (L26, W4, W5): rebuilt clean, checked by Yuhshi before anyone sees them, who sees them, deleted when replaced. */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { MemoryFileStore, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { decidePhoto, photoVisibleTo } from '../src/modules/photos';
import { inspect, sizeProblem, sniffType } from '../src/pictures';
import { addFingerprints, dbFingerprintStore } from '../src/fingerprint-store';
import { decode, encodeJpeg, encodePng, encodeWebp, pdq, YuhshiImageScanner } from '@yuhshi/scan';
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
/** Real pictures for the paths that decode them: a soft gradient with a few shapes, like a photo. */
const pixels = (w: number, h: number, seed = 1) => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const ring = Math.hypot(x - w * 0.4, y - h * 0.5) < Math.min(w, h) * 0.25 ? 90 : 0;
    data[i] = (x * 255 * seed) / w % 256;
    data[i + 1] = ((y * 255) / h + ring) % 256;
    data[i + 2] = (((x + y) * 128) / (w + h) + 60 * seed) % 256;
    data[i + 3] = 255;
  }
  return { data, width: w, height: h };
};
/** A phone JPEG: location, phone model and a comment spliced in after the start, as cameras write them. */
const phoneJpeg = async (w: number, h: number, seed = 1) => {
  const j = await encodeJpeg(pixels(w, h, seed));
  return Uint8Array.from([0xff, 0xd8, ...seg(0xe1, ascii('Exif\0\0GPSLatitude 4.05N GPSLongitude 9.70E')), ...seg(0xe1, ascii('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Pixel 8</x:xmpmeta>')), ...seg(0xfe, ascii('taken at home')), ...j.subarray(2)]);
};
/** A different picture altogether: diagonal stripes and a band, nothing like the gradient above. */
const stripes = (w: number, h: number) => {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const on = Math.floor((x + 2 * y) / 24) % 2 === 0;
    const band = y > h * 0.6 && y < h * 0.8;
    data[i] = band ? 245 : on ? 32 : 200;
    data[i + 1] = band ? 185 : on ? 198 : 60;
    data[i + 2] = band ? 66 : on ? 178 : 90;
    data[i + 3] = 255;
  }
  return { data, width: w, height: h };
};
let jpeg: Uint8Array;
let webp: Uint8Array;
beforeAll(async () => {
  jpeg = await phoneJpeg(400, 400);
  webp = await encodeWebp(pixels(300, 300, 2));
});
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');
const upload = (token: string, kind: string, bytes: Uint8Array = jpeg) =>
  app.inject({ method: 'POST', url: '/v1/me/photos', headers: auth(token), payload: { kind, data: Buffer.from(bytes).toString('base64') } });

describe('checks 1 and 2: type from the bytes, nothing hidden or moving', () => {
  it('reads PNG, JPEG and WebP from their bytes and nothing else', () => {
    expect(sniffType(jpeg)).toBe('image/jpeg');
    expect(sniffType(webp)).toBe('image/webp');
    expect(sniffType(webpOf(300, 300))).toBe('image/webp');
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
  it('checks 4 and 5: stores only clean WebP rebuilds at each kept size, and replaces the old photo', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    const first = (await upload(ama.sessionToken, 'profile')).json();
    expect(first.status).toBe('shown');
    const keys = files.keys().filter((k) => k.includes(first.id));
    // A 400 px upload: the 512 size would only enlarge it, so it is stored at 400, 256, 128 and 64.
    expect(keys.sort()).toEqual([400, 256, 128, 64].map((w) => `photos/${ama.userId}/${first.id}/${w}.webp`).sort());
    for (const k of keys) {
      const f = (await files.get(k))!;
      expect(f.contentType).toBe('image/webp');
      expect(text(f.bytes.subarray(8, 12))).toBe('WEBP');
      expect(text(f.bytes)).not.toMatch(/GPS|Pixel|taken at home|Exif|xmpmeta/);
    }
    // The upload as received was kept only until the scan decided.
    expect(await files.has(`pending/${ama.userId}/${first.id}`)).toBe(false);
    const second = (await upload(ama.sessionToken, 'profile', await encodePng(pixels(256, 256, 3)))).json();
    expect(second.status).toBe('shown');
    expect(files.keys().some((k) => k.includes(first.id))).toBe(false);
    const mine = (await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json();
    expect(mine.photos.map((p: { id: string }) => p.id)).toEqual([second.id]);
    expect(mine.settings).toEqual({ profile: 'connected', cover: 'connected' });
    const stream = (await app.inject({ url: `/v1/streams/${ama.userId}`, headers: auth(ama.sessionToken) })).json();
    expect(JSON.stringify(stream)).not.toMatch(/pho_|photo/);
  });
  it('deletes a refused picture at once and keeps only the reason; holds others for a person', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    images.set(['payment-details']);
    const cover = await encodeWebp(pixels(1200, 400));
    const refused = (await upload(ama.sessionToken, 'cover', cover)).json();
    expect(refused).toMatchObject({ status: 'refused', reason: 'payment-details', rule: 'no-scams' });
    expect(files.keys().some((k) => k.includes(refused.id))).toBe(false);
    images.set(['child']);
    const held = await upload(ama.sessionToken, 'cover', cover);
    expect(held.statusCode).toBe(202);
    expect(held.json().status).toBe('held');
    images.set('down');
    expect((await upload(ama.sessionToken, 'profile')).json().status).toBe('checking');
  });
  it('scans again every photo left Checking, and never shows it before then', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { profile: 'everyone' } });
    images.set('down');
    const waiting = (await upload(ama.sessionToken, 'profile')).json();
    expect(waiting.status).toBe('checking');
    expect(await files.has(`pending/${ama.userId}/${waiting.id}`)).toBe(true);
    expect((await app.inject({ url: `/v1/people/${ama.userId}/photos/profile`, headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    images.set('down');
    expect(await app.jobs.rescanPhotos()).toEqual({ scanned: 0, waiting: 1 });
    expect(await app.jobs.rescanPhotos()).toEqual({ scanned: 1, waiting: 0 });
    expect(await files.has(`pending/${ama.userId}/${waiting.id}`)).toBe(false);
    expect((await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json().photos[0].status).toBe('shown');
    expect((await app.inject({ url: `/v1/people/${ama.userId}/photos/profile`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
  });
  it('keeps the most serious case out of view, under a restricted key, and pauses new pictures', async () => {
    const ama = await member('ama@example.com', 'ama.m');
    images.set(['child-sexual']);
    const res = (await upload(ama.sessionToken, 'profile')).json();
    expect(res.status).toBe('held');
    expect(files.keys().some((k) => k.startsWith(`photos/${ama.userId}/${res.id}`))).toBe(false);
    // Kept as received, under the restricted key, and nowhere else.
    expect(Buffer.from((await files.get(`evidence/${ama.userId}/${res.id}`))!.bytes).equals(Buffer.from(jpeg))).toBe(true);
    expect(await files.has(`pending/${ama.userId}/${res.id}`)).toBe(false);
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
    expect((await see(ama)).headers['content-type']).toBe('image/webp');
    // Lite and small avatars ask for a width; the smallest stored size at least that wide comes back.
    const sized = async (w: number) => (await decode(new Uint8Array((await app.inject({ url: `/v1/people/${ama.userId}/photos/profile?w=${w}`, headers: auth(ama.sessionToken) })).rawPayload), 'image/webp')).width;
    expect(await sized(100)).toBe(128);
    expect(await sized(9999)).toBe(400);
    expect(await sized(40)).toBe(64);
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
    // Looks like a JPEG from its headers, but its picture can't be decoded.
    expect(await why('profile', jpegOf(400, 400))).toMatch(/couldn't be read/);
    expect((await upload(ama.sessionToken, 'logo')).statusCode).toBe(422);
    expect((await upload(ama.sessionToken, 'banner')).statusCode).toBe(422);
    const shown = (await upload(ama.sessionToken, 'profile', webp)).json();
    expect(shown.status).toBe('shown');
    await app.inject({ method: 'DELETE', url: '/v1/me/photos/profile', headers: auth(ama.sessionToken) });
    expect(files.keys().some((k) => k.includes(shown.id))).toBe(false);
    expect((await app.inject({ url: '/v1/me/photos', headers: auth(ama.sessionToken) })).json().photos).toEqual([]);
    expect((await app.inject({ method: 'POST', url: '/v1/me/photos/settings', headers: auth(ama.sessionToken), payload: { cover: 'friends' } })).statusCode).toBe(422);
  });
});

describe('Yuhshi’s own scan service in the API', () => {
  it('matches fingerprint lists kept in the database, and refuses unknown lists or malformed values', async () => {
    const scan = new YuhshiImageScanner(dbFingerprintStore(db));
    const real = await buildServer({
      db,
      providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: scan },
      files,
      siteOrigin: 'https://yuhshi.com',
      now: () => clock,
      webauthn: fakeWebAuthn,
    });
    const prev = app;
    app = real;
    try {
      const ama = await member('ama@example.com', 'ama.m');
      // A picture someone else already uploaded and a reviewer confirmed: a resized copy still matches.
      const listed = await phoneJpeg(512, 512, 5);
      const { hash } = await pdq(await decode(await phoneJpeg(300, 300, 5), 'image/jpeg'));
      await expect(addFingerprints(db, 'somewhere', [{ kind: 'pdq', value: hash }], clock)).rejects.toThrow(/unknown/);
      await expect(addFingerprints(db, 'yuhshi-confirmed', [{ kind: 'md5', value: 'xyz' }], clock)).rejects.toThrow(/malformed/);
      expect(await addFingerprints(db, 'yuhshi-confirmed', [{ kind: 'pdq', value: hash.toUpperCase() }], clock)).toBe(1);
      const res = (await upload(ama.sessionToken, 'profile', listed)).json();
      expect(res.status).toBe('held');
      expect(await files.has(`evidence/${ama.userId}/${res.id}`)).toBe(true);
      const ordinary = await member('kofi@example.com', 'kofi.b');
      expect((await upload(ordinary.sessionToken, 'profile', await encodeJpeg(stripes(400, 400)))).json().status).toBe('shown');
      const row = (await db.query<{ scanned_by: string }>("SELECT scanned_by FROM profile_photos WHERE status = 'shown'"))[0]!;
      expect(JSON.parse(row.scanned_by)).toMatchObject({ scanner: 'yuhshi', versions: { content: expect.stringContaining('NSFWJS') } });
    } finally {
      app = prev;
      await real.close();
    }
  }, 60000);
});
