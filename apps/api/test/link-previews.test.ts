/** Link previews (owner, 2026-12-18; registers/link-previews.v1.json): Facebook's card for a pasted link, made by YuhShi's server. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { migrate, pgliteDb, readStream, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore } from '@yuhshi/providers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildServer } from '../src/server';
import { privateAddress, type PageFetch, type PageResponse } from '../src/safe-fetch';
import { allowedUrl, readPage } from '../src/modules/link-previews';
import { encodeJpeg, labelsForText } from '@yuhshi/scan';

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
/** The pages the fake web answers with, by address; every address asked for is noted. */
let web: Record<string, PageResponse>;
let asked: string[];
const fakeWeb: PageFetch = async (url) => {
  asked.push(url);
  const page = web[url];
  if (!page) throw new Error('unreachable');
  return page;
};

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  web = {};
  asked = [];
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
    pageFetch: fakeWeb,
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


const html = (s: string): PageResponse => ({ status: 200, type: 'text/html', bytes: new TextEncoder().encode(s), location: null });
async function jpeg(w: number, h: number): Promise<PageResponse> {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < data.length; i += 4) [data[i], data[i + 1], data[i + 2], data[i + 3]] = [(i / 4) % 255, 120, 60, 255];
  return { status: 200, type: 'image/jpeg', bytes: new Uint8Array(await encodeJpeg({ data, width: w, height: h })), location: null };
}
const preview = async (token: string, url: string) => (await app.inject({ url: `/v1/link-previews?url=${encodeURIComponent(url)}`, headers: auth(token) })).json();

describe('link previews (owner, 2026-12-18)', () => {
  it('reads the page on YuhShi\'s server: Open Graph words, the site and a rebuilt picture, kept for a week', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    web['https://news.example.org/jollof'] = html(`<html><head><title>Old title</title>
      <meta property="og:title" content="Jollof wars: Ghana &amp; Nigeria">
      <meta content="Who makes it best? A taste test in Accra." property="og:description">
      <meta property="og:site_name" content="Example News"><meta property="og:image" content="/pics/jollof.jpg"></head></html>`);
    web['https://news.example.org/pics/jollof.jpg'] = await jpeg(1200, 630);
    const r = await preview(ama.sessionToken, 'news.example.org/jollof');
    expect(r.preview).toMatchObject({ url: 'https://news.example.org/jollof', host: 'news.example.org', site: 'Example News', title: 'Jollof wars: Ghana & Nigeria', description: 'Who makes it best? A taste test in Accra.', image: { width: 1200, height: 630 } });
    const pic = await app.inject({ url: `/v1/link-previews/${r.preview.image.id}/image?w=640` });
    expect(pic.statusCode).toBe(200);
    expect(pic.headers['content-type']).toBe('image/webp');
    // Kept: the second person to paste it gets the same card without the page being read again.
    const kofi = await member('kofi@example.com', 'kofi.b');
    await preview(kofi.sessionToken, 'https://news.example.org/jollof');
    expect(asked.filter((a) => a.endsWith('/jollof'))).toHaveLength(1);
  });

  it('follows a redirect only to an allowed address, and needs a signed-in person', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    web['https://short.example.com/a'] = { status: 301, type: '', bytes: new Uint8Array(), location: 'https://wa.me/233200000000' };
    expect((await preview(ama.sessionToken, 'https://short.example.com/a')).preview).toBeNull();
    expect((await app.inject({ url: '/v1/link-previews?url=https%3A%2F%2Fexample.com%2F' })).statusCode).toBe(401);
  });

  it('never makes a card for contact, messaging or payment links, or link shorteners', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    for (const url of ['https://wa.me/233200000000', 'https://t.me/someone', 'https://bit.ly/abc', 'https://paypal.me/ama', 'https://www.whatsapp.com/', 'ftp://example.com/file', 'http://example.com:8080/x']) {
      expect((await preview(ama.sessionToken, url)).preview, url).toBeNull();
    }
    expect(asked).toEqual([]);
  });

  it('shows no picture a scan labels, and no card at all for an escalated one', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    web['https://a.example.com/p'] = html('<meta property="og:title" content="A page"><meta property="og:image" content="https://a.example.com/i.jpg">');
    web['https://a.example.com/i.jpg'] = await jpeg(800, 800);
    images.set(['nudity']);
    expect((await preview(ama.sessionToken, 'https://a.example.com/p')).preview).toMatchObject({ title: 'A page', image: null });
    web['https://b.example.com/p'] = html('<meta property="og:title" content="B page"><meta property="og:image" content="https://b.example.com/i.jpg">');
    web['https://b.example.com/i.jpg'] = await jpeg(800, 800);
    images.set(['child-sexual']);
    expect((await preview(ama.sessionToken, 'https://b.example.com/p')).preview).toBeNull();
    // Straight to the urgent safety queue, with the evidence kept.
    const c = (await db.query<{ queue: string; subject_ref: string }>("SELECT queue, subject_ref FROM cases WHERE source = 'system'"))[0];
    expect(c).toMatchObject({ queue: 'urgent', subject_ref: 'https://b.example.com/p' });
    expect([...files.keys()].some((k) => k.startsWith('evidence/link-previews/'))).toBe(true);
  });

  it('lets a YuhComment carry a web link, but still no contact, messaging or payment link', async () => {
    const words = (t: string) => labelsForText(t, { webLinks: true });
    expect(words('Watch this: https://www.youtube.com/watch?v=12345678901')).toEqual([]);
    expect(words('recipe at example.com/jollof/2024/12/18/123456789')).toEqual([]);
    expect(words('text me https://wa.me/233200000000')).toContain('contact-details');
    expect(words('pay me at paypal.me/ama')).toContain('payment-details');
    expect(words('call 024 412 3456')).toContain('contact-details');
    // Everywhere else (titles, pictures' words) a web address still counts as contact details.
    expect(labelsForText('see example.com/page')).toContain('contact-details');
  });

  it('reads only the words: no tags, controls or endless text, and relative pictures resolved', () => {
    const r = readPage(`<title>T</title><meta name="description" content="&lt;b&gt;Bold&lt;/b&gt;\u0007 ${'word '.repeat(100)}"><meta name="twitter:image" content="img.png">`, 'https://x.example.com/a/b');
    expect(r.title).toBe('T');
    expect(r.description!.length).toBeLessThanOrEqual(301);
    expect(r.description!.startsWith('Bold')).toBe(true);
    expect(r.image).toBe('https://x.example.com/a/img.png');
    expect(allowedUrl('example.com/x#part')).toBe('https://example.com/x');
    expect(allowedUrl('javascript:alert(1)')).toBeNull();
  });

  it('never reaches an address inside a private network', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '224.0.0.1']) expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) expect(privateAddress(ip), ip).toBe(false);
  });
});
