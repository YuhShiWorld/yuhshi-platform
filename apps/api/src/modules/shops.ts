import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { reportReason, safety } from '@yuhshi/registers';
import { codeLength, isCode, itemPath, newCode, shareLink } from '@yuhshi/registers/links';
import { shops as R, shopWordsProblem, type ShopDraft } from '@yuhshi/registers/shops';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { SHOP_ON_SITE } from '../shops';
import { readLang, sayIn } from '../market/words';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * Shops (registers/shops.v1.json): one page with everything a person offers. What is on it comes from each service's own
 * list, asked for that person (`seller`, `by`, `host`), so every service keeps its own rules, prices and checks. Here
 * are only the shop's words, which a person approves before anyone sees them, and whether it is on yuhshi.com.
 */
const ROLE = 'content';
const NOTHING = 'This shop isn’t here.';
type Shop = { user_id: string; code: string; draft: ShopDraft; live: ShopDraft | null; state: 'waiting' | 'listed' | 'declined'; reason: string | null; on_site: boolean; sent_at: string | Date | null; decided_at: string | Date | null; created_at: string | Date; updated_at: string | Date };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

export function shopsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const shopOf = async (userId: string) => (await db.query<Shop>('SELECT * FROM shops WHERE user_id = $1', [userId]))[0] ?? null;
    async function who(req: FastifyRequest, reply: FastifyReply) {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    const linkOf = (s: Shop) => (s.on_site && s.live ? shareLink('shop', { code: s.code, title: s.live.name }) : null);

    // ---- Your own ----

    const mine = (s: Shop | null, m: { age_checked_at: string | Date | null }) => ({
      ok: true, ageChecked: Boolean(m.age_checked_at),
      shop: s ? { words: s.draft, state: s.state, reason: s.reason, shown: Boolean(s.live), onSite: s.on_site, link: linkOf(s) } : null,
    });
    app.get('/v1/shops/mine', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send(mine(await shopOf(m.id), m)) : reply;
    });
    app.put<{ Body: Partial<Record<keyof ShopDraft, unknown>> }>('/v1/shops/mine', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'forbidden', 'Check your age first. Selling is for adults.');
      const b = req.body ?? {};
      const d: ShopDraft = { name: cleanText(b.name, R.words.nameMax).replace(/\s+/g, ' '), line: cleanText(b.line, R.words.lineMax).replace(/\s+/g, ' '), about: cleanText(b.about, R.words.aboutMax) };
      const bad = shopWordsProblem(d);
      if (bad)
        return fail(reply, 'invalid', bad.why === 'short' ? 'Give your shop a name.' : bad.why === 'name' ? 'A shop can’t use YuhShi’s own name.' : `Keep it under ${bad.field === 'name' ? R.words.nameMax : bad.field === 'line' ? R.words.lineMax : R.words.aboutMax} characters.`, { field: bad.field });
      for (const field of ['name', 'line', 'about'] as const) if (offPlatform(d[field])) return fail(reply, 'invalid', 'A shop can’t share phone numbers, addresses, other apps, links or payment details. People reach you on YuhShi.', { field });
      const was = await shopOf(m.id);
      const at = ctx.now().toISOString();
      if (!was) {
        const total = Number((await db.query<{ n: string | number }>('SELECT count(*) AS n FROM shops'))[0]!.n);
        let code = '';
        do code = newCode((k) => new Uint8Array(randomBytes(k)), codeLength(total));
        while ((await db.query('SELECT 1 FROM shops WHERE code = $1', [code])).length);
        await db.query("INSERT INTO shops (user_id, code, draft, state, sent_at, created_at, updated_at) VALUES ($1, $2, $3, 'waiting', $4, $4, $4) ON CONFLICT (user_id) DO NOTHING", [m.id, code, JSON.stringify(d), at]);
      } else {
        // Exactly the approved words again: nothing new for anyone to read.
        const same = was.live && (['name', 'line', 'about'] as const).every((k) => was.live![k] === d[k]);
        await db.query('UPDATE shops SET draft = $2, state = $3, reason = NULL, sent_at = CASE WHEN $3 = \'waiting\' THEN $4::timestamptz ELSE sent_at END, updated_at = $4 WHERE user_id = $1', [m.id, JSON.stringify(d), same ? 'listed' : 'waiting', at]);
      }
      return reply.send(mine(await shopOf(m.id), m));
    });
    app.put<{ Body: { on?: unknown } }>('/v1/shops/mine/on-site', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Say on or off.');
      const s = await shopOf(m.id);
      if (!s?.live) return fail(reply, 'conflict', 'Your shop’s words are checked first.');
      await db.query('UPDATE shops SET on_site = $2 WHERE user_id = $1', [m.id, req.body.on]);
      return reply.send(mine(await shopOf(m.id), m));
    });

    // ---- Someone's ----

    /** Anyone who isn't blocked either way; a person who offers nothing has an empty shop, not an error. */
    async function seen(req: FastifyRequest, reply: FastifyReply) {
      const m = await who(req, reply);
      if (!m) return null;
      const raw = (req.params as { id: string }).id;
      const code = raw.toLowerCase();
      const id = isId(raw, 'user') ? raw : isCode(code) ? (await db.query<{ user_id: string }>('SELECT user_id FROM shops WHERE code = $1', [code]))[0]?.user_id : undefined;
      const by = id && !(await blockedWith(db, m.id)).has(id) ? (await people(db, [id], ctx.now())).get(id) : undefined;
      if (!id || !by || (!by.username && !by.displayName)) return fail(reply, 'notFound', NOTHING), null;
      return { m, by, s: await shopOf(id) };
    }
    app.get('/v1/shops/:id', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const { by, s, m } = x;
      return reply.send({
        ok: true,
        shop: { userId: by.userId, wordsId: s?.code ?? null, name: s?.live?.name ?? null, line: s?.live?.line || null, about: s?.live?.about || null, by: { userId: by.userId, username: by.username, displayName: by.displayName, country: by.country }, mine: by.userId === m.id, link: s ? linkOf(s) : null },
      });
    });
    // Its words in the reader's language (rule 40); the shop's name stays as written.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/shops/:id/translate', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const s = x.s?.live;
      return reply.send({ ok: true, said: s ? await sayIn(ctx, x.m.id, to, [{ id: x.s!.code, kind: 'market-listings', owner: x.by.userId, texts: { line: s.line, about: s.about }, keep: [s.name] }]) : [] });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; note?: unknown } }>('/v1/shops/:id/report', async (req, reply) => {
      const x = await seen(req, reply);
      if (!x) return reply;
      if (x.by.userId === x.m.id) return fail(reply, 'invalid', 'You can’t report your own shop.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = cleanText(req.body?.note, safety.noteMaxChars).slice(0, safety.noteMaxChars) || null;
      const reportId = newId('report');
      await db.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [reportId, x.m.id, x.by.userId, 'shop', x.s?.code ?? x.by.userId, reason.id, note, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- yuhshi.com ----

    const cached = (reply: FastifyReply) => reply.header('cache-control', `public, max-age=${R.onSite.cacheSeconds}`);
    app.get('/v1/public/shops', async (_req, reply) => {
      const rows = await db.query<Shop>(`SELECT * FROM shops WHERE ${SHOP_ON_SITE} ORDER BY decided_at DESC, code LIMIT ${R.onSite.listMax}`);
      return cached(reply).send({ ok: true, shops: rows.map((s) => ({ code: s.code, name: s.live!.name, path: itemPath('shop', { code: s.code, title: s.live!.name }) })) });
    });
    app.get<{ Params: { code: string } }>('/v1/public/items/shop/:code', async (req, reply) => {
      const code = req.params.code.toLowerCase();
      const s = isCode(code) ? (await db.query<Shop>('SELECT * FROM shops WHERE code = $1', [code]))[0] : undefined;
      if (!s) return fail(reply, 'notFound', NOTHING);
      const by = (await people(db, [s.user_id], ctx.now())).get(s.user_id);
      if (!s.on_site || !s.live || !by) return reply.send({ ok: true, kind: 'shop', code, private: true, canonical: itemPath('shop', { code }) });
      return cached(reply).send({
        ok: true, kind: 'shop', code, private: false, title: s.live.name, index: true, canonical: itemPath('shop', { code, title: s.live.name }),
        shop: { name: s.live.name, line: s.live.line || null, about: s.live.about || null, by: { username: by.username, displayName: by.displayName, country: by.country } },
      });
    });

    // ---- The Console: words before people see them, and shops people reported ----

    async function desk(staff: string) {
      const rows = await db.query<Shop>("SELECT * FROM shops s WHERE state = 'waiting' OR (live IS NOT NULL AND EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'shop' AND r.subject_id = s.code AND r.created_at > s.decided_at)) ORDER BY (state = 'waiting') DESC, sent_at LIMIT 100");
      const by = await people(db, rows.map((r) => r.user_id), ctx.now());
      const items = [];
      for (const s of rows)
        items.push({
          code: s.code, at: iso(s.updated_at), state: s.state, sentAt: iso(s.sent_at), words: s.state === 'waiting' ? s.draft : s.live, before: s.state === 'waiting' ? s.live : null, owner: by.get(s.user_id)?.username ?? null, country: by.get(s.user_id)?.country ?? null, onSite: s.on_site,
          reports: await db.query<{ reason: string; note: string | null }>("SELECT reason, note FROM reports WHERE subject_kind = 'shop' AND subject_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2) ORDER BY created_at DESC LIMIT 20", [s.code, iso(s.decided_at)]),
          canAct: s.user_id !== staff,
        });
      const steps = await db.query<{ shop_code: string; did: string; reason: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM shop_decisions ORDER BY id DESC LIMIT 30');
      const did = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, reasons: R.reasons, steps: steps.map((s) => ({ code: s.shop_code, did: s.did, reason: s.reason, by: s.by_id ? (did.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    app.get('/internal/v1/shops', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.post<{ Params: { code: string }; Body: { did?: unknown; reason?: unknown; at?: unknown } }>('/internal/v1/shops/:code', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const { did, reason, at: read } = req.body ?? {};
      const s = (await db.query<Shop>('SELECT * FROM shops WHERE code = $1', [req.params.code]))[0];
      if (!s) return fail(reply, 'notFound', NOTHING);
      if (s.user_id === staff) return fail(reply, 'forbidden', 'Someone else has to look at your own shop.');
      if (did !== 'approve' && did !== 'decline') return fail(reply, 'invalid', 'Choose what to do.');
      if (did === 'decline' && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      // Only what was read is approved: the owner may have changed it since.
      if (read !== iso(s.updated_at)) return fail(reply, 'conflict', 'The words changed. Load the page again and read them once more.');
      const now = ctx.now();
      const at = now.toISOString();
      const waiting = s.state === 'waiting';
      if (!waiting && !s.live) return fail(reply, 'conflict', 'This shop has moved on. Load the page again.');
      const done = await db.transaction(async (tx) => {
        const moved = waiting
          ? did === 'approve'
            ? await tx.query("UPDATE shops SET live = draft, state = 'listed', reason = NULL, decided_at = $2 WHERE user_id = $1 AND state = 'waiting' AND updated_at = $3 RETURNING 1", [s.user_id, at, iso(s.updated_at)])
            : await tx.query("UPDATE shops SET state = 'declined', reason = $4, decided_at = $2 WHERE user_id = $1 AND state = 'waiting' AND updated_at = $3 RETURNING 1", [s.user_id, at, iso(s.updated_at), reason])
          : did === 'approve'
            ? await tx.query('UPDATE shops SET decided_at = $2 WHERE user_id = $1 AND live IS NOT NULL RETURNING 1', [s.user_id, at])
            : // Reported and not right: the words are taken down everywhere at once, and the shop carries its owner's name again.
              await tx.query("UPDATE shops SET live = NULL, state = 'declined', reason = $3, decided_at = $2 WHERE user_id = $1 AND live IS NOT NULL RETURNING 1", [s.user_id, at, reason]);
        if (!moved.length) return false;
        await tx.query('INSERT INTO shop_decisions (shop_code, did, reason, by_id, at) VALUES ($1, $2, $3, $4, $5)', [s.code, !waiting && did === 'approve' ? 'keep' : !waiting ? 'take-down' : did, did === 'decline' ? reason : null, staff, at]);
        // The owner hears about every answer, but not that someone reported words that were fine.
        if (waiting || did === 'decline') await notify(tx, { userId: s.user_id, kind: 'shop-answered', subject: `shop:${now.getTime()}`, now });
        return true;
      });
      if (!done) return fail(reply, 'conflict', 'The words changed. Load the page again and read them once more.');
      return reply.send(await desk(staff));
    });
  };
}
