/**
 * Continue with YuhShi (registers/continue.v1.json): YuhShi as a standard OpenID Connect sign-in for any company's app
 * or site, after a check by two people at YuhShi. A company gets only what the person switched on: a sign-in ID that is
 * different for every company, name, @username and picture, a forwarding address on relay.yuhshi.com unless the person
 * shares their real email, and "Verified adult: yes or no". Nothing on YuhStore's never-reachable list has a name to
 * ask by. YuhStore's connected apps keep their own door (../store/connect.ts).
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { promises as dns } from 'node:dns';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { continueRules as R, limits as L, optional, readScopes, type Scope } from '@yuhshi/registers/continue';
import { appOrigin, requireSession } from '../auth';
import { hashOf, publishedKeys, randomId, sameHash, signToken, signed, subFor } from '../continue/keys';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { blockedWith } from './spaces';

const MIN = 60_000;
const DAY = 86_400_000;
export type ClientState = 'testing' | 'waiting' | 'checked' | 'live' | 'declined' | 'off';
export type Client = {
  id: string; owner_id: string; name: string; site: string; privacy_url: string | null; returns: string[]; domains: string[]; logout_url: string | null; public: boolean;
  secret_hash: string | null; scopes: string[]; testers: string[]; state: ClientState; sent_at: string | Date | null; checked_by: string | null; approved_by: string | null;
  decline_reason: string | null; off_at: string | Date | null; off_reason: string | null; pending: Partial<Changes> | null; sector_key: string; created_at: string | Date; updated_at: string | Date;
};
type Changes = { name: string; site: string; privacy_url: string | null; returns: string[]; scopes: string[]; logout_url: string | null };
type Grant = { user_id: string; client_id: string; sub: string; scopes: string[]; email_way: 'relay' | 'real'; created_at: string | Date; used_at: string | Date };
type Ask = { id: string; client_id: string; return_to: string; scopes: string[]; state: string | null; nonce: string | null; challenge: string | null; device_hash: string | null; user_code: string | null; user_id: string | null; answer: string | null; created_at: string | Date };
type Key = { hash: string; kind: 'code' | 'access' | 'refresh'; client_id: string; user_id: string; family: string; scopes: string[]; challenge: string | null; return_to: string | null; nonce: string | null; ends_at: string | Date | null; used_at: string | Date | null };

/** DNS TXT lookups for domain checks; tests and the screen checks answer for themselves. */
let txt: (name: string) => Promise<string[][]> = (name) => dns.resolveTxt(name);
export const setTxtLookup = (f: typeof txt) => {
  txt = f;
};

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return '';
  }
};
/** A domain or one of its subdomains. */
const under = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A return address: https, a loopback address while testing, or an app's own reverse-domain scheme (RFC 8252). */
export function returnProblem(u: string): string | null {
  let x: URL;
  try {
    x = new URL(u);
  } catch {
    return 'That isn’t a whole address.';
  }
  if (x.hash) return 'A return address can’t have a # part.';
  if (x.protocol === 'https:') return null;
  if (x.protocol === 'http:' && LOOPBACK.has(x.hostname)) return null;
  if (/^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(x.protocol)) return null;
  return 'Use an https address, a loopback address for testing, or your app’s own reverse-domain scheme.';
}
/** Whether a live app's return address belongs to one of its checked domains. */
function returnOnDomains(u: string, domains: string[]): boolean {
  const x = new URL(u);
  if (x.protocol === 'https:') return domains.some((d) => under(x.hostname.toLowerCase(), d));
  if (x.protocol === 'http:') return false;
  const scheme = x.protocol.slice(0, -1).split('.').reverse().join('.');
  return domains.some((d) => under(scheme, d));
}
const domainToken = (c: Pick<Client, 'id' | 'sector_key'>, domain: string) => `yuhshi-verify=${signed(c.sector_key, `domain:${c.id}:${domain}`)}`;
const relayHost = (ctx: AppContext) => `relay.${new URL(ctx.siteOrigin).hostname}`;

export async function clientOf(ctx: AppContext, id: unknown): Promise<Client | null> {
  if (typeof id !== 'string' || !id.startsWith('cvc_')) return null;
  const c = (await ctx.db.query<Client>('SELECT * FROM continue_clients WHERE id = $1', [id]))[0] ?? null;
  if (c && typeof c.pending === 'string') c.pending = JSON.parse(c.pending);
  return c;
}
/** Who may continue with an app now: everyone once live; while testing only its owner and test accounts; nobody when off. */
async function mayContinue(ctx: AppContext, c: Client, userId: string): Promise<boolean> {
  if (c.state === 'off') return false;
  if (c.state === 'live') return true;
  if (c.owner_id === userId) return true;
  const name = (await ctx.db.query<{ name: string }>("SELECT name FROM usernames WHERE owner_id = $1 AND status = 'current'", [userId]))[0]?.name;
  return Boolean(name && c.testers.includes(name));
}

/** The claims a company receives for one person: only what was switched on, and never anything else. */
async function claimsFor(ctx: AppContext, c: Client, g: Grant, scopes: string[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { sub: g.sub };
  const u = (await ctx.db.query<{ display_name: string | null; email: string | null; email_confirmed: boolean; adult: boolean; name: string | null }>(
    "SELECT u.display_name, u.email, u.email_confirmed_at IS NOT NULL AS email_confirmed, u.age_checked_at IS NOT NULL AS adult, n.name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1",
    [g.user_id],
  ))[0];
  if (!u) return out;
  if (scopes.includes('profile')) {
    out.name = u.display_name ?? u.name ?? null;
    out.preferred_username = u.name;
    const shown = (await ctx.db.query("SELECT 1 FROM profile_photos WHERE user_id = $1 AND kind = 'profile' AND status = 'shown'", [g.user_id])).length > 0;
    out.picture = shown ? `${appOrigin(ctx.siteOrigin)}/v1/continue/picture/${c.id}/${g.sub}/${signed(c.sector_key, `picture:${g.sub}`)}` : null;
  }
  if (scopes.includes('email')) {
    if (g.email_way === 'real' && u.email && u.email_confirmed) out.email = u.email;
    else out.email = `${await relayFor(ctx, g.user_id, c.id)}@${relayHost(ctx)}`;
    out.email_verified = true;
    out.email_relay = out.email !== u.email;
  }
  if (scopes.includes('adult')) out.adult = u.adult;
  return out;
}
/** One forwarding address per person and company, and the reply address that keeps the real email hidden both ways. */
async function relayFor(ctx: AppContext, userId: string, clientId: string): Promise<string> {
  const have = (await ctx.db.query<{ address: string }>('SELECT address FROM continue_relay WHERE user_id = $1 AND client_id = $2', [userId, clientId]))[0];
  if (have) return have.address;
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const pick = (n: number) => Array.from({ length: n }, () => abc[randomInt(abc.length)]).join('');
  const address = pick(10);
  await ctx.db.query('INSERT INTO continue_relay (address, reply, user_id, client_id, on_at, created_at) VALUES ($1, $2, $3, $4, $5, $5) ON CONFLICT DO NOTHING', [address, `r-${pick(16)}`, userId, clientId, ctx.now().toISOString()]);
  return (await ctx.db.query<{ address: string }>('SELECT address FROM continue_relay WHERE user_id = $1 AND client_id = $2', [userId, clientId]))[0]!.address;
}

/**
 * What happens to one email on relay.yuhshi.com: pass it on (to the person, or back to the company as their reply)
 * or refuse it. Nothing of the mail is kept; the email partner carries it out (registers/continue.v1.json relay).
 */
export async function relayDecide(ctx: AppContext, m: { to: string; from: string; bytes: number }): Promise<{ deliver: { to: string; from: string; replyTo: string } } | { refuse: string }> {
  const [local, host] = m.to.toLowerCase().split('@');
  if (host !== relayHost(ctx) || !local) return { refuse: 'not-here' };
  if (m.bytes > L.relayMaxBytes) return { refuse: 'too-big' };
  const sender = m.from.toLowerCase();
  const senderHost = sender.split('@')[1] ?? '';
  // Replies from the person come to a reply address (relayReply), never to the forwarding address itself.
  if (local.startsWith('r-')) return { refuse: 'not-here' };
  const r = (await ctx.db.query<{ address: string; reply: string; user_id: string; client_id: string; on_at: string | Date | null }>('SELECT * FROM continue_relay WHERE address = $1', [local]))[0];
  if (!r?.on_at) return { refuse: 'off' };
  const c = await clientOf(ctx, r.client_id);
  if (!c || c.state === 'off') return { refuse: 'off' };
  if (!c.domains.some((d) => under(senderHost, d))) return { refuse: 'not-the-company' };
  const u = (await ctx.db.query<{ email: string | null }>('SELECT email FROM users WHERE id = $1 AND email_confirmed_at IS NOT NULL', [r.user_id]))[0];
  if (!u?.email) return { refuse: 'no-email' };
  return { deliver: { to: u.email, from: `${r.address}@${relayHost(ctx)}`, replyTo: `${r.reply}+${signed(c.sector_key, `reply:${r.reply}:${sender}`).toLowerCase()}.${Buffer.from(sender).toString('hex')}@${relayHost(ctx)}` } };
}
/** A reply from the person, addressed to the reply address of one company sender: back to that sender only. */
export async function relayReply(ctx: AppContext, m: { to: string; from: string; bytes: number }): Promise<{ deliver: { to: string; from: string } } | { refuse: string }> {
  const [local, host] = m.to.toLowerCase().split('@');
  if (host !== relayHost(ctx) || !local) return { refuse: 'not-here' };
  if (m.bytes > L.relayMaxBytes) return { refuse: 'too-big' };
  const x = /^(r-[a-z0-9]+)\+([a-z0-9_-]+)\.([0-9a-f]+)$/.exec(local);
  if (!x) return { refuse: 'not-here' };
  const [, reply, mark, enc] = x;
  const r = (await ctx.db.query<{ address: string; user_id: string; client_id: string; on_at: string | Date | null }>('SELECT address, user_id, client_id, on_at FROM continue_relay WHERE reply = $1', [reply!]))[0];
  if (!r?.on_at) return { refuse: 'off' };
  const c = await clientOf(ctx, r.client_id);
  if (!c || c.state === 'off') return { refuse: 'off' };
  let to = '';
  try {
    // The sender is carried in hex: mail addresses lose their capitals on the way.
    if (!/^[0-9a-f]+$/.test(enc!)) return { refuse: 'not-here' };
    to = Buffer.from(enc!, 'hex').toString('utf8').toLowerCase();
  } catch {
    return { refuse: 'not-here' };
  }
  // Mail addresses arrive in small letters, so the mark is compared the same way.
  if (!sameHash(mark!.toLowerCase(), signed(c.sector_key, `reply:${reply}:${to}`).toLowerCase())) return { refuse: 'not-here' };
  if (!c.domains.some((d) => under(to.split('@')[1] ?? '', d))) return { refuse: 'not-the-company' };
  const u = (await ctx.db.query<{ email: string | null }>('SELECT email FROM users WHERE id = $1 AND email_confirmed_at IS NOT NULL', [r.user_id]))[0];
  if (!u?.email || u.email.toLowerCase() !== m.from.toLowerCase()) return { refuse: 'not-theirs' };
  return { deliver: { to, from: `${r.address}@${relayHost(ctx)}` } };
}

/** Stops everything one person has with one company and tells the company (the database trigger writes the notice). */
export async function disconnect(ctx: AppContext, userId: string, clientId: string): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    const gone = await tx.query('DELETE FROM continue_grants WHERE user_id = $1 AND client_id = $2 RETURNING sub', [userId, clientId]);
    await tx.query('DELETE FROM continue_keys WHERE user_id = $1 AND client_id = $2', [userId, clientId]);
    await tx.query('DELETE FROM continue_relay WHERE user_id = $1 AND client_id = $2', [userId, clientId]);
    return gone.length > 0;
  });
}

/** Tells companies that someone stopped continuing with them (OpenID Connect back-channel logout), with retries. */
export async function continueSweep(ctx: AppContext): Promise<void> {
  const now = ctx.now();
  const issuer = appOrigin(ctx.siteOrigin);
  await ctx.db.query('DELETE FROM continue_asks WHERE created_at < $1', [new Date(now.getTime() - L.askMinutes * MIN).toISOString()]);
  await ctx.db.query("DELETE FROM continue_keys WHERE (kind <> 'refresh' AND ends_at < $1) OR (kind = 'refresh' AND used_at IS NOT NULL AND used_at < $2)", [now.toISOString(), new Date(now.getTime() - DAY).toISOString()]);
  // A connection unused for refreshUnusedDays ends by itself: its keys go, and the company is told.
  const idle = await ctx.db.query<{ user_id: string; client_id: string }>('SELECT user_id, client_id FROM continue_grants WHERE used_at < $1 LIMIT 200', [new Date(now.getTime() - L.refreshUnusedDays * DAY).toISOString()]);
  for (const g of idle) await disconnect(ctx, g.user_id, g.client_id);
  // A first try is always due: the database writes it with its own clock (the trigger on continue_grants), which need
  // not agree with YuhShi's, and only a try that failed waits for its time.
  const due = await ctx.db.query<{ id: string; client_id: string; sub: string; tries: number }>('SELECT id, client_id, sub, tries FROM continue_logouts WHERE tries = 0 OR next_at <= $1 ORDER BY tries, next_at LIMIT 50', [now.toISOString()]);
  for (const d of due) {
    const c = await clientOf(ctx, d.client_id);
    if (!c?.logout_url) {
      await ctx.db.query('DELETE FROM continue_logouts WHERE id = $1', [d.id]);
      continue;
    }
    let ok = false;
    try {
      const token = await signToken(ctx, { events: { 'http://schemas.openid.net/event/backchannel-logout': {} } }, { issuer, audience: c.id, subject: d.sub, minutes: 2, type: 'logout+jwt' });
      const res = await ctx.httpFetch(c.logout_url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ logout_token: token }).toString(), redirect: 'error' });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (ok || d.tries + 1 >= L.logoutTries) await ctx.db.query('DELETE FROM continue_logouts WHERE id = $1', [d.id]);
    else await ctx.db.query('UPDATE continue_logouts SET tries = tries + 1, next_at = $2 WHERE id = $1', [d.id, new Date(now.getTime() + 2 ** (d.tries + 1) * MIN).toISOString()]);
  }
}

export function continueModule(ctx: AppContext) {
  const issuer = () => appOrigin(ctx.siteOrigin);
  const refuse = (reply: FastifyReply, status: number, error: string, description?: string) => reply.status(status).header('cache-control', 'no-store').send({ error, ...(description ? { error_description: description } : {}) });
  const back = (to: string, params: Record<string, string>) => {
    const u = new URL(to);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.toString();
  };
  const make = async (kind: Key['kind'], c: Client, userId: string, o: { family?: string; scopes: string[]; minutes: number | null; challenge?: string | null; returnTo?: string | null; nonce?: string | null }) => {
    const key = `${{ code: 'ycc', access: 'yca', refresh: 'ycr' }[kind]}_${randomBytes(32).toString('base64url')}`;
    await ctx.db.query('INSERT INTO continue_keys (hash, kind, client_id, user_id, family, scopes, challenge, return_to, nonce, ends_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)', [
      hashOf(key), kind, c.id, userId, o.family ?? randomId('fam', 9), o.scopes, o.challenge ?? null, o.returnTo ?? null, o.nonce ?? null,
      o.minutes === null ? null : new Date(ctx.now().getTime() + o.minutes * MIN).toISOString(), ctx.now().toISOString(),
    ]);
    return key;
  };
  const grantOf = async (userId: string, clientId: string) => (await ctx.db.query<Grant>('SELECT * FROM continue_grants WHERE user_id = $1 AND client_id = $2', [userId, clientId]))[0] ?? null;
  const clientView = (c: Client) => ({ id: c.id, name: c.name, site: c.site, siteHost: hostOf(c.site), privacy: c.privacy_url, live: c.state === 'live' });

  /** A company's app proves itself: its secret where it has one, otherwise none (public apps rely on PKCE). */
  async function clientFrom(req: FastifyRequest, b: Record<string, unknown>): Promise<Client | null> {
    let id = b.client_id;
    let secret = b.client_secret;
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (basic) {
      const [u, p] = Buffer.from(basic, 'base64').toString('utf8').split(':');
      id = decodeURIComponent(u ?? '');
      secret = decodeURIComponent(p ?? '');
    }
    const c = await clientOf(ctx, id);
    if (!c || c.state === 'off') return null;
    if (c.public) return secret === undefined || secret === '' ? c : null;
    return c.secret_hash && typeof secret === 'string' && sameHash(hashOf(secret), c.secret_hash) ? c : null;
  }
  async function tokensFor(c: Client, k: { user_id: string; scopes: string[]; nonce: string | null; family?: string }, reply: FastifyReply) {
    const g = await grantOf(k.user_id, c.id);
    if (!g || !(await mayContinue(ctx, c, k.user_id)) || (await blockedWith(ctx.db, k.user_id)).has(c.owner_id)) return refuse(reply, 400, 'invalid_grant');
    const scopes = k.scopes.filter((s) => g.scopes.includes(s));
    await ctx.db.query('UPDATE continue_grants SET used_at = $3 WHERE user_id = $1 AND client_id = $2', [k.user_id, c.id, ctx.now().toISOString()]);
    const claims = await claimsFor(ctx, c, g, scopes);
    const { sub, ...rest } = claims;
    const idToken = await signToken(ctx, { ...rest, ...(k.nonce ? { nonce: k.nonce } : {}), auth_time: Math.floor(ctx.now().getTime() / 1000) }, { issuer: issuer(), audience: c.id, subject: String(sub), minutes: L.idTokenMinutes });
    const family = k.family ?? randomId('fam', 9);
    return reply.header('cache-control', 'no-store').header('pragma', 'no-cache').send({
      access_token: await make('access', c, k.user_id, { family, scopes, minutes: L.accessMinutes }),
      token_type: 'Bearer',
      expires_in: L.accessMinutes * 60,
      refresh_token: await make('refresh', c, k.user_id, { family, scopes, minutes: null }),
      id_token: idToken,
      scope: scopes.join(' '),
    });
  }
  const tooMany = async (sql: string, args: unknown[], max: number) => Number((await ctx.db.query<{ n: number }>(sql, args))[0]?.n ?? 0) >= max;

  return async (app: FastifyInstance) => {
    if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 8192 }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))));

    // ── What any OpenID Connect library reads first ──────────────────────────────────────────────
    app.get('/.well-known/openid-configuration', async (_req, reply) => {
      const i = issuer();
      return reply.header('cache-control', 'public, max-age=3600').send({
        issuer: i,
        authorization_endpoint: `${i}/v1/continue/authorize`,
        token_endpoint: `${i}/v1/continue/token`,
        userinfo_endpoint: `${i}/v1/continue/userinfo`,
        jwks_uri: `${i}/v1/continue/jwks`,
        revocation_endpoint: `${i}/v1/continue/revoke`,
        device_authorization_endpoint: `${i}/v1/continue/device`,
        scopes_supported: R.scopes.map((s) => s.id),
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token', 'urn:ietf:params:oauth:grant-type:device_code'],
        subject_types_supported: ['pairwise'],
        id_token_signing_alg_values_supported: ['ES256'],
        token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
        code_challenge_methods_supported: ['S256'],
        claims_supported: ['sub', 'name', 'preferred_username', 'picture', 'email', 'email_verified', 'email_relay', 'adult', 'nonce', 'auth_time'],
        backchannel_logout_supported: true,
        backchannel_logout_session_supported: false,
        service_documentation: `${ctx.siteOrigin}${R.addresses.guides}`,
      });
    });
    app.get('/v1/continue/jwks', async (_req, reply) => reply.header('cache-control', 'public, max-age=600').send({ keys: await publishedKeys(ctx) }));

    // ── The browser comes here from the company, then goes to the "Continue with YuhShi" screen ───
    app.get<{ Querystring: Record<string, string | undefined> }>('/v1/continue/authorize', async (req, reply) => {
      const q = req.query;
      const c = await clientOf(ctx, q.client_id);
      const page = (words: string) => reply.status(400).header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-store').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Continue with YuhShi</title><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:1rem;text-align:center"><p style="max-width:28em">${words}</p></body>`);
      // A wrong app or return address is never sent to: the page says so here instead.
      if (!c || c.state === 'off') return page('This app can’t use Continue with YuhShi. Nothing was shared.');
      if (typeof q.redirect_uri !== 'string' || !c.returns.includes(q.redirect_uri)) return page('This app sent an address YuhShi doesn’t know. Nothing was shared.');
      const to = q.redirect_uri;
      const err = (e: string, d: string) => reply.redirect(back(to, { error: e, error_description: d, ...(q.state ? { state: q.state } : {}), iss: issuer() }), 302);
      if (q.response_type !== 'code') return err('unsupported_response_type', 'Only the code flow is supported.');
      const scopes = readScopes(q.scope ?? '');
      if (!scopes) return err('invalid_scope', 'Ask for openid and only profile, email or adult.');
      if (scopes.some((s) => !c.scopes.includes(s))) return err('invalid_scope', 'This app asked for something it isn’t set up to ask for.');
      if (q.code_challenge_method !== 'S256' || typeof q.code_challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)) return err('invalid_request', 'PKCE with S256 is required.');
      if ((q.state && q.state.length > 500) || (q.nonce && q.nonce.length > 500)) return err('invalid_request', 'The state or nonce is too long.');
      if (q.prompt === 'none') return err('interaction_required', 'The person must choose on YuhShi.');
      if (await tooMany('SELECT count(*)::int AS n FROM continue_asks WHERE client_id = $1 AND created_at > $2', [c.id, new Date(ctx.now().getTime() - MIN).toISOString()], L.signInsPerAppPerMinute)) return err('temporarily_unavailable', 'Too many at once. Try again in a minute.');
      const id = randomId('cva', 18);
      await ctx.db.query('INSERT INTO continue_asks (id, client_id, return_to, scopes, state, nonce, challenge, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, c.id, to, scopes, q.state ?? null, q.nonce ?? null, q.code_challenge, ctx.now().toISOString()]);
      return reply.header('cache-control', 'no-store').redirect(`${issuer()}/continue?ask=${encodeURIComponent(id)}`, 302);
    });

    // ── TVs and other devices without a browser (RFC 8628) ───────────────────────────────────
    app.post<{ Body: Record<string, unknown> }>('/v1/continue/device', async (req, reply) => {
      const c = await clientFrom(req, req.body ?? {});
      if (!c) return refuse(reply, 401, 'invalid_client');
      const scopes = readScopes(req.body?.scope ?? 'openid');
      if (!scopes || scopes.some((s) => !c.scopes.includes(s))) return refuse(reply, 400, 'invalid_scope');
      const device = randomBytes(32).toString('base64url');
      const abc = 'BCDFGHJKLMNPQRSTVWXZ';
      const code = Array.from({ length: 8 }, () => abc[randomInt(abc.length)]).join('');
      await ctx.db.query('INSERT INTO continue_asks (id, client_id, return_to, scopes, device_hash, user_code, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [randomId('cva', 18), c.id, 'device', scopes, hashOf(device), code, ctx.now().toISOString()]);
      return reply.header('cache-control', 'no-store').send({ device_code: device, user_code: `${code.slice(0, 4)}-${code.slice(4)}`, verification_uri: `${issuer()}/continue/device`, verification_uri_complete: `${issuer()}/continue/device?code=${code}`, expires_in: L.askMinutes * 60, interval: 5 });
    });

    // ── The person's side: what the screen shows, and their answer ──────────────────────────────
    async function askFor(req: FastifyRequest, reply: FastifyReply, id: unknown, code?: unknown) {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      const cut = new Date(ctx.now().getTime() - L.askMinutes * MIN).toISOString();
      const a =
        typeof code === 'string' && code.trim()
          ? (await ctx.db.query<Ask>("SELECT * FROM continue_asks WHERE user_code = $1 AND created_at > $2 AND answer IS NULL", [code.replace(/[^A-Za-z]/g, '').toUpperCase(), cut]))[0]
          : typeof id === 'string'
            ? (await ctx.db.query<Ask>('SELECT * FROM continue_asks WHERE id = $1 AND created_at > $2 AND answer IS NULL', [id, cut]))[0]
            : undefined;
      if (!a) return fail(reply, 'notFound', 'This sign-in has ended. Go back to the app and start again.'), null;
      const c = await clientOf(ctx, a.client_id);
      if (!c || !(await mayContinue(ctx, c, s.userId))) return fail(reply, 'forbidden', c?.state === 'off' ? 'This app was switched off by YuhShi. Nothing was shared.' : 'This app is still being made, so only its test accounts can continue with it.'), null;
      if ((await blockedWith(ctx.db, s.userId)).has(c.owner_id)) return fail(reply, 'notFound', 'This sign-in has ended. Go back to the app and start again.'), null;
      return { s, a, c };
    }
    app.get<{ Params: { id: string }; Querystring: { code?: string } }>('/v1/continue/asks/:id', async (req, reply) => {
      const x = await askFor(req, reply, req.params.id, req.params.id === 'device' ? req.query.code : undefined);
      if (!x) return reply;
      const g = await grantOf(x.s.userId, x.c.id);
      const u = (await ctx.db.query<{ email: string | null; confirmed: boolean; adult: boolean }>('SELECT email, email_confirmed_at IS NOT NULL AS confirmed, age_checked_at IS NOT NULL AS adult FROM users WHERE id = $1', [x.s.userId]))[0]!;
      const reports = await tooMany('SELECT count(*)::int AS n FROM continue_reports WHERE client_id = $1', [x.c.id], 1);
      return reply.header('cache-control', 'no-store').send({
        ok: true,
        ask: x.a.id,
        app: clientView(x.c),
        testing: x.c.state !== 'live',
        wants: x.a.scopes,
        had: g ? { scopes: g.scopes, email: g.email_way } : null,
        realEmail: u.confirmed && u.email ? u.email : null,
        adult: u.adult,
        device: x.a.return_to === 'device',
        reported: reports,
      });
    });
    app.post<{ Params: { id: string }; Body: { allow?: unknown; email?: unknown; code?: unknown } }>('/v1/continue/asks/:id', async (req, reply) => {
      const x = await askFor(req, reply, req.params.id, req.params.id === 'device' ? req.body?.code : undefined);
      if (!x) return reply;
      if (await tooMany('SELECT count(*)::int AS n FROM continue_keys WHERE user_id = $1 AND kind = $2 AND created_at > $3', [x.s.userId, 'code', new Date(ctx.now().getTime() - 60 * MIN).toISOString()], L.asksPerPersonPerHour)) return fail(reply, 'rateLimited', 'That’s a lot of sign-ins in an hour. Try again later.');
      const asked = Array.isArray(req.body?.allow) ? req.body.allow : null;
      if (!asked || asked.some((s) => typeof s !== 'string' || !x.a.scopes.includes(s))) return fail(reply, 'invalid', 'Choose from what the app asks for.', { field: 'allow' });
      const allow = ['openid', ...x.a.scopes.filter((s) => s !== 'openid' && asked.includes(s))] as Scope[];
      const emailWay = req.body?.email === 'real' ? 'real' : 'relay';
      if (emailWay === 'real' && allow.includes('email')) {
        const ok = (await ctx.db.query('SELECT 1 FROM users WHERE id = $1 AND email IS NOT NULL AND email_confirmed_at IS NOT NULL', [x.s.userId])).length > 0;
        if (!ok) return fail(reply, 'invalid', 'Confirm your email in Settings first, or use a forwarding address.', { field: 'email' });
      }
      const now = ctx.now().toISOString();
      const sub = subFor(x.c.sector_key, x.s.userId);
      const g = await grantOf(x.s.userId, x.c.id);
      // What this ask didn't name stays as the person left it; what it named is exactly what they chose now.
      const kept = g ? g.scopes.filter((s) => !x.a.scopes.includes(s)) : [];
      const scopes = [...new Set([...allow, ...kept])];
      await ctx.db.query(
        `INSERT INTO continue_grants (user_id, client_id, sub, scopes, email_way, created_at, used_at) VALUES ($1, $2, $3, $4, $5, $6, $6)
         ON CONFLICT (user_id, client_id) DO UPDATE SET scopes = $4, email_way = $5, used_at = $6`,
        [x.s.userId, x.c.id, sub, scopes, emailWay, now],
      );
      if (allow.includes('email') && emailWay === 'relay') await relayFor(ctx, x.s.userId, x.c.id);
      if (x.a.return_to === 'device') {
        await ctx.db.query("UPDATE continue_asks SET user_id = $2, answer = 'yes', scopes = $3 WHERE id = $1", [x.a.id, x.s.userId, allow]);
        return reply.send({ ok: true, to: null, device: true });
      }
      await ctx.db.query("UPDATE continue_asks SET answer = 'yes' WHERE id = $1", [x.a.id]);
      const code = await make('code', x.c, x.s.userId, { scopes: allow, minutes: L.codeSeconds / 60, challenge: x.a.challenge, returnTo: x.a.return_to, nonce: x.a.nonce });
      return reply.send({ ok: true, to: back(x.a.return_to, { code, ...(x.a.state ? { state: x.a.state } : {}), iss: issuer() }) });
    });
    app.post<{ Params: { id: string }; Body: { code?: unknown } }>('/v1/continue/asks/:id/cancel', async (req, reply) => {
      const x = await askFor(req, reply, req.params.id, req.params.id === 'device' ? req.body?.code : undefined);
      if (!x) return reply;
      await ctx.db.query("UPDATE continue_asks SET answer = 'no' WHERE id = $1", [x.a.id]);
      if (x.a.return_to === 'device') return reply.send({ ok: true, to: null });
      return reply.send({ ok: true, to: back(x.a.return_to, { error: 'access_denied', error_description: 'The person chose not to continue.', ...(x.a.state ? { state: x.a.state } : {}), iss: issuer() }) });
    });

    // ── The company's server trades codes for tokens ─────────────────────────────────────────────
    app.post<{ Body: Record<string, unknown> }>('/v1/continue/token', async (req, reply) => {
      const b = req.body ?? {};
      const c = await clientFrom(req, b);
      if (!c) return refuse(reply, 401, 'invalid_client');
      const now = ctx.now().toISOString();
      if (b.grant_type === 'authorization_code') {
        // Used once, whoever is first; a second use means it was copied, and every key from it ends.
        const k = (await ctx.db.query<Key>("UPDATE continue_keys SET used_at = $3 WHERE hash = $1 AND kind = 'code' AND client_id = $2 AND used_at IS NULL AND ends_at > $3 RETURNING *", [hashOf(String(b.code ?? '')), c.id, now]))[0];
        if (!k) {
          const again = (await ctx.db.query<Key>("SELECT * FROM continue_keys WHERE hash = $1 AND client_id = $2 AND kind = 'code'", [hashOf(String(b.code ?? '')), c.id]))[0];
          if (again?.used_at) await ctx.db.query("DELETE FROM continue_keys WHERE client_id = $1 AND user_id = $2 AND kind <> 'code'", [c.id, again.user_id]);
          return refuse(reply, 400, 'invalid_grant');
        }
        if (k.return_to !== b.redirect_uri || createHash('sha256').update(String(b.code_verifier ?? '')).digest('base64url') !== k.challenge) return refuse(reply, 400, 'invalid_grant');
        return tokensFor(c, { user_id: k.user_id, scopes: k.scopes, nonce: k.nonce }, reply);
      }
      if (b.grant_type === 'refresh_token') {
        const k = (await ctx.db.query<Key>("UPDATE continue_keys SET used_at = $3 WHERE hash = $1 AND kind = 'refresh' AND client_id = $2 AND used_at IS NULL RETURNING *", [hashOf(String(b.refresh_token ?? '')), c.id, now]))[0];
        if (!k) {
          // A renewal used twice was copied: the whole family of keys ends.
          const again = (await ctx.db.query<Key>("SELECT * FROM continue_keys WHERE hash = $1 AND client_id = $2 AND kind = 'refresh'", [hashOf(String(b.refresh_token ?? '')), c.id]))[0];
          if (again) await ctx.db.query('DELETE FROM continue_keys WHERE family = $1', [again.family]);
          return refuse(reply, 400, 'invalid_grant');
        }
        return tokensFor(c, { user_id: k.user_id, scopes: k.scopes, nonce: null, family: k.family }, reply);
      }
      if (b.grant_type === 'urn:ietf:params:oauth:grant-type:device_code') {
        const a = (await ctx.db.query<Ask>('SELECT * FROM continue_asks WHERE device_hash = $1 AND client_id = $2', [hashOf(String(b.device_code ?? '')), c.id]))[0];
        if (!a || new Date(a.created_at).getTime() < ctx.now().getTime() - L.askMinutes * MIN) return refuse(reply, 400, 'expired_token');
        if (a.answer === 'no') return ctx.db.query('DELETE FROM continue_asks WHERE id = $1', [a.id]).then(() => refuse(reply, 400, 'access_denied'));
        if (a.answer !== 'yes' || !a.user_id) return refuse(reply, 400, 'authorization_pending');
        await ctx.db.query('DELETE FROM continue_asks WHERE id = $1', [a.id]);
        return tokensFor(c, { user_id: a.user_id, scopes: a.scopes, nonce: null }, reply);
      }
      return refuse(reply, 400, 'unsupported_grant_type');
    });
    async function bearer(req: FastifyRequest, reply: FastifyReply): Promise<Key | null> {
      const given = /^Bearer (yca_[A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? '')?.[1];
      const k = given && (await ctx.db.query<Key>("SELECT * FROM continue_keys WHERE hash = $1 AND kind = 'access' AND ends_at > $2", [hashOf(given), ctx.now().toISOString()]))[0];
      if (!k) return reply.status(401).header('www-authenticate', 'Bearer error="invalid_token"').send({ error: 'invalid_token' }), null;
      return k;
    }
    const userinfo = async (req: FastifyRequest, reply: FastifyReply) => {
      const k = await bearer(req, reply);
      if (!k) return reply;
      const c = await clientOf(ctx, k.client_id);
      const g = c && (await grantOf(k.user_id, c.id));
      if (!c || !g || !(await mayContinue(ctx, c, k.user_id))) return reply.status(401).send({ error: 'invalid_token' });
      return reply.header('cache-control', 'no-store').send(await claimsFor(ctx, c, g, k.scopes.filter((s) => g.scopes.includes(s))));
    };
    app.get('/v1/continue/userinfo', userinfo);
    app.post('/v1/continue/userinfo', userinfo);
    app.post<{ Body: Record<string, unknown> }>('/v1/continue/revoke', async (req, reply) => {
      const c = await clientFrom(req, req.body ?? {});
      if (!c) return refuse(reply, 401, 'invalid_client');
      const k = (await ctx.db.query<Key>('SELECT * FROM continue_keys WHERE hash = $1 AND client_id = $2', [hashOf(String(req.body?.token ?? '')), c.id]))[0];
      if (k) await ctx.db.query('DELETE FROM continue_keys WHERE family = $1', [k.family]);
      return reply.header('cache-control', 'no-store').send({});
    });
    // The picture claim: the person's shown profile photo, only to the company that was allowed it.
    app.get<{ Params: { client: string; sub: string; mark: string } }>('/v1/continue/picture/:client/:sub/:mark', async (req, reply) => {
      const c = await clientOf(ctx, req.params.client);
      const g = c && (await ctx.db.query<Grant>('SELECT * FROM continue_grants WHERE client_id = $1 AND sub = $2', [c.id, req.params.sub]))[0];
      if (!c || !g || !g.scopes.includes('profile') || !sameHash(req.params.mark, signed(c.sector_key, `picture:${g.sub}`))) return reply.status(404).send({ error: 'not_found' });
      const p = (await ctx.db.query<{ storage_key: string; sizes: string }>("SELECT storage_key, sizes FROM profile_photos WHERE user_id = $1 AND kind = 'profile' AND status = 'shown'", [g.user_id]))[0];
      const size = p?.sizes.split(',').map(Number).filter((n) => n <= 512).pop();
      const f = p && size ? await ctx.files.get(`${p.storage_key}${size}.webp`) : null;
      return f ? reply.header('content-type', 'image/webp').header('cache-control', 'private, max-age=3600').send(Buffer.from(f.bytes)) : reply.status(404).send({ error: 'not_found' });
    });

    // ── Connected apps: what each company sees, Change and Disconnect ───────────────────────────
    app.get('/v1/continue/connected', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const rows = await ctx.db.query<Grant & { name: string; site: string; state: ClientState; relay: string | null; relay_on: string | Date | null }>(
        'SELECT g.*, c.name, c.site, c.state, r.address AS relay, r.on_at AS relay_on FROM continue_grants g JOIN continue_clients c ON c.id = g.client_id LEFT JOIN continue_relay r ON r.user_id = g.user_id AND r.client_id = g.client_id WHERE g.user_id = $1 ORDER BY lower(c.name)',
        [s.userId],
      );
      return reply.send({
        ok: true,
        companies: rows.map((r) => ({ id: r.client_id, name: r.name, siteHost: hostOf(r.site), sees: r.scopes.filter((x) => optional(x as Scope)), email: r.scopes.includes('email') ? r.email_way : null, relay: r.relay ? `${r.relay}@${relayHost(ctx)}` : null, relayOn: Boolean(r.relay_on), since: iso(r.created_at), lastUsed: iso(r.used_at), off: r.state === 'off' })),
      });
    });
    app.put<{ Params: { id: string }; Body: { sees?: unknown; email?: unknown; relayOn?: unknown } }>('/v1/continue/connected/:id', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const g = await grantOf(s.userId, req.params.id);
      if (!g) return fail(reply, 'notFound', 'You don’t continue with this app.');
      if (Array.isArray(req.body?.sees)) {
        // Only less, never more: something new is asked for by the app, on the Continue screen.
        const keep = g.scopes.filter((x) => x === 'openid' || (req.body!.sees as unknown[]).includes(x));
        await ctx.db.query('UPDATE continue_grants SET scopes = $3 WHERE user_id = $1 AND client_id = $2', [s.userId, g.client_id, keep]);
        await ctx.db.query("UPDATE continue_keys SET scopes = ARRAY(SELECT unnest(scopes) INTERSECT SELECT unnest($3::text[])) WHERE user_id = $1 AND client_id = $2 AND kind <> 'code'", [s.userId, g.client_id, keep]);
      }
      if (req.body?.email === 'relay' && g.email_way !== 'relay') {
        await ctx.db.query("UPDATE continue_grants SET email_way = 'relay' WHERE user_id = $1 AND client_id = $2", [s.userId, g.client_id]);
        await relayFor(ctx, s.userId, g.client_id);
      }
      if (typeof req.body?.relayOn === 'boolean') await ctx.db.query('UPDATE continue_relay SET on_at = $3 WHERE user_id = $1 AND client_id = $2', [s.userId, g.client_id, req.body.relayOn ? ctx.now().toISOString() : null]);
      return reply.send({ ok: true });
    });
    app.delete<{ Params: { id: string } }>('/v1/continue/connected/:id', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      return (await disconnect(ctx, s.userId, req.params.id)) ? reply.send({ ok: true }) : fail(reply, 'notFound', 'You don’t continue with this app.');
    });
    app.post<{ Params: { id: string }; Body: { why?: unknown } }>('/v1/continue/apps/:id/report', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const c = await clientOf(ctx, req.params.id);
      if (!c) return fail(reply, 'notFound', 'There is nothing here.');
      const why = typeof req.body?.why === 'string' ? req.body.why.trim().slice(0, 1000) : '';
      if (!why) return fail(reply, 'invalid', 'Say what happened.', { field: 'why' });
      await ctx.db.query('INSERT INTO continue_reports (id, client_id, user_id, why, created_at) VALUES ($1, $2, $3, $4, $5)', [randomId('cvr', 12), c.id, s.userId, why, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // ── Companies: app.yuhshi.com/developers/continue ─────────────────────────────────────────────────────
    const mine = async (req: FastifyRequest, reply: FastifyReply, id: string) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      const c = await clientOf(ctx, id);
      if (!c || c.owner_id !== s.userId) return fail(reply, 'notFound', 'There is nothing here.'), null;
      return { s, c };
    };
    const devView = (c: Client) => ({
      id: c.id, name: c.name, site: c.site, privacy: c.privacy_url, returns: c.returns, domains: c.domains, logoutUrl: c.logout_url, public: c.public, hasSecret: Boolean(c.secret_hash), scopes: c.scopes,
      testers: c.testers, state: c.state, declineReason: c.decline_reason, offReason: c.off_reason, pending: c.pending, domainTokens: Object.fromEntries(c.domains.map((d) => [d, domainToken(c, d)])),
      issuer: issuer(), discovery: `${issuer()}/.well-known/openid-configuration`,
    });
    /** Every change a company can make, checked whole. */
    async function readChanges(b: Record<string, unknown>): Promise<Partial<Changes> | string> {
      const out: Partial<Changes> = {};
      if (b.name !== undefined) {
        const n = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
        if (n.length < 2 || n.length > 60) return 'Give the app a name of 2 to 60 letters.';
        if (/yuh\s*shi/i.test(n)) return 'An app’s name can’t look like YuhShi.';
        out.name = n;
      }
      for (const k of ['site', 'privacy', 'logoutUrl'] as const) {
        if (b[k] === undefined) continue;
        const v = b[k];
        if (k !== 'site' && (v === null || v === '')) {
          if (k === 'privacy') out.privacy_url = null;
          else out.logout_url = null;
          continue;
        }
        if (typeof v !== 'string' || !/^https:\/\//.test(v) || !hostOf(v)) return 'Use a whole https address.';
        if (k === 'site') out.site = v;
        else if (k === 'privacy') out.privacy_url = v;
        else out.logout_url = v;
      }
      if (b.returns !== undefined) {
        const list = Array.isArray(b.returns) ? b.returns.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean) : null;
        if (!list || !list.length || list.length > L.maxReturnAddresses) return `Use 1 to ${L.maxReturnAddresses} return addresses.`;
        for (const r of list) {
          const p = returnProblem(r);
          if (p) return p;
        }
        out.returns = [...new Set(list)];
      }
      if (b.scopes !== undefined) {
        const s = readScopes(Array.isArray(b.scopes) ? ['openid', ...b.scopes] : null);
        if (!s) return 'Ask only for profile, email or adult.';
        out.scopes = s;
      }
      return out;
    }
    app.get('/v1/continue/apps', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      const rows = await ctx.db.query<Client>('SELECT * FROM continue_clients WHERE owner_id = $1 ORDER BY created_at', [s.userId]);
      return reply.send({ ok: true, apps: rows.map((c) => devView({ ...c, pending: typeof c.pending === 'string' ? JSON.parse(c.pending) : c.pending })), limit: L.appsPerDeveloper });
    });
    app.post<{ Body: Record<string, unknown> }>('/v1/continue/apps', async (req, reply) => {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return reply;
      if ((await ctx.db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [s.userId])).length === 0) return fail(reply, 'ageCheckNeeded', 'Check your age first. Making apps is for adults.');
      if (await tooMany('SELECT count(*)::int AS n FROM continue_clients WHERE owner_id = $1', [s.userId], L.appsPerDeveloper)) return fail(reply, 'conflict', `You can have up to ${L.appsPerDeveloper} apps.`);
      const b = req.body ?? {};
      const ch = await readChanges({ name: b.name, site: b.site, privacy: b.privacy, returns: b.returns, scopes: b.scopes ?? [], logoutUrl: b.logoutUrl });
      if (typeof ch === 'string') return fail(reply, 'invalid', ch);
      if (!ch.name || !ch.site || !ch.returns) return fail(reply, 'invalid', 'Give the app a name, its site and at least one return address.');
      const id = randomId('cvc', 12);
      const now = ctx.now().toISOString();
      const isPublic = b.public === true;
      const secret = isPublic ? null : `ycs_${randomBytes(32).toString('base64url')}`;
      await ctx.db.query(
        'INSERT INTO continue_clients (id, owner_id, name, site, privacy_url, returns, logout_url, public, secret_hash, scopes, sector_key, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)',
        [id, s.userId, ch.name, ch.site, ch.privacy_url ?? null, ch.returns, ch.logout_url ?? null, isPublic, secret ? hashOf(secret) : null, ch.scopes ?? ['openid'], randomBytes(32).toString('base64url'), now],
      );
      return reply.send({ ok: true, app: devView((await clientOf(ctx, id))!), secret });
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/continue/apps/:id', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      if (x.c.state === 'off') return fail(reply, 'forbidden', 'YuhShi switched this app off. Write to YuhSupport.');
      const ch = await readChanges(req.body ?? {});
      if (typeof ch === 'string') return fail(reply, 'invalid', ch);
      const now = ctx.now().toISOString();
      // The logout address and the test accounts change at once; what people see waits for a new check once live.
      const quiet: Partial<Changes> = {};
      if ('logout_url' in ch) quiet.logout_url = ch.logout_url ?? null;
      delete ch.logout_url;
      if (quiet.logout_url !== undefined) await ctx.db.query('UPDATE continue_clients SET logout_url = $2, updated_at = $3 WHERE id = $1', [x.c.id, quiet.logout_url, now]);
      if (Object.keys(ch).length) {
        if (x.c.state === 'live' || x.c.state === 'waiting' || x.c.state === 'checked') {
          const pending = { ...(x.c.pending ?? {}), ...ch };
          await ctx.db.query('UPDATE continue_clients SET pending = $2, updated_at = $3 WHERE id = $1', [x.c.id, JSON.stringify(pending), now]);
        } else {
          const merged = { ...x.c, ...ch };
          await ctx.db.query("UPDATE continue_clients SET name = $2, site = $3, privacy_url = $4, returns = $5, scopes = $6, state = 'testing', decline_reason = NULL, updated_at = $7 WHERE id = $1", [x.c.id, merged.name, merged.site, merged.privacy_url, merged.returns, merged.scopes, now]);
        }
      }
      return reply.send({ ok: true, app: devView((await clientOf(ctx, x.c.id))!) });
    });
    app.post<{ Params: { id: string } }>('/v1/continue/apps/:id/secret', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      if (x.c.public) return fail(reply, 'invalid', 'This app has no secret: it uses PKCE alone.');
      const secret = `ycs_${randomBytes(32).toString('base64url')}`;
      await ctx.db.query('UPDATE continue_clients SET secret_hash = $2, updated_at = $3 WHERE id = $1', [x.c.id, hashOf(secret), ctx.now().toISOString()]);
      return reply.send({ ok: true, secret });
    });
    app.post<{ Params: { id: string }; Body: { domain?: unknown } }>('/v1/continue/apps/:id/domains', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      const d = typeof req.body?.domain === 'string' ? req.body.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') : '';
      if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d)) return fail(reply, 'invalid', 'Type a domain, like example.com.', { field: 'domain' });
      if (under(d, new URL(ctx.siteOrigin).hostname)) return fail(reply, 'invalid', 'That is YuhShi’s own domain.', { field: 'domain' });
      if (x.c.domains.includes(d)) return reply.send({ ok: true, app: devView(x.c) });
      if (x.c.domains.length >= L.maxDomains) return fail(reply, 'conflict', `Up to ${L.maxDomains} domains.`);
      let found: string[][] = [];
      try {
        found = await txt(`_yuhshi.${d}`);
      } catch {
        found = [];
      }
      if (!found.some((r) => r.join('') === domainToken(x.c, d))) return fail(reply, 'conflict', `Add a TXT record named _yuhshi.${d} with ${domainToken(x.c, d)}, then check again. It can take a few minutes to show.`, { field: 'domain' });
      await ctx.db.query('UPDATE continue_clients SET domains = array_append(domains, $2), updated_at = $3 WHERE id = $1', [x.c.id, d, ctx.now().toISOString()]);
      return reply.send({ ok: true, app: devView((await clientOf(ctx, x.c.id))!) });
    });
    app.get<{ Params: { id: string }; Querystring: { domain?: string } }>('/v1/continue/apps/:id/domain-record', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      const d = (req.query.domain ?? '').trim().toLowerCase();
      if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d)) return fail(reply, 'invalid', 'Type a domain, like example.com.', { field: 'domain' });
      return reply.send({ ok: true, name: `_yuhshi.${d}`, value: domainToken(x.c, d) });
    });
    app.put<{ Params: { id: string }; Body: { testers?: unknown } }>('/v1/continue/apps/:id/testers', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      const list = Array.isArray(req.body?.testers) ? [...new Set(req.body.testers.map((t) => (typeof t === 'string' ? t.trim().replace(/^@/, '').toLowerCase() : '')).filter(Boolean))] : null;
      if (!list || list.length > L.maxTestAccounts) return fail(reply, 'invalid', `Up to ${L.maxTestAccounts} test accounts, by @username.`);
      const known = (await ctx.db.query<{ name: string }>("SELECT name FROM usernames WHERE status = 'current' AND name = ANY($1)", [list])).map((r) => r.name);
      const missing = list.filter((t) => !known.includes(t));
      if (missing.length) return fail(reply, 'invalid', `No account is called @${missing[0]}.`, { field: 'testers' });
      await ctx.db.query('UPDATE continue_clients SET testers = $2, updated_at = $3 WHERE id = $1', [x.c.id, list, ctx.now().toISOString()]);
      return reply.send({ ok: true, app: devView((await clientOf(ctx, x.c.id))!) });
    });
    app.post<{ Params: { id: string } }>('/v1/continue/apps/:id/send', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      const c = { ...x.c, ...(x.c.pending ?? {}) };
      if (x.c.state === 'off') return fail(reply, 'forbidden', 'YuhShi switched this app off. Write to YuhSupport.');
      if (x.c.state === 'waiting' || x.c.state === 'checked') return fail(reply, 'conflict', 'It is already with YuhShi.');
      if (x.c.state === 'live' && !x.c.pending) return fail(reply, 'conflict', 'It is live, with nothing new to check.');
      if (!c.privacy_url) return fail(reply, 'invalid', 'Add your privacy page first.', { field: 'privacy' });
      if (!x.c.domains.length) return fail(reply, 'invalid', 'Check at least one domain first.', { field: 'domain' });
      if (!x.c.domains.some((d) => under(hostOf(c.site), d))) return fail(reply, 'invalid', 'Your site must be on a domain you checked.', { field: 'site' });
      const off = c.returns.find((r) => !returnOnDomains(r, x.c.domains));
      if (off) return fail(reply, 'invalid', `${off} isn’t on a domain you checked. Loopback addresses are for testing only.`, { field: 'returns' });
      await ctx.db.query("UPDATE continue_clients SET state = $2, sent_at = $3, checked_by = NULL, approved_by = NULL, decline_reason = NULL, updated_at = $3 WHERE id = $1", [x.c.id, x.c.state === 'live' ? 'live' : 'waiting', ctx.now().toISOString()]);
      if (x.c.state === 'live') await ctx.db.query('UPDATE continue_clients SET sent_at = $2 WHERE id = $1', [x.c.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, app: devView((await clientOf(ctx, x.c.id))!) });
    });
    app.delete<{ Params: { id: string } }>('/v1/continue/apps/:id', async (req, reply) => {
      const x = await mine(req, reply, req.params.id);
      if (!x) return reply;
      // Everyone connected is disconnected first, so the app is told for each, then the app goes.
      for (const g of await ctx.db.query<{ user_id: string }>('SELECT user_id FROM continue_grants WHERE client_id = $1', [x.c.id])) await disconnect(ctx, g.user_id, x.c.id);
      await ctx.db.query('DELETE FROM continue_logouts WHERE client_id = $1', [x.c.id]);
      await ctx.db.query('DELETE FROM continue_clients WHERE id = $1', [x.c.id]);
      return reply.send({ ok: true });
    });

    // ── YuhShi staff: check, approve, decline, switch off ──────────────────────────────────────────
    const log = (clientId: string, staffId: string, what: string) => ctx.db.query('INSERT INTO continue_staff_log (id, client_id, staff_id, what, at) VALUES ($1, $2, $3, $4, $5)', [randomId('cvs', 12), clientId, staffId, what, ctx.now().toISOString()]);
    app.get('/internal/v1/continue/apps', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Client & { reports: number }>("SELECT c.*, (SELECT count(*)::int FROM continue_reports r WHERE r.client_id = c.id) AS reports FROM continue_clients c WHERE c.state IN ('waiting', 'checked') OR (c.state = 'live' AND c.pending IS NOT NULL AND c.sent_at IS NOT NULL) ORDER BY c.sent_at LIMIT 100");
      return reply.send({ ok: true, checks: R.review.checks, apps: rows.map((c) => ({ ...devView({ ...c, pending: typeof c.pending === 'string' ? JSON.parse(c.pending) : c.pending }), reports: c.reports, own: c.owner_id === staffId, checkedByYou: c.checked_by === staffId })) });
    });
    app.post<{ Params: { id: string }; Body: { step?: unknown; checks?: unknown; reason?: unknown } }>('/internal/v1/continue/apps/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const c = await clientOf(ctx, req.params.id);
      if (!c) return fail(reply, 'notFound', 'There is nothing here.');
      if (c.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must check your own app.');
      const now = ctx.now().toISOString();
      const step = req.body?.step;
      if (step === 'decline') {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
        if (!reason) return fail(reply, 'invalid', 'Say why, so the company can put it right.', { field: 'reason' });
        if (c.state === 'live') await ctx.db.query('UPDATE continue_clients SET pending = NULL, sent_at = NULL, decline_reason = $2, updated_at = $3 WHERE id = $1', [c.id, reason, now]);
        else await ctx.db.query("UPDATE continue_clients SET state = 'declined', decline_reason = $2, checked_by = NULL, updated_at = $3 WHERE id = $1", [c.id, reason, now]);
        await log(c.id, staffId, 'declined');
        return reply.send({ ok: true });
      }
      const done = Array.isArray(req.body?.checks) ? req.body.checks : [];
      if (!R.review.checks.every((k) => done.includes(k))) return fail(reply, 'invalid', 'Go through every check first.', { field: 'checks' });
      if (step === 'check') {
        if (c.state !== 'waiting' && !(c.state === 'live' && c.sent_at && !c.checked_by)) return fail(reply, 'conflict', 'This app isn’t waiting for a check.');
        await ctx.db.query(`UPDATE continue_clients SET ${c.state === 'live' ? '' : "state = 'checked', "}checked_by = $2, checked_at = $3, updated_at = $3 WHERE id = $1`, [c.id, staffId, now]);
        await log(c.id, staffId, 'checked');
        return reply.send({ ok: true });
      }
      if (step === 'approve') {
        if (!c.checked_by) return fail(reply, 'conflict', 'Someone must check it first.');
        if (c.checked_by === staffId) return fail(reply, 'forbidden', 'A second person approves it: someone else must.');
        const p = c.pending ?? {};
        await ctx.db.query(
          "UPDATE continue_clients SET state = 'live', name = $2, site = $3, privacy_url = $4, returns = $5, scopes = $6, pending = NULL, sent_at = NULL, approved_by = $7, approved_at = $8, updated_at = $8 WHERE id = $1",
          [c.id, p.name ?? c.name, p.site ?? c.site, p.privacy_url ?? c.privacy_url, p.returns ?? c.returns, p.scopes ?? c.scopes, staffId, now],
        );
        // What the app no longer asks for is taken from everyone at once.
        const scopes = p.scopes ?? c.scopes;
        await ctx.db.query('UPDATE continue_grants SET scopes = ARRAY(SELECT unnest(scopes) INTERSECT SELECT unnest($2::text[])) WHERE client_id = $1', [c.id, scopes]);
        await log(c.id, staffId, 'approved');
        return reply.send({ ok: true });
      }
      return fail(reply, 'invalid', 'Choose check, approve or decline.');
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown; reason?: unknown } }>('/internal/v1/continue/apps/:id/switch', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const c = await clientOf(ctx, req.params.id);
      if (!c) return fail(reply, 'notFound', 'There is nothing here.');
      const now = ctx.now().toISOString();
      if (req.body?.on === false) {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
        if (!reason) return fail(reply, 'invalid', 'Say why.', { field: 'reason' });
        await ctx.db.query("UPDATE continue_clients SET state = 'off', off_at = $2, off_reason = $3, updated_at = $2 WHERE id = $1", [c.id, now, reason]);
        // Every key ends at once; people keep their connection listed, marked as switched off, until they remove it.
        await ctx.db.query('DELETE FROM continue_keys WHERE client_id = $1', [c.id]);
        await log(c.id, staffId, 'off');
      } else {
        await ctx.db.query("UPDATE continue_clients SET state = CASE WHEN approved_by IS NULL THEN 'testing' ELSE 'live' END, off_at = NULL, off_reason = NULL, updated_at = $2 WHERE id = $1", [c.id, now]);
        await log(c.id, staffId, 'on');
      }
      return reply.send({ ok: true });
    });
    app.post<{ Body: { to?: unknown; from?: unknown; bytes?: unknown; mark?: unknown } }>('/internal/v1/relay/route', async (req, reply) => {
      // The email partner asks what to do with one email; it signs each ask with the key in the vault.
      const key = await ctx.vault.get('continue/relay-route');
      const b = req.body ?? {};
      const body = `${String(b.to)}|${String(b.from)}|${String(b.bytes)}`;
      if (!key || typeof b.mark !== 'string' || !sameHash(b.mark, signed(key, body))) return reply.status(401).send({ error: 'invalid_mark' });
      const m = { to: String(b.to), from: String(b.from), bytes: Number(b.bytes) || 0 };
      const local = m.to.split('@')[0] ?? '';
      return reply.send(local.toLowerCase().startsWith('r-') ? await relayReply(ctx, m) : await relayDecide(ctx, m));
    });
  };
}
