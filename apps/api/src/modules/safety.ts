import type { FastifyInstance } from 'fastify';
import { clearBetween, notify } from './notifications';
import { isId, newId, type AppealFiledPayload, type BlockPayload, type MyReport, type ReportFiledPayload, type ReportFrom } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { reportReason, safety, safetyOutcome } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { stopLivesFor } from './pub';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { award } from './points';
import type { OpResult } from './sync';
import { previewSpace, undoSpaceFor } from '../space-violations';
import { answerClosing, countedSince, preview, undo, violate } from '../violations';
import { countsOf, statusOf } from '../violation-status';
import { ruleHow, violations, type Track } from '@yuhshi/registers/violations';

export { activeLimit } from '../violations';

type Tx = Db;
const DAY = 24 * 60 * 60 * 1000;
const USER_ID = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;

/** Safety changes a phone may send through its outbox; each is checked and applied here, in the same transaction as its event. */
export const safetyOpTypes = ['report.filed', 'block.added', 'block.removed', 'appeal.filed'] as const;

export function isSafetyOp(type: string): boolean {
  return (safetyOpTypes as readonly string[]).includes(type);
}

/** True when either person blocked the other: no contact, and each is hidden from the other. */
export async function blockedEitherWay(db: Db, a: string, b: string): Promise<boolean> {
  const rows = await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b]);
  return rows.length > 0;
}

export async function resolvePerson(tx: Tx, p: { userId?: unknown; username?: unknown }): Promise<string | null> {
  if (typeof p.userId === 'string' && USER_ID.test(p.userId)) {
    return (await tx.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [p.userId]))[0]?.id ?? null;
  }
  if (typeof p.username === 'string') {
    const name = p.username.trim().replace(/^@/, '').toLowerCase();
    // Old usernames stay their owner's and still lead to them.
    return (await tx.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE name = $1', [name]))[0]?.owner_id ?? null;
  }
  return null;
}

const failed = (opId: string, message: string, code = 'invalid'): OpResult => ({ opId, state: 'failed', code, message });

/** Said when someone is named from content they take no part in (registers/safety.v1.json fromContent). */
export const NOT_TAKING_PART = "This person isn't taking part in this. To report them, use Report someone in Safety.";

/**
 * Who takes part in a piece of content (owner, 2026-12-11, registers/safety.v1.json fromContent): a video's creator
 * and anyone with a comment or reply showing on it (a comment waiting for approval counts when the creator reports,
 * since only they can see it); a YuhShi's two people. Returns the content's creator, or null when it can't be
 * reported from here. The reporter must be able to see the content.
 */
export async function takingPart(tx: Tx, reporterId: string, from: ReportFrom, target: string): Promise<{ owner: string | null; taking: boolean } | null> {
  if (from.kind === 'post') {
    if (!isId(from.id, 'video')) return null;
    const v = (await tx.query<{ owner_id: string; status: string }>('SELECT owner_id, status FROM video_posts WHERE id = $1', [from.id]))[0];
    if (!v || v.status === 'deleted') return null;
    if (target === v.owner_id) return { owner: v.owner_id, taking: true };
    const shown = reporterId === v.owner_id ? ['shown', 'waiting'] : ['shown'];
    const c = await tx.query('SELECT 1 FROM video_comments WHERE video_id = $1 AND user_id = $2 AND status = ANY($3) LIMIT 1', [from.id, target, shown]);
    return { owner: v.owner_id, taking: c.length > 0 };
  }
  if (from.kind === 'exchange') {
    if (!isId(from.id, 'exchange')) return null;
    const x = (await tx.query<{ asker_id: string; partner_id: string | null }>('SELECT asker_id, partner_id FROM exchanges WHERE id = $1', [from.id]))[0];
    if (!x || (x.asker_id !== reporterId && x.partner_id !== reporterId)) return null;
    return { owner: null, taking: target === x.asker_id || target === x.partner_id };
  }
  if (from.kind === 'meet') {
    // YuhMeet (MVP2): the person shown there, while they are shown.
    if (!isId(from.id, 'user')) return null;
    const u = (await tx.query<{ meet_visible: boolean }>('SELECT meet_visible FROM users WHERE id = $1', [from.id]))[0];
    if (!u?.meet_visible) return null;
    return { owner: from.id, taking: target === from.id };
  }
  return null;
}

/**
 * Checks a safety change and applies it. Returns a refusal, or null when the change may be written to the log.
 * Nobody is told whether a username exists: an unknown person is refused with the same words as a missing one.
 */
export async function applySafetyOp(ctx: AppContext, tx: Tx, userId: string, opId: string, type: string, subject: string, payload: Record<string, unknown>): Promise<OpResult | null> {
  const now = ctx.now();
  if (type === 'block.added' || type === 'block.removed') {
    if (!isId(subject, 'block')) return failed(opId, 'This change is not linked to a block.');
    const other = await resolvePerson(tx, payload as BlockPayload);
    if (!other) return failed(opId, "We couldn't find that person. Check the username.", 'notFound');
    if (other === userId) return failed(opId, "You can't block yourself.");
    if (type === 'block.added') {
      await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, other, now.toISOString()]);
      await clearBetween(tx, userId, other);
    } else {
      await tx.query('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_id = $2', [userId, other]);
    }
    payload.userId = other;
    delete payload.username;
    return null;
  }

  if (type === 'report.filed') {
    if (!isId(subject, 'report')) return failed(opId, 'This change is not linked to a report.');
    const p = payload as unknown as ReportFiledPayload;
    const reason = reportReason(String(p.reason ?? ''));
    if (!reason) return failed(opId, 'Choose why you are reporting this.');
    if (!(safety.subjectKinds as string[]).includes(String(p.subjectKind ?? ''))) return failed(opId, 'Choose what you are reporting.');
    if (p.note !== undefined && (typeof p.note !== 'string' || p.note.length > safety.noteMaxChars)) {
      return failed(opId, `Keep the note under ${safety.noteMaxChars} characters.`);
    }
    const target = await resolvePerson(tx, p);
    if (p.subjectKind === 'person' && !target) return failed(opId, "We couldn't find that person. Check the username.", 'notFound');
    if (target === userId) return failed(opId, "You can't report yourself. If you need help, Safety in Settings has it.");
    const subjectId = p.subjectKind === 'person' ? target : typeof p.subjectId === 'string' && /^[a-z]{2,4}_[0-9A-HJKMNP-TV-Z]{26}$/.test(p.subjectId) ? p.subjectId : null;
    if (!subjectId) return failed(opId, 'This report is not linked to anything.');
    // From content: only someone taking part in it, checked here whatever the phone showed.
    let from: ReportFrom | null = null;
    if (p.from !== undefined) {
      const f = p.from as Partial<ReportFrom> | null;
      const kinds = Object.keys(safety.fromContent.takingPart);
      if (!f || typeof f.kind !== 'string' || !kinds.includes(f.kind) || typeof f.id !== 'string') return failed(opId, 'This report is not linked to anything.');
      from = { kind: f.kind as ReportFrom['kind'], id: f.id };
      if (!target) return failed(opId, "We couldn't find that person. Check the username.", 'notFound');
      const part = await takingPart(tx, userId, from, target);
      if (!part) return failed(opId, 'This isn’t available any more. To report someone, use Report someone in Safety.', 'notFound');
      if (!part.taking) return failed(opId, NOT_TAKING_PART, 'notTakingPart');
      // Reporting the content itself names its creator; anyone else is reported as a person, with the content noted.
      if (p.subjectKind !== 'person' && !(p.subjectKind === from.kind && subjectId === from.id && target === part.owner)) {
        return failed(opId, 'This report is not linked to anything.');
      }
    }
    const recent = await tx.query<{ n: number | string }>('SELECT count(*) AS n FROM reports WHERE reporter_id = $1 AND created_at > $2', [userId, new Date(now.getTime() - 60 * 60 * 1000).toISOString()]);
    if (Number(recent[0]?.n ?? 0) >= safety.reportsPerHour) {
      return { opId, state: 'needs-attention', code: 'rateLimited', message: 'You have sent many reports this hour. We have them all; try again a little later.' };
    }
    await tx.query(
      `INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at, from_kind, from_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (id) DO NOTHING`,
      [subject, userId, target, p.subjectKind, subjectId, reason.id, p.note?.trim() || null, reason.queue, now.toISOString(), from?.kind ?? null, from?.id ?? null],
    );
    // Hidden from the reporter at once, before anyone looks at it.
    await tx.query('INSERT INTO hidden_items (user_id, subject_kind, subject_id, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [userId, p.subjectKind, subjectId, now.toISOString()]);
    if (target && p.subjectKind !== 'person') {
      await tx.query('INSERT INTO hidden_items (user_id, subject_kind, subject_id, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [userId, 'person', target, now.toISOString()]);
    }
    if (target && p.alsoBlock) {
      await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [userId, target, now.toISOString()]);
      await clearBetween(tx, userId, target);
    }
    payload.userId = target ?? undefined;
    payload.subjectId = subjectId;
    delete payload.username;
    return null;
  }

  if (type === 'appeal.filed') {
    if (!isId(subject, 'appeal')) return failed(opId, 'This change is not linked to an appeal.');
    const p = payload as unknown as AppealFiledPayload;
    if (p.note !== undefined && (typeof p.note !== 'string' || p.note.length > safety.appeals.noteMaxChars)) {
      return failed(opId, `Keep your appeal under ${safety.appeals.noteMaxChars} characters.`);
    }
    const d = (await tx.query<{ id: string; target_id: string | null; reported: boolean; decided_at: string | Date; rule: string; case_id: string | null }>(
      'SELECT d.id, d.target_id, d.decided_at, d.rule, d.case_id, EXISTS (SELECT 1 FROM reports r WHERE r.reporter_id = $2 AND (r.decision_id = d.id OR r.id = d.report_id)) AS reported FROM decisions d WHERE d.id = $1',
      [String(p.decisionId ?? ''), userId],
    ))[0];
    // Only the person a decision is about, or someone who reported it, may appeal it. A copyright notice is answered with a counter-notice.
    if (!d || d.case_id || (d.target_id !== userId && !d.reported)) return failed(opId, 'There is no decision to appeal here.', 'notFound');
    if (now.getTime() > new Date(d.decided_at).getTime() + safety.appeals.days * DAY) {
      return failed(opId, `Appeals are open for ${safety.appeals.days} days after a decision. If something is still wrong, report it again.`);
    }
    const dup = await tx.query('SELECT 1 FROM appeals WHERE decision_id = $1 AND appellant_id = $2', [d.id, userId]);
    if (dup.length) return failed(opId, 'You already appealed this decision. A different reviewer is looking at it.', 'conflict');
    await tx.query('INSERT INTO appeals (id, decision_id, appellant_id, note, created_at) VALUES ($1, $2, $3, $4, $5)', [subject, d.id, userId, p.note?.trim() || null, now.toISOString()]);
    return null;
  }
  return failed(opId, 'This kind of change is not known.');
}

const PUBLIC: Record<string, string> = {
  comment: 'SELECT words FROM video_comments WHERE id = $1',
  post: "SELECT concat_ws(E'\\n', title, description) AS words FROM video_posts WHERE id = $1",
  'kin-post': 'SELECT body AS words FROM kin_posts WHERE id = $1', 'kin-reply': 'SELECT body AS words FROM kin_replies WHERE id = $1',
  'space-post': 'SELECT body AS words FROM yuh_space_posts WHERE id = $1', 'space-discussion': "SELECT concat_ws(E'\\n', title, body) AS words FROM yuh_space_discussions WHERE id = $1", 'space-reply': 'SELECT body AS words FROM yuh_space_replies WHERE id = $1', 'space-message': 'SELECT body AS words FROM yuh_space_messages WHERE id = $1',
  pub: 'SELECT words FROM pub_chat WHERE id = $1', 'app-review': 'SELECT words FROM store_reviews WHERE id = $1',
};
type Reported = { id: string; status: string; reporter_id: string; target_id: string | null; subject_kind: string; subject_id: string | null; from_kind: string | null };
/** Whose violation it is and what it was: an ad belongs to its business, and is told to the business's owner. */
async function aboutOf(db: Tx, r: Reported): Promise<{ userId: string; orgId: string | null; what: string; subjectId: string | null }> {
  if (r.subject_kind === 'ad' && r.subject_id) {
    const o = (await db.query<{ id: string; owner_id: string }>('SELECT o.id, o.owner_id FROM ads a JOIN orgs o ON o.id = a.org_id WHERE a.id = $1', [r.subject_id]))[0];
    if (o) return { userId: o.owner_id, orgId: o.id, what: 'ad', subjectId: r.subject_id };
  }
  // Someone reported for what they wrote under a video: commenting is what is switched off first.
  if (r.subject_kind === 'person') return { userId: r.target_id!, orgId: null, what: r.from_kind === 'post' ? 'comment' : r.from_kind === 'exchange' ? 'exchange' : 'person', subjectId: null };
  return { userId: r.target_id!, orgId: null, what: r.subject_kind, subjectId: r.subject_id };
}

function iso(v: string | Date | null | undefined): string | undefined {
  return v ? new Date(v).toISOString() : undefined;
}

function appealView(a: { a_status: string | null; a_outcome: string | null } | undefined) {
  if (!a?.a_status) return undefined;
  const words = a.a_outcome ? safety.appeals.outcomes.find((o) => o.id === a.a_outcome)?.words.en : undefined;
  return { status: a.a_status as 'open' | 'decided', outcome: a.a_outcome ?? undefined, words };
}

export function safetyModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // Members: the people they blocked.
    app.get('/v1/blocks', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ id: string; display_name: string | null; username: string | null; created_at: string | Date }>(
        `SELECT u.id, u.display_name, n.name AS username, b.created_at FROM blocks b JOIN users u ON u.id = b.blocked_id
           LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`,
        [userId],
      );
      return reply.send({ ok: true, blocked: rows.map((r) => ({ userId: r.id, displayName: r.display_name, username: r.username, blockedAt: iso(r.created_at) })) });
    });

    // Members: their own reports and what happened. Never who reviewed them.
    app.get('/v1/reports', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const rows = await ctx.db.query<{ id: string; reason: string; subject_kind: string; status: string; created_at: string | Date; decision_id: string | null; outcome: string | null; decided_at: string | Date | null; a_status: string | null; a_outcome: string | null }>(
        `SELECT r.id, r.reason, r.subject_kind, r.status, r.created_at, r.decision_id, d.outcome, d.decided_at, a.status AS a_status, a.outcome AS a_outcome
           FROM reports r LEFT JOIN decisions d ON d.id = r.decision_id
           LEFT JOIN appeals a ON a.decision_id = d.id AND a.appellant_id = r.reporter_id
          WHERE r.reporter_id = $1 ORDER BY r.created_at DESC LIMIT 100`,
        [userId],
      );
      const reports: MyReport[] = rows.map((r) => ({
        id: r.id,
        reason: r.reason,
        subjectKind: r.subject_kind,
        status: r.status as MyReport['status'],
        outcome: r.outcome ?? undefined,
        words: r.outcome ? safetyOutcome(r.outcome)?.forReporter.en : undefined,
        createdAt: iso(r.created_at)!,
        decidedAt: iso(r.decided_at),
        decisionId: r.decision_id ?? undefined,
        appealUntil: r.decided_at ? new Date(new Date(r.decided_at).getTime() + safety.appeals.days * DAY).toISOString() : undefined,
        appeal: appealView(r),
      }));
      return reply.send({ ok: true, reports });
    });

    // Members: how their account stands (registers/violations.v1.json): every decision about them with its rule, what is
    // off and until when, what counts now, and how to appeal. Never who reported or who decided.
    app.get('/v1/me/decisions', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      return reply.header('cache-control', 'no-store').send({ ok: true, ...(await statusOf(ctx.db, userId, ctx.now())) });
    });
    // The window about a new decision was read, so it doesn't come again on another device.
    app.post<{ Params: { id: string } }>('/v1/me/decisions/:id/seen', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      await ctx.db.query('UPDATE decisions SET seen_at = $3 WHERE id = $1 AND target_id = $2 AND seen_at IS NULL', [req.params.id, userId, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    // The short lesson: the rule read and its question answered takes the first warning away, once in 12 months.
    app.post<{ Params: { id: string }; Body: { answer?: unknown } }>('/v1/me/decisions/:id/learned', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const now = ctx.now();
      return ctx.db.transaction(async (tx) => {
        await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const d = (await statusOf(tx, userId, now)).decisions.find((x) => x.id === req.params.id);
        if (!d?.lesson) return fail(reply, 'conflict', 'This warning can’t be cleared with the lesson.');
        if (req.body?.answer !== 'breaks') return fail(reply, 'invalid', 'That one is fine. Look at the rule and try again.', { field: 'answer' });
        await tx.query('UPDATE decisions SET learned_at = $2, until = NULL WHERE id = $1', [d.id, now.toISOString()]);
        return reply.send({ ok: true, ...(await statusOf(tx, userId, now)) });
      });
    });

    // Staff (role "safety"): the review queue, urgent first then oldest first. Reviewers never see who reported.
    app.get('/internal/v1/safety/queue', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const rows = await ctx.db.query<{ id: string; queue: string; reason: string; subject_kind: string; subject_id: string | null; note: string | null; created_at: string | Date; target_id: string | null; display_name: string | null; username: string | null; reporter_id: string; earlier: number | string; from_kind: string | null; from_id: string | null }>(
        `SELECT r.id, r.queue, r.reason, r.subject_kind, r.subject_id, r.note, r.created_at, r.target_id, r.reporter_id, r.from_kind, r.from_id,
                u.display_name, n.name AS username,
                (SELECT count(*) FROM decisions d WHERE d.target_id = r.target_id AND d.outcome <> 'no-breach' AND d.reversed_at IS NULL AND d.decided_at > $1) AS earlier
           FROM reports r LEFT JOIN users u ON u.id = r.target_id
           LEFT JOIN usernames n ON n.owner_id = r.target_id AND n.status = 'current'
          WHERE r.status = 'open'
          ORDER BY CASE r.queue WHEN 'urgent' THEN 0 ELSE 1 END, r.created_at LIMIT 100`,
        [countedSince(ctx.now())],
      );
      const now = ctx.now().getTime();
      const counts = new Map<string, Partial<Record<Track, number>>>();
      for (const id of new Set(rows.map((r) => r.target_id).filter((x): x is string => Boolean(x)))) counts.set(id, await countsOf(ctx.db, id, ctx.now()));
      // What anyone could read, so the reviewer reads it too; a private message opens only by hand, and every look is recorded.
      const said = new Map<string, string>();
      for (const r of rows) if (r.subject_id && PUBLIC[r.subject_kind]) {
        const x = (await ctx.db.query<{ words: string | null }>(PUBLIC[r.subject_kind]!, [r.subject_id]))[0]?.words;
        if (x) said.set(r.id, x);
      }
      const items = rows
        .filter((r) => r.reporter_id !== me && r.target_id !== me)
        .map((r) => {
          const hours = safety.queues[r.queue as keyof typeof safety.queues]?.firstLookHours ?? 24;
          const due = new Date(r.created_at).getTime() + hours * 60 * 60 * 1000;
          return {
            id: r.id,
            queue: r.queue,
            reason: r.reason,
            subjectKind: r.subject_kind,
            subjectId: r.subject_id,
            note: r.note,
            words: said.get(r.id) ?? null,
            // Reported from a video or a YuhShi: where the reviewer looks first.
            from: r.from_kind && r.from_id ? { kind: r.from_kind, id: r.from_id } : null,
            reportedAt: iso(r.created_at),
            overdue: now > due,
            person: r.target_id ? { userId: r.target_id, displayName: r.display_name, username: r.username, earlierDecisions: Number(r.earlier), counts: counts.get(r.target_id) ?? {} } : null,
          };
        });
      return reply.send({ ok: true, me, items });
    });

    // Staff: decide a report. The reporter and the person affected are told in plain words; both may appeal.
    app.post<{ Params: { id: string }; Body: { outcome?: unknown; rule?: unknown } }>('/internal/v1/safety/reports/:id/decide', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      // "violation": what follows comes from the count (registers/violations.v1.json), never from who decides.
      const asked = String(req.body?.outcome ?? '');
      const chosen = asked === 'violation' ? null : safetyOutcome(asked);
      if (chosen === undefined) return fail(reply, 'invalid', 'Choose an outcome.', { field: 'outcome' });
      // The rule is chosen from the register, never typed, so every person reads it in their own language.
      const rule = String(req.body?.rule ?? '');
      if (!safety.guidelines.some((g) => g.id === rule)) return fail(reply, 'invalid', 'Choose the Community Guidelines rule.', { field: 'rule' });
      let live: Parameters<typeof stopLivesFor>[1] | null = null;
      const sent = await ctx.db.transaction(async (tx) => {
        const r = (await tx.query<Reported>('SELECT id, status, reporter_id, target_id, subject_kind, subject_id, from_kind FROM reports WHERE id = $1 FOR UPDATE', [req.params.id]))[0];
        if (!r) return fail(reply, 'notFound', 'There is no such report.');
        if (r.reporter_id === me || r.target_id === me) return fail(reply, 'forbidden', 'Someone else must decide a report about you or from you.');
        if (r.status !== 'open') return fail(reply, 'conflict', 'This report is already decided.');
        if ((!chosen || chosen.affects === 'person') && !r.target_id) return fail(reply, 'invalid', 'This report is not about a person.', { field: 'outcome' });
        const now = ctx.now();
        let id: string;
        let until: string | null;
        let outcome: string;
        if (r.target_id && (!chosen || chosen.id === 'content-removed' || chosen.id === 'removal')) {
          const about = await aboutOf(tx, r);
          const done = await violate(tx as unknown as Db, { ...about, rule, by: me, reportId: r.id, uncounted: chosen?.id === 'content-removed', close: chosen?.id === 'removal' }, now);
          ({ id, until, outcome } = done);
        } else {
          id = newId('decision', now.getTime());
          outcome = chosen!.id;
          until = chosen!.days ? new Date(now.getTime() + chosen!.days * DAY).toISOString() : null;
          await tx.query('INSERT INTO decisions (id, report_id, reviewer_id, target_id, outcome, rule, decided_at, until) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, r.id, me, r.target_id, outcome, rule, now.toISOString(), until]);
          if (r.target_id && outcome !== 'no-breach') await notify(tx as unknown as Db, { userId: r.target_id, kind: 'violation', subject: id, now });
        }
        // Everyone who reported the same thing gets the same answer, and it counts once for the person who made it.
        const same = r.subject_kind === 'person' || !r.subject_id ? [] : await tx.query<{ id: string; reporter_id: string }>("SELECT id, reporter_id FROM reports WHERE subject_kind = $1 AND subject_id = $2 AND target_id IS NOT DISTINCT FROM $3 AND status = 'open' AND id <> $4 AND reporter_id <> $5", [r.subject_kind, r.subject_id, r.target_id, r.id, me]);
        for (const x of [r, ...same]) {
          await tx.query("UPDATE reports SET status = 'decided', decision_id = $2 WHERE id = $1", [x.id, id]);
          // A confirmed report earns the reporter YuhPoints, at most 5 a month, spending only (owner, 2026-12-16).
          if (outcome !== 'no-breach') await award(tx as unknown as Db, x.reporter_id, 'report-confirmed', x.id, now);
        }
        await appendToStream(tx, r.id, {
          id: newId('event', now.getTime()),
          type: 'moderation.decided',
          occurredAt: now.toISOString(),
          actor: { kind: 'server', id: 'yuhsafe' },
          subject: r.id,
          payload: { decisionId: id, outcome, rule, until },
        });
        live = { outcome: chosen === null || chosen.id === 'content-removed' ? (['suspension', 'removal'].includes(outcome) ? outcome : 'content-removed') : outcome, targetId: r.target_id, subjectKind: r.subject_kind, subjectId: r.subject_id ?? '' };
        return { ok: true as const, decisionId: id, until, outcome };
      });
      // Refused above: the reply is already sent.
      if (!('ok' in sent)) return sent;
      // What is live stops at the same moment, here and everywhere it goes out.
      if (live) await stopLivesFor(ctx, live);
      return reply.send(sent);
    });

    // Staff: what a violation of each rule would bring this person now, so the reviewer sees what they will read.
    app.get<{ Params: { id: string } }>('/internal/v1/safety/reports/:id/brings', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const r = (await ctx.db.query<Reported>('SELECT id, status, reporter_id, target_id, subject_kind, subject_id, from_kind FROM reports WHERE id = $1', [req.params.id]))[0];
      if (!r?.target_id || r.reporter_id === me || r.target_id === me) return fail(reply, 'notFound', 'There is no such report.');
      const about = await aboutOf(ctx.db, r);
      const brings: Record<string, unknown> = {};
      const forSpace = await previewSpace(ctx.db, about, ctx.now());
      for (const g of safety.guidelines) brings[g.id] = { ...(about.what === 'space' ? { itself: true } : await preview(ctx.db, { ...about, rule: g.id }, ctx.now())), ...(forSpace && ruleHow(g.id).how !== 'care' ? { space: forSpace(g.id) } : {}) };
      return reply.send({ ok: true, brings });
    });

    // Staff: accounts a colleague asked to close. Never one's own; a no leaves the account paused for its 30 days.
    app.get('/internal/v1/safety/closings', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const rows = await ctx.db.query<{ id: string; rule: string; what: string | null; decided_at: string | Date; target_id: string; display_name: string | null; username: string | null; earlier: number }>(
        `SELECT d.id, d.rule, d.what, d.decided_at, d.target_id, u.display_name, n.name AS username,
                (SELECT count(*)::int FROM decisions e WHERE e.target_id = d.target_id AND e.id <> d.id AND e.number IS NOT NULL AND e.reversed_at IS NULL AND e.decided_at > $2) AS earlier
           FROM decisions d JOIN users u ON u.id = d.target_id LEFT JOIN usernames n ON n.owner_id = d.target_id AND n.status = 'current'
          WHERE d.closing = 'asked' AND d.reversed_at IS NULL AND d.reviewer_id <> $1 AND d.target_id <> $1 ORDER BY d.decided_at LIMIT 100`,
        [me, countedSince(ctx.now())],
      );
      return reply.send({ ok: true, items: rows.map((r) => ({ id: r.id, rule: r.rule, what: r.what, askedAt: iso(r.decided_at), earlier: r.earlier, person: { userId: r.target_id, displayName: r.display_name, username: r.username } })) });
    });
    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/internal/v1/safety/closings/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      if (typeof req.body?.yes !== 'boolean') return fail(reply, 'invalid', 'Choose close it or keep it paused.', { field: 'yes' });
      const yes = req.body.yes;
      const said = await ctx.db.transaction((tx) => answerClosing(tx as unknown as Db, req.params.id, me, yes, ctx.now()));
      if (said === 'own') return fail(reply, 'forbidden', 'A second person has to agree to close an account.');
      if (said === 'gone') return fail(reply, 'conflict', 'This is already answered.');
      return reply.send({ ok: true });
    });

    // Staff: open appeals, oldest first; each shows only to reviewers who did not make the decision.
    app.get('/internal/v1/safety/appeals', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const rows = await ctx.db.query<{ id: string; note: string | null; created_at: string | Date; outcome: string; rule: string; reason: string | null; reviewer_id: string; second_by: string | null; what: string | null; appellant_id: string; target_id: string | null }>(
        `SELECT a.id, a.note, a.created_at, d.outcome, d.rule, r.reason, d.reviewer_id, d.second_by, d.what, a.appellant_id, d.target_id
           FROM appeals a JOIN decisions d ON d.id = a.decision_id LEFT JOIN reports r ON r.id = d.report_id
          WHERE a.status = 'open' ORDER BY a.created_at LIMIT 100`,
      );
      const items = rows
        .filter((r) => r.reviewer_id !== me && r.second_by !== me && r.appellant_id !== me && r.target_id !== me)
        .map((r) => ({ id: r.id, note: r.note, appealedAt: iso(r.created_at), outcome: r.outcome, rule: r.rule, reason: r.reason, what: r.what, overdue: ctx.now().getTime() > new Date(r.created_at).getTime() + violations.appealHours * 3_600_000, by: r.appellant_id === r.target_id ? 'person' : 'reporter' }));
      return reply.send({ ok: true, items });
    });

    // Staff: decide an appeal. Always a different reviewer from the original decision (Community Guidelines).
    app.post<{ Params: { id: string }; Body: { outcome?: unknown } }>('/internal/v1/safety/appeals/:id/decide', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'safety');
      if (!me) return reply;
      const outcome = String(req.body?.outcome ?? '');
      if (!safety.appeals.outcomes.some((o) => o.id === outcome)) return fail(reply, 'invalid', 'Choose upheld or overturned.', { field: 'outcome' });
      return ctx.db.transaction(async (tx) => {
        const a = (await tx.query<{ id: string; status: string; decision_id: string; reviewer_id: string; second_by: string | null; appellant_id: string; target_id: string | null }>(
          'SELECT a.id, a.status, a.decision_id, d.reviewer_id, d.second_by, a.appellant_id, d.target_id FROM appeals a JOIN decisions d ON d.id = a.decision_id WHERE a.id = $1 FOR UPDATE',
          [req.params.id],
        ))[0];
        if (!a) return fail(reply, 'notFound', 'There is no such appeal.');
        if (a.reviewer_id === me || a.second_by === me) return fail(reply, 'forbidden', 'A different reviewer must look at this appeal.');
        if (a.appellant_id === me || a.target_id === me) return fail(reply, 'forbidden', 'Someone else must decide an appeal about you.');
        if (a.status !== 'open') return fail(reply, 'conflict', 'This appeal is already decided.');
        const now = ctx.now();
        await tx.query("UPDATE appeals SET status = 'decided', outcome = $2, reviewer_id = $3, decided_at = $4 WHERE id = $1", [a.id, outcome, me, now.toISOString()]);
        // Overturned for the person affected: it no longer counts, everything is on again and what was taken away is back.
        if (outcome === 'overturned' && a.appellant_id === a.target_id) {
          await undo(tx as unknown as Db, a.decision_id, me, now);
        }
        // Overturned for the person who reported: the report goes back to the queue for a new decision.
        if (outcome === 'overturned' && a.appellant_id !== a.target_id) {
          await tx.query('UPDATE decisions SET reversed_at = $2 WHERE id = $1', [a.decision_id, now.toISOString()]);
          await undoSpaceFor(tx as unknown as Db, a.decision_id, now);
          await tx.query("UPDATE reports SET status = 'open' WHERE decision_id = $1", [a.decision_id]);
        }
        await appendToStream(tx, a.id, {
          id: newId('event', now.getTime()),
          type: 'appeal.decided',
          occurredAt: now.toISOString(),
          actor: { kind: 'server', id: 'yuhsafe' },
          subject: a.id,
          payload: { decisionId: a.decision_id, outcome },
        });
        await notify(tx as unknown as Db, { userId: a.appellant_id, kind: 'appeal-answered', subject: a.id, now });
        return reply.send({ ok: true });
      });
    });
  };
}
