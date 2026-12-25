/**
 * Music from partners (registers/music.v1.json). Epidemic Sound is a pretend server answering its own Partner Content
 * API addresses, so the whole way is tested: the key stays on the server, the partner sees only a code per person,
 * tracks are heard before they are used, the file comes through a link that ends, every hear and use is told, and a
 * posted video keeps its track. Pixabay tracks are picked by staff: one adds, another approves, and they stay off
 * until switched on.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName } from '@yuhshi/providers';
import { readTrackKey, trackLine } from '@yuhshi/registers/music';
import { buildServer } from '../src/server';
import { customerFor, musicSweep, setMusicPartner } from '../src/modules/music';
import { epidemicTracks } from '../src/music/epidemic';
import type { PageFetch } from '../src/safe-fetch';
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

const BASE = 'https://partner-content-api.epidemicsound.com/v0';
const MP3 = readFileSync(join(__dirname, 'fixtures', 'tone.mp3'));
type Call = { url: string; method: string; headers: Record<string, string>; body: string | null };
let calls: Call[] = [];
const track = (id: string, more: Record<string, unknown> = {}) => ({ id, title: `Harmattan morning ${id}`, mainArtists: ['Kofi Mensah'], featuredArtists: [], length: 154, bpm: 96, moods: [{ id: 'm1', name: 'Calm' }], genres: [], images: { S: `https://cdn.example.com/${id}.jpg` }, isPreviewOnly: false, isExplicit: false, added: '2026-01-01', waveformUrl: 'https://cdn.example.com/w', ...more });
const http = async (url: string, init?: RequestInit): Promise<Response> => {
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? {}).forEach((v, k) => (headers[k] = v));
  calls.push({ url, method: init?.method ?? 'GET', headers, body: typeof init?.body === 'string' ? init.body : null });
  const json = (j: unknown, status = 200) => new Response(JSON.stringify(j), { status, headers: { 'content-type': 'application/json' } });
  if (url.startsWith(`${BASE}/tracks/search`) || url.startsWith(`${BASE}/tracks?`)) return json({ tracks: [track('t1'), track('t2', { isExplicit: true }), track('t3', { isPreviewOnly: true })], pagination: { limit: 30, page: 1 }, links: { next: null, prev: null } });
  if (/\/tracks\/t[12]\/stream$/.test(url)) return json({ url: 'https://stream.example.com/t1.m3u8', expires: '2026-12-25T12:00:00Z' });
  if (/\/tracks\/t[12]\/download\?/.test(url)) return json({ url: 'https://files.example.com/t1.mp3', expires: '2026-12-26T10:00:00Z' });
  if (url === 'https://files.example.com/t1.mp3') return new Response(MP3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  if (url === `${BASE}/analytics/report`) return json({});
  return json({ message: 'no answer' }, 404);
};
const pages: PageFetch = async (url) => (url.startsWith('https://cdn.pixabay.com/') ? { status: 200, type: 'audio/mpeg', bytes: new Uint8Array(MP3), location: null } : { status: 404, type: 'text/html', bytes: new Uint8Array(), location: null });

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let vault: MemoryVault;
let clock = new Date('2026-12-25T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-25T10:00:00.000Z');
  calls = [];
  setMusicPartner(undefined);
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  vault = new MemoryVault();
  app = await buildServer({ db, providers: { email: mail, ageCheck: new TestAgeCheckProvider(), payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() }, siteOrigin: 'https://yuhshi.com', now: () => clock, webauthn: fakeWebAuthn, files: new MemoryFileStore(), vault, httpFetch: http, pageFetch: pages });
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const ctxOf = () => ({ db, vault, now: () => clock, httpFetch: http, siteOrigin: 'https://yuhshi.com', environment: 'test' }) as never;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function signIn(email: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  return (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
}
async function staffer(email: string) {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query("INSERT INTO staff (user_id, roles, added_at) VALUES ($1, '{content}', now())", [first.userId]);
  return { userId: first.userId, sessionToken: done.sessionToken as string };
}
const key = () => vault.put(vaultName('music-epidemic', 'test', 'apiKey'), 'epidemic_live_secret');
const list = async (t: string, q = '') => (await app.inject({ method: 'GET', url: `/v1/music${q}`, headers: auth(t) })).json() as { sources: Array<{ id: string; credit: string; tracks: Array<{ key: string; title: string; explicit: boolean }> }> };

describe('Music from partners: Epidemic Sound', () => {
  it('lists nothing from a partner until its key is saved, then only usable tracks, asked with a code per person', async () => {
    const ama = await signIn('ama@example.com');
    expect((await list(ama.sessionToken)).sources).toEqual([]);
    await key();
    const got = await list(ama.sessionToken, '?mood=calm');
    expect(got.sources.map((s) => s.id)).toEqual(['epidemic']);
    expect(got.sources[0]!.credit).toBe('Music from Epidemic Sound');
    // The preview-only track is left out, and an explicit one waits for the age check.
    expect(got.sources[0]!.tracks.map((t) => t.key)).toEqual(['epidemic:t1']);
    const asked = calls.find((c) => c.url.startsWith(`${BASE}/tracks?`))!;
    expect(asked.headers.authorization).toBe('Bearer epidemic_live_secret');
    expect(asked.headers['x-partner-user-id']).toBe(customerFor(ama.userId, 'epidemic'));
    expect(asked.headers['x-partner-user-id']).not.toContain(ama.userId);
    expect(asked.url).toContain('mood=calm');
    // The key is never sent to the app.
    expect(JSON.stringify(got)).not.toContain('epidemic_live_secret');
    await db.query('UPDATE users SET age_checked_at = now() WHERE id = $1', [ama.userId]);
    expect((await list(ama.sessionToken, '?term=morning')).sources[0]!.tracks.map((t) => t.key)).toEqual(['epidemic:t1', 'epidemic:t2']);
  });

  it('keeps a search from leaving YuhShi when it holds contact details, and keeps lists without a search for a while', async () => {
    const ama = await signIn('ama@example.com');
    await key();
    await list(ama.sessionToken, `?term=${encodeURIComponent('call me on +233 24 123 4567')}`);
    expect(calls.some((c) => c.url.includes('term='))).toBe(false);
    await list(ama.sessionToken);
    await list(ama.sessionToken);
    expect(calls.filter((c) => c.url.startsWith(`${BASE}/tracks?`)).length).toBe(1);
  });

  it('hears, then uses: the file comes through YuhShi with a link that ends, the download link is asked once, and both are told', async () => {
    const ama = await signIn('ama@example.com');
    await key();
    await list(ama.sessionToken);
    const hear = (await app.inject({ method: 'POST', url: '/v1/music/epidemic:t1/hear', headers: auth(ama.sessionToken) })).json();
    expect(hear).toMatchObject({ url: 'https://stream.example.com/t1.m3u8', stream: 'hls' });
    const use = (await app.inject({ method: 'POST', url: '/v1/music/epidemic:t1/use', headers: auth(ama.sessionToken) })).json();
    expect(use.track).toMatchObject({ key: 'epidemic:t1', title: 'Harmattan morning t1', artists: ['Kofi Mensah'], seconds: 154 });
    expect(use.file).toMatch(/^https:\/\/app\.yuhshi\.com\/v1\/music\/file\?key=epidemic%3At1&until=\d+&sig=/);
    await app.inject({ method: 'POST', url: '/v1/music/epidemic:t1/use', headers: auth(ama.sessionToken) });
    expect(calls.filter((c) => c.url.includes('/download?')).length).toBe(1);
    const u = new URL(use.file);
    const file = await app.inject({ method: 'GET', url: `${u.pathname}${u.search}` });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('audio/mpeg');
    expect(file.rawPayload.equals(MP3)).toBe(true);
    // A changed or ended link gives nothing.
    expect((await app.inject({ method: 'GET', url: `${u.pathname}${u.search.replace(/sig=./, (x) => (x === 'sig=x' ? 'sig=y' : 'sig=x'))}` })).statusCode).toBe(404);
    clock = new Date(clock.getTime() + 61 * 60_000);
    expect((await app.inject({ method: 'GET', url: `${u.pathname}${u.search}` })).statusCode).toBe(404);
    // Told in one batch, with the code only.
    expect((await musicSweep(ctxOf())).told).toBe(3);
    const told = JSON.parse(calls.find((c) => c.url === `${BASE}/analytics/report`)!.body!) as { events: Array<{ userId: string; analyticsEvent: { type: string } }> };
    expect(told.events.map((e) => e.analyticsEvent.type)).toEqual(['trackPreviewed', 'trackDownloaded', 'trackDownloaded']);
    expect(told.events.every((e) => e.userId === customerFor(ama.userId, 'epidemic'))).toBe(true);
    expect((await db.query('SELECT 1 FROM music_events')).length).toBe(0);
  });

  it('refuses a track it never handed out, and one switched off in the person’s place', async () => {
    const ama = await signIn('ama@example.com');
    await key();
    expect((await app.inject({ method: 'POST', url: '/v1/music/epidemic:t1/use', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/v1/music/bogus/use', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    await list(ama.sessionToken);
    await db.query("INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ('partner:music-epidemic', '*', false, now())");
    expect((await app.inject({ method: 'POST', url: '/v1/music/epidemic:t1/use', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    expect((await list(ama.sessionToken)).sources).toEqual([]);
  });

  it('keeps a posted video’s track, gives its credit to people who may see it, and refuses a made-up one', async () => {
    const ama = await signIn('ama@example.com');
    await key();
    await list(ama.sessionToken);
    const { keepVideoTrack, trackUsable, videoTrack } = await import('../src/modules/music');
    expect(await trackUsable(db, 'epidemic:nope')).toBeNull();
    expect(await trackUsable(db, 'epidemic:t1')).toBe('epidemic:t1');
    await db.query(`INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, music, created_at, posted_at) VALUES ('vid_01JH0000000000000000000000', $1, 'glints', 'posted', 'everyone', 'everyone', 'Morning run', 20, 720, 1280, '{}', true, now(), now())`, [ama.userId]);
    await keepVideoTrack(db, 'vid_01JH0000000000000000000000', 'epidemic:t1', clock);
    const t = await videoTrack(ctxOf(), 'vid_01JH0000000000000000000000');
    expect(t).toMatchObject({ title: 'Harmattan morning t1', credit: 'Music from Epidemic Sound' });
    const r = (await app.inject({ method: 'GET', url: '/v1/videos/vid_01JH0000000000000000000000/track', headers: auth(ama.sessionToken) })).json();
    expect(r.track).toMatchObject({ title: 'Harmattan morning t1', artists: ['Kofi Mensah'], credit: 'Music from Epidemic Sound' });
    // A used track is kept past the usual time, so its credit never goes.
    clock = new Date(clock.getTime() + 40 * 24 * 3_600_000);
    await musicSweep(ctxOf());
    expect((await db.query("SELECT 1 FROM music_seen WHERE key = 'epidemic:t1'")).length).toBe(1);
  });
});

describe('Music from partners: Pixabay, picked by staff', () => {
  const page = 'https://pixabay.com/music/beats-morning-in-accra-123456/';
  const file = 'https://cdn.pixabay.com/download/audio/2026/01/01/audio_ab12cd.mp3';
  it('is added from Pixabay’s own hosts only, approved by someone else, and shown only once switched on', async () => {
    const efua = await staffer('efua@yuhshi.com');
    const kwame = await staffer('kwame@yuhshi.com');
    const ama = await signIn('ama@example.com');
    const add = (body: Record<string, unknown>) => app.inject({ method: 'POST', url: '/internal/v1/music/picked', headers: auth(efua.sessionToken), payload: { page, file, title: 'Morning in Accra', artists: 'Ama Owusu', mood: 'bright', ...body } });
    expect((await add({ page: 'https://example.com/music/x-1/' })).statusCode).toBe(422);
    expect((await add({ file: 'https://example.com/a.mp3' })).statusCode).toBe(422);
    expect((await add({ mood: 'sad' })).statusCode).toBe(422);
    const ok = (await add({})).json();
    expect(ok.key).toBe('pixabay:123456');
    // Members never reach the staff side.
    expect((await app.inject({ method: 'GET', url: '/internal/v1/music/picked', headers: auth(ama.sessionToken) })).statusCode).toBe(404);
    const decide = (t: string, decision: string, why?: string) => app.inject({ method: 'POST', url: '/internal/v1/music/picked/pixabay:123456', headers: auth(t), payload: { decision, ...(why ? { why } : {}) } });
    expect((await decide(efua.sessionToken, 'approve')).statusCode).toBe(403);
    expect((await decide(kwame.sessionToken, 'approve')).json().state).toBe('open');
    // Off until staff switch Pixabay on (counsel first).
    expect((await list(ama.sessionToken)).sources).toEqual([]);
    await db.query("INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ('partner:music-pixabay', '*', true, now())");
    const shown = await list(ama.sessionToken, '?term=acc');
    expect(shown.sources).toMatchObject([{ id: 'pixabay', credit: 'Music from Pixabay', tracks: [{ key: 'pixabay:123456', title: 'Morning in Accra' }] }]);
    // Search starts at the start of a word, never the middle.
    expect((await list(ama.sessionToken, '?term=ccra')).sources[0]!.tracks).toEqual([]);
    const use = (await app.inject({ method: 'POST', url: '/v1/music/pixabay:123456/use', headers: auth(ama.sessionToken) })).json();
    const u = new URL(use.file);
    const got = await app.inject({ method: 'GET', url: `${u.pathname}${u.search}` });
    expect(got.statusCode).toBe(200);
    expect(got.headers['content-type']).toBe('audio/mp4');
    // Taken down with a reason: gone for new videos at once.
    expect((await decide(kwame.sessionToken, 'down')).statusCode).toBe(422);
    expect((await decide(kwame.sessionToken, 'down', 'The artist asked')).json().state).toBe('down');
    expect((await list(ama.sessionToken)).sources[0]!.tracks).toEqual([]);
  });
});

describe('Music register', () => {
  it('reads keys and credits the way every screen shows them', () => {
    expect(readTrackKey('epidemic:abc-1')).toEqual({ source: 'epidemic', id: 'abc-1' });
    expect(readTrackKey('yuhshi:sunrise-run')).toBeNull();
    expect(readTrackKey('epidemic:../x')).toBeNull();
    expect(trackLine({ title: 'Morning in Accra', artists: ['Ama Owusu', 'Kofi Mensah'] })).toBe('Morning in Accra · Ama Owusu & Kofi Mensah');
    expect(epidemicTracks({ tracks: [{ id: 'x' }, { ...track('ok'), isPreviewOnly: true }, track('good')] }).map((t) => t.key)).toEqual(['epidemic:good']);
  });
});
