/** Also live on (registers/live-elsewhere.v1.json): a Public YuhPub going out on the host's accounts elsewhere. The platforms, the room server and its recorder are pretend servers answering their official calls. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider } from '@yuhshi/providers';
import { MemoryFileStore, MemoryVault, vaultName } from '@yuhshi/providers';
import { liveElsewhere as L, readOutside } from '@yuhshi/registers/live-elsewhere';
import { sweepPubs } from '../src/modules/pub';
import { sweepOutside } from '../src/pub-outside';
import { names } from '../src/safe-fetch';
import { seal } from '../src/seal';
import { buildServer, type AppContext } from '../src/server';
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
type Call = { url: string; body: Record<string, unknown> | null; auth: string };
let told: Call[];
let vault: MemoryVault;
/** What the recorder says of each picture it sends: by egress, one state for each address. */
let results: Record<string, { urls: string[]; states: string[] }>;
let answers: Record<string, (c: Call) => { status?: number; json?: unknown }>;
const http = async (url: string, init?: RequestInit): Promise<Response> => {
  const raw = String(init?.body ?? 'null');
  const c: Call = { url: String(url), body: raw.startsWith('{') ? JSON.parse(raw) : raw === 'null' ? null : Object.fromEntries(new URLSearchParams(raw)), auth: String((init?.headers as Record<string, string>)?.authorization ?? '') };
  told.push(c);
  const mine = Object.entries(answers).find(([k]) => c.url.includes(k));
  const say = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status });
  if (mine) return ((a) => say(a.json ?? {}, a.status))(mine[1](c));
  if (c.url.endsWith('/StartRoomCompositeEgress')) {
    const id = `EG_${Object.keys(results).length + 1}`;
    results[id] = { urls: ((c.body!.stream_outputs as { urls: string[] }[] | undefined)?.[0]?.urls ?? []), states: [] };
    return say({ egress_id: id });
  }
  if (c.url.endsWith('/UpdateStream')) {
    const e = results[String(c.body!.egress_id)]!;
    e.urls = [...e.urls, ...((c.body!.add_output_urls as string[]) ?? [])].filter((u) => !((c.body!.remove_output_urls as string[]) ?? []).includes(u));
    return say({});
  }
  if (c.url.endsWith('/ListEgress'))
    return say({ items: Object.entries(results).map(([egress_id, e]) => ({ egress_id, status: 'EGRESS_ACTIVE', stream_results: e.urls.map((u, i) => ({ url: u.replace(/[^/]+$/, '{hidden}'), status: e.states[i] ?? 'ACTIVE' })) })) });
  if (c.url.includes('/live_videos')) return say({ id: 'fb_live_1', secure_stream_url: 'rtmps://live-api-s.facebook.com:443/rtmp/FB-1-key' });
  if (c.url.includes('/fb_live_1')) return say({ success: true, permalink_url: '/ama/videos/1' });
  if (c.url.includes('/liveBroadcasts?')) return say({ id: 'yt_cast' });
  if (c.url.includes('/liveStreams?')) return say({ id: 'yt_stream', cdn: { ingestionInfo: { rtmpsIngestionAddress: 'rtmps://a.rtmps.youtube.com/live2', streamName: 'yt-key' } } });
  return say({});
};

beforeEach(async () => {
  clock = new Date('2026-12-01T10:00:00.000Z');
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  images = new TestImageScanner();
  files = new MemoryFileStore();
  told = [];
  answers = {};
  results = {};
  names.find = async (host) => (host.startsWith('inside') ? ['10.0.0.4'] : host.startsWith('nowhere') ? [] : ['203.0.114.9']);
  vault = new MemoryVault();
  await vault.put('rooms/test/api', 'https://rooms.test');
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: images },
    siteOrigin: 'https://yuhshi.com',
    now: () => clock,
    webauthn: fakeWebAuthn,
    files,
    vault,
    httpFetch: http,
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

async function inCountry(token: string, country: string) {
  return (await app.inject({ method: 'POST', url: '/v1/me/country', headers: auth(token), payload: { country } })).json();
}
async function person(email: string, username: string, country: string, extra: { gender?: string; plan?: string; languages?: string[] } = {}) {
  const who = await member(email, username);
  await inCountry(who.sessionToken, country);
  if (extra.gender) await app.inject({ method: 'PUT', url: '/v1/me/gender', headers: auth(who.sessionToken), payload: { gender: extra.gender } });
  if (extra.plan) await db.query('UPDATE users SET pass_plan = $2 WHERE id = $1', [who.userId, extra.plan]);
  if (extra.languages) await db.query('UPDATE users SET languages = $2 WHERE id = $1', [who.userId, extra.languages]);
  // Old enough accounts, unless a test says otherwise.
  await db.query("UPDATE users SET created_at = '2026-10-01' WHERE id = $1", [who.userId]);
  return who;
}
const keepUp = (a: string, b: string) => db.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, clock.toISOString()]);
const get = (t: string, url: string) => app.inject({ method: 'GET', url, headers: auth(t) });
const post = (t: string, url: string, payload: Record<string, unknown> = {}) => app.inject({ method: 'POST', url, headers: auth(t), payload });
const later = (minutes: number) => new Date(clock.getTime() + minutes * 60_000).toISOString();
const tick = (minutes: number) => (clock = new Date(clock.getTime() + minutes * 60_000));

const ctx = () => ({ db, vault, files, httpFetch: http, now: () => clock, siteOrigin: 'https://yuhshi.com', environment: 'test' }) as unknown as AppContext;
const del = (t: string, url: string) => app.inject({ method: 'DELETE', url, headers: auth(t) });
const connect = async (userId: string, account: string, tokens: Record<string, unknown>) =>
  db.query("INSERT INTO share_links (user_id, account, external_id, handle, sealed, state, created_at, updated_at) VALUES ($1, $2, 'x1', $3, $4, 'on', $5, $5)", [userId, account, `Ama on ${account}`, await seal(vault, JSON.stringify(tokens)), clock.toISOString()]);
const keys = async (a: string) => {
  await vault.put(vaultName(`share-${a}`, 'test', 'clientId'), 'id');
  await vault.put(vaultName(`share-${a}`, 'test', 'clientSecret'), 'secret');
};
const FORCE = L.accounts.youtube.scopes[0]!;
const calls = (part: string) => told.filter((c) => c.url.includes(part));
const notes = () => calls('UpdateRoomMetadata').map((c) => readOutside(String(c.body!.metadata))!);
async function live(audience = 'public') {
  const ama = await person('ama@example.com', 'ama.mensah', 'GH', { plan: 'plus' });
  const id = (await post(ama.sessionToken, '/v1/pub', { title: 'Kente weaving live', audience, ...(audience === 'private' ? { invited: ['someone'] } : {}) })).json().pub.id as string;
  told.length = 0;
  return { ama, id, url: `/v1/pub/${id}/outside` };
}
const twitch = { kind: 'twitch', server: 'rtmp://live.twitch.tv/app', key: 'live_secret_1' };

async function reviewer(email: string, role = 'safety') {
  const first = await signIn(email);
  const id = `cred-${email}`;
  const reg = (await app.inject({ method: 'POST', url: '/v1/passkeys/register/options', headers: auth(first.sessionToken) })).json();
  await app.inject({ method: 'POST', url: '/v1/passkeys/register/verify', headers: auth(first.sessionToken), payload: { challengeId: reg.challengeId, response: { id, challenge: reg.options.challenge }, name: 'Laptop' } });
  const opts = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/options' })).json();
  const done = (await app.inject({ method: 'POST', url: '/v1/auth/passkey/finish', payload: { challengeId: opts.challengeId, response: { id, challenge: opts.options.challenge }, deviceName: 'Laptop' } })).json();
  await db.query('INSERT INTO staff (user_id, roles, added_at) VALUES ($1, $2, now())', [first.userId, [role]]);
  return { userId: first.userId, sessionToken: done.sessionToken as string, emailToken: first.sessionToken };
}

describe('Also live on (registers/live-elsewhere.v1.json)', () => {
  it('says honestly what each account can do, and asks the wider permission only for going live', async () => {
    const { ama } = await live();
    const state = async () => Object.fromEntries((await get(ama.sessionToken, '/v1/pub/outside')).json().accounts.map((a: { account: string; state: string }) => [a.account, a.state]));
    expect(await state()).toEqual({ facebook: 'not-set-up', youtube: 'not-set-up' });
    await keys('youtube');
    await keys('facebook');
    expect(await state()).toEqual({ facebook: 'off', youtube: 'off' });
    await connect(ama.userId, 'youtube', { access: 'yt', scope: 'https://www.googleapis.com/auth/youtube.upload' });
    await connect(ama.userId, 'facebook', { access: 'fb', pageId: 'p1', pageToken: 'pt' });
    expect(await state()).toEqual({ facebook: 'ready', youtube: 'allow' });
    expect(new URL((await post(ama.sessionToken, '/v1/share/links/youtube', { live: true })).json().url).searchParams.get('scope')).toContain(FORCE);
    expect(new URL((await post(ama.sessionToken, '/v1/share/links/youtube')).json().url).searchParams.get('scope')).not.toContain(FORCE);
  });

  it('keeps stream addresses sealed, never sends a key back, and refuses addresses that lead inside or nowhere', async () => {
    const { ama } = await live();
    const add = (b: Record<string, unknown>) => post(ama.sessionToken, '/v1/pub/outside/addresses', b);
    const ok = await add(twitch);
    expect(ok.json().saved).toMatchObject({ kind: 'twitch', name: 'Twitch', shape: 'wide', host: 'live.twitch.tv' });
    expect(ok.body + (await get(ama.sessionToken, '/v1/pub/outside')).body + JSON.stringify(await db.query('SELECT * FROM pub_outside_saved'))).not.toContain('live_secret_1');
    for (const [b, field] of [
      [{ ...twitch, server: 'https://live.twitch.tv/app' }, 'server'],
      [{ ...twitch, server: 'rtmp://10.0.0.4/app' }, 'server'],
      [{ ...twitch, server: 'rtmp://inside.example.com/app' }, 'server'],
      [{ ...twitch, server: 'rtmp://nowhere.example.com/app' }, 'server'],
      [{ ...twitch, server: 'rtmp://me:pass@live.twitch.tv/app' }, 'server'],
      [{ ...twitch, key: 'two words' }, 'key'],
      [{ ...twitch, key: '' }, 'key'],
      [{ ...twitch, kind: 'other' }, 'name'],
      [{ ...twitch, kind: 'elsewhere' }, 'kind'],
    ] as const) {
      const r = await add(b);
      expect([r.statusCode, r.json().field]).toEqual([422, field]);
    }
    for (let i = 1; i < L.maxSaved; i++) await add({ ...twitch, kind: 'other', name: `Mine ${i}` });
    expect((await add(twitch)).statusCode).toBe(409);
    // Nobody else's.
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'IN', { plan: 'plus' });
    expect((await del(kofi.sessionToken, `/v1/pub/outside/addresses/${ok.json().saved.id}`)).statusCode).toBe(404);
    // TikTok is not open in India.
    expect((await get(kofi.sessionToken, '/v1/pub/outside')).json().kinds).not.toContain('tiktok');
    expect((await del(ama.sessionToken, `/v1/pub/outside/addresses/${ok.json().saved.id}`)).statusCode).toBe(200);
  });

  it('goes out to every place at once, one picture for each shape, and ends with the closing', async () => {
    const { ama, id, url } = await live();
    await keys('youtube');
    await keys('facebook');
    await connect(ama.userId, 'youtube', { access: 'yt', scope: `a ${FORCE}` });
    await connect(ama.userId, 'facebook', { access: 'fb', pageId: 'p1', pageToken: 'pt' });
    const saved = (await post(ama.sessionToken, '/v1/pub/outside/addresses', { kind: 'instagram', server: 'rtmps://live-upload.instagram.com:443/rtmp/', key: 'IG-key' })).json().saved.id;
    const r = await post(ama.sessionToken, url, { accounts: ['youtube', 'facebook'], saved: [saved] });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toMatch(/yt-key|IG-key|FB-1/);
    const starts = calls('StartRoomCompositeEgress').map((c) => c.body!);
    expect(starts.map((s) => [s.layout, s.custom_base_url, (s.stream_outputs as { urls: string[] }[])[0]!.urls.sort()])).toEqual([
      ['tall', 'https://app.yuhshi.com/live-out', ['rtmps://live-upload.instagram.com:443/rtmp/IG-key']],
      ['wide', 'https://app.yuhshi.com/live-out', ['rtmps://a.rtmps.youtube.com/live2/yt-key', 'rtmps://live-api-s.facebook.com:443/rtmp/FB-1-key']],
    ]);
    // The room is made, and who may be seen is told, before any picture goes out.
    const order = told.map((c) => c.url.split('/').pop());
    expect(order.indexOf('CreateRoom')).toBeLessThan(order.indexOf('UpdateRoomMetadata'));
    expect(order.indexOf('UpdateRoomMetadata')).toBeLessThan(order.indexOf('StartRoomCompositeEgress'));
    expect(notes()[0]).toEqual({ shown: [ama.userId], username: 'ama.mensah', countries: ['GH'], closing: false });
    const now = (await get(ama.sessionToken, url)).json().places;
    expect(now.map((p: { name: string; state: string }) => [p.name, p.state]).sort()).toEqual([['Facebook', 'live'], ['Instagram', 'live'], ['YouTube', 'live']]);
    expect(now.find((p: { place: string }) => p.place === 'youtube').link).toBe('https://www.youtube.com/watch?v=yt_cast');
    expect(now.find((p: { place: string }) => p.place === 'facebook').link).toBe('https://www.facebook.com/ama/videos/1');
    // The same account twice is one place.
    await post(ama.sessionToken, url, { accounts: ['youtube'] });
    await post(ama.sessionToken, url, { saved: [saved] });
    expect(calls('/liveBroadcasts?')).toHaveLength(1);
    expect(calls('StartRoomCompositeEgress').length + calls('UpdateStream').length).toBe(2);
    // The host ends it: the picture is told to close, the room stays until the closing has played, then all is gone.
    told.length = 0;
    await post(ama.sessionToken, `/v1/pub/${id}/leave`);
    expect(notes().at(-1)).toEqual({ shown: [], username: 'ama.mensah', countries: ['GH'], closing: true });
    expect(calls('DeleteRoom')).toHaveLength(0);
    clock = new Date(clock.getTime() + L.closingSeconds * 1000);
    expect((await sweepOutside(ctx())).stopped).toBe(1);
    expect(calls('StopEgress').map((c) => c.body!.egress_id).sort()).toEqual(['EG_1', 'EG_2']);
    expect(calls('DeleteRoom')).toHaveLength(1);
    expect(calls('liveBroadcasts/transition')).toHaveLength(1);
    expect(calls('/fb_live_1').at(-1)!.body).toMatchObject({ end_live_video: 'true' });
    expect((await db.query('SELECT 1 FROM pub_outside WHERE sealed IS NOT NULL OR ended_at IS NULL')).length).toBe(0);
    expect((await get(ama.sessionToken, '/v1/pub/outside')).json().earlier).toHaveLength(3);
    clock = new Date(clock.getTime() + (L.keptDays + 1) * 86_400_000);
    expect((await sweepOutside(ctx())).gone).toBe(3);
  });

  it('one place that says no never stops the others, and one can be taken off while the rest go on', async () => {
    const { ama, url } = await live();
    await keys('youtube');
    await connect(ama.userId, 'youtube', { access: 'yt', scope: FORCE });
    answers['/liveBroadcasts?'] = () => ({ status: 403, json: { error: { message: 'The user is not enabled for live streaming.' } } });
    const ids = [];
    for (const n of ['one', 'two']) ids.push((await post(ama.sessionToken, '/v1/pub/outside/addresses', { kind: 'other', name: n, server: `rtmp://${n}.example.com/app`, key: n })).json().saved.id);
    const r = (await post(ama.sessionToken, url, { accounts: ['youtube'], saved: ids })).json().places as { id: string; name: string; state: string; problem: string }[];
    expect(r.find((p) => p.name === 'YouTube')).toMatchObject({ state: 'failed', problem: 'youtube-off' });
    results.EG_1!.states = ['ACTIVE', 'FAILED'];
    const seen = (await get(ama.sessionToken, url)).json().places as { id: string; name: string; state: string; problem: string | null }[];
    expect(seen.find((p) => p.name === 'two')).toMatchObject({ state: 'failed', problem: 'not-taken' });
    expect(calls('StopEgress')).toHaveLength(0);
    expect(results.EG_1!.urls).toEqual(['rtmp://one.example.com/app/one']);
    const one = seen.find((p) => p.name === 'one')!;
    expect(one.state).toBe('live');
    expect((await del(ama.sessionToken, `${url}/${one.id}`)).json().places.find((p: { id: string }) => p.id === one.id).state).toBe('ended');
    expect(calls('StopEgress')).toHaveLength(1);
  });

  it('only a Public one, only the host, never more than the most places, and nothing without the room server', async () => {
    const { ama, url } = await live('keepups');
    const s = (await post(ama.sessionToken, '/v1/pub/outside/addresses', twitch)).json().saved.id;
    expect((await post(ama.sessionToken, url, { saved: [s] })).statusCode).toBe(403);
    await db.query("UPDATE pub_streams SET audience = 'public'");
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH', { plan: 'plus' });
    expect((await post(kofi.sessionToken, url, { saved: [s] })).statusCode).toBe(403);
    expect((await post(ama.sessionToken, url, {})).statusCode).toBe(422);
    const more = [s];
    for (let i = 0; i < L.maxPlaces; i++) more.push((await post(ama.sessionToken, '/v1/pub/outside/addresses', { ...twitch, kind: 'other', name: `n${i}` })).json().saved.id);
    expect((await post(ama.sessionToken, url, { saved: more })).statusCode).toBe(409);
    answers['UpdateRoomMetadata'] = () => ({ status: 500 });
    const r = (await post(ama.sessionToken, url, { saved: [s] })).json().places;
    expect(r[0]).toMatchObject({ state: 'failed' });
    expect(calls('StartRoomCompositeEgress')).toHaveLength(0);
  });

  it('someone on screen is shown outside only after their own yes, and can take it back', async () => {
    const { ama, id, url } = await live();
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    await get(kofi.sessionToken, `/v1/pub/${id}`);
    const s = (await post(ama.sessionToken, '/v1/pub/outside/addresses', twitch)).json().saved.id;
    await post(ama.sessionToken, url, { saved: [s] });
    // Someone watching is not told where it goes and can't choose.
    expect((await get(kofi.sessionToken, url)).json()).toMatchObject({ places: [], you: null });
    expect((await post(kofi.sessionToken, `${url}/me`, { yes: true })).statusCode).toBe(409);
    await post(ama.sessionToken, `/v1/pub/${id}/invite`, { userId: kofi.userId });
    expect((await get(kofi.sessionToken, url)).json()).toMatchObject({ places: [{ name: 'Twitch' }], you: { ok: false } });
    await post(kofi.sessionToken, `/v1/pub/${id}/invite/answer`, { yes: true });
    expect(notes().at(-1)!.shown).toEqual([ama.userId]);
    await post(kofi.sessionToken, `${url}/me`, { yes: true });
    expect(notes().at(-1)!.shown).toEqual([ama.userId, kofi.userId]);
    // The host is not told who said no; the answer is the guest's alone.
    expect((await get(ama.sessionToken, url)).json().you).toBeNull();
    await post(kofi.sessionToken, `${url}/me`, { yes: false });
    expect(notes().at(-1)!.shown).toEqual([ama.userId]);
    await post(kofi.sessionToken, `${url}/me`, { yes: true });
    await post(ama.sessionToken, `/v1/pub/${id}/off`, { userId: kofi.userId });
    expect(notes().at(-1)!.shown).toEqual([ama.userId]);
  });

  it('a live stopped for safety stops everywhere at once, without the closing, and a suspended person can not go live', async () => {
    const { ama, id, url } = await live();
    const kofi = await person('kofi@example.com', 'kofi.boateng', 'GH');
    const s = (await post(ama.sessionToken, '/v1/pub/outside/addresses', twitch)).json().saved.id;
    await post(ama.sessionToken, url, { saved: [s] });
    const report = (await post(kofi.sessionToken, `/v1/pub/${id}/report`, { reason: 'harassment' })).json().reportId ?? (await db.query<{ id: string }>('SELECT id FROM reports'))[0]!.id;
    const staff = await reviewer('staff@example.com');
    told.length = 0;
    const d = await post(staff.sessionToken, `/internal/v1/safety/reports/${report}/decide`, { outcome: 'suspension', rule: 'no-harassment' });
    expect(d.statusCode).toBe(200);
    expect(calls('StopEgress')).toHaveLength(1);
    expect(calls('DeleteRoom')).toHaveLength(1);
    expect(notes()).toHaveLength(0);
    expect((await db.query<{ end_reason: string }>('SELECT end_reason FROM pub_streams'))[0]!.end_reason).toBe('safety');
    expect((await post(ama.sessionToken, '/v1/pub', {})).statusCode).toBe(403);
  });

  it('a host who went away takes every copy down too', async () => {
    const { ama, id, url } = await live();
    const s = (await post(ama.sessionToken, '/v1/pub/outside/addresses', twitch)).json().saved.id;
    await post(ama.sessionToken, url, { saved: [s] });
    tick(5);
    expect((await sweepPubs(ctx())).ended).toBe(1);
    expect(calls('StopEgress')).toHaveLength(1);
    expect(id).toBeTruthy();
  });
});
