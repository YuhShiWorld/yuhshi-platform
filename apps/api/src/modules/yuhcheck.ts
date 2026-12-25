/**
 * YuhCheck (registers/yuhcheck.v1.json; owner, 2026-12-24): one door for everything YuhShi checks. For people: what is
 * checked and whether it runs, a link or a file they check themselves, a site they report, and their own things that
 * are waiting or were stopped. For YuhShi's safety team: how each check is doing, and the sites YuhShi blocks or trusts.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { isOurs, siteOf, webAddress, yuhcheck, type CheckId } from '@yuhshi/registers/yuhcheck';
import { requireUser } from '../auth';
import { checkLink, riskKey } from '../check-links';
import { fileScanner } from '../market/file-check';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

const L = yuhcheck.links;
const O = yuhcheck.own;
const HOUR = 3_600_000;
const ROLE = 'safety';
const iso = (v: unknown) => new Date(v as string).toISOString();
type FileState = 'waiting' | 'clean' | 'harmful' | 'unsure';
const NOT_A_LINK = 'Paste a web address, like example.com/page.';

/** Someone's own things a check is still looking at, or stopped. Only they see this. */
async function mineOf(ctx: AppContext, me: string) {
  const file = "coalesce(c.state, 'waiting')";
  const on = !!(await fileScanner(ctx));
  const files = await ctx.db.query<{ kind: string; id: string; name: string; state: string }>(
    `SELECT * FROM (
       SELECT 'market' AS kind, l.id, f.name, ${file} AS state, f.created_at AS at FROM market_files f JOIN market_listings l ON l.id = f.listing_id LEFT JOIN shop_file_checks c ON c.storage_key = f.storage_key WHERE l.owner_id = $1 AND l.state <> 'removed'
       UNION ALL SELECT 'work', f.job_id, f.name, ${file}, f.created_at FROM work_files f LEFT JOIN shop_file_checks c ON c.storage_key = f.storage_key WHERE f.owner_id = $1
       UNION ALL SELECT 'app', a.id, a.name, ${file}, a.updated_at FROM store_apps a LEFT JOIN shop_file_checks c ON c.storage_key = a.code_key WHERE a.owner_id = $1 AND a.code_key IS NOT NULL AND a.state <> 'removed'
       UNION ALL SELECT DISTINCT 'library', l.id, f.name, c.state, c.checked_at FROM market_owned o JOIN market_listings l ON l.id = o.listing_id JOIN market_files f ON f.listing_id = l.id JOIN shop_file_checks c ON c.storage_key = f.storage_key WHERE o.user_id = $1 AND c.state = 'harmful' AND l.live->'files' ? f.id
     ) x WHERE state = 'harmful' OR state = 'unsure' OR (state = 'waiting' AND $2::boolean) ORDER BY state = 'harmful' DESC, at DESC LIMIT 20`,
    [me, on],
  );
  const videos = await ctx.db.query<{ id: string; name: string | null; status: string }>("SELECT id, title AS name, status FROM video_posts WHERE owner_id = $1 AND status IN ('checking', 'review', 'held', 'removed') ORDER BY status = 'removed' DESC, created_at DESC LIMIT 20", [me]);
  const pictures = await ctx.db.query<{ id: string; status: string }>("SELECT id, status FROM profile_photos WHERE user_id = $1 AND kind IN ('profile', 'cover') AND status IN ('checking', 'held') ORDER BY created_at DESC LIMIT 5", [me]);
  return [
    ...files.map((f) => ({ kind: f.kind, id: f.id, name: f.name, state: f.state === 'harmful' ? 'stopped' : f.state === 'unsure' ? 'unsure' : 'waiting' })),
    ...videos.map((v) => ({ kind: 'video', id: v.id, name: v.name, state: v.status === 'removed' ? 'stopped' : 'waiting' })),
    ...pictures.map((p) => ({ kind: 'picture', id: p.id, name: null, state: 'waiting' })),
  ];
}

/** Which checks run now; the others say what they wait for. */
async function running(ctx: AppContext): Promise<Record<CheckId, boolean>> {
  const who = ctx.providers.identityCheck;
  const on = { scanner: !!(await fileScanner(ctx)), sites: !!(await riskKey(ctx)), age: ctx.providers.ageCheck.name !== 'test', sellers: !!who && who.name !== 'test' && (await who.available?.(null).catch(() => false)) !== false };
  return Object.fromEntries(yuhcheck.checks.map((c) => [c.id, c.needs ? on[c.needs] : true])) as Record<CheckId, boolean>;
}

export function yuhcheckModule(ctx: AppContext) {
  const { db } = ctx;
  // How often one person asks, in this copy's memory only: nothing about who checked what is written down.
  const asks = new Map<string, number[]>();
  const tooMany = (me: string): boolean => {
    const since = ctx.now().getTime() - 60_000;
    const mine = (asks.get(me) ?? []).filter((t) => t > since);
    if (asks.size > 5000) for (const [k, v] of asks) if (!v.some((t) => t > since)) asks.delete(k);
    asks.set(me, [...mine, ctx.now().getTime()]);
    return mine.length >= L.perMinute;
  };

  return async (app: FastifyInstance) => {
    app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: O.maxBytes + 1024 }, (_req, body, done) => done(null, body));

    app.get('/v1/yuhcheck', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      return reply.send({ ok: true, running: await running(ctx), mine: await mineOf(ctx, me) });
    });

    // Before an address opens, or when someone wants to know. A POST, so no address stands in a server's own records.
    app.post<{ Body: { url?: unknown } }>('/v1/yuhcheck/links', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const url = webAddress(typeof req.body?.url === 'string' ? req.body.url : '');
      if (!url) return fail(reply, 'invalid', NOT_A_LINK, { field: 'url' });
      if (isOurs(url)) return reply.send({ ok: true, url, ours: true, check: null });
      if (tooMany(me)) return fail(reply, 'rateLimited', 'That’s a lot of links at once. Try again in a minute.', { retryAfter: 60 });
      return reply.send({ ok: true, url, ours: false, check: await checkLink(ctx, url) });
    });

    app.post<{ Body: { url?: unknown } }>('/v1/yuhcheck/sites/report', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const url = webAddress(typeof req.body?.url === 'string' ? req.body.url : '');
      if (!url || isOurs(url)) return fail(reply, 'invalid', NOT_A_LINK, { field: 'url' });
      const now = ctx.now();
      const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM check_site_reports WHERE user_id = $1 AND at > $2', [me, new Date(now.getTime() - 24 * HOUR).toISOString()]))[0]!.n;
      if (n >= L.reports.perDay) return fail(reply, 'rateLimited', 'You’ve reported many sites today. Thank you. Try again tomorrow.', { retryAfter: 86_400 });
      await db.query('INSERT INTO check_site_reports (host, user_id, url, at) VALUES ($1, $2, $3, $4) ON CONFLICT (host, user_id) DO UPDATE SET url = $3, at = $4, done_at = NULL', [siteOf(url), me, url.split(/[?#]/)[0]!.slice(0, 500), now.toISOString()]);
      return reply.send({ ok: true });
    });

    // A file someone got anywhere, checked before they open it. It is read, forgotten, and its name never asked.
    app.post<{ Querystring: { ext?: string } }>('/v1/yuhcheck/files', { bodyLimit: O.maxBytes + 1024 }, async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const scanner = await fileScanner(ctx);
      if (!scanner) return fail(reply, 'notOpenYet', 'Checking your own files opens soon.');
      const raw = req.body;
      if (!Buffer.isBuffer(raw) || !raw.length) return fail(reply, 'invalid', 'Choose a file first.');
      if (raw.length > O.maxBytes) return fail(reply, 'invalid', `Choose a file under ${Math.round(O.maxBytes / 1048576)} MB.`);
      const now = ctx.now();
      const n = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM check_files WHERE user_id = $1 AND at > $2', [me, new Date(now.getTime() - 24 * HOUR).toISOString()]))[0]!.n;
      if (n >= O.perDay) return fail(reply, 'rateLimited', `You can check ${O.perDay} files a day. Try again tomorrow.`, { retryAfter: 86_400 });
      const dir = await mkdtemp(join(tmpdir(), 'yuhshi-own-'));
      try {
        const path = join(dir, 'in');
        await writeFile(path, raw);
        const ext = /^[a-z0-9]{1,8}$/i.test(req.query.ext ?? '') ? req.query.ext!.toLowerCase() : 'bin';
        const r = raw.length > (await scanner.maxBytes()) ? { answer: 'unsure' as const } : await scanner.send(path, ext);
        const id = newId('media', now.getTime());
        const state: FileState = 'answer' in r ? r.answer : 'waiting';
        await db.query('INSERT INTO check_files (id, user_id, state, ref, at) VALUES ($1, $2, $3, $4, $5)', [id, me, state, 'ref' in r ? r.ref : null, now.toISOString()]);
        return reply.send({ ok: true, id, state });
      } catch {
        return fail(reply, 'unavailable', 'YuhCheck can’t look at files right now. Try again in a few minutes.');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
    app.get<{ Params: { id: string } }>('/v1/yuhcheck/files/:id', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const f = (await db.query<{ state: FileState; ref: string | null }>('SELECT state, ref FROM check_files WHERE id = $1 AND user_id = $2', [req.params.id, me]))[0];
      if (!f) return fail(reply, 'notFound', 'There is nothing here.');
      if (f.state === 'waiting' && f.ref) {
        const a = await (await fileScanner(ctx))?.answer(f.ref).catch(() => 'waiting' as const);
        if (a && a !== 'waiting') {
          await db.query('UPDATE check_files SET state = $2, ref = NULL WHERE id = $1', [req.params.id, a]);
          return reply.send({ ok: true, id: req.params.id, state: a });
        }
      }
      return reply.send({ ok: true, id: req.params.id, state: f.state });
    });

    // ---------- YuhShi's safety team ----------

    app.get('/internal/v1/yuhcheck', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const one = async <T>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p))[0]!;
      const since = new Date(ctx.now().getTime() - 24 * HOUR).toISOString();
      const scanner = await fileScanner(ctx);
      type Q = { waiting: number; oldest: unknown; stopped: number };
      const queue = (q: Q) => ({ waiting: q.waiting, oldest: q.oldest ? iso(q.oldest) : null, stopped: q.stopped });
      return reply.send({
        ok: true,
        running: await running(ctx),
        files: {
          service: scanner?.id ?? null,
          ...queue(await one<Q>("SELECT count(*) FILTER (WHERE state = 'waiting')::int AS waiting, min(created_at) FILTER (WHERE state = 'waiting') AS oldest, count(*) FILTER (WHERE state = 'harmful')::int AS stopped FROM shop_file_checks")),
          ...(await one<{ unsure: number; day: number }>("SELECT count(*) FILTER (WHERE state = 'unsure')::int AS unsure, count(*) FILTER (WHERE checked_at > $1)::int AS day FROM shop_file_checks", [since])),
        },
        pictures: queue(await one<Q>("SELECT count(*) FILTER (WHERE status = 'checking')::int AS waiting, min(created_at) FILTER (WHERE status = 'checking') AS oldest, count(*) FILTER (WHERE status = 'held')::int AS stopped FROM profile_photos")),
        videos: queue(await one<Q>("SELECT count(*) FILTER (WHERE status = 'checking')::int AS waiting, min(created_at) FILTER (WHERE status = 'checking') AS oldest, count(*) FILTER (WHERE status IN ('review', 'held'))::int AS stopped FROM video_posts")),
        links: { partner: !!(await riskKey(ctx)), ...(await one<{ day: number; blocked: number }>("SELECT count(*)::int AS day, count(*) FILTER (WHERE result = 'blocked')::int AS blocked FROM check_links WHERE at > $1", [since])) },
        reported: (await db.query<{ host: string; urls: string[]; people: number; at: unknown; verdict: string | null }>("SELECT r.host, (array_agg(DISTINCT r.url))[1:5] AS urls, count(*)::int AS people, min(r.at) AS at, max(s.verdict) AS verdict FROM check_site_reports r LEFT JOIN check_sites s ON s.host = r.host WHERE r.done_at IS NULL GROUP BY r.host ORDER BY count(*) DESC, min(r.at) LIMIT 50")).map((r) => ({ ...r, at: iso(r.at) })),
        sites: (await db.query<{ host: string; verdict: string | null; why: string; at: unknown; ask: string | null; ask_why: string | null; ask_by: string | null }>('SELECT host, verdict, why, at, ask, ask_why, ask_by FROM check_sites WHERE verdict IS NOT NULL OR ask IS NOT NULL ORDER BY ask IS NULL, at DESC LIMIT 200')).map((s) => ({ ...s, at: iso(s.at) })),
      });
    });

    app.post<{ Body: { site?: unknown; does?: unknown; why?: unknown } }>('/internal/v1/yuhcheck/sites', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const url = webAddress(typeof req.body?.site === 'string' ? req.body.site : '');
      const host = url ? siteOf(url) : '';
      const why = typeof req.body?.why === 'string' ? req.body.why.trim().slice(0, 300) : '';
      const does = String(req.body?.does ?? '');
      if (!host || !host.includes('.') || isOurs(`https://${host}`)) return fail(reply, 'invalid', 'Write the site, like example.com.', { field: 'site' });
      const at = ctx.now().toISOString();
      const was = (await db.query<{ verdict: string | null; ask: 'trusted' | 'off' | null; ask_by: string | null; ask_why: string | null }>('SELECT verdict, ask, ask_by, ask_why FROM check_sites WHERE host = $1', [host]))[0];
      if (['block', 'ask-trust', 'ask-off'].includes(does) && !why) return fail(reply, 'invalid', 'Say why in a few words.', { field: 'why' });
      const step = (did: string, words: string) => db.query('INSERT INTO check_site_steps (host, did, why, by_id, at) VALUES ($1, $2, $3, $4, $5)', [host, did, words, staff, at]);
      if (does === 'block') {
        // At once, by one person: a harmful site can't wait for a second.
        await db.query("INSERT INTO check_sites (host, verdict, why, by_id, at) VALUES ($1, 'blocked', $2, $3, $4) ON CONFLICT (host) DO UPDATE SET verdict = 'blocked', why = $2, by_id = $3, at = $4, ask = NULL, ask_why = NULL, ask_by = NULL, ask_at = NULL", [host, why, staff, at]);
        await db.query('UPDATE check_site_reports SET done_at = $2 WHERE host = $1 AND done_at IS NULL', [host, at]);
        await step('blocked', why);
      } else if (does === 'ask-trust' || does === 'ask-off') {
        if (does === 'ask-off' && !was?.verdict) return fail(reply, 'conflict', 'This site is not on the list.');
        const ask = does === 'ask-trust' ? 'trusted' : 'off';
        await db.query('INSERT INTO check_sites (host, verdict, why, by_id, at, ask, ask_why, ask_by, ask_at) VALUES ($1, NULL, $2, $3, $4, $5, $2, $3, $4) ON CONFLICT (host) DO UPDATE SET ask = $5, ask_why = $2, ask_by = $3, ask_at = $4', [host, why, staff, at, ask]);
        await step(does, why);
      } else if (does === 'agree') {
        if (!was?.ask) return fail(reply, 'conflict', 'Nobody asked for a change to this site.');
        if (was.ask_by === staff) return fail(reply, 'forbidden', 'A second person has to agree.');
        if (was.ask === 'off') await db.query('DELETE FROM check_sites WHERE host = $1', [host]);
        else await db.query("UPDATE check_sites SET verdict = 'trusted', why = ask_why, by_id = $2, at = $3, ask = NULL, ask_why = NULL, ask_by = NULL, ask_at = NULL WHERE host = $1", [host, staff, at]);
        await db.query('UPDATE check_site_reports SET done_at = $2 WHERE host = $1 AND done_at IS NULL', [host, at]);
        await step(was.ask === 'off' ? 'taken off' : 'trusted', was.ask_why ?? '');
      } else if (does === 'refuse') {
        if (!was?.ask) return fail(reply, 'conflict', 'Nobody asked for a change to this site.');
        if (was.verdict) await db.query('UPDATE check_sites SET ask = NULL, ask_why = NULL, ask_by = NULL, ask_at = NULL WHERE host = $1', [host]);
        else await db.query('DELETE FROM check_sites WHERE host = $1', [host]);
        await step('refused', was.ask_why ?? '');
      } else if (does === 'leave') {
        await db.query('UPDATE check_site_reports SET done_at = $2 WHERE host = $1 AND done_at IS NULL', [host, at]);
        await step('looked, nothing wrong', why);
      } else return fail(reply, 'invalid', 'Choose what to do.');
      return reply.send({ ok: true });
    });

    // Files the check couldn't read, or gave up on, are looked at again now.
    app.post('/internal/v1/yuhcheck/files/again', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, ROLE))) return reply;
      const at = ctx.now().toISOString();
      const rows = await db.query("UPDATE shop_file_checks SET state = 'waiting', ref = NULL, tries = 0, next_at = $1, created_at = $1 WHERE state = 'unsure' RETURNING storage_key", [at]);
      return reply.send({ ok: true, again: rows.length });
    });
  };
}

/** What a check said is kept a day; a site's reports go with their half-year. */
export async function sweepYuhcheck(ctx: AppContext): Promise<void> {
  const before = (hours: number) => [new Date(ctx.now().getTime() - hours * HOUR).toISOString()];
  await ctx.db.query('DELETE FROM check_links WHERE at < $1', before(L.keptHours.checked));
  await ctx.db.query('DELETE FROM check_files WHERE at < $1', before(O.keptHours));
  await ctx.db.query('DELETE FROM check_site_reports WHERE done_at < $1', before(24 * 180));
}
