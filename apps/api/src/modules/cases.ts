import { violate } from '../violations';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { cases, type CaseKind } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * YuhSafe cases from outside the in-app reports (registers/cases.v1.json): mail to safety@, appeals@,
 * lawenforcement@ and copyright@; copyright notices and counter-notices; trademark claims; brand reports; and
 * usernames held for look-alike review. Every case is decided by a person with the case's role, never by the
 * person the case is about, and each kind's actions follow from its outcome.
 */
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const KINDS = cases.kinds as Record<CaseKind, { role: 'safety' | 'legal'; dueHours: number; outcomes: readonly string[]; keptDays: number; needs?: readonly string[]; urgentWords?: readonly string[]; restoreAfterBusinessDays?: number }>;
const FORM_KINDS = ['copyright-notice', 'trademark-claim', 'brand-report'] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const TEXT_MAX = 20_000;
type Fields = Record<string, string | boolean>;

export function isUrgent(kind: CaseKind, text: string): boolean {
  const words = KINDS[kind].urgentWords ?? [];
  const lower = text.toLowerCase();
  return words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower));
}

/** Adds `days` business days (Monday to Friday) to a date. */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left -= 1;
  }
  return d;
}

/** What a form or counter-notice is missing, by field name. Statements must be ticked, text must be filled. */
export function missingFields(kind: CaseKind, f: Fields): string[] {
  return (KINDS[kind].needs ?? []).filter((n) => {
    const v = f[n];
    if (n === 'email') return typeof v !== 'string' || !EMAIL.test(v.trim());
    if (['goodFaith', 'accurate', 'mistake', 'consent'].includes(n)) return v !== true;
    return typeof v !== 'string' || !v.trim();
  });
}

export async function openCase(
  db: Db,
  now: Date,
  c: { kind: CaseKind; source: 'mail' | 'form' | 'app' | 'system'; subjectUserId?: string | null; subjectRef?: string | null; filedBy?: string | null; email?: string | null; body: Record<string, unknown>; urgent?: boolean },
): Promise<string> {
  const k = KINDS[c.kind];
  const id = newId('case', now.getTime());
  const urgent = c.urgent ?? false;
  const due = new Date(now.getTime() + (urgent ? Math.min(k.dueHours, 4) : k.dueHours) * HOUR);
  await db.query(
    `INSERT INTO cases (id, kind, source, queue, subject_user_id, subject_ref, filed_by, contact_email, body, created_at, due_at, delete_after)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [id, c.kind, c.source, urgent ? 'urgent' : 'normal', c.subjectUserId ?? null, c.subjectRef ?? null, c.filedBy ?? null, c.email?.trim().toLowerCase() ?? null, JSON.stringify(c.body), now.toISOString(), due.toISOString(), new Date(now.getTime() + k.keptDays * DAY).toISOString()],
  );
  return id;
}

/** Finds the member a form points at: a username (with or without @) or an app link to a person. Never says which. */
async function subjectFrom(db: Db, where: string): Promise<string | null> {
  const name = where.match(/@([a-z0-9._]{3,30})/i)?.[1] ?? where.match(/^([a-z0-9._]{3,30})$/i)?.[1] ?? where.match(/\/people\/(usr_[0-9A-HJKMNP-TV-Z]{26})/)?.[1];
  if (!name) return null;
  if (name.startsWith('usr_')) return (await db.query<{ id: string }>('SELECT id FROM users WHERE id = $1', [name]))[0]?.id ?? null;
  return (await db.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE name = $1', [name.toLowerCase()]))[0]?.owner_id ?? null;
}

/** True when a staff member signed the case themselves or the case is about them. */
const about = (row: { subject_user_id: string | null; filed_by: string | null }, staffId: string) => row.subject_user_id === staffId || row.filed_by === staffId;

/** Copyright: withhold the member's named photo (kept unseen so a counter-notice can put it back) and record a decision they can see and answer. */
async function removeForCopyright(db: Db, now: Date, caseRow: { id: string; subject_user_id: string | null; subject_ref: string | null }, reviewerId: string) {
  if (!caseRow.subject_user_id) return;
  const photoId = caseRow.subject_ref?.match(/pho_[0-9A-HJKMNP-TV-Z]{26}/)?.[0];
  if (photoId) await db.query("UPDATE profile_photos SET status = 'withheld', withheld_case = $3 WHERE id = $1 AND user_id = $2 AND status = 'shown'", [photoId, caseRow.subject_user_id, caseRow.id]);
  // Copyright counts on its own (registers/violations.v1.json tracks.copyright), and a counter-notice takes it back.
  await db.transaction((tx) => violate(tx as unknown as Db, { userId: caseRow.subject_user_id!, rule: 'intellectual-property', what: photoId ? 'photo' : 'post', subjectId: photoId ?? null, by: reviewerId, caseId: caseRow.id, already: true }, now));
}

/** Upheld copyright removals for a member within the register's window (repeat infringers, G6). */
export async function copyrightStrikes(db: Db, userId: string, now: Date): Promise<number> {
  const since = new Date(now.getTime() - cases.repeatInfringers.countWithinDays * DAY).toISOString();
  const r = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM decisions WHERE target_id = $1 AND case_id IS NOT NULL AND number IS NOT NULL AND rule = 'intellectual-property' AND reversed_at IS NULL AND decided_at > $2",
    [userId, since],
  );
  return r[0]?.n ?? 0;
}

/**
 * Timed actions, safe to run twice (hourly): counter-notices whose wait has passed put the content back unless
 * the claimant went to court; withheld photos with no counter-notice are deleted after 120 days; cases past
 * their keeping period are deleted.
 */
export async function caseTimers(ctx: AppContext): Promise<{ restored: number; deleted: number }> {
  const now = ctx.now();
  let restored = 0;
  for (const c of await ctx.db.query<{ id: string; body: { notice?: string } }>("SELECT id, body FROM cases WHERE kind = 'counter-notice' AND outcome = 'restore-after-wait' AND act_at <= $1", [now.toISOString()])) {
    const notice = c.body.notice;
    if (notice) {
      const court = await ctx.db.query("SELECT 1 FROM cases WHERE kind = 'counter-notice' AND body->>'notice' = $1 AND outcome = 'claimant-went-to-court'", [notice]);
      if (!court.length) {
        const r = await ctx.db.query("UPDATE profile_photos SET status = 'shown', withheld_case = NULL WHERE withheld_case = $1 AND status = 'withheld' RETURNING 1", [notice]);
        await ctx.db.query("UPDATE decisions SET reversed_at = $2 WHERE case_id = $1 AND reversed_at IS NULL", [notice, now.toISOString()]);
        restored += r.length;
      }
    }
    await ctx.db.query('UPDATE cases SET act_at = NULL WHERE id = $1', [c.id]);
  }
  const old = new Date(now.getTime() - 120 * DAY).toISOString();
  let deleted = 0;
  for (const p of await ctx.db.query<{ id: string; file_key: string | null; sizes: string | null }>(
    `SELECT p.id, p.file_key, p.sizes FROM profile_photos p JOIN cases c ON c.id = p.withheld_case
      WHERE p.status = 'withheld' AND c.decided_at < $1
        AND NOT EXISTS (SELECT 1 FROM cases k WHERE k.kind = 'counter-notice' AND k.body->>'notice' = c.id)`,
    [old],
  )) {
    if (p.file_key) for (const w of (p.sizes ?? '').split(',').filter(Boolean)) await ctx.files.remove(`${p.file_key}${w}.webp`);
    await ctx.db.query('DELETE FROM profile_photos WHERE id = $1', [p.id]);
    deleted += 1;
  }
  await ctx.db.query("DELETE FROM cases WHERE delete_after < $1 AND status = 'decided' AND id NOT IN (SELECT case_id FROM name_holds) AND id NOT IN (SELECT case_id FROM decisions WHERE case_id IS NOT NULL) AND id NOT IN (SELECT withheld_case FROM profile_photos WHERE withheld_case IS NOT NULL)", [now.toISOString()]);
  return { restored, deleted };
}

export function casesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    // Mail from the email partner, signed with the inbound secret kept in the vault. Unknown addresses are dropped.
    app.post<{ Body: { to?: unknown; from?: unknown; subject?: unknown; text?: unknown; attachments?: unknown } }>('/internal/v1/mail/inbound', { bodyLimit: 256 * 1024 }, async (req, reply) => {
      const secret = await ctx.vault.get('mail-inbound-secret');
      const given = String(req.headers['x-yuhshi-signature'] ?? '');
      const expected = secret ? createHmac('sha256', secret).update(JSON.stringify(req.body ?? {})).digest('hex') : '';
      if (!secret || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return fail(reply, 'notFound', 'There is nothing here.');
      const b = req.body ?? {};
      const to = String(b.to ?? '').trim().toLowerCase();
      const kind = (cases.mail.addresses as Record<string, CaseKind>)[to];
      if (!kind) return reply.status(202).send({ ok: true });
      const from = String(b.from ?? '').trim().toLowerCase().slice(0, 320);
      const subject = String(b.subject ?? '').slice(0, 300);
      const text = String(b.text ?? '').slice(0, TEXT_MAX);
      const attachments = Array.isArray(b.attachments) ? b.attachments.length : Number(b.attachments) || 0;
      const id = await openCase(ctx.db, ctx.now(), { kind, source: 'mail', email: EMAIL.test(from) ? from : null, body: { to, subject, text, attachments }, urgent: isUrgent(kind, `${subject} ${text}`) });
      return reply.status(202).send({ ok: true, caseId: id });
    });

    // Copyright, trademark and brand notices. Open to everyone (rights holders may not have an account); the
    // answer never says whether the place named exists.
    app.post<{ Body: Record<string, unknown> }>('/v1/legal/notices', async (req, reply) => {
      const b = req.body ?? {};
      const kind = String(b.kind ?? '') as (typeof FORM_KINDS)[number];
      if (!(FORM_KINDS as readonly string[]).includes(kind)) return fail(reply, 'invalid', 'Choose what you are reporting.', { field: 'kind' });
      const f: Fields = {};
      for (const [k, v] of Object.entries(b)) if (typeof v === 'string') f[k] = v.slice(0, 4000);
      else if (typeof v === 'boolean') f[k] = v;
      const missing = missingFields(kind, f);
      if (missing.length) return fail(reply, 'invalid', 'Some details are missing.', { field: missing[0]! });
      const now = ctx.now();
      const email = String(f.email).trim().toLowerCase();
      const today = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM cases WHERE contact_email = $1 AND created_at > $2', [email, new Date(now.getTime() - DAY).toISOString()]);
      if ((today[0]?.n ?? 0) >= cases.forms.perEmailPerDay) return fail(reply, 'rateLimited', 'You have sent several notices today. We will read them all; send more tomorrow.');
      const where = String(f.where ?? '');
      const subject = where ? await subjectFrom(ctx.db, where) : null;
      const { email: _e, kind: _k, ...body } = f;
      const id = await openCase(ctx.db, now, { kind, source: 'form', subjectUserId: subject, subjectRef: where.slice(0, 500) || null, email, body });
      return reply.status(201).send({ ok: true, caseId: id, dueBy: new Date(now.getTime() + KINDS[kind].dueHours * HOUR).toISOString() });
    });

    // A member answers a copyright removal about them (counter-notice).
    app.post<{ Body: Record<string, unknown> }>('/v1/legal/counter-notices', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const b = req.body ?? {};
      const decisionId = String(b.decisionId ?? '');
      const d = (await ctx.db.query<{ case_id: string | null }>("SELECT case_id FROM decisions WHERE id = $1 AND target_id = $2 AND rule = 'intellectual-property' AND reversed_at IS NULL", [decisionId, userId]))[0];
      if (!d?.case_id) return fail(reply, 'notFound', 'There is nothing here.');
      const f: Fields = { where: decisionId };
      for (const k of ['name', 'email', 'signature', 'explanation']) if (typeof b[k] === 'string') f[k] = (b[k] as string).slice(0, 4000);
      for (const k of ['mistake', 'consent']) if (typeof b[k] === 'boolean') f[k] = b[k] as boolean;
      const missing = missingFields('counter-notice', f);
      if (missing.length) return fail(reply, 'invalid', 'Some details are missing.', { field: missing[0]! });
      const open = await ctx.db.query("SELECT id FROM cases WHERE kind = 'counter-notice' AND body->>'notice' = $1", [d.case_id]);
      if (open.length) return reply.send({ ok: true, caseId: (open[0] as { id: string }).id });
      const { email, ...rest } = f;
      const id = await openCase(ctx.db, ctx.now(), { kind: 'counter-notice', source: 'app', subjectUserId: userId, filedBy: userId, email: String(email), body: { ...rest, notice: d.case_id } });
      return reply.status(201).send({ ok: true, caseId: id });
    });

    // Staff: open cases for the reviewer's roles, urgent first then the soonest due. Never cases about themselves.
    app.get<{ Querystring: { role?: string } }>('/internal/v1/cases', async (req, reply) => {
      const role = req.query.role === 'legal' ? 'legal' : 'safety';
      const staffId = await requireStaffRole(ctx, req, reply, role);
      if (!staffId) return reply;
      const kinds = (Object.keys(KINDS) as CaseKind[]).filter((k) => KINDS[k].role === role);
      const rows = await ctx.db.query<{ id: string; kind: CaseKind; source: string; queue: string; subject_user_id: string | null; subject_ref: string | null; filed_by: string | null; contact_email: string | null; body: Record<string, unknown>; created_at: string | Date; due_at: string | Date }>(
        `SELECT id, kind, source, queue, subject_user_id, subject_ref, filed_by, contact_email, body, created_at, due_at FROM cases
          WHERE status = 'open' AND kind = ANY($1) ORDER BY (queue = 'urgent') DESC, due_at ASC LIMIT 100`,
        [kinds],
      );
      const now = ctx.now().getTime();
      const items = [];
      for (const r of rows.filter((x) => !about(x, staffId))) {
        const strikes = r.kind === 'copyright-notice' && r.subject_user_id ? await copyrightStrikes(ctx.db, r.subject_user_id, ctx.now()) : 0;
        items.push({
          id: r.id,
          kind: r.kind,
          source: r.source,
          urgent: r.queue === 'urgent',
          overdue: new Date(r.due_at).getTime() < now,
          receivedAt: new Date(r.created_at).toISOString(),
          dueAt: new Date(r.due_at).toISOString(),
          // The member is named only by whether one was found; reviewers open the account from the case.
          memberFound: !!r.subject_user_id,
          where: r.subject_ref,
          contact: r.contact_email,
          details: r.body,
          outcomes: KINDS[r.kind].outcomes,
          repeatInfringer: strikes + 1 >= cases.repeatInfringers.strikes,
        });
      }
      return reply.send({ ok: true, items });
    });

    app.post<{ Params: { id: string }; Body: { outcome?: unknown; note?: unknown } }>('/internal/v1/cases/:id/decide', async (req, reply) => {
      const row = (await ctx.db.query<{ id: string; kind: CaseKind; status: string; subject_user_id: string | null; subject_ref: string | null; filed_by: string | null; body: Record<string, unknown> }>('SELECT id, kind, status, subject_user_id, subject_ref, filed_by, body FROM cases WHERE id = $1', [req.params.id]))[0];
      const role = row ? KINDS[row.kind].role : 'safety';
      const staffId = await requireStaffRole(ctx, req, reply, role);
      if (!staffId) return reply;
      if (!row || row.status !== 'open') return fail(reply, 'notFound', 'There is nothing here.');
      if (about(row, staffId)) return fail(reply, 'forbidden', 'This case is about you, so someone else decides it.');
      const outcome = String(req.body?.outcome ?? '');
      if (!KINDS[row.kind].outcomes.includes(outcome)) return fail(reply, 'invalid', 'Choose one of the outcomes for this kind of case.', { field: 'outcome' });
      const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 2000) : null;
      const now = ctx.now();
      let actAt: string | null = null;
      if (row.kind === 'copyright-notice' && outcome === 'removed') await removeForCopyright(ctx.db, now, row, staffId);
      if (row.kind === 'counter-notice' && outcome === 'restore-after-wait') actAt = addBusinessDays(now, KINDS['counter-notice'].restoreAfterBusinessDays ?? 10).toISOString();
      if (row.kind === 'trademark-claim' && outcome === 'name-held-for-owner') {
        const name = String(row.subject_ref ?? '').match(/@?([a-z0-9._]{3,30})/i)?.[1]?.toLowerCase();
        if (!name) return fail(reply, 'invalid', 'This claim does not name a username to hold.');
        await ctx.db.query('INSERT INTO name_holds (name, case_id, held_at) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING', [name, row.id, now.toISOString()]);
      }
      if (row.kind === 'name-review' && outcome === 'allowed' && row.subject_user_id && row.subject_ref) {
        // The person may now take the name; it is not claimed for them, they choose it again.
        await ctx.db.query('UPDATE cases SET body = body || $2 WHERE id = $1', [row.id, JSON.stringify({ allowedFor: row.subject_user_id })]);
      }
      await ctx.db.query("UPDATE cases SET status = 'decided', outcome = $2, note = $3, decided_at = $4, decided_by = $5, act_at = $6 WHERE id = $1", [row.id, outcome, note, now.toISOString(), staffId, actAt]);
      return reply.send({ ok: true, outcome, actAt });
    });
  };
}

/** A username a person asked for that was held for look-alike review: opens one case, and says whether a reviewer has allowed it. */
export async function nameReview(db: Db, now: Date, userId: string, name: string): Promise<'allowed' | 'waiting'> {
  const rows = await db.query<{ status: string; outcome: string | null }>("SELECT status, outcome FROM cases WHERE kind = 'name-review' AND subject_user_id = $1 AND subject_ref = $2 ORDER BY created_at DESC LIMIT 1", [userId, name]);
  if (rows[0]?.outcome === 'allowed') return 'allowed';
  // One case per person and name; a refused name stays refused.
  if (!rows[0]) await openCase(db, now, { kind: 'name-review', source: 'system', subjectUserId: userId, subjectRef: name, body: { name } });
  return 'waiting';
}

/** True when a trademark claim holds this username for its owner. */
export async function nameHeld(db: Db, name: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM name_holds WHERE name = $1', [name])).length > 0;
}
