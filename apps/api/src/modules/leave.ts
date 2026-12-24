import type { FastifyInstance } from 'fastify';
import { leave as L } from '@yuhshi/registers/leave';
import { clearedSessionCookie, hashToken, randomToken, requireSession, requireUser } from '../auth';
import { comeBack, finishFirst, startLeaving } from '../leave/delete';
import { newDownloadId, type Part } from '../leave/download';
import { unusedGifts } from '../gift-shop';
import { serveStored } from '../large-files';
import { readyMoney } from '../payouts';
import { fail, type AppContext } from '../server';
import { requireConfirmed } from '../sign-in';

/** Delete my account and Download my data (registers/leave.v1.json; owner approved, 2026-12-23; build session M1). */
export function leaveModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const db = ctx.db;
    const langOf = (v: unknown) => (typeof v === 'string' && /^[a-z]{2,3}$/.test(v) ? v : 'en');
    type Row = { id: string; status: string; asked_at: string | Date; until: string | Date | null; parts: Part[] };
    const latest = async (me: string) => (await db.query<Row>('SELECT id, status, asked_at, until, parts FROM account_downloads WHERE user_id = $1 ORDER BY asked_at DESC LIMIT 1', [me]))[0] ?? null;
    const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

    /** What is theirs and would be lost: money ready to be paid out, in US cents, and YuhGifts bought and not sent. */
    const wouldLose = async (me: string) => {
      const [ready, gifts] = await Promise.all([readyMoney(db, me), unusedGifts(db, me, ctx.now())]);
      return { usdMinor: ready.sales + ready.points + ready.gifts, gifts: gifts.reduce((n, g) => n + g.left, 0), refundable: gifts.reduce((n, g) => n + g.refundable, 0) };
    };

    app.get('/v1/me/leaving', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const l = (await db.query<{ delete_at: string | Date }>('SELECT delete_at FROM account_leaving WHERE user_id = $1 AND gone_at IS NULL', [me]))[0];
      const d = await latest(me);
      return reply.send({ ok: true, leaving: iso(l?.delete_at ?? null), first: await finishFirst(ctx, me), lose: await wouldLose(me), download: d ? { id: d.id, status: d.status === 'ready' ? 'ready' : 'making', until: iso(d.until), again: d.status === 'ready' && ctx.now().getTime() - new Date(d.asked_at).getTime() >= L.download.againAfterHours * 3_600_000, parts: d.parts.map(({ name, bytes, kind }) => ({ name, bytes, kind })) } : null });
    });

    app.post<{ Body: { lang?: unknown; reason?: unknown } }>('/v1/me/leaving', async (req, reply) => {
      const session = await requireSession(db, ctx.now(), req, reply);
      if (!session) return reply;
      const first = await finishFirst(ctx, session.userId);
      if (first.length) return fail(reply, 'conflict', 'A few things need finishing first.', { field: first.join(',') });
      if (!(await requireConfirmed(db, ctx.now(), session.sessionId, reply))) return reply;
      if ((await db.query('SELECT 1 FROM account_leaving WHERE user_id = $1', [session.userId])).length) return fail(reply, 'conflict', 'Your account is already waiting to be deleted.');
      const until = await startLeaving(ctx, session.userId, langOf(req.body?.lang));
      const why = req.body?.reason;
      if (typeof why === 'string' && L.reasons.ids.includes(why)) await db.query('INSERT INTO account_reasons (month, reason, people) VALUES ($1, $2, 1) ON CONFLICT (month, reason) DO UPDATE SET people = account_reasons.people + 1', [ctx.now().toISOString().slice(0, 7), why]);
      reply.header('set-cookie', clearedSessionCookie());
      return reply.send({ ok: true, until: until.toISOString() });
    });

    // The app says this by itself after a sign-in: signing in is coming back.
    app.post('/v1/me/leaving/back', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send({ ok: true, back: await comeBack(ctx, me) }) : reply;
    });

    app.post<{ Body: { lang?: unknown } }>('/v1/me/data', async (req, reply) => {
      const session = await requireSession(db, ctx.now(), req, reply);
      if (!session) return reply;
      if (!(await requireConfirmed(db, ctx.now(), session.sessionId, reply))) return reply;
      const now = ctx.now();
      const d = await latest(session.userId);
      if (d && (d.status !== 'ready' || now.getTime() - new Date(d.asked_at).getTime() < L.download.againAfterHours * 3_600_000)) return fail(reply, 'conflict', 'You asked for your data in the last 24 hours. Use that download, or ask again tomorrow.');
      await db.query("INSERT INTO account_downloads (id, user_id, status, lang, asked_at, parts) VALUES ($1, $2, 'waiting', $3, $4, '[]')", [newDownloadId(now), session.userId, langOf(req.body?.lang), now.toISOString()]);
      return reply.status(202).send({ ok: true });
    });

    // A link for one file, for ten minutes, so the browser or phone can save it by itself.
    app.post<{ Params: { id: string }; Body: { part?: unknown } }>('/v1/me/data/:id/link', async (req, reply) => {
      const session = await requireSession(db, ctx.now(), req, reply);
      if (!session) return reply;
      const d = (await db.query<Row>("SELECT * FROM account_downloads WHERE id = $1 AND user_id = $2 AND status = 'ready' AND until > $3", [req.params.id, session.userId, ctx.now().toISOString()]))[0];
      const n = Number(req.body?.part);
      if (!d || !Number.isInteger(n) || !d.parts[n]) return fail(reply, 'notFound', 'This download has ended. Ask for a new one.');
      if (!(await requireConfirmed(db, ctx.now(), session.sessionId, reply))) return reply;
      const token = randomToken();
      await db.query('UPDATE account_downloads SET link_hash = $2, link_part = $3, link_until = $4 WHERE id = $1', [d.id, hashToken(token), n, new Date(ctx.now().getTime() + L.download.linkMinutes * 60_000).toISOString()]);
      return reply.send({ ok: true, path: `/v1/data/${token}` });
    });
    app.get<{ Params: { token: string } }>('/v1/data/:token', async (req, reply) => {
      const d = (await db.query<{ parts: Part[]; link_part: number }>("SELECT parts, link_part FROM account_downloads WHERE link_hash = $1 AND link_until > $2 AND status = 'ready'", [hashToken(req.params.token), ctx.now().toISOString()]))[0];
      const p = d?.parts[d.link_part];
      if (!p) return fail(reply, 'notFound', 'This link has ended. Open your data in YuhShi again.');
      reply.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(p.name)}`).header('referrer-policy', 'no-referrer');
      return (await serveStored(req, reply, ctx.files, p.key, p.type)) ?? fail(reply, 'notFound', 'This file is no longer here.');
    });
  };
}
