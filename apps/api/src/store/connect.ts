/**
 * Sign in with YuhShi for connected apps (registers/store.v1.json connectedApp). The member sees what an app asks for and
 * switches each thing on in YuhShi itself; the app then gets a one-time code, sent only to a return address checked with
 * the app, and trades it for its keys with its own secret and PKCE. Keys are random, kept only as fingerprints, and end
 * at once when the member removes the app or YuhShi switches it off.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { readUses, store as S, type AppUse } from '@yuhshi/registers/store';
import { requireSession } from '../auth';
import { blockedWith } from '../modules/spaces';
import { appOf, hashOf, installOf, isRunning, mayUse, opened, sameHash, useFor, type App } from '../modules/store';
import { fail, type AppContext } from '../server';

const MIN = 60_000;
type Key = { hash: string; kind: string; app_id: string; user_id: string; challenge: string | null; return_to: string | null; ends_at: string | Date | null; used_at: string | Date | null };
type Ask = { app?: unknown; back?: unknown; want?: unknown; state?: unknown; challenge?: unknown };

export function connectModule(ctx: AppContext) {
  /** What an app asks for, checked whole before anything is shown. A wrong return address is never sent to. */
  async function read(b: Ask): Promise<{ a: App; back: string; want: AppUse[]; state: string; challenge: string } | string> {
    const a = typeof b.app === 'string' ? await appOf(ctx.db, b.app) : null;
    if (!a?.live || a.live.kind !== 'connected-app' || !(await isRunning(ctx.db, a.id))) return 'This app isn’t in YuhStore.';
    if (typeof b.back !== 'string' || !a.live.returns.includes(b.back)) return 'This app sent an address YuhShi doesn’t know. Nothing was shared.';
    const want = readUses(a.live.kind, typeof b.want === 'string' ? b.want.split(/[ ,+]+/).filter(Boolean) : []);
    if (!want || want.some((u) => !a.live!.uses.includes(u))) return 'This app asked for something it may not use. Nothing was shared.';
    if (typeof b.challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(b.challenge)) return 'This app’s request isn’t safe. Nothing was shared.';
    if (b.state !== undefined && (typeof b.state !== 'string' || b.state.length > 500)) return 'This app’s request isn’t right. Nothing was shared.';
    return { a, back: b.back, want, state: typeof b.state === 'string' ? b.state : '', challenge: b.challenge };
  }
  const make = async (kind: 'code' | 'access' | 'refresh', appId: string, userId: string, minutes: number | null, more: { challenge?: string; back?: string } = {}) => {
    const key = `${{ code: 'yac', access: 'yat', refresh: 'yar' }[kind]}_${randomBytes(32).toString('base64url')}`;
    await ctx.db.query('INSERT INTO store_keys (hash, kind, app_id, user_id, challenge, return_to, ends_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [hashOf(key), kind, appId, userId, more.challenge ?? null, more.back ?? null, minutes === null ? null : new Date(ctx.now().getTime() + minutes * MIN).toISOString(), ctx.now().toISOString()]);
    return key;
  };

  return async (app: FastifyInstance) => {
    // Codes and keys arrive the way every sign-in library sends them.
    if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 8192 }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));

    app.get<{ Querystring: Ask }>('/v1/store/allow', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const x = await read(req.query);
      if (typeof x === 'string') return fail(reply, 'invalid', x);
      if ((await blockedWith(ctx.db, s.userId)).has(x.a.owner_id)) return fail(reply, 'invalid', 'This app isn’t in YuhStore.');
      const i = await installOf(ctx.db, s.userId, x.a.id, ctx.now());
      return reply.send({ ok: true, app: { id: x.a.id, name: x.a.live!.name, line: x.a.live!.line, keeps: x.a.live!.keeps, icon: x.a.live!.icon, category: x.a.live!.category }, want: x.want, allowed: i?.allowed ?? [], has: Boolean(i && mayUse(x.a, i, ctx.now())), free: Boolean(x.a.live!.price.free), site: new URL(x.back).hostname });
    });
    app.post<{ Body: Ask & { allow?: unknown } }>('/v1/store/allow', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const x = await read(req.body ?? {});
      if (typeof x === 'string') return fail(reply, 'invalid', x);
      const adult = (await ctx.db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [s.userId])).length > 0;
      if (!adult) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhStore is for adults.');
      const allow = readUses('connected-app', req.body?.allow);
      if (!allow || allow.some((u) => !x.want.includes(u))) return fail(reply, 'invalid', 'Choose from what the app asks for.', { field: 'allow' });
      const i = await installOf(ctx.db, s.userId, x.a.id, ctx.now());
      if (!i && !x.a.live!.price.free) return fail(reply, 'forbidden', 'Get this app in YuhStore first.', { field: 'get' });
      if (i && !mayUse(x.a, i, ctx.now())) return fail(reply, 'forbidden', 'Your time with this app has ended. Open it in YuhStore.', { field: 'get' });
      const now = ctx.now().toISOString();
      // What this request didn't name stays as the person left it; what it named is now exactly what they chose.
      await ctx.db.query(
        `INSERT INTO store_installs (user_id, app_id, allowed, asked, added_at, opened_at) VALUES ($1, $2, $3, $4, $5, $5)
         ON CONFLICT (user_id, app_id) DO UPDATE SET allowed = ARRAY(SELECT DISTINCT u FROM unnest(CASE WHEN store_installs.removed_at IS NULL THEN store_installs.allowed ELSE '{}' END || $3::text[]) u WHERE NOT (u = ANY($4::text[])) OR u = ANY($3::text[])),
           asked = ARRAY(SELECT DISTINCT u FROM unnest(CASE WHEN store_installs.removed_at IS NULL THEN store_installs.asked ELSE '{}' END || $4::text[]) u), removed_at = NULL, ended_at = NULL`,
        [s.userId, x.a.id, allow, x.want, now],
      );
      await opened(ctx.db, ctx.now(), s.userId, x.a.id);
      const to = new URL(x.back);
      to.searchParams.set('code', await make('code', x.a.id, s.userId, S.connectedApp.codeMinutes, { challenge: x.challenge, back: x.back }));
      if (x.state) to.searchParams.set('state', x.state);
      return reply.send({ ok: true, to: to.toString() });
    });

    // From here on it is the app's own server that calls, never a browser with a member's session.
    const refuse = (reply: FastifyReply, status: number, error: string) => reply.status(status).header('cache-control', 'no-store').send({ error });
    app.post<{ Body: Record<string, unknown> }>('/v1/apps/token', async (req, reply) => {
      const b = req.body ?? {};
      const a = typeof b.client_id === 'string' ? await appOf(ctx.db, b.client_id) : null;
      if (!a?.secret_hash || typeof b.client_secret !== 'string' || !sameHash(hashOf(b.client_secret), a.secret_hash) || !(await isRunning(ctx.db, a.id))) return refuse(reply, 401, 'invalid_client');
      const given = String(b.grant_type === 'refresh_token' ? b.refresh_token : b.code);
      const kind = b.grant_type === 'refresh_token' ? 'refresh' : b.grant_type === 'authorization_code' ? 'code' : null;
      if (!kind) return refuse(reply, 400, 'unsupported_grant_type');
      // Used once, whoever is first: two answers can never come from one code or one renewal.
      const k = (await ctx.db.query<Key>('UPDATE store_keys SET used_at = $4 WHERE hash = $1 AND kind = $2 AND app_id = $3 AND used_at IS NULL AND (ends_at IS NULL OR ends_at > $4) RETURNING *', [hashOf(given), kind, a.id, ctx.now().toISOString()]))[0];
      if (!k) {
        // A code or renewal used a second time was copied by someone: every key this person's app has ends.
        const again = (await ctx.db.query<Key>('SELECT * FROM store_keys WHERE hash = $1 AND app_id = $2 AND used_at IS NOT NULL', [hashOf(given), a.id]))[0];
        if (again) await ctx.db.query("DELETE FROM store_keys WHERE app_id = $1 AND user_id = $2 AND kind <> 'code'", [a.id, again.user_id]);
        return refuse(reply, 400, 'invalid_grant');
      }
      if (kind === 'code' && (k.return_to !== b.redirect_uri || createHash('sha256').update(String(b.code_verifier ?? '')).digest('base64url') !== k.challenge)) return refuse(reply, 400, 'invalid_grant');
      const i = await installOf(ctx.db, k.user_id, a.id, ctx.now());
      if (!i || i.ended_at || !mayUse(a, i, ctx.now())) return refuse(reply, 400, 'invalid_grant');
      const access = await make('access', a.id, k.user_id, S.connectedApp.accessMinutes);
      return reply.header('cache-control', 'no-store').send({ access_token: access, token_type: 'Bearer', expires_in: S.connectedApp.accessMinutes * 60, refresh_token: await make('refresh', a.id, k.user_id, null), scope: i.allowed.join(' ') });
    });
    async function caller(req: FastifyRequest, reply: FastifyReply): Promise<Key | null> {
      const given = /^Bearer (yat_[A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? '')?.[1];
      const k = given && (await ctx.db.query<Key>("SELECT * FROM store_keys WHERE hash = $1 AND kind = 'access' AND ends_at > $2", [hashOf(given), ctx.now().toISOString()]))[0];
      if (!k) return refuse(reply, 401, 'invalid_token'), null;
      return k;
    }
    const STATUS = { 'not-allowed': 403, 'not-now': 401, 'too-many': 429, 'too-big': 413, unknown: 404 } as const;
    app.get<{ Params: { use: string } }>('/v1/apps/me/:use', async (req, reply) => {
      const k = await caller(req, reply);
      if (!k) return reply;
      const r = await useFor(ctx, { appId: k.app_id, userId: k.user_id, use: req.params.use, per: 'day' });
      return r.ok ? reply.header('cache-control', 'no-store').send({ value: r.value }) : refuse(reply, STATUS[r.why], r.why);
    });
    app.put<{ Body: unknown }>('/v1/apps/me/save', { bodyLimit: 96 * 1024 }, async (req, reply) => {
      const k = await caller(req, reply);
      if (!k) return reply;
      const r = await useFor(ctx, { appId: k.app_id, userId: k.user_id, use: 'save', write: req.body ?? null, per: 'day' });
      return r.ok ? reply.send({ value: true }) : refuse(reply, STATUS[r.why], r.why);
    });
  };
}
