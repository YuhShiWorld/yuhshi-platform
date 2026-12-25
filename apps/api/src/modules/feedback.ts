import type { FastifyInstance } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { OpResult } from './sync';
import type { Db } from '@yuhshi/db';
import { FEEDBACK_KINDS, feedback as F, groupShown, routeFor, SERVICES } from '@yuhshi/registers/feedback';
import { leave as leaveRules } from '@yuhshi/registers/leave';
import { labelsForText } from '@yuhshi/scan';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';

/**
 * YuhFeedback (B26, LOCKED; owner 2026-12-17; registers/feedback.v1.json): every service has Suggest or tell us and
 * Rate this. Seen only by YuhShi staff; ratings are kept apart from suggestions; every staff look is logged; groups
 * under 5 are hidden; members never see ratings or other people's feedback. Sent from the phone through the outbox,
 * so it works offline; from the site without signing in. Never sold, never used for ads, never in analytics.
 */
export const FEEDBACK_OPS = new Set(['feedback.sent', 'feedback.rated', 'feedback.deleted']);
const STAFF_ROLE = 'feedback';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const refused = (opId: string, code: string, message: string): OpResult => ({ opId, state: 'failed', code, message });
const CONTEXT_KEYS = new Set(F.context);

/** The words, cleaned; null when there is nothing to send. */
const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+\n/g, '\n').trim().slice(0, max) : '') || null;
/** Only the context the person kept (they see each one and can remove it before sending). */
function contextOf(v: unknown): Record<string, string> {
  if (!v || typeof v !== 'object') return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k, x]) => CONTEXT_KEYS.has(k) && typeof x === 'string' && x.length <= 60) as [string, string][]);
}
/** What may be a safety matter goes to the safety team at once, never to the ideas pile (W4); the person keeps their words. */
const looksLikeSafety = (words: string) => labelsForText(words).some((l) => l === 'child' || l === 'violence' || l === 'weapons');
const routed = (kind: string, words: string) => (looksLikeSafety(words) ? 'safety-team' : routeFor(kind));

async function sentToday(db: Db, userId: string, now: Date) {
  return (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM feedback_items WHERE user_id = $1 AND created_at > $2", [userId, new Date(now.getTime() - 86_400_000).toISOString()]))[0]!.n;
}

/** Offline-first ops from the app (the outbox): send, rate, delete your own. */
export async function applyFeedbackOp(ctx: AppContext, tx: Db, userId: string, op: { type: string; subject: string; payload: Record<string, unknown>; opId: string }): Promise<{ refused: OpResult } | { payload: Record<string, unknown> }> {
  const { type, subject, payload, opId } = op;
  const now = ctx.now();
  const no = (code: string, message: string) => ({ refused: refused(opId, code, message) });
  if (subject !== userId) return no('invalid', 'Feedback is kept in your own account.');
  const service = typeof payload.service === 'string' && SERVICES.includes(payload.service) ? payload.service : 'yuhshi';
  if (type === 'feedback.sent') {
    const id = typeof payload.id === 'string' ? payload.id : '';
    if (!isId(id, 'feedback')) return no('invalid', 'This feedback has no valid ID.');
    if ((await tx.query('SELECT 1 FROM feedback_items WHERE id = $1', [id])).length) return { payload: { service } };
    const kind = typeof payload.kind === 'string' && FEEDBACK_KINDS.includes(payload.kind) ? payload.kind : null;
    if (!kind) return no('invalid', 'Choose what kind of feedback it is.');
    const words = clean(payload.words, F.limits.wordsMax);
    if (!words) return no('invalid', 'Write what you would like to tell us.');
    if ((await sentToday(tx, userId, now)) >= F.limits.perDay) return no('rateLimited', 'Thank you for all your feedback today. You can send more tomorrow.');
    const lang = typeof payload.lang === 'string' && /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(payload.lang) ? payload.lang : 'en';
    const tags = Array.isArray(payload.tags) ? payload.tags.filter((t): t is string => typeof t === 'string' && F.tags.includes(t)) : [];
    await tx.query(
      'INSERT INTO feedback_items (id, user_id, anonymous, service, screen, kind, words, lang, context, tags, route, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)',
      [id, userId, payload.anonymous === true, service, typeof payload.screen === 'string' ? payload.screen.slice(0, 60) : null, kind, words, lang, JSON.stringify(contextOf(payload.context)), tags, routed(kind, words), now.toISOString()],
    );
    // The words stay with the feedback, never in the permanent log.
    return { payload: { id, service, kind } };
  }
  if (type === 'feedback.rated') {
    const stars = Number(payload.stars);
    if (!Number.isInteger(stars) || stars < F.ratings.min || stars > F.ratings.max) return no('invalid', 'Choose from 1 to 5 stars.');
    await tx.query(
      'INSERT INTO feedback_ratings (user_id, service, stars, better, context, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, service) DO UPDATE SET stars = $3, better = $4, context = $5, at = $6',
      [userId, service, stars, clean(payload.better, F.ratings.betterMax), JSON.stringify(contextOf(payload.context)), now.toISOString()],
    );
    return { payload: { service } };
  }
  if (type === 'feedback.deleted') {
    if (typeof payload.id === 'string') await tx.query('DELETE FROM feedback_items WHERE id = $1 AND user_id = $2', [payload.id, userId]);
    if (payload.rating === true) await tx.query('DELETE FROM feedback_ratings WHERE user_id = $1 AND service = $2', [userId, service]);
    return { payload: { service } };
  }
  return no('invalid', 'Unknown feedback step.');
}

type Item = { id: string; user_id: string | null; anonymous: boolean; service: string; screen: string | null; kind: string; words: string; lang: string; context: Record<string, string>; tags: string[]; route: string | null; status: string; reason: string | null; group_id: string | null; linked: string | null; created_at: string | Date; updated_at: string | Date };

export function feedbackModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const db = ctx.db;

    // ---------- Members: their own list only (never anyone else's, never any rating totals) ----------
    app.get('/v1/me/feedback', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const items = await db.query<Item>('SELECT * FROM feedback_items WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      const ratings = await db.query<{ service: string; stars: number; better: string | null; at: string | Date }>('SELECT service, stars, better, at FROM feedback_ratings WHERE user_id = $1 ORDER BY at DESC', [userId]);
      const never = (await db.query<{ feedback_never_ask: boolean }>('SELECT feedback_never_ask FROM users WHERE id = $1', [userId]))[0]?.feedback_never_ask ?? false;
      return reply.send({
        ok: true,
        items: items.map((i) => ({ id: i.id, service: i.service, kind: i.kind, words: i.words, status: i.status, reason: i.status === 'not-planned' ? i.reason : null, anonymous: i.anonymous, sentAt: iso(i.created_at), updatedAt: iso(i.updated_at) })),
        ratings: ratings.map((r) => ({ service: r.service, stars: r.stars, better: r.better, at: iso(r.at) })),
        neverAsk: never,
      });
    });

    // "Don't ask me again", remembered on every device.
    app.put<{ Body: { neverAsk?: unknown } }>('/v1/me/feedback/prompts', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      await db.query('UPDATE users SET feedback_never_ask = $2 WHERE id = $1', [userId, req.body?.neverAsk === true]);
      return reply.send({ ok: true });
    });

    // ---------- yuhshi.com/feedback: for people not signed in (no account, nothing kept about them) ----------
    app.post<{ Body: { kind?: unknown; words?: unknown; service?: unknown; lang?: unknown } }>('/v1/public/feedback', async (req, reply) => {
      const kind = typeof req.body?.kind === 'string' && FEEDBACK_KINDS.includes(req.body.kind) ? req.body.kind : null;
      if (!kind) return fail(reply, 'invalid', 'Choose what kind of feedback it is.', { field: 'kind' });
      const words = clean(req.body?.words, F.limits.wordsMax);
      if (!words) return fail(reply, 'invalid', 'Write what you would like to tell us.', { field: 'words' });
      const service = typeof req.body?.service === 'string' && SERVICES.includes(req.body.service) ? req.body.service : 'site';
      const lang = typeof req.body?.lang === 'string' && /^[a-z]{2,3}$/.test(req.body.lang) ? req.body.lang : 'en';
      const at = ctx.now().toISOString();
      await db.query('INSERT INTO feedback_items (id, user_id, anonymous, service, kind, words, lang, route, created_at, updated_at) VALUES ($1, NULL, true, $2, $3, $4, $5, $6, $7, $7)', [newId('feedback', ctx.now().getTime()), service, kind, words, lang, routed(kind, words), at]);
      return reply.send({ ok: true });
    });

    // ---------- The YuhFeedback desk in the Console (staff with the Feedback role; every look logged) ----------
    const look = (staff: string, what: string) => db.query('INSERT INTO feedback_views (staff_id, what, at) VALUES ($1, $2, $3)', [staff, what, ctx.now().toISOString()]);

    app.get<{ Querystring: { service?: string; status?: string; kind?: string } }>('/internal/v1/feedback', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, STAFF_ROLE);
      if (!staff) return reply;
      await look(staff, `list:${req.query.service ?? 'all'}`);
      const rows = await db.query<Item>(
        'SELECT * FROM feedback_items WHERE ($1::text IS NULL OR service = $1) AND ($2::text IS NULL OR status = $2) AND ($3::text IS NULL OR kind = $3) ORDER BY created_at DESC LIMIT 200',
        [req.query.service ?? null, req.query.status ?? null, req.query.kind ?? null],
      );
      // The same idea from many people is one card with how many asked (only staff see that number).
      const asked = new Map<string, number>();
      for (const r of rows) if (r.group_id) asked.set(r.group_id, (asked.get(r.group_id) ?? 0) + 1);
      const overdue = (r: Item) => r.status === 'received' && ctx.now().getTime() - new Date(r.created_at).getTime() > F.limits.firstLookDays * 86_400_000;
      return reply.send({
        ok: true,
        items: rows.map((r) => ({ id: r.id, service: r.service, screen: r.screen, kind: r.kind, words: r.words, lang: r.lang, context: r.context, tags: r.tags, route: r.route, status: r.status, reason: r.reason, group: r.group_id, asked: r.group_id ? asked.get(r.group_id) : 1, linked: r.linked, sentAt: iso(r.created_at), overdue: overdue(r), from: r.anonymous || !r.user_id ? null : 'member' })),
      });
    });

    // Change the status (with a reason for Not planned), group the same ideas, link it to the build.
    app.put<{ Params: { id: string }; Body: { status?: unknown; reason?: unknown; group?: unknown; linked?: unknown } }>('/internal/v1/feedback/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, STAFF_ROLE);
      if (!staff) return reply;
      const r = (await db.query<Item>('SELECT * FROM feedback_items WHERE id = $1', [req.params.id]))[0];
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      const status = typeof req.body?.status === 'string' && (F.statuses as readonly string[]).includes(req.body.status) ? req.body.status : r.status;
      const reason = clean(req.body?.reason, 280) ?? r.reason;
      if (status === 'not-planned' && !reason) return fail(reply, 'invalid', 'Say why it is not planned; the person sees the reason.', { field: 'reason' });
      const group = typeof req.body?.group === 'string' ? (isId(req.body.group, 'feedback') ? req.body.group : null) : r.group_id;
      const linked = clean(req.body?.linked, 200) ?? r.linked;
      const at = ctx.now().toISOString();
      const closes = status === 'built' || status === 'not-planned';
      await db.query('UPDATE feedback_items SET status = $2, reason = $3, group_id = $4, linked = $5, updated_at = $6, closed_at = CASE WHEN $7 THEN COALESCE(closed_at, $6::timestamptz) ELSE NULL END WHERE id = $1', [r.id, status, reason, group, linked, at, closes]);
      await look(staff, `change:${r.id}`);
      // A quiet dot for the person when theirs moves ("feedback-moved"), never a number; never for anonymous sending.
      if (status !== r.status && r.user_id && !r.anonymous) await notify(db, { userId: r.user_id, kind: 'feedback-moved', subject: r.id, now: ctx.now() });
      return reply.send({ ok: true });
    });

    // Ratings per service: the average, how many and the splits; any group under 5 is hidden.
    app.get<{ Querystring: { service?: string } }>('/internal/v1/feedback/ratings', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, STAFF_ROLE);
      if (!staff) return reply;
      await look(staff, `ratings:${req.query.service ?? 'all'}`);
      const rows = await db.query<{ service: string; stars: number; context: Record<string, string> }>('SELECT service, stars, context FROM feedback_ratings WHERE ($1::text IS NULL OR service = $1)', [req.query.service ?? null]);
      const by = new Map<string, typeof rows>();
      for (const r of rows) by.set(r.service, [...(by.get(r.service) ?? []), r]);
      const summary = [...by.entries()].map(([service, list]) => {
        const splits: Record<string, Record<string, { n: number; average: number }>> = {};
        for (const key of ['country', 'language', 'device', 'plan']) {
          const groups = new Map<string, number[]>();
          for (const r of list) {
            const v = r.context?.[key];
            if (v) groups.set(v, [...(groups.get(v) ?? []), r.stars]);
          }
          splits[key] = Object.fromEntries([...groups.entries()].filter(([, s]) => groupShown(s.length)).map(([k, s]) => [k, { n: s.length, average: Math.round((s.reduce((a, b) => a + b, 0) / s.length) * 10) / 10 }]));
        }
        const shown = groupShown(list.length);
        return { service, n: shown ? list.length : null, average: shown ? Math.round((list.reduce((a, b) => a + b.stars, 0) / list.length) * 10) / 10 : null, splits: shown ? splits : {} };
      });
      // Why people left, as totals for the month (registers/leave.v1.json reasons): never who, and never a group under 5.
      const why = await db.query<{ month: string; reason: string; people: number }>('SELECT month, reason, people FROM account_reasons ORDER BY month DESC, people DESC, reason');
      const months = [...new Set(why.map((r) => r.month))].slice(0, 12);
      const leaving = months.map((month) => ({ month, reasons: why.filter((r) => r.month === month && r.people >= leaveRules.reasons.hideUnder).map((r) => ({ reason: r.reason, people: r.people })), hidden: why.some((r) => r.month === month && r.people < leaveRules.reasons.hideUnder) }));
      return reply.send({ ok: true, ratings: summary, leaving });
    });
  };
}
