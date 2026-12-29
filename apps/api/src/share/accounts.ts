/**
 * Share Out, direct posting (Master Blueprint L22; owner, 2026-12-24: "directly post on it be it status, story, feed or
 * where ever applicable to the platform"). One adapter for each account a member can connect, each through that
 * platform's official sign-in and publishing interface only (registers/platforms.v1.json accounts):
 * - TikTok: Content Posting API, Direct Post (video.publish), the file sent in chunks, then its status.
 * - Instagram: Instagram Login, Content Publishing (Reels with share_to_feed, Stories): a container from a link only
 *   Instagram can open, its status, then media_publish.
 * - Facebook: the member's Page (Facebook lets no app post to a personal profile): Reels and Stories through
 *   rupload.facebook.com, video posts from a link.
 * - YouTube: Data API videos.insert, resumable; a Short is a tall video of up to 3 minutes with #Shorts.
 * - X: API v2 chunked media upload (initialize, append, finalize, status), then a post.
 * - LinkedIn: Videos API (initializeUpload, parts, finalizeUpload), then the Posts API.
 * - Threads: a video container from a link only Threads can open, its status, then threads_publish.
 * Every call goes through `http`, so tests and the server's own fetch use the same code. Nothing here reads a
 * member's followers, messages or posts.
 */
import { createHash, randomBytes } from 'node:crypto';
import { platforms } from '@yuhshi/registers/platforms';

export type Http = (url: string, init?: RequestInit) => Promise<Response>;
export type AccountId = 'tiktok' | 'instagram' | 'facebook' | 'youtube' | 'x' | 'linkedin' | 'threads';
export const ACCOUNTS = ['tiktok', 'instagram', 'facebook', 'youtube', 'x', 'linkedin', 'threads'] as const satisfies readonly AccountId[];
export const isAccount = (x: string): x is AccountId => (ACCOUNTS as readonly string[]).includes(x);

type AccountRule = {
  name: string;
  authorize: string;
  token: string;
  scopes: string[];
  pkce: boolean;
  scopeJoin: string;
  clientIdParam?: string;
  extra?: Record<string, string>;
  graph?: string;
  upload?: string;
  version?: string;
  basicAuth?: boolean;
  onlyFor?: string;
  needs?: string;
  shortsTag?: string;
};
export const accountRule = (a: AccountId) => (platforms as unknown as { accounts: Record<AccountId, AccountRule> }).accounts[a];

/** The app's keys for one platform, from the vault. */
export type Keys = { clientId: string; clientSecret: string };
/** What a connection keeps, sealed. */
export type Tokens = { access: string; refresh?: string | null; expiresAt?: string | null; pageId?: string | null; pageToken?: string | null; /** What the platform said YuhShi may do, where it says so. */ scope?: string | null };
export type Who = { id: string; handle: string | null; pageId?: string | null; pageToken?: string | null };

/** One step of a post: done, still on the platform's side, or stopped with plain words. */
export type Step =
  | { state: 'posted'; remoteId: string; link: string | null }
  | { state: 'processing'; remote: string }
  | { state: 'failed' | 'attention'; problem: string };

export type Job = {
  http: Http;
  tokens: Tokens;
  who: { id: string; handle: string | null };
  place: string;
  /** The words with the post, made from the video's own title and the member's caption. */
  caption: string;
  title: string;
  bytes: Uint8Array;
  /** A link only the platform can open, for the platforms that fetch the file themselves; ends by itself. */
  fileUrl: string;
  /** What the platform gave back last time (a container, an upload or a media id). */
  remote: string | null;
  /** TikTok's own choices (who can see it, comments, duets, stitches) and `paid`, the brand of a paid partnership (rule 92). */
  options: Record<string, unknown>;
};

export class PlatformError extends Error {
  constructor(
    message: string,
    readonly signInAgain = false,
  ) {
    super(message);
  }
}

// ---- PKCE ----
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function authorizeUrl(a: AccountId, keys: Keys, redirect: string, state: string, challenge: string, more: readonly string[] = []): string {
  const r = accountRule(a);
  const q = new URLSearchParams({ [r.clientIdParam ?? 'client_id']: keys.clientId, redirect_uri: redirect, response_type: 'code', scope: [...r.scopes, ...more].join(r.scopeJoin), state, ...(r.extra ?? {}) });
  if (r.pkce) {
    q.set('code_challenge', challenge);
    q.set('code_challenge_method', 'S256');
  }
  return `${r.authorize}?${q.toString()}`;
}

// ---- small helpers ----
export const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
export const FORM = { 'content-type': 'application/x-www-form-urlencoded' };
export const JSON_ = { 'content-type': 'application/json; charset=UTF-8' };
export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const raw = (b: Uint8Array) => b as unknown as BodyInit;
const inSeconds = (now: Date, s: unknown) => (typeof s === 'number' && s > 0 ? new Date(now.getTime() + s * 1000).toISOString() : null);

export async function read(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }
  if (!res.ok) throw new PlatformError(said(body) ?? `The platform answered ${res.status}.`, res.status === 401);
  return body;
}
/** The platform's own words for what went wrong, where it gave any. */
function said(b: Record<string, unknown>): string | null {
  const e = b.error as Record<string, unknown> | string | undefined;
  if (typeof e === 'string') return (b.error_description as string) ?? e;
  if (e && typeof e === 'object') {
    const m = (e.message ?? e.error_user_msg ?? e.code) as string | undefined;
    if (m && m !== 'ok') return String(m);
  }
  const d = b.detail ?? b.message ?? (Array.isArray(b.errors) ? (b.errors[0] as { message?: string })?.message : undefined);
  return typeof d === 'string' ? d : null;
}
export const obj = (x: unknown) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
export const str = (x: unknown) => (typeof x === 'string' ? x : x == null ? '' : String(x));

// ---- signing in ----
export async function exchange(a: AccountId, http: Http, keys: Keys, code: string, redirect: string, verifier: string, now: Date): Promise<Tokens> {
  const r = accountRule(a);
  if (a === 'tiktok') {
    const b = await read(await http(r.token, { method: 'POST', headers: FORM, body: form({ client_key: keys.clientId, client_secret: keys.clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier }) }));
    return { access: str(b.access_token), refresh: str(b.refresh_token) || null, expiresAt: inSeconds(now, b.expires_in) };
  }
  if (a === 'instagram' || a === 'threads') {
    const b = await read(await http(r.token, { method: 'POST', headers: FORM, body: form({ client_id: keys.clientId, client_secret: keys.clientSecret, grant_type: 'authorization_code', redirect_uri: redirect, code }) }));
    // The short token becomes a long one (60 days), refreshed before it runs out.
    const kind = a === 'instagram' ? 'ig_exchange_token' : 'th_exchange_token';
    const host = a === 'instagram' ? 'https://graph.instagram.com' : 'https://graph.threads.net';
    const l = await read(await http(`${host}/access_token?${form({ grant_type: kind, client_secret: keys.clientSecret, access_token: str(b.access_token) })}`));
    return { access: str(l.access_token), refresh: null, expiresAt: inSeconds(now, l.expires_in) };
  }
  if (a === 'facebook') {
    const s = await read(await http(`${r.token}?${form({ client_id: keys.clientId, client_secret: keys.clientSecret, redirect_uri: redirect, code })}`));
    const l = await read(await http(`${r.token}?${form({ grant_type: 'fb_exchange_token', client_id: keys.clientId, client_secret: keys.clientSecret, fb_exchange_token: str(s.access_token) })}`));
    return { access: str(l.access_token), refresh: null, expiresAt: inSeconds(now, l.expires_in) };
  }
  if (a === 'x') {
    const basic = Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString('base64');
    const b = await read(await http(r.token, { method: 'POST', headers: { ...FORM, authorization: `Basic ${basic}` }, body: form({ code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier, client_id: keys.clientId }) }));
    return { access: str(b.access_token), refresh: str(b.refresh_token) || null, expiresAt: inSeconds(now, b.expires_in) };
  }
  // YouTube (Google) and LinkedIn: the standard form.
  const b = await read(await http(r.token, { method: 'POST', headers: FORM, body: form({ code, client_id: keys.clientId, client_secret: keys.clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', ...(r.pkce ? { code_verifier: verifier } : {}) }) }));
  return { access: str(b.access_token), refresh: str(b.refresh_token) || null, expiresAt: inSeconds(now, b.expires_in), ...(b.scope ? { scope: str(b.scope) } : {}) };
}

/** A fresh access token before it runs out; the platforms without refresh tokens extend the long one instead. */
export async function refresh(a: AccountId, http: Http, keys: Keys, t: Tokens, now: Date): Promise<Tokens> {
  const r = accountRule(a);
  if (a === 'instagram') {
    const b = await read(await http(`https://graph.instagram.com/refresh_access_token?${form({ grant_type: 'ig_refresh_token', access_token: t.access })}`));
    return { ...t, access: str(b.access_token), expiresAt: inSeconds(now, b.expires_in) };
  }
  if (a === 'threads') {
    const b = await read(await http(`https://graph.threads.net/refresh_access_token?${form({ grant_type: 'th_refresh_token', access_token: t.access })}`));
    return { ...t, access: str(b.access_token), expiresAt: inSeconds(now, b.expires_in) };
  }
  // A Facebook Page's token from a long user token does not run out; nothing to refresh.
  if (a === 'facebook' || !t.refresh) return t;
  const body =
    a === 'tiktok'
      ? form({ client_key: keys.clientId, client_secret: keys.clientSecret, grant_type: 'refresh_token', refresh_token: t.refresh })
      : form({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: keys.clientId, ...(a === 'x' ? {} : { client_secret: keys.clientSecret }) });
  const headers = a === 'x' ? { ...FORM, authorization: `Basic ${Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString('base64')}` } : FORM;
  const b = await read(await http(r.token, { method: 'POST', headers, body }));
  return { ...t, access: str(b.access_token), refresh: str(b.refresh_token) || t.refresh, expiresAt: inSeconds(now, b.expires_in) };
}

/** Who the account is: its own id and handle (and for Facebook, the Page posted to). */
export async function whoIs(a: AccountId, http: Http, t: Tokens): Promise<Who> {
  if (a === 'tiktok') {
    const b = await read(await http('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username', { headers: bearer(t.access) }));
    const u = obj(obj(b.data).user);
    return { id: str(u.open_id), handle: str(u.username || u.display_name) || null };
  }
  if (a === 'instagram') {
    const b = await read(await http(`${accountRule(a).graph}/me?${form({ fields: 'user_id,username,account_type', access_token: t.access })}`));
    if (b.account_type && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(str(b.account_type))) throw new PlatformError(`Instagram posts from other apps only to ${accountRule(a).onlyFor}.`);
    return { id: str(b.user_id || b.id), handle: str(b.username) || null };
  }
  if (a === 'facebook') {
    const b = await read(await http(`${accountRule(a).graph}/me/accounts?${form({ fields: 'id,name,access_token', access_token: t.access })}`));
    const page = (Array.isArray(b.data) ? (b.data as Record<string, unknown>[]) : [])[0];
    if (!page) throw new PlatformError(`Facebook lets other apps post only to ${accountRule(a).onlyFor}. You manage no Page yet.`);
    return { id: str(page.id), handle: str(page.name) || null, pageId: str(page.id), pageToken: str(page.access_token) };
  }
  if (a === 'youtube') {
    const b = await read(await http('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: bearer(t.access) }));
    const c = (Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [])[0];
    if (!c) throw new PlatformError('This Google account has no YouTube channel yet. Make one in YouTube, then connect again.');
    const s = obj(c.snippet);
    return { id: str(c.id), handle: str(s.customUrl || s.title) || null };
  }
  if (a === 'x') {
    const b = await read(await http('https://api.x.com/2/users/me', { headers: bearer(t.access) }));
    const d = obj(b.data);
    return { id: str(d.id), handle: str(d.username) || null };
  }
  if (a === 'linkedin') {
    const b = await read(await http('https://api.linkedin.com/v2/userinfo', { headers: bearer(t.access) }));
    return { id: str(b.sub), handle: str(b.name) || null };
  }
  const b = await read(await http(`${accountRule('threads').graph}/me?${form({ fields: 'id,username', access_token: t.access })}`));
  return { id: str(b.id), handle: str(b.username) || null };
}

/** TikTok's creator details, which its rules say are shown before posting: the name, who can see it, and limits. */
export async function tiktokCreator(http: Http, t: Tokens) {
  const b = await read(await http('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', { method: 'POST', headers: { ...bearer(t.access), ...JSON_ } }));
  const d = obj(b.data);
  return {
    nickname: str(d.creator_nickname) || null,
    privacy: (Array.isArray(d.privacy_level_options) ? d.privacy_level_options : []).map(str),
    commentOff: d.comment_disabled === true,
    duetOff: d.duet_disabled === true,
    stitchOff: d.stitch_disabled === true,
    maxSeconds: typeof d.max_video_post_duration_sec === 'number' ? d.max_video_post_duration_sec : null,
  };
}

/** TikTok's chunks: one up to 64 MB; otherwise 10 MB pieces, the last one taking what is left. */
export function tiktokChunks(size: number): { chunk: number; count: number } {
  const one = 64 * 1024 * 1024;
  if (size <= one) return { chunk: size, count: 1 };
  const chunk = 10 * 1024 * 1024;
  return { chunk, count: Math.floor(size / chunk) };
}

/** Sends a post, or takes its next step when the platform was still working on it. */
export async function send(a: AccountId, j: Job): Promise<Step> {
  const r = accountRule(a);
  const { http, tokens: t, bytes } = j;
  const size = bytes.byteLength;

  if (a === 'tiktok') {
    if (!j.remote) {
      const { chunk, count } = tiktokChunks(size);
      const privacy = str(j.options.privacy);
      if (!privacy) return { state: 'attention', problem: 'Choose who can see it on TikTok first.' };
      const b = await read(
        await http('https://open.tiktokapis.com/v2/post/publish/video/init/', {
          method: 'POST',
          headers: { ...bearer(t.access), ...JSON_ },
          body: JSON.stringify({
            post_info: { title: j.caption.slice(0, 2200), privacy_level: privacy, disable_comment: j.options.comments === false, disable_duet: j.options.duet === false, disable_stitch: j.options.stitch === false, ...(j.options.paid ? { brand_content_toggle: true, brand_organic_toggle: false } : {}) },
            source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count },
          }),
        }),
      );
      const d = obj(b.data);
      const url = str(d.upload_url);
      for (let i = 0; i < count; i++) {
        const start = i * chunk;
        const end = i === count - 1 ? size : start + chunk;
        const res = await http(url, { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-range': `bytes ${start}-${end - 1}/${size}`, 'content-length': String(end - start) }, body: raw(bytes.slice(start, end)) });
        if (!res.ok) throw new PlatformError('TikTok did not take the video. Try again.');
      }
      return { state: 'processing', remote: str(d.publish_id) };
    }
    const b = await read(await http('https://open.tiktokapis.com/v2/post/publish/status/fetch/', { method: 'POST', headers: { ...bearer(t.access), ...JSON_ }, body: JSON.stringify({ publish_id: j.remote }) }));
    const d = obj(b.data);
    const status = str(d.status);
    if (status === 'PUBLISH_COMPLETE') {
      const id = str((Array.isArray(d.publicaly_available_post_id) ? d.publicaly_available_post_id : [])[0]);
      return { state: 'posted', remoteId: id || j.remote, link: id && j.who.handle ? `https://www.tiktok.com/@${j.who.handle}/video/${id}` : null };
    }
    if (status === 'FAILED') return { state: 'failed', problem: `TikTok could not post it (${str(d.fail_reason) || 'no reason given'}).` };
    return { state: 'processing', remote: j.remote };
  }

  if (a === 'instagram' || a === 'threads') {
    const g = r.graph!;
    if (!j.remote) {
      const fields: Record<string, string> =
        a === 'instagram'
          ? j.place === 'story'
            ? { media_type: 'STORIES', video_url: j.fileUrl }
            : { media_type: 'REELS', video_url: j.fileUrl, caption: j.caption.slice(0, 2200), share_to_feed: 'true' }
          : { media_type: 'VIDEO', video_url: j.fileUrl, text: j.caption.slice(0, 500) };
      const b = await read(await http(`${g}/${j.who.id}/${a === 'instagram' ? 'media' : 'threads'}`, { method: 'POST', headers: FORM, body: form({ ...fields, access_token: t.access }) }));
      return { state: 'processing', remote: str(b.id) };
    }
    if (j.remote.startsWith('published:')) return linkOf(a, j, j.remote.slice(10));
    const s = await read(await http(`${g}/${j.remote}?${form({ fields: a === 'instagram' ? 'status_code' : 'status,error_message', access_token: t.access })}`));
    const status = str(a === 'instagram' ? s.status_code : s.status);
    if (status === 'ERROR' || status === 'EXPIRED') return { state: 'failed', problem: `${r.name} could not use the video${s.error_message ? ` (${str(s.error_message)})` : ''}.` };
    if (status !== 'FINISHED') return { state: 'processing', remote: j.remote };
    const p = await read(await http(`${g}/${j.who.id}/${a === 'instagram' ? 'media_publish' : 'threads_publish'}`, { method: 'POST', headers: FORM, body: form({ creation_id: j.remote, access_token: t.access }) }));
    return linkOf(a, j, str(p.id));
  }

  if (a === 'facebook') {
    const g = r.graph!;
    const page = t.pageId ?? j.who.id;
    const token = t.pageToken ?? t.access;
    if (j.place === 'video') {
      if (!j.remote) {
        const b = await read(await http(`${g.replace('graph.facebook.com', 'graph-video.facebook.com')}/${page}/videos`, { method: 'POST', headers: FORM, body: form({ file_url: j.fileUrl, description: j.caption.slice(0, 5000), access_token: token }) }));
        return { state: 'processing', remote: str(b.id) };
      }
      return facebookReady(http, g, j.remote, token);
    }
    const edge = j.place === 'story' ? 'video_stories' : 'video_reels';
    if (!j.remote) {
      const start = await read(await http(`${g}/${page}/${edge}`, { method: 'POST', headers: JSON_, body: JSON.stringify({ upload_phase: 'start', access_token: token }) }));
      const videoId = str(start.video_id);
      const up = await http(str(start.upload_url) || `${r.upload}/video-upload/v27.0/${videoId}`, { method: 'POST', headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(size), 'content-type': 'application/octet-stream' }, body: raw(bytes) });
      if (!up.ok) throw new PlatformError('Facebook did not take the video. Try again.');
      const finish = await read(
        await http(`${g}/${page}/${edge}`, {
          method: 'POST',
          headers: JSON_,
          body: JSON.stringify(j.place === 'story' ? { upload_phase: 'finish', video_id: videoId, access_token: token } : { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: j.caption.slice(0, 2200), access_token: token }),
        }),
      );
      if (finish.success === false) return { state: 'failed', problem: 'Facebook could not post it.' };
      if (j.place === 'story') return { state: 'posted', remoteId: str(finish.post_id) || videoId, link: `https://www.facebook.com/${page}` };
      return { state: 'processing', remote: videoId };
    }
    return facebookReady(http, g, j.remote, token);
  }

  if (a === 'youtube') {
    const short = j.place === 'shorts';
    const tag = r.shortsTag ?? '#Shorts';
    const title = (short && !j.title.includes(tag) ? `${j.title.slice(0, 100 - tag.length - 1)} ${tag}` : j.title).slice(0, 100).trim() || (short ? tag : 'YuhShi');
    const start = await http(`https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status${j.options.paid ? ',paidProductPlacementDetails' : ''}`, {
      method: 'POST',
      headers: { ...bearer(t.access), ...JSON_, 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(size) },
      body: JSON.stringify({ snippet: { title, description: j.caption.slice(0, 5000), categoryId: '22' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false }, ...(j.options.paid ? { paidProductPlacementDetails: { hasPaidProductPlacement: true } } : {}) }),
    });
    if (!start.ok) await read(start);
    const where = start.headers.get('location');
    if (!where) throw new PlatformError('YouTube did not start the upload. Try again.');
    const b = await read(await http(where, { method: 'PUT', headers: { ...bearer(t.access), 'content-type': 'video/mp4', 'content-length': String(size) }, body: raw(bytes) }));
    const id = str(b.id);
    return { state: 'posted', remoteId: id, link: short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}` };
  }

  if (a === 'x') {
    if (!j.remote) {
      const init = await read(await http('https://api.x.com/2/media/upload/initialize', { method: 'POST', headers: { ...bearer(t.access), ...JSON_ }, body: JSON.stringify({ media_type: 'video/mp4', total_bytes: size, media_category: 'tweet_video' }) }));
      const id = str(obj(init.data).id);
      const piece = 4 * 1024 * 1024;
      for (let i = 0, k = 0; i < size; i += piece, k++) {
        const body = new FormData();
        body.set('segment_index', String(k));
        body.set('media', new Blob([raw(bytes.slice(i, Math.min(size, i + piece))) as BlobPart], { type: 'video/mp4' }));
        const res = await http(`https://api.x.com/2/media/upload/${id}/append`, { method: 'POST', headers: bearer(t.access), body });
        if (!res.ok) await read(res);
      }
      await read(await http(`https://api.x.com/2/media/upload/${id}/finalize`, { method: 'POST', headers: bearer(t.access) }));
      return { state: 'processing', remote: `media:${id}` };
    }
    const id = j.remote.slice(6);
    const s = await read(await http(`https://api.x.com/2/media/upload?${form({ command: 'STATUS', media_id: id })}`, { headers: bearer(t.access) }));
    const info = obj(obj(s.data).processing_info);
    const state = str(info.state) || 'succeeded';
    if (state === 'failed') return { state: 'failed', problem: `X could not use the video${obj(info.error).message ? ` (${str(obj(info.error).message)})` : ''}.` };
    if (state !== 'succeeded') return { state: 'processing', remote: j.remote };
    const p = await read(await http('https://api.x.com/2/tweets', { method: 'POST', headers: { ...bearer(t.access), ...JSON_ }, body: JSON.stringify({ text: j.caption.slice(0, 280), media: { media_ids: [id] } }) }));
    const postId = str(obj(p.data).id);
    return { state: 'posted', remoteId: postId, link: j.who.handle ? `https://x.com/${j.who.handle}/status/${postId}` : null };
  }

  // LinkedIn: the member's own feed.
  const headers = { ...bearer(t.access), ...JSON_, 'linkedin-version': r.version ?? '202611', 'x-restli-protocol-version': '2.0.0' };
  const owner = `urn:li:person:${j.who.id}`;
  const init = await read(await http('https://api.linkedin.com/rest/videos?action=initializeUpload', { method: 'POST', headers, body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: size, uploadCaptions: false, uploadThumbnail: false } }) }));
  const v = obj(init.value);
  const parts = (Array.isArray(v.uploadInstructions) ? v.uploadInstructions : []) as { uploadUrl: string; firstByte: number; lastByte: number }[];
  const tags: string[] = [];
  for (const p of parts) {
    const res = await http(p.uploadUrl, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: raw(bytes.slice(p.firstByte, p.lastByte + 1)) });
    if (!res.ok) throw new PlatformError('LinkedIn did not take the video. Try again.');
    tags.push((res.headers.get('etag') ?? '').replace(/"/g, ''));
  }
  const video = str(v.video);
  await read(await http('https://api.linkedin.com/rest/videos?action=finalizeUpload', { method: 'POST', headers, body: JSON.stringify({ finalizeUploadRequest: { video, uploadToken: str(v.uploadToken), uploadedPartIds: tags } }) }));
  const post = await http('https://api.linkedin.com/rest/posts', {
    method: 'POST',
    headers,
    body: JSON.stringify({ author: owner, commentary: j.caption.slice(0, 3000), visibility: 'PUBLIC', distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] }, content: { media: { title: j.title.slice(0, 200), id: video } }, lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false }),
  });
  if (!post.ok) await read(post);
  const urn = post.headers.get('x-restli-id') ?? '';
  return { state: 'posted', remoteId: urn || video, link: urn ? `https://www.linkedin.com/feed/update/${urn}` : null };
}

async function linkOf(a: 'instagram' | 'threads', j: Job, id: string): Promise<Step> {
  try {
    const b = await read(await j.http(`${accountRule(a).graph}/${id}?${form({ fields: 'permalink', access_token: j.tokens.access })}`));
    return { state: 'posted', remoteId: id, link: str(b.permalink) || null };
  } catch {
    return { state: 'posted', remoteId: id, link: null };
  }
}

async function facebookReady(http: Http, g: string, id: string, token: string): Promise<Step> {
  const s = await read(await http(`${g}/${id}?${form({ fields: 'status,permalink_url', access_token: token })}`));
  const status = obj(s.status);
  const vs = str(status.video_status);
  if (vs === 'error') return { state: 'failed', problem: 'Facebook could not use the video.' };
  const publishing = str(obj(status.publishing_phase).status);
  if (vs !== 'ready' || (publishing && publishing !== 'complete')) return { state: 'processing', remote: id };
  const link = str(s.permalink_url);
  return { state: 'posted', remoteId: id, link: link ? (link.startsWith('http') ? link : `https://www.facebook.com${link}`) : null };
}
