/**
 * Share Out, direct posting (Master Blueprint L22; owner, 2026-12-24: "make sure this does not only save the video in
 * the platforms format but should directly post on it be it status, story, feed or where ever applicable to the
 * platform"). A member connects an account with the platform's own sign-in, and their own posted video, made on the
 * phone in the platform's shape with the YuhShi mark, is posted straight to the place they chose. Where a platform
 * has no official way (WhatsApp Status, a personal Facebook profile, personal Snapchat Stories), the app uses its share
 * screen as before (registers/platforms.v1.json). Rules kept here:
 * - only the member's own posted video, never one with YuhShi library music, and only after their tap;
 * - keys from the vault (the Console's Connections screen); without them the account says Not set up yet;
 * - tokens sealed (AES-256-GCM), never sent to the app or shown to staff, deleted on Disconnect and with the account;
 * - the file kept only until the platform has it, behind a link only the platform can open, which ends by itself;
 * - nothing read from the platform but who the account is and whether the post went up, with its address.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appendToStream } from '@yuhshi/db';
import { vaultName } from '@yuhshi/providers';
import { liveElsewhere } from '@yuhshi/registers/live-elsewhere';
import { video } from '@yuhshi/registers/video';
import { platformById, platforms, directFor, type AccountId } from '@yuhshi/registers/platforms';
import { appOrigin, requireSession } from '../auth';
import { putPath } from '../large-files';
import { seal, unseal } from '../seal';
import { fail, type AppContext } from '../server';
import { accountRule, authorizeUrl, exchange, isAccount, pkcePair, PlatformError, refresh, send, tiktokCreator, whoIs, type Keys, type Step, type Tokens } from '../share/accounts';

/** The largest file for a platform, and the largest one upload: what stands in front of YuhShi takes at most 100 MB at a time. */
const LIMIT = 256 * 1024 * 1024;
const PIECES = (video.posting as unknown as { pieces: { singleUpToBytes: number; pieceBytes: number } }).pieces;
const AT_ONCE = PIECES.singleUpToBytes;
const SET_ID = /^[a-z0-9-]{8,64}$/;
const STATE_MS = (platforms.accounts as unknown as { stateMinutes: number }).stateMinutes * 60_000;
const FILE_MS = 24 * 3_600_000;
const CHECK_MS = 10_000;
const CHECKS = 180;
const KEEP_DAYS = 30;

export type Link = { user_id: string; account: string; external_id: string; handle: string | null; sealed: string; state: string; expires_at: string | Date | null };
type Post = {
  id: string; user_id: string; video_id: string; destination: string; account: AccountId; place: string; part: number; parts: number; caption: string; title: string;
  options: Record<string, unknown>; file_key: string | null; state: string; remote: string | null; remote_id: string | null; link: string | null; problem: string | null; tries: number;
};

const newPostId = () => `shp_${randomBytes(12).toString('base64url')}`;

/** The app's keys for one platform, or null while they are not set (Not set up yet). */
export async function keysFor(ctx: AppContext, a: AccountId): Promise<Keys | null> {
  const clientId = await ctx.vault.get(vaultName(`share-${a}`, ctx.environment, 'clientId'));
  const clientSecret = await ctx.vault.get(vaultName(`share-${a}`, ctx.environment, 'clientSecret'));
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
const backUrl = (ctx: AppContext, a: AccountId) => `${appOrigin(ctx.siteOrigin)}/v1/share/links/${a}/back`;

/** The key that signs file links for the platforms that fetch files themselves; made once, kept in the vault. */
async function fileKey(ctx: AppContext): Promise<string> {
  const name = 'share.fileLinks';
  let k = await ctx.vault.get(name);
  if (!k) {
    k = randomBytes(32).toString('base64url');
    await ctx.vault.put(name, k);
  }
  return k;
}
export async function fileLink(ctx: AppContext, id: string, until: number): Promise<string> {
  const sig = createHmac('sha256', await fileKey(ctx)).update(`${id}.${until}`).digest('base64url');
  return `${appOrigin(ctx.siteOrigin)}/v1/share/files/${id}.mp4?until=${until}&sig=${sig}`;
}
async function fileLinkOk(ctx: AppContext, id: string, until: string, sig: string): Promise<boolean> {
  if (!/^\d+$/.test(until) || Number(until) < ctx.now().getTime()) return false;
  const want = createHmac('sha256', await fileKey(ctx)).update(`${id}.${until}`).digest();
  const got = Buffer.from(sig, 'base64url');
  return got.length === want.length && timingSafeEqual(got, want);
}

async function tokensOf(ctx: AppContext, l: Link): Promise<Tokens | null> {
  const plain = await unseal(ctx.vault, l.sealed);
  return plain ? (JSON.parse(plain) as Tokens) : null;
}
async function saveLink(ctx: AppContext, userId: string, a: AccountId, who: { id: string; handle: string | null }, t: Tokens) {
  const now = ctx.now().toISOString();
  await ctx.db.query(
    `INSERT INTO share_links (user_id, account, external_id, handle, sealed, state, expires_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, 'on', $6, $7, $7)
     ON CONFLICT (user_id, account) DO UPDATE SET external_id = $3, handle = $4, sealed = $5, state = 'on', expires_at = $6, updated_at = $7`,
    [userId, a, who.id, who.handle, await seal(ctx.vault, JSON.stringify(t)), t.expiresAt ?? null, now],
  );
}

/** A connection's tokens, refreshed first when they are about to run out. */
export async function freshTokens(ctx: AppContext, l: Link): Promise<Tokens | null> {
  const t = await tokensOf(ctx, l);
  if (!t) return null;
  const a = l.account as AccountId;
  const soon = t.expiresAt && new Date(t.expiresAt).getTime() - ctx.now().getTime() < 10 * 60_000;
  if (!soon) return t;
  const keys = await keysFor(ctx, a);
  if (!keys) return t;
  const next = await refresh(a, ctx.httpFetch, keys, t, ctx.now());
  await saveLink(ctx, l.user_id, a, { id: l.external_id, handle: l.handle }, next);
  return next;
}

/** The small page the platform's sign-in comes back to: it tells the app's window and closes, or says to go back. */
function backPage(ctx: AppContext, a: AccountId, result: 'ok' | 'cancelled' | 'failed', words: string): string {
  const origin = appOrigin(ctx.siteOrigin);
  const msg = JSON.stringify({ type: 'yuhshi-share-link', account: a, result });
  const safe = words.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>YuhShi</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box}p{max-width:28em;text-align:center}a{color:inherit;font-weight:600}</style></head>
<body><main><p role="status">${safe}</p><p><a href="${origin}/discover/mine">Back to YuhShi</a></p></main><script>try{if(window.opener){window.opener.postMessage(${msg},${JSON.stringify(origin)});window.close()}}catch(e){}</script></body></html>`;
}

/** One step of a post, claimed first so two workers never send it twice. */
export async function shareStep(ctx: AppContext, id: string): Promise<void> {
  const now = ctx.now();
  const claimed = (await ctx.db.query<Post>(
    `UPDATE share_posts SET state = 'sending', next_at = $3, tries = tries + 1 WHERE id = $1 AND state IN ('waiting', 'processing') AND next_at <= $2 AND done_at IS NULL RETURNING *`,
    [id, now.toISOString(), new Date(now.getTime() + 5 * 60_000).toISOString()],
  ))[0];
  if (!claimed) return;
  const p = claimed;
  const done = async (step: Step | { state: 'failed' | 'attention'; problem: string }, signInAgain = false) => {
    const at = ctx.now().toISOString();
    if (step.state === 'processing') {
      if (p.tries >= CHECKS) return done({ state: 'failed', problem: `${accountRule(p.account).name} took too long. Try again.` });
      await ctx.db.query("UPDATE share_posts SET state = 'processing', remote = $2, next_at = $3 WHERE id = $1", [p.id, step.remote, new Date(ctx.now().getTime() + CHECK_MS).toISOString()]);
      return;
    }
    if (step.state === 'posted') {
      await ctx.db.query("UPDATE share_posts SET state = 'posted', remote_id = $2, link = $3, problem = NULL, done_at = $4, file_key = NULL WHERE id = $1", [p.id, step.remoteId, step.link, at]);
      await ctx.db.transaction(async (tx) =>
        appendToStream(tx, p.video_id, { id: `evt_${randomBytes(12).toString('base64url')}`, type: 'video.shared_out', occurredAt: at, actor: { kind: 'user', id: p.user_id }, subject: p.video_id, payload: { platform: p.destination, parts: p.parts, direct: true } }),
      );
    } else {
      await ctx.db.query('UPDATE share_posts SET state = $2, problem = $3, done_at = $4 WHERE id = $1', [p.id, step.state, step.problem, at]);
      if (signInAgain) await ctx.db.query("UPDATE share_links SET state = 'again', updated_at = $3 WHERE user_id = $1 AND account = $2", [p.user_id, p.account, at]);
    }
    // The file goes once the platform has it; a post that stopped keeps it a day, so Try again works.
    if (step.state === 'posted' && p.file_key) await ctx.files.remove(p.file_key).catch(() => undefined);
  };
  try {
    const link = (await ctx.db.query<Link>('SELECT * FROM share_links WHERE user_id = $1 AND account = $2', [p.user_id, p.account]))[0];
    if (!link || link.state !== 'on') return await done({ state: 'attention', problem: `Connect ${accountRule(p.account).name} again to post.` });
    const t = await freshTokens(ctx, link);
    if (!t) return await done({ state: 'attention', problem: `Connect ${accountRule(p.account).name} again to post.` }, true);
    const file = p.file_key ? await ctx.files.get(p.file_key) : null;
    if (!file) return await done({ state: 'failed', problem: 'The video for this post is no longer here. Post it again.' });
    const step = await send(p.account, {
      http: ctx.httpFetch,
      tokens: t,
      who: { id: link.external_id, handle: link.handle },
      place: p.place,
      caption: p.caption,
      title: p.title,
      bytes: file.bytes,
      fileUrl: await fileLink(ctx, p.id, ctx.now().getTime() + FILE_MS),
      remote: p.remote,
      options: p.options ?? {},
    });
    await done(step);
  } catch (e) {
    const again = e instanceof PlatformError && e.signInAgain;
    const name = accountRule(p.account).name;
    // A first network or platform hiccup is tried again in a minute; the second says so.
    if (!again && p.tries < 2 && !p.remote) {
      await ctx.db.query("UPDATE share_posts SET state = 'waiting', next_at = $2 WHERE id = $1", [p.id, new Date(ctx.now().getTime() + 60_000).toISOString()]);
      return;
    }
    await done(again ? { state: 'attention', problem: `Sign in to ${name} again to post.` } : { state: 'failed', problem: e instanceof PlatformError ? `${name} said: ${e.message}` : `${name} could not be reached. Try again.` }, again);
  }
}

/** Every minute: posts that are due take their next step; old ones and unfinished sign-ins go. */
export async function shareSweep(ctx: AppContext): Promise<{ stepped: number; removed: number }> {
  const now = ctx.now();
  const due = await ctx.db.query<{ id: string }>("SELECT id FROM share_posts WHERE done_at IS NULL AND state IN ('waiting', 'processing') AND next_at <= $1 ORDER BY next_at LIMIT 25", [now.toISOString()]);
  for (const d of due) await shareStep(ctx, d.id);
  // A step that stopped half way (the server went down) is tried again after five minutes.
  await ctx.db.query("UPDATE share_posts SET state = CASE WHEN remote IS NULL THEN 'waiting' ELSE 'processing' END WHERE state = 'sending' AND next_at <= $1 AND done_at IS NULL", [now.toISOString()]);
  await ctx.db.query('DELETE FROM share_asks WHERE created_at < $1', [new Date(now.getTime() - STATE_MS).toISOString()]);
  const cutoff = new Date(now.getTime() - FILE_MS).toISOString();
  const stale = await ctx.db.query<{ id: string; file_key: string }>('SELECT id, file_key FROM share_posts WHERE done_at IS NOT NULL AND done_at < $1 AND file_key IS NOT NULL', [cutoff]);
  for (const f of stale) {
    await ctx.db.query('UPDATE share_posts SET file_key = NULL WHERE id = $1', [f.id]);
    await ctx.files.remove(f.file_key).catch(() => undefined);
  }
  const old = await ctx.db.query<{ id: string; file_key: string | null }>('DELETE FROM share_posts WHERE done_at IS NOT NULL AND done_at < $1 RETURNING id, file_key', [new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString()]);
  for (const o of old) if (o.file_key) await ctx.files.remove(o.file_key).catch(() => undefined);
  return { stepped: due.length, removed: old.length };
}

const view = (p: Post) => ({ id: p.id, destination: p.destination, place: p.place, part: p.part, parts: p.parts, state: p.state === 'sending' ? (p.remote ? 'processing' : 'waiting') : p.state, link: p.link, problem: p.problem });

export function shareDirectModule(ctx: AppContext) {
  return async function (app: FastifyInstance) {
    const db = ctx.db;
    app.addContentTypeParser(['video/mp4', 'application/octet-stream'], { parseAs: 'buffer', bodyLimit: AT_ONCE + 1024 }, (_req, body, done) => done(null, body));
    app.addContentTypeParser('application/x-yuhshi-piece', { parseAs: 'buffer', bodyLimit: PIECES.pieceBytes + 1024 }, (_req, body, done) => done(null, body));
    const who = async (req: FastifyRequest, reply: FastifyReply) => (await requireSession(db, ctx.now(), req, reply))?.userId ?? null;
    const accountOf = (x: string, reply: FastifyReply): AccountId | null => {
      if (isAccount(x)) return x;
      void fail(reply, 'notFound', 'YuhShi does not post to that platform directly.');
      return null;
    };

    // Each account: Connected (with its name there), Sign in again, Not connected, or Not set up yet. Never a token.
    app.get('/v1/share/links', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const rows = await db.query<Link>('SELECT * FROM share_links WHERE user_id = $1', [me]);
      const accounts = await Promise.all(
        (Object.keys(platforms.accounts) as string[]).filter(isAccount).map(async (a) => {
          const l = rows.find((r) => r.account === a);
          const set = (await keysFor(ctx, a)) !== null;
          const r = accountRule(a);
          return { account: a, name: r.name, state: l ? (l.state === 'on' ? 'connected' : 'again') : set ? 'off' : 'not-set-up', handle: l?.handle ?? null, onlyFor: r.onlyFor ?? null };
        }),
      );
      return reply.send({ ok: true, accounts });
    });

    // Connect: the platform's own sign-in, with PKCE where it takes it; the state lives ten minutes.
    app.post<{ Params: { account: string }; Body: { live?: unknown } | null }>('/v1/share/links/:account', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const a = accountOf(req.params.account, reply);
      if (!a) return reply;
      const keys = await keysFor(ctx, a);
      if (!keys) return fail(reply, 'unavailable', `Posting straight to ${accountRule(a).name} is not set up yet. Your videos go to its share screen until then.`);
      const state = randomBytes(24).toString('base64url');
      const { verifier, challenge } = pkcePair();
      // Going live there needs a wider permission on some platforms; it is asked only by someone who goes live.
      const more = req.body?.live === true && a in liveElsewhere.accounts ? ((liveElsewhere.accounts as Record<string, { scopes?: string[] }>)[a]!.scopes ?? []) : [];
      await db.query('INSERT INTO share_asks (state, user_id, account, verifier, created_at) VALUES ($1, $2, $3, $4, $5)', [state, me, a, verifier, ctx.now().toISOString()]);
      return reply.send({ ok: true, url: authorizeUrl(a, keys, backUrl(ctx, a), state, challenge, more) });
    });

    // The platform sends the person back here; no YuhShi session is needed, the state says who it was.
    app.get<{ Params: { account: string }; Querystring: { code?: string; state?: string; error?: string } }>('/v1/share/links/:account/back', async (req, reply) => {
      const a = isAccount(req.params.account) ? req.params.account : null;
      reply.header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').header('referrer-policy', 'no-referrer');
      if (!a) return reply.status(404).send(backPage(ctx, 'tiktok', 'failed', 'This link is not for YuhShi. Go back to YuhShi and try again.'));
      const name = accountRule(a).name;
      const ask = req.query.state ? (await db.query<{ user_id: string; account: string; verifier: string; created_at: string | Date }>('DELETE FROM share_asks WHERE state = $1 RETURNING *', [req.query.state]))[0] : undefined;
      if (!ask || ask.account !== a || ctx.now().getTime() - new Date(ask.created_at).getTime() > STATE_MS) return reply.status(400).send(backPage(ctx, a, 'failed', `This sign-in has ended. Go back to YuhShi and connect ${name} again.`));
      if (req.query.error || !req.query.code) return reply.send(backPage(ctx, a, 'cancelled', `${name} was not connected. You can close this and go back to YuhShi.`));
      const keys = await keysFor(ctx, a);
      if (!keys) return reply.status(503).send(backPage(ctx, a, 'failed', `Posting straight to ${name} is not set up yet.`));
      try {
        const t = await exchange(a, ctx.httpFetch, keys, req.query.code, backUrl(ctx, a), ask.verifier, ctx.now());
        const w = await whoIs(a, ctx.httpFetch, t);
        await saveLink(ctx, ask.user_id, a, w, { ...t, pageId: w.pageId ?? null, pageToken: w.pageToken ?? null });
        return reply.send(backPage(ctx, a, 'ok', `${name} is connected${w.handle ? ` as ${w.handle}` : ''}. You can close this and go back to YuhShi.`));
      } catch (e) {
        return reply.status(502).send(backPage(ctx, a, 'failed', e instanceof PlatformError ? e.message : `${name} could not be reached. Go back to YuhShi and try again.`));
      }
    });

    // Disconnect: the connection and its sealed tokens go at once; posts still on their way stop.
    app.delete<{ Params: { account: string } }>('/v1/share/links/:account', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const a = accountOf(req.params.account, reply);
      if (!a) return reply;
      await db.query('DELETE FROM share_links WHERE user_id = $1 AND account = $2', [me, a]);
      const stopped = await db.query<{ file_key: string | null }>('SELECT file_key FROM share_posts WHERE user_id = $1 AND account = $2 AND done_at IS NULL', [me, a]);
      await db.query("UPDATE share_posts SET state = 'failed', problem = $3, done_at = $4, file_key = NULL WHERE user_id = $1 AND account = $2 AND done_at IS NULL", [me, a, `${accountRule(a).name} was disconnected before this went up.`, ctx.now().toISOString()]);
      for (const s of stopped) if (s.file_key) await ctx.files.remove(s.file_key).catch(() => undefined);
      return reply.send({ ok: true });
    });

    // TikTok's rules: its name for the creator, who can see it (chosen every time, never a default) and what is off.
    app.get('/v1/share/links/tiktok/creator', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const l = (await db.query<Link>("SELECT * FROM share_links WHERE user_id = $1 AND account = 'tiktok' AND state = 'on'", [me]))[0];
      if (!l) return fail(reply, 'notFound', 'Connect TikTok first.');
      try {
        const t = await freshTokens(ctx, l);
        if (!t) return fail(reply, 'conflict', 'Connect TikTok again.');
        return reply.send({ ok: true, creator: await tiktokCreator(ctx.httpFetch, t) });
      } catch (e) {
        if (e instanceof PlatformError && e.signInAgain) await db.query("UPDATE share_links SET state = 'again' WHERE user_id = $1 AND account = 'tiktok'", [me]);
        return fail(reply, 'unavailable', 'TikTok could not be reached. Try again.');
      }
    });

    // One piece of a file too big for one upload. Kept with the pieces of other videos: /v1/videos/uploads/pieces says
    // which have arrived, and ones never finished go after a day.
    app.post<{ Querystring: { set?: string; n?: string }; Body: Buffer }>('/v1/share/pieces', { bodyLimit: PIECES.pieceBytes + 1024 }, async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const set = String(req.query.set ?? '');
      const n = Number(req.query.n);
      if (!SET_ID.test(set) || !Number.isInteger(n) || n < 0 || n >= Math.ceil(LIMIT / PIECES.pieceBytes)) return fail(reply, 'invalid', 'This video is too large to post straight from YuhShi. Use the share screen.', { field: 'n' });
      if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > PIECES.pieceBytes) return fail(reply, 'invalid', 'The video did not arrive. Try again.');
      if (!(await db.query("SELECT 1 FROM share_links WHERE user_id = $1 AND state = 'on' LIMIT 1", [me])).length) return fail(reply, 'conflict', 'Connect an account first.');
      const key = `pieces/${me}/${set}/${n}`;
      await ctx.files.put(key, new Uint8Array(req.body), 'application/octet-stream');
      await db.query(
        "INSERT INTO video_upload_pieces (set_id, owner_id, format, n, storage_key, bytes, created_at) VALUES ($1, $2, 'share', $3, $4, $5, $6) ON CONFLICT (owner_id, set_id, n) DO UPDATE SET storage_key = EXCLUDED.storage_key, bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at",
        [set, me, n, key, req.body.length, ctx.now().toISOString()],
      );
      return reply.status(201).send({ ok: true, n });
    });

    // Post: one part of the member's own video, made on the phone, to the place chosen. It goes on by itself.
    app.post<{ Querystring: Record<string, string | undefined>; Body: Buffer | { set?: unknown; count?: unknown } }>('/v1/share/posts', { bodyLimit: AT_ONCE + 1024 }, async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const q = req.query;
      const dest = platformById(q.destination ?? '');
      const direct = dest ? directFor(dest) : null;
      if (!dest || !direct) return fail(reply, 'invalid', 'That place has no direct posting. Use its share screen.', { field: 'destination' });
      const part = Number(q.part ?? 1);
      const parts = Number(q.parts ?? 1);
      if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || parts < 1 || part > parts || parts > 20) return fail(reply, 'invalid', 'That part of the video is not right.', { field: 'part' });
      const v = (await db.query<{ owner_id: string; status: string; deleted_at: string | null; music: boolean; title: string | null; seconds: number; paid_by: string | null }>('SELECT owner_id, status, deleted_at, music, title, seconds, paid_by FROM video_posts WHERE id = $1', [q.video ?? '']))[0];
      // Only your own posted video (L22), and never one with YuhShi library music.
      if (!v || v.owner_id !== me || v.status !== 'posted' || v.deleted_at) return fail(reply, 'forbidden', 'Only your own posted videos can be posted to other platforms.');
      if (v.music) return fail(reply, 'conflict', 'This video has YuhShi library music, which is not cleared for other platforms. Use the share screen, which leaves it out.');
      const link = (await db.query<Link>('SELECT * FROM share_links WHERE user_id = $1 AND account = $2', [me, direct.account]))[0];
      if (!link || link.state !== 'on') return fail(reply, 'conflict', `Connect ${accountRule(direct.account).name} first.`);
      const whole = Buffer.isBuffer(req.body) ? req.body : null;
      const inPieces = whole ? null : { set: String((req.body as { set?: unknown } | undefined)?.set ?? ''), count: Number((req.body as { count?: unknown } | undefined)?.count) };
      const isMp4 = (b: Uint8Array) => Buffer.from(b.subarray(4, 8)).toString('latin1') === 'ftyp';
      const NOT_MP4 = 'This is not an MP4 video.';
      if (whole ? whole.length < 1024 : !SET_ID.test(inPieces!.set) || !Number.isInteger(inPieces!.count) || inPieces!.count < 1) return fail(reply, 'invalid', 'The video did not arrive. Try again.');
      if (whole && !isMp4(whole)) return fail(reply, 'invalid', NOT_MP4);
      const options: Record<string, unknown> = {};
      if (direct.account === 'tiktok') {
        if (!q.privacy) return fail(reply, 'invalid', 'Choose who can see it on TikTok.', { field: 'privacy' });
        Object.assign(options, { privacy: q.privacy, comments: q.comments !== '0', duet: q.duet !== '0', stitch: q.stitch !== '0' });
      }
      // A video made for a business says so on the platform too (rule 92): first in its words, and through the
      // platform's own paid-partnership switch where it has one.
      if (v.paid_by) options.paid = v.paid_by;
      // One set of pieces makes one post, however often its last step is asked for: nothing goes up twice.
      const id = inPieces ? `shp_${createHash('sha256').update(`${me}/${inPieces.set}`).digest('base64url').slice(0, 16)}` : newPostId();
      const key = `share/${me}/${id}.mp4`;
      if (whole) await ctx.files.put(key, new Uint8Array(whole), 'video/mp4');
      else {
        const made = (await db.query<Post>('SELECT * FROM share_posts WHERE id = $1 AND user_id = $2', [id, me]))[0];
        if (made) return reply.status(201).send({ ok: true, post: view(made) });
        const rows = await db.query<{ n: number; storage_key: string; bytes: string | number }>("SELECT n, storage_key, bytes FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 AND format = 'share' ORDER BY n", [me, inPieces!.set]);
        const missing = () => fail(reply, 'invalid', 'Some parts of the video did not arrive. Sending them again.', { field: 'pieces' });
        if (rows.length !== inPieces!.count || rows.some((r, n) => r.n !== n)) return missing();
        if (rows.reduce((n, r) => n + Number(r.bytes), 0) > LIMIT) return fail(reply, 'invalid', 'This video is too large to post straight from YuhShi. Use the share screen.');
        // Put together on disk, never whole in memory.
        const dir = await mkdtemp(join(tmpdir(), 'yuhshi-share-'));
        try {
          for (const r of rows) {
            const part = await ctx.files.get(r.storage_key);
            if (!part) return missing();
            if (r.n === 0 && !isMp4(part.bytes)) return fail(reply, 'invalid', NOT_MP4);
            await appendFile(join(dir, 'in'), part.bytes, { mode: 0o600 });
          }
          await putPath(ctx.files, key, join(dir, 'in'), 'video/mp4');
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
      const now = ctx.now().toISOString();
      const words = (q.caption ?? '').slice(0, 5000);
      const caption = v.paid_by ? `Paid partnership with ${v.paid_by}${words ? `\n${words}` : ''}` : words;
      const title = (q.title ?? v.title ?? '').slice(0, 200) + (parts > 1 ? ` (${part}/${parts})` : '');
      await db.query(
        `INSERT INTO share_posts (id, user_id, video_id, destination, account, place, part, parts, caption, title, options, file_key, state, next_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'waiting', $13, $13) ON CONFLICT (id) DO NOTHING`,
        [id, me, q.video, dest.id, direct.account, direct.place, part, parts, caption, title, JSON.stringify(options), key, now],
      );
      if (inPieces) {
        for (const r of await db.query<{ storage_key: string }>('DELETE FROM video_upload_pieces WHERE owner_id = $1 AND set_id = $2 RETURNING storage_key', [me, inPieces.set])) await ctx.files.remove(r.storage_key).catch(() => undefined);
      }
      // Its first step at once; the sweep carries it on.
      setTimeout(() => void shareStep(ctx, id).catch(() => undefined), 0);
      return reply.status(201).send({ ok: true, post: { id, destination: dest.id, place: direct.place, part, parts, state: 'waiting', link: null, problem: null } });
    });

    app.get<{ Querystring: { video?: string } }>('/v1/share/posts', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const rows = await db.query<Post>('SELECT * FROM share_posts WHERE user_id = $1 AND video_id = $2 ORDER BY created_at, part', [me, req.query.video ?? '']);
      return reply.send({ ok: true, posts: rows.map(view) });
    });

    // Try again: only a post that stopped, with its file still here.
    app.post<{ Params: { id: string } }>('/v1/share/posts/:id/again', async (req, reply) => {
      const me = await who(req, reply);
      if (!me) return reply;
      const p = (await db.query<Post>("SELECT * FROM share_posts WHERE id = $1 AND user_id = $2 AND state IN ('failed', 'attention')", [req.params.id, me]))[0];
      if (!p) return fail(reply, 'notFound', 'There is nothing to try again here.');
      if (!p.file_key || !(await ctx.files.has(p.file_key))) return fail(reply, 'conflict', 'The video for this post is no longer here. Post it again.');
      await db.query("UPDATE share_posts SET state = 'waiting', problem = NULL, done_at = NULL, remote = NULL, tries = 0, next_at = $2 WHERE id = $1", [p.id, ctx.now().toISOString()]);
      setTimeout(() => void shareStep(ctx, p.id).catch(() => undefined), 0);
      return reply.send({ ok: true });
    });

    // The file, for the platforms that fetch it themselves: only with the signed link, only until it ends.
    app.get<{ Params: { file: string }; Querystring: { until?: string; sig?: string } }>('/v1/share/files/:file', async (req, reply) => {
      const id = req.params.file.replace(/\.mp4$/, '');
      if (!(await fileLinkOk(ctx, id, req.query.until ?? '', req.query.sig ?? ''))) return fail(reply, 'notFound', 'This link has ended.');
      const p = (await db.query<{ file_key: string | null }>('SELECT file_key FROM share_posts WHERE id = $1', [id]))[0];
      const f = p?.file_key ? await ctx.files.get(p.file_key) : null;
      if (!f) return fail(reply, 'notFound', 'This link has ended.');
      return reply.header('content-type', 'video/mp4').header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex').send(Buffer.from(f.bytes));
    });
  };
}

