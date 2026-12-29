/**
 * Share Out, direct posting (owner, 2026-12-24: "directly post on it be it status, story, feed or where ever applicable").
 * Each platform is a pretend server answering its official endpoints, so the whole way is tested: connect with the
 * platform's own sign-in, post to the place chosen, follow it until it is up, and stop honestly when it is not.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { migrate, pgliteDb, type Db } from '@yuhshi/db';
import { MemoryFileStore, MemoryVault, TestAgeCheckProvider, TestEmailProvider, TestImageScanner, TestPaymentsProvider, TestTextMessageProvider, vaultName } from '@yuhshi/providers';
import { buildServer } from '../src/server';
import { shareSweep } from '../src/modules/share-direct';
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

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
/** Answers by the start of the address; each answer may be a function of the call. */
let answers: Array<[string, (c: Call) => { status?: number; json?: unknown; headers?: Record<string, string> }]> = [];
const http = async (url: string, init?: RequestInit): Promise<Response> => {
  const headers: Record<string, string> = {};
  new Headers(init?.headers ?? {}).forEach((v, k) => (headers[k] = v));
  const body = init?.body;
  const c: Call = { url, method: init?.method ?? 'GET', headers, body: typeof body === 'string' ? body : body instanceof FormData ? 'form' : body ? `bytes:${(body as Uint8Array).byteLength}` : null };
  calls.push(c);
  const hit = answers.find(([start]) => url.startsWith(start));
  if (!hit) return new Response(JSON.stringify({ error: { message: `no answer for ${url}` } }), { status: 404 });
  const a = hit[1](c);
  return new Response(a.json === undefined ? '' : JSON.stringify(a.json), { status: a.status ?? 200, headers: { 'content-type': 'application/json', ...(a.headers ?? {}) } });
};

let db: Db;
let app: FastifyInstance;
let mail: TestEmailProvider;
let age: TestAgeCheckProvider;
let files: MemoryFileStore;
let vault: MemoryVault;
let clock = new Date('2026-12-24T10:00:00.000Z');

beforeEach(async () => {
  clock = new Date('2026-12-24T10:00:00.000Z');
  calls = [];
  answers = [];
  db = await pgliteDb();
  await migrate(db);
  mail = new TestEmailProvider();
  age = new TestAgeCheckProvider();
  files = new MemoryFileStore();
  vault = new MemoryVault();
  app = await buildServer({
    db,
    providers: { email: mail, ageCheck: age, payments: new TestPaymentsProvider(), textMessages: new TestTextMessageProvider(), imageScan: new TestImageScanner() },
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

const ctxOf = () => ({ db, files, vault, now: () => clock, httpFetch: http, siteOrigin: 'https://yuhshi.com', environment: 'test' }) as never;
const auth = (t: string) => ({ authorization: `Bearer ${t}` });
async function member(email: string, username: string) {
  await app.inject({ method: 'POST', url: '/v1/auth/email/start', payload: { email } });
  const token = mail.last()!.text.match(/#token=([A-Za-z0-9_-]+)/)![1]!;
  const who = (await app.inject({ method: 'POST', url: '/v1/auth/email/finish', payload: { token } })).json() as { userId: string; sessionToken: string };
  await app.inject({ method: 'POST', url: '/v1/usernames', headers: auth(who.sessionToken), payload: { username } });
  return who;
}
async function video(owner: string, id = 'vid_1', more: { music?: boolean; paidBy?: string } = {}) {
  await db.query(
    `INSERT INTO video_posts (id, owner_id, format, status, visibility, comments, title, seconds, width, height, copies, music, paid_by, created_at, posted_at)
     VALUES ($1, $2, 'glint', 'posted', 'everyone', 'everyone', 'Jollof at dawn in Accra', 40, 720, 1280, '{}', $3, $4, $5, $5)`,
    [id, owner, more.music ?? false, more.paidBy ?? null, clock.toISOString()],
  );
}
async function keys(account: string) {
  await vault.put(vaultName(`share-${account}`, 'test', 'clientId'), `${account}-client`);
  await vault.put(vaultName(`share-${account}`, 'test', 'clientSecret'), `${account}-secret`);
}
const mp4 = (n = 4096) => {
  const b = Buffer.alloc(n, 1);
  b.write('ftypisom', 4, 'latin1');
  return b;
};
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
async function connect(t: string, account: string, tokenAnswer: () => { json: unknown }, who: Array<[string, () => { json: unknown }]>) {
  const start = (await app.inject({ method: 'POST', url: `/v1/share/links/${account}`, headers: auth(t) })).json() as { url: string };
  const state = new URL(start.url).searchParams.get('state')!;
  for (const [u, f] of who) answers.push([u, f]);
  const back = await app.inject({ method: 'GET', url: `/v1/share/links/${account}/back?code=the-code&state=${state}` });
  void tokenAnswer;
  return { start, back };
}
async function post(t: string, q: Record<string, string>) {
  const r = await app.inject({ method: 'POST', url: `/v1/share/posts?${new URLSearchParams(q)}`, headers: { ...auth(t), 'content-type': 'video/mp4' }, payload: mp4() });
  await tick();
  return r;
}
const posts = async (t: string, v = 'vid_1') => ((await app.inject({ method: 'GET', url: `/v1/share/posts?video=${v}`, headers: auth(t) })).json() as { posts: Array<{ state: string; link: string | null; problem: string | null; place: string }> }).posts;
const later = async (ms = 11_000) => {
  clock = new Date(clock.getTime() + ms);
  await shareSweep(ctxOf());
};

describe('Share Out: connecting an account', () => {
  it('says Not set up yet until YuhShi has the platform keys, then connects with its own sign-in and PKCE, never showing a token', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    const first = (await app.inject({ method: 'GET', url: '/v1/share/links', headers: auth(ama.sessionToken) })).json() as { accounts: Array<{ account: string; state: string }> };
    expect(first.accounts.map((a) => a.account).sort()).toEqual(['facebook', 'instagram', 'linkedin', 'threads', 'tiktok', 'x', 'youtube']);
    expect(first.accounts.every((a) => a.state === 'not-set-up')).toBe(true);
    expect((await app.inject({ method: 'POST', url: '/v1/share/links/tiktok', headers: auth(ama.sessionToken) })).statusCode).toBe(503);

    await keys('tiktok');
    answers.push(['https://open.tiktokapis.com/v2/oauth/token/', () => ({ json: { access_token: 'tt-access', refresh_token: 'tt-refresh', expires_in: 86400, open_id: 'tt1' } })]);
    const { start, back } = await connect(ama.sessionToken, 'tiktok', () => ({ json: {} }), [['https://open.tiktokapis.com/v2/user/info/', () => ({ json: { data: { user: { open_id: 'tt1', username: 'amacooks' } } } })]]);
    const u = new URL(start.url);
    expect(u.origin + u.pathname).toBe('https://www.tiktok.com/v2/auth/authorize/');
    expect(u.searchParams.get('client_key')).toBe('tiktok-client');
    expect(u.searchParams.get('scope')).toBe('user.info.basic,video.publish');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.yuhshi.com/v1/share/links/tiktok/back');
    expect(back.statusCode).toBe(200);
    expect(back.body).toContain('TikTok is connected as amacooks');
    expect(back.body).toContain('"https://app.yuhshi.com"');
    // The code was traded with the verifier, never shown; the token is sealed in the database.
    const traded = calls.find((c) => c.url.startsWith('https://open.tiktokapis.com/v2/oauth/token/'))!;
    expect(String(traded.body)).toMatch(/code_verifier=[A-Za-z0-9_-]{40,}/);
    const row = (await db.query<{ sealed: string }>('SELECT sealed FROM share_links'))[0]!;
    expect(row.sealed).not.toContain('tt-access');
    const list = (await app.inject({ method: 'GET', url: '/v1/share/links', headers: auth(ama.sessionToken) })).body;
    expect(list).toContain('"handle":"amacooks"');
    expect(list).not.toContain('tt-access');
  });

  it('refuses a sign-in that came back without its own state, or after ten minutes', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await keys('tiktok');
    expect((await app.inject({ method: 'GET', url: '/v1/share/links/tiktok/back?code=x&state=made-up' })).statusCode).toBe(400);
    const start = (await app.inject({ method: 'POST', url: '/v1/share/links/tiktok', headers: auth(ama.sessionToken) })).json() as { url: string };
    clock = new Date(clock.getTime() + 11 * 60_000);
    const back = await app.inject({ method: 'GET', url: `/v1/share/links/tiktok/back?code=x&state=${new URL(start.url).searchParams.get('state')}` });
    expect(back.statusCode).toBe(400);
    expect(back.body).toContain('This sign-in has ended');
  });
});

async function tiktokConnected() {
  const ama = await member('ama@example.com', 'ama.mensah');
  await keys('tiktok');
  answers.push(['https://open.tiktokapis.com/v2/oauth/token/', () => ({ json: { access_token: 'tt-access', refresh_token: 'tt-refresh', expires_in: 86400 } })]);
  await connect(ama.sessionToken, 'tiktok', () => ({ json: {} }), [['https://open.tiktokapis.com/v2/user/info/', () => ({ json: { data: { user: { open_id: 'tt1', username: 'amacooks' } } } })]]);
  return ama;
}

describe('Share Out: posting straight to the place chosen', () => {
  it('posts to TikTok: who can see it is chosen first, the file goes in chunks, and it is followed until it is up', async () => {
    const ama = await tiktokConnected();
    await video(ama.userId);
    expect((await post(ama.sessionToken, { video: 'vid_1', destination: 'tiktok' })).statusCode).toBe(422);
    let status = 'PROCESSING_UPLOAD';
    answers.push(['https://open.tiktokapis.com/v2/post/publish/video/init/', () => ({ json: { data: { publish_id: 'pub_9', upload_url: 'https://upload.tiktok.example/u1' } } })]);
    answers.push(['https://upload.tiktok.example/u1', () => ({ status: 201 })]);
    answers.push(['https://open.tiktokapis.com/v2/post/publish/status/fetch/', () => ({ json: { data: { status, publicaly_available_post_id: status === 'PUBLISH_COMPLETE' ? ['7311'] : [] } } })]);
    const r = await post(ama.sessionToken, { video: 'vid_1', destination: 'tiktok', privacy: 'PUBLIC_TO_EVERYONE', comments: '0', caption: 'Morning jollof #Accra' });
    expect(r.statusCode).toBe(201);
    const init = JSON.parse(String(calls.find((c) => c.url.endsWith('/video/init/'))!.body));
    expect(init.post_info).toMatchObject({ title: 'Morning jollof #Accra', privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: true, disable_duet: false });
    expect(init.source_info).toMatchObject({ source: 'FILE_UPLOAD', video_size: 4096, total_chunk_count: 1 });
    expect(calls.find((c) => c.url === 'https://upload.tiktok.example/u1')!.headers['content-range']).toBe('bytes 0-4095/4096');
    expect((await posts(ama.sessionToken))[0]!.state).toBe('processing');
    status = 'PUBLISH_COMPLETE';
    await later();
    const done = (await posts(ama.sessionToken))[0]!;
    expect(done).toMatchObject({ state: 'posted', link: 'https://www.tiktok.com/@amacooks/video/7311' });
    // The file is gone once the platform has it, and the log keeps only the platform and parts.
    expect(await files.has(`share/${ama.userId}/${(await db.query<{ id: string }>('SELECT id FROM share_posts'))[0]!.id}.mp4`)).toBe(false);
    const ev = (await db.query<{ payload: Record<string, unknown> }>("SELECT payload FROM events WHERE type = 'video.shared_out'"))[0]!;
    expect(ev.payload).toEqual({ platform: 'tiktok', parts: 1, direct: true });
  });

  it('a big file comes in pieces, is put together whole, and goes up once however often its end is asked for', async () => {
    const ama = await tiktokConnected();
    await video(ama.userId);
    answers.push(['https://open.tiktokapis.com/v2/post/publish/video/init/', () => ({ json: { data: { publish_id: 'pub_9', upload_url: 'https://upload.tiktok.example/u1' } } })]);
    answers.push(['https://upload.tiktok.example/u1', () => ({ status: 201 })]);
    answers.push(['https://open.tiktokapis.com/v2/post/publish/status/fetch/', () => ({ json: { data: { status: 'PROCESSING_UPLOAD' } } })]);
    const set = 'set-one-big-video';
    const whole = mp4(9000);
    const piece = (n: number, from: number, to: number) => app.inject({ method: 'POST', url: `/v1/share/pieces?set=${set}&n=${n}`, headers: { ...auth(ama.sessionToken), 'content-type': 'application/x-yuhshi-piece' }, payload: whole.subarray(from, to) });
    const end = () => app.inject({ method: 'POST', url: `/v1/share/posts?${new URLSearchParams({ video: 'vid_1', destination: 'tiktok', privacy: 'SELF_ONLY' })}`, headers: auth(ama.sessionToken), payload: { set, count: 2 } });
    expect((await piece(1, 5000, 9000)).statusCode).toBe(201);
    expect((await end()).json()).toMatchObject({ ok: false, field: 'pieces' });
    expect((await app.inject({ method: 'GET', url: `/v1/videos/uploads/pieces?set=${set}`, headers: auth(ama.sessionToken) })).json().have).toEqual([1]);
    expect((await piece(0, 0, 5000)).statusCode).toBe(201);
    expect((await piece(16, 0, 10)).statusCode).toBe(422);
    const first = await end();
    expect(first.statusCode, first.body).toBe(201);
    const id = first.json().post.id as string;
    expect(Buffer.from((await files.get(`share/${ama.userId}/${id}.mp4`))!.bytes).equals(whole)).toBe(true);
    await tick();
    expect((await end()).json().post.id).toBe(id);
    expect(await posts(ama.sessionToken)).toHaveLength(1);
    expect(await db.query('SELECT 1 FROM video_upload_pieces')).toEqual([]);
    expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/video/init/'))!.body)).source_info.video_size).toBe(9000);
  });

  it("posts to Instagram Stories from a link only the platform can open, which ends by itself", async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await video(ama.userId);
    await keys('instagram');
    answers.push(['https://api.instagram.com/oauth/access_token', () => ({ json: { access_token: 'ig-short', user_id: 'ig1' } })]);
    answers.push(['https://graph.instagram.com/access_token', () => ({ json: { access_token: 'ig-long', expires_in: 5_184_000 } })]);
    await connect(ama.sessionToken, 'instagram', () => ({ json: {} }), [['https://graph.instagram.com/v27.0/me', () => ({ json: { user_id: 'ig1', username: 'ama.cooks', account_type: 'MEDIA_CREATOR' } })]]);
    let state = 'IN_PROGRESS';
    let fileUrl = '';
    answers.unshift(['https://graph.instagram.com/v27.0/ig1/media', (c) => ((fileUrl = new URLSearchParams(String(c.body)).get('video_url')!), { json: { id: 'cont_1' } })]);
    answers.unshift(['https://graph.instagram.com/v27.0/ig1/media_publish', () => ({ json: { id: 'm77' } })]);
    answers.unshift(['https://graph.instagram.com/v27.0/cont_1', () => ({ json: { status_code: state } })]);
    answers.unshift(['https://graph.instagram.com/v27.0/m77', () => ({ json: { permalink: 'https://www.instagram.com/stories/ama.cooks/m77' } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'instagram-stories' });
    const made = new URLSearchParams(String(calls.find((c) => c.url.endsWith('/ig1/media'))!.body));
    expect(made.get('media_type')).toBe('STORIES');
    expect(made.has('caption')).toBe(false);
    // The platform can fetch the file with the signed link; a changed signature or an ended link gets nothing.
    const path = new URL(fileUrl).pathname + new URL(fileUrl).search;
    expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: path.replace(/sig=[^&]+/, 'sig=AAAA') })).statusCode).toBe(404);
    state = 'FINISHED';
    await later();
    expect((await posts(ama.sessionToken))[0]).toMatchObject({ state: 'posted', place: 'story', link: 'https://www.instagram.com/stories/ama.cooks/m77' });
    clock = new Date(clock.getTime() + 25 * 3_600_000);
    expect((await app.inject({ method: 'GET', url: path })).statusCode).toBe(404);
  });

  it('posts a YouTube Short with #Shorts, and a paid partnership says so in its words and through the platform (rule 92)', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await video(ama.userId, 'vid_1', { paidBy: 'Okafor Foods' });
    await keys('youtube');
    answers.push(['https://oauth2.googleapis.com/token', () => ({ json: { access_token: 'yt-access', refresh_token: 'yt-refresh', expires_in: 3600 } })]);
    await connect(ama.sessionToken, 'youtube', () => ({ json: {} }), [['https://www.googleapis.com/youtube/v3/channels', () => ({ json: { items: [{ id: 'UC1', snippet: { title: 'Ama Cooks', customUrl: '@amacooks' } }] } })]]);
    answers.push(['https://www.googleapis.com/upload/youtube/v3/videos', () => ({ headers: { location: 'https://upload.youtube.example/s1' }, json: {} })]);
    answers.push(['https://upload.youtube.example/s1', () => ({ json: { id: 'yt42' } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'youtube-shorts', caption: 'Dawn in Accra' });
    const start = calls.find((c) => c.url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos'))!;
    expect(start.url).toContain('paidProductPlacementDetails');
    const meta = JSON.parse(String(start.body));
    expect(meta.snippet.title).toBe('Jollof at dawn in Accra #Shorts');
    expect(meta.snippet.description).toBe('Paid partnership with Okafor Foods\nDawn in Accra');
    expect(meta.paidProductPlacementDetails).toEqual({ hasPaidProductPlacement: true });
    expect((await posts(ama.sessionToken))[0]).toMatchObject({ state: 'posted', link: 'https://www.youtube.com/shorts/yt42' });
  });

  it('posts to a Facebook Page Story, X and LinkedIn through their own upload steps, and to Threads from a link', async () => {
    const ama = await member('ama@example.com', 'ama.mensah');
    await video(ama.userId);
    for (const a of ['facebook', 'x', 'linkedin', 'threads']) await keys(a);
    // Facebook: the member's Page.
    answers.push(['https://graph.facebook.com/v27.0/oauth/access_token', () => ({ json: { access_token: 'fb-user', expires_in: 5_184_000 } })]);
    await connect(ama.sessionToken, 'facebook', () => ({ json: {} }), [['https://graph.facebook.com/v27.0/me/accounts', () => ({ json: { data: [{ id: 'pg1', name: 'Ama Cooks', access_token: 'pg-token' }] } })]]);
    answers.unshift(['https://graph.facebook.com/v27.0/pg1/video_stories', (c) => ({ json: String(c.body).includes('"start"') ? { video_id: 'fv1', upload_url: 'https://rupload.facebook.example/fv1' } : { success: true, post_id: 'pg1_55' } })]);
    answers.unshift(['https://rupload.facebook.example/fv1', () => ({ json: { success: true } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'facebook-stories' });
    expect(calls.find((c) => c.url === 'https://rupload.facebook.example/fv1')!.headers.authorization).toBe('OAuth pg-token');
    // X: initialize, append, finalize, then the post once the video is ready.
    answers.push(['https://api.x.com/2/oauth2/token', () => ({ json: { access_token: 'x-access', refresh_token: 'x-refresh', expires_in: 7200 } })]);
    await connect(ama.sessionToken, 'x', () => ({ json: {} }), [['https://api.x.com/2/users/me', () => ({ json: { data: { id: 'x1', username: 'amacooks' } } })]]);
    answers.unshift(['https://api.x.com/2/media/upload/initialize', () => ({ json: { data: { id: 'xm1' } } })]);
    answers.unshift(['https://api.x.com/2/media/upload/xm1/', () => ({ json: { data: { processing_info: { state: 'pending' } } } })]);
    answers.unshift(['https://api.x.com/2/media/upload?', () => ({ json: { data: { processing_info: { state: 'succeeded' } } } })]);
    answers.unshift(['https://api.x.com/2/tweets', () => ({ json: { data: { id: '1888' } } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'x', caption: 'Dawn in Accra' });
    expect(calls.some((c) => c.url === 'https://api.x.com/2/media/upload/xm1/append')).toBe(true);
    await later();
    // LinkedIn: the member's own feed.
    answers.push(['https://www.linkedin.com/oauth/v2/accessToken', () => ({ json: { access_token: 'li-access', expires_in: 5_184_000 } })]);
    await connect(ama.sessionToken, 'linkedin', () => ({ json: {} }), [['https://api.linkedin.com/v2/userinfo', () => ({ json: { sub: 'li1', name: 'Ama Mensah' } })]]);
    answers.unshift(['https://api.linkedin.com/rest/videos?action=initializeUpload', () => ({ json: { value: { video: 'urn:li:video:v1', uploadToken: '', uploadInstructions: [{ uploadUrl: 'https://upload.linkedin.example/p1', firstByte: 0, lastByte: 4095 }] } } })]);
    answers.unshift(['https://upload.linkedin.example/p1', () => ({ headers: { etag: '"e1"' }, json: {} })]);
    answers.unshift(['https://api.linkedin.com/rest/videos?action=finalizeUpload', () => ({ json: {} })]);
    answers.unshift(['https://api.linkedin.com/rest/posts', () => ({ status: 201, headers: { 'x-restli-id': 'urn:li:share:9' } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'linkedin' });
    expect(JSON.parse(String(calls.find((c) => c.url.includes('finalizeUpload'))!.body)).finalizeUploadRequest.uploadedPartIds).toEqual(['e1']);
    // Threads: a container from the signed link, then published once ready.
    answers.push(['https://graph.threads.net/oauth/access_token', () => ({ json: { access_token: 'th-short', user_id: 'th1' } })]);
    answers.push(['https://graph.threads.net/access_token', () => ({ json: { access_token: 'th-long', expires_in: 5_184_000 } })]);
    await connect(ama.sessionToken, 'threads', () => ({ json: {} }), [['https://graph.threads.net/v1.0/me', () => ({ json: { id: 'th1', username: 'amacooks' } })]]);
    answers.unshift(['https://graph.threads.net/v1.0/th1/threads', () => ({ json: { id: 'tc1' } })]);
    answers.unshift(['https://graph.threads.net/v1.0/th1/threads_publish', () => ({ json: { id: 'tp1' } })]);
    answers.unshift(['https://graph.threads.net/v1.0/tc1', () => ({ json: { status: 'FINISHED' } })]);
    answers.unshift(['https://graph.threads.net/v1.0/tp1', () => ({ json: { permalink: 'https://www.threads.net/@amacooks/post/tp1' } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'threads' });
    await later();
    const all = await posts(ama.sessionToken);
    expect(all.map((p) => [p.place, p.state, p.link])).toEqual([
      ['story', 'posted', 'https://www.facebook.com/pg1'],
      ['post', 'posted', 'https://x.com/amacooks/status/1888'],
      ['post', 'posted', 'https://www.linkedin.com/feed/update/urn:li:share:9'],
      ['post', 'posted', 'https://www.threads.net/@amacooks/post/tp1'],
    ]);
  });
});

describe('Share Out: what is refused, and saying so', () => {
  it("never posts someone else's video, one with YuhShi library music, a place with no direct way, or an account not connected", async () => {
    const ama = await tiktokConnected();
    const kofi = await member('kofi@example.com', 'kofi.b');
    await video(kofi.userId, 'vid_k');
    await video(ama.userId, 'vid_m', { music: true });
    await video(ama.userId, 'vid_1');
    expect((await post(ama.sessionToken, { video: 'vid_k', destination: 'tiktok', privacy: 'SELF_ONLY' })).statusCode).toBe(403);
    expect((await post(ama.sessionToken, { video: 'vid_m', destination: 'tiktok', privacy: 'SELF_ONLY' })).statusCode).toBe(409);
    expect((await post(ama.sessionToken, { video: 'vid_1', destination: 'whatsapp-status' })).statusCode).toBe(422);
    expect((await post(ama.sessionToken, { video: 'vid_1', destination: 'instagram-reels' })).statusCode).toBe(409);
    expect((await db.query('SELECT 1 FROM share_posts')).length).toBe(0);
  });

  it('asks to sign in again when the platform refuses the token, and Disconnect deletes the connection and stops what was on its way', async () => {
    const ama = await tiktokConnected();
    await video(ama.userId);
    answers.unshift(['https://open.tiktokapis.com/v2/post/publish/video/init/', () => ({ status: 401, json: { error: { code: 'access_token_invalid', message: 'The access token is invalid.' } } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'tiktok', privacy: 'SELF_ONLY' });
    expect((await posts(ama.sessionToken))[0]).toMatchObject({ state: 'attention', problem: 'Sign in to TikTok again to post.' });
    expect(((await app.inject({ method: 'GET', url: '/v1/share/links', headers: auth(ama.sessionToken) })).json() as { accounts: Array<{ account: string; state: string }> }).accounts.find((a) => a.account === 'tiktok')!.state).toBe('again');
    expect((await app.inject({ method: 'DELETE', url: '/v1/share/links/tiktok', headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    expect((await db.query('SELECT 1 FROM share_links')).length).toBe(0);
  });

  it('tries a platform hiccup again by itself, then says plainly what went wrong, with Try again', async () => {
    const ama = await tiktokConnected();
    await video(ama.userId);
    answers.unshift(['https://open.tiktokapis.com/v2/post/publish/video/init/', () => ({ status: 500, json: { error: { code: 'internal', message: 'Something broke on our side.' } } })]);
    await post(ama.sessionToken, { video: 'vid_1', destination: 'tiktok', privacy: 'SELF_ONLY' });
    expect((await posts(ama.sessionToken))[0]!.state).toBe('waiting');
    await later(61_000);
    const p = (await posts(ama.sessionToken))[0]!;
    expect(p).toMatchObject({ state: 'failed', problem: 'TikTok said: Something broke on our side.' });
    const id = (await db.query<{ id: string }>('SELECT id FROM share_posts'))[0]!.id;
    answers.shift();
    answers.unshift(['https://open.tiktokapis.com/v2/post/publish/video/init/', () => ({ json: { data: { publish_id: 'pub_2', upload_url: 'https://upload.tiktok.example/u2' } } })]);
    answers.unshift(['https://upload.tiktok.example/u2', () => ({ status: 201 })]);
    expect((await app.inject({ method: 'POST', url: `/v1/share/posts/${id}/again`, headers: auth(ama.sessionToken) })).statusCode).toBe(200);
    await tick();
    expect((await posts(ama.sessionToken))[0]!.state).toBe('processing');
  });
});
