/** How a YuhSpace stands, for those who run it, with their appeal; and the reviewers' part (space-violations.ts). */
import type { FastifyInstance } from 'fastify';
import type { SpaceStatus } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { safety } from '@yuhshi/registers';
import { can, type SpaceAccess } from '@yuhshi/registers/spaces';
import { isSpaceLimit, spaceConsequence, spaceStanding, violations as V, type SpaceWhy } from '@yuhshi/registers/violations';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { answerSpaceAppeal, answerSpaceClosing, spaceAppealUntil, spaceCount, spaceOff } from '../space-violations';
import { requireStaffRole } from '../staff';
import { countedSince, iso } from '../violations';
import { itsWords } from '../violation-status';
import { roleIn } from './spaces';

type Row = { id: string; space_id: string; rule: string; what: string; subject_id: string | null; why: SpaceWhy; number: number; outcome: string; limits: string[]; until: string | Date | null; decided_at: string | Date; closing: string | null; reversed_at: string | Date | null; appeal_at: string | Date | null; appeal_note: string | null; appeal_outcome: string | null };

export function spaceStatusModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /** Also a YuhSpace that YuhShi closed: whoever ran it can still read why and appeal. */
    async function mine(id: string, userId: string) {
      const sp = (await ctx.db.query<{ id: string; name: string; access: SpaceAccess; deleted_at: unknown }>('SELECT id, name, access, deleted_at FROM yuh_spaces WHERE id = $1', [id]))[0];
      const role = sp ? await roleIn(ctx.db, sp.id, userId) : null;
      if (!sp || !can(role, 'moderate', sp.access)) return null;
      const closed = (await ctx.db.query("SELECT 1 FROM space_violations WHERE space_id = $1 AND closing = 'agreed' AND reversed_at IS NULL", [sp.id])).length > 0;
      return sp.deleted_at && !closed ? null : { sp, role, closed };
    }
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/status', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const m = await mine(req.params.id, userId);
      if (!m) return fail(reply, 'notFound', 'This isn’t available. Only those who run a space see how it stands.');
      const now = ctx.now();
      const rows = await ctx.db.query<Row>('SELECT * FROM space_violations WHERE space_id = $1 ORDER BY decided_at DESC, id DESC LIMIT 50', [m.sp.id]);
      const [count, off, since] = [await spaceCount(ctx.db, m.sp.id, now), await spaceOff(ctx.db, m.sp.id, now), countedSince(now)];
      const decisions: SpaceStatus['decisions'] = [];
      for (const r of rows) {
        const counting = !r.reversed_at && iso(r.decided_at)! > since;
        const next = counting && r.closing !== 'agreed' ? spaceConsequence({ number: count + 1, rule: 'no-harassment', why: 'runner' }) : null;
        decisions.push({
          id: r.id, rule: r.rule, what: r.what, why: r.why, its: await itsWords(ctx.db, { what: r.what, subject_id: r.subject_id, taken_words: null }), decidedAt: iso(r.decided_at)!, outcome: r.outcome,
          limits: r.limits.filter(isSpaceLimit), until: r.reversed_at ? undefined : (iso(r.until) ?? undefined), counting, reversed: Boolean(r.reversed_at), closing: r.closing === 'asked' && !r.reversed_at,
          appealUntil: spaceAppealUntil(r.decided_at), appeal: r.appeal_at ? (r.appeal_outcome ? { status: 'decided', outcome: r.appeal_outcome } : { status: 'open' }) : undefined,
          next: next ? { days: next.days, limits: next.limits, closing: next.closing } : undefined,
        });
      }
      const status: SpaceStatus = {
        space: { id: m.sp.id, name: m.sp.name }, count, off, decisions, canAppeal: can(m.role, 'manage', m.sp.access),
        standing: spaceStanding({ closed: m.closed, paused: off.some((o) => o.limit === 'write'), limited: off.length > 0, count }),
      };
      return reply.header('cache-control', 'no-store').send({ ok: true, ...status });
    });

    // One appeal for each decision, from an administrator or above; a different person at YuhShi looks at it.
    app.post<{ Params: { id: string; vid: string }; Body: { note?: unknown } }>('/v1/spaces/:id/status/:vid/appeal', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const m = await mine(req.params.id, userId);
      if (!m) return fail(reply, 'notFound', 'This isn’t available.');
      if (!can(m.role, 'manage', m.sp.access)) return fail(reply, 'forbidden', 'An administrator, the owner or the founder can appeal.');
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if (note.length > safety.appeals.noteMaxChars) return fail(reply, 'invalid', `Keep your appeal under ${safety.appeals.noteMaxChars} characters.`, { field: 'note' });
      const now = ctx.now();
      const v = (await ctx.db.query<Row>('SELECT * FROM space_violations WHERE id = $1 AND space_id = $2', [req.params.vid, m.sp.id]))[0];
      if (!v || v.reversed_at) return fail(reply, 'notFound', 'There is no decision to appeal here.');
      if (now.toISOString() > spaceAppealUntil(v.decided_at)) return fail(reply, 'conflict', `Appeals are open for ${safety.appeals.days} days after a decision.`);
      const done = await ctx.db.query('UPDATE space_violations SET appeal_at = $2, appeal_by = $3, appeal_note = $4 WHERE id = $1 AND appeal_at IS NULL RETURNING id', [v.id, now.toISOString(), userId, note || null]);
      if (!done.length) return fail(reply, 'conflict', 'This decision was already appealed. A different reviewer is looking at it.');
      return reply.send({ ok: true });
    });

    // Staff (role "safety"): YuhSpaces to close, and appeals for them. Never one's own decision or a YuhSpace one is in.
    app.get('/internal/v1/safety/spaces', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const rows = await ctx.db.query<Row & { name: string; about: string | null; earlier: number }>(
        `SELECT v.*, s.name, s.about, (SELECT count(*)::int FROM space_violations e WHERE e.space_id = v.space_id AND e.id <> v.id AND e.reversed_at IS NULL AND e.decided_at > $2) AS earlier
           FROM space_violations v JOIN yuh_spaces s ON s.id = v.space_id
          WHERE ((v.closing = 'asked' AND v.reversed_at IS NULL) OR (v.appeal_at IS NOT NULL AND v.appeal_outcome IS NULL)) AND v.reviewer_id <> $1 AND v.second_by IS DISTINCT FROM $1
            AND NOT EXISTS (SELECT 1 FROM yuh_space_members m WHERE m.space_id = v.space_id AND m.user_id = $1) ORDER BY coalesce(v.appeal_at, v.decided_at) LIMIT 100`,
        [me, countedSince(ctx.now())],
      );
      const items = [];
      for (const r of rows) items.push({
        id: r.id, name: r.name, about: r.about, rule: r.rule, what: r.what, why: r.why, words: (await itsWords(ctx.db, { what: r.what, subject_id: r.subject_id, taken_words: null })) ?? null, outcome: r.outcome, earlier: r.earlier, at: iso(r.appeal_at ?? r.decided_at),
        // An appeal is answered first: closing waits for it.
        ask: r.appeal_at && !r.appeal_outcome ? 'appeal' : 'close', note: r.appeal_note, overdue: Boolean(r.appeal_at && !r.appeal_outcome && ctx.now().getTime() > new Date(r.appeal_at).getTime() + V.appealHours * 3_600_000),
      });
      return reply.send({ ok: true, items });
    });
    app.post<{ Params: { id: string }; Body: { close?: unknown; appeal?: unknown } }>('/internal/v1/safety/spaces/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const { close, appeal } = req.body ?? {};
      if (typeof close !== 'boolean' && appeal !== 'upheld' && appeal !== 'overturned') return fail(reply, 'invalid', 'Choose what to do.');
      const said = await ctx.db.transaction((t) => {
        const tx = t as unknown as Db;
        return typeof close === 'boolean' ? answerSpaceClosing(tx, req.params.id, me, close, ctx.now()) : answerSpaceAppeal(tx, req.params.id, me, appeal as 'upheld' | 'overturned', ctx.now());
      });
      if (said === 'own') return fail(reply, 'forbidden', 'Someone else has to answer this: a different person from who decided, and not in this space.');
      if (said === 'gone') return fail(reply, 'conflict', 'This is already answered.');
      return reply.send({ ok: true });
    });
  };
}
