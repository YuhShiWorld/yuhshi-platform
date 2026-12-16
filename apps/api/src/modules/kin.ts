import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { reportReason, safety } from '@yuhshi/registers';
import { coreKinId, kin as K, kinEventTopics, kinInterests } from '@yuhshi/registers/kin';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { people } from './posts';
import { blockedWith, cleanText } from './spaces';

/**
 * YuhKin (MVP2; owner 2026-12-16: "YuhShi's list + proposals", "Discover › YuhInterests", "Feed + linked spaces and
 * events"; registers/kin.v1.json). Worldwide interest groups, distinct from YuhSpace: one per YuhInterest, run by YuhShi,
 * plus groups members propose and the content team approves. Any age-checked adult joins and posts to one worldwide
 * feed. A group shows the YuhSpaces that link to it (never invitation-only ones) and upcoming public YuhEvents on its
 * interest. YuhShi's safety team moderates. No member counts or ranking; blocks hide posts both ways.
 */
const P = K.proposals;
type Group = { id: string; interest: string; core: boolean; name: string | null; about: string | null; proposed_by: string | null; created_at: string | Date; approved_at: string | Date | null; declined_at: string | Date | null; decline_reason: string | null; removed_at: string | Date | null };
type Member = { id: string; age_checked_at: string | Date | null };
const GROUP = 'id, interest, core, name, about, proposed_by, created_at, approved_at, declined_at, decline_reason, removed_at';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

/** The core groups exist from the first look (one per interest, the same id everywhere). */
async function seedCore(db: Db, now: Date): Promise<void> {
  for (const i of kinInterests) await db.query('INSERT INTO kin_groups (id, interest, core, created_at, approved_at) VALUES ($1, $2, true, $3, $3) ON CONFLICT DO NOTHING', [coreKinId(i), i, now.toISOString()]);
}
/** An open group: a core group, or a proposal YuhShi approved and has not removed. */
export async function openKinGroup(db: Db, id: string, now: Date): Promise<Group | null> {
  await seedCore(db, now);
  return (await db.query<Group>(`SELECT ${GROUP} FROM kin_groups WHERE id = $1 AND approved_at IS NOT NULL AND removed_at IS NULL`, [id]))[0] ?? null;
}

export function kinModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    const joinedSet = async (userId: string) => new Set((await ctx.db.query<{ group_id: string }>('SELECT group_id FROM kin_members WHERE user_id = $1', [userId])).map((r) => r.group_id));
    const brief = (g: Group, joined: Set<string>) => ({ id: g.id, interest: g.interest, core: g.core, name: g.name, about: g.about, joined: joined.has(g.id) });

    // Every open group (one interest or all), core groups first in YuhInterests' order, then members' groups by name.
    app.get<{ Querystring: { interest?: string } }>('/v1/kin', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await seedCore(ctx.db, ctx.now());
      const interest = typeof req.query.interest === 'string' && kinInterests.includes(req.query.interest) ? req.query.interest : null;
      const rows = await ctx.db.query<Group>(`SELECT ${GROUP} FROM kin_groups WHERE approved_at IS NOT NULL AND removed_at IS NULL AND ($1::text IS NULL OR interest = $1)`, [interest]);
      const order = (g: Group) => (g.core ? kinInterests.indexOf(g.interest) : 100);
      rows.sort((a, b) => order(a) - order(b) || (a.name ?? '').localeCompare(b.name ?? ''));
      const joined = await joinedSet(m.id);
      return reply.send({ ok: true, groups: rows.map((g) => brief(g, joined)) });
    });

    // One group: its linked spaces (listed ones only) and upcoming public events on its interest.
    app.get<{ Params: { id: string } }>('/v1/kin/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const g = await openKinGroup(ctx.db, req.params.id, ctx.now());
      if (!g) return fail(reply, 'notFound', 'This group is not available.');
      const blocked = await blockedWith(ctx.db, m.id);
      const spaces = (await ctx.db.query<{ id: string; name: string; type: string; access: string; founder_id: string }>(`SELECT id, name, type, access, founder_id FROM yuh_spaces WHERE kin_id = $1 AND deleted_at IS NULL AND access <> 'invitation' ORDER BY created_at DESC LIMIT $2`, [g.id, K.linkedMax.spaces])).filter((s) => !blocked.has(s.founder_id));
      const t = ctx.now();
      const events = (await ctx.db.query<{ id: string; title: string; starts_at: string | Date; host_id: string; started_at: string | Date | null }>(
        `SELECT id, title, starts_at, host_id, started_at FROM yuh_events WHERE audience = 'public' AND space_id IS NULL AND cancelled_at IS NULL AND ended_at IS NULL AND topic = ANY($1) AND starts_at > $2 ORDER BY starts_at LIMIT $3`,
        [kinEventTopics(g.interest), new Date(t.getTime() - 60 * 60_000).toISOString(), K.linkedMax.events],
      )).filter((e) => !blocked.has(e.host_id));
      return reply.send({
        ok: true,
        group: brief(g, await joinedSet(m.id)),
        spaces: spaces.map((s) => ({ id: s.id, name: s.name, type: s.type, access: s.access })),
        events: events.map((e) => ({ id: e.id, title: e.title, startsAt: iso(e.starts_at), live: Boolean(e.started_at) })),
      });
    });

    app.post<{ Params: { id: string } }>('/v1/kin/:id/join', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhKin is for adults.');
      const g = await openKinGroup(ctx.db, req.params.id, ctx.now());
      if (!g) return fail(reply, 'notFound', 'This group is not available.');
      await ctx.db.query('INSERT INTO kin_members (group_id, user_id, joined_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [g.id, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, group: brief(g, await joinedSet(m.id)) });
    });
    app.post<{ Params: { id: string } }>('/v1/kin/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.query('DELETE FROM kin_members WHERE group_id = $1 AND user_id = $2', [req.params.id, m.id]);
      return reply.send({ ok: true });
    });

    // The worldwide feed: anyone signed in reads; members post. Newest first; blocked people never appear.
    app.get<{ Params: { id: string } }>('/v1/kin/:id/posts', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const g = await openKinGroup(ctx.db, req.params.id, ctx.now());
      if (!g) return fail(reply, 'notFound', 'This group is not available.');
      const rows = await ctx.db.query<{ id: string; author_id: string; body: string; created_at: string | Date }>('SELECT id, author_id, body, created_at FROM kin_posts WHERE group_id = $1 AND deleted_at IS NULL AND hidden_at IS NULL ORDER BY created_at DESC, id DESC LIMIT $2', [g.id, K.posts.page]);
      const blocked = await blockedWith(ctx.db, m.id);
      const list = rows.filter((r) => !blocked.has(r.author_id));
      const found = await people(ctx.db, [...new Set(list.map((r) => r.author_id))], ctx.now());
      return reply.send({
        ok: true,
        posts: list.map((r) => {
          const p = found.get(r.author_id);
          return { id: r.id, author: { userId: r.author_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null }, body: r.body, at: iso(r.created_at), yours: r.author_id === m.id };
        }),
      });
    });
    app.post<{ Params: { id: string }; Body: { body?: unknown } }>('/v1/kin/:id/posts', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const g = await openKinGroup(ctx.db, req.params.id, ctx.now());
      if (!g) return fail(reply, 'notFound', 'This group is not available.');
      if (!(await joinedSet(m.id)).has(g.id)) return fail(reply, 'forbidden', 'Join the group first.');
      const body = cleanText(req.body?.body, K.posts.max);
      if (!body || body.length > K.posts.max) return fail(reply, 'invalid', `Write up to ${K.posts.max} characters.`, { field: 'body' });
      const id = newId('kinPost');
      await ctx.db.query('INSERT INTO kin_posts (id, group_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, $5)', [id, g.id, m.id, body, ctx.now().toISOString()]);
      return reply.send({ ok: true, id });
    });
    app.post<{ Params: { id: string; pid: string } }>('/v1/kin/:id/posts/:pid/delete', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const done = await ctx.db.query('UPDATE kin_posts SET deleted_at = $3 WHERE id = $1 AND group_id = $2 AND author_id = $4 AND deleted_at IS NULL RETURNING id', [req.params.pid, req.params.id, ctx.now().toISOString(), m.id]);
      if (!done.length) return fail(reply, 'notFound', 'You can delete only your own posts.');
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string; pid: string }; Body: { reason?: unknown; note?: unknown } }>('/v1/kin/:id/posts/:pid/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const post = (await ctx.db.query<{ author_id: string }>('SELECT author_id FROM kin_posts WHERE id = $1 AND group_id = $2 AND deleted_at IS NULL', [req.params.pid, req.params.id]))[0];
      if (!post) return fail(reply, 'notFound', 'This post is not available.');
      if (post.author_id === m.id) return fail(reply, 'invalid', 'You can’t report your own post.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const reportId = newId('report');
      await ctx.db.query(`INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'kin-post', $4, $5, $6, $7, $8)`, [reportId, m.id, post.author_id, req.params.pid, reason.id, note || null, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // Propose a group under an interest; YuhShi's content team answers. A few waiting at a time.
    app.post<{ Body: { interest?: unknown; name?: unknown; about?: unknown } }>('/v1/kin/proposals', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhKin is for adults.');
      const interest = typeof req.body?.interest === 'string' && kinInterests.includes(req.body.interest) ? req.body.interest : null;
      if (!interest) return fail(reply, 'invalid', 'Choose the interest it belongs to.', { field: 'interest' });
      const name = cleanText(req.body?.name, P.nameMax).replace(/\s+/g, ' ');
      if (name.length < P.nameMin || name.length > P.nameMax) return fail(reply, 'invalid', `Give it a name of ${P.nameMin} to ${P.nameMax} characters.`, { field: 'name' });
      const about = cleanText(req.body?.about, P.aboutMax);
      if (about.length > P.aboutMax) return fail(reply, 'invalid', `Keep it under ${P.aboutMax} characters.`, { field: 'about' });
      const waiting = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM kin_groups WHERE proposed_by = $1 AND approved_at IS NULL AND declined_at IS NULL', [m.id]))[0]?.n ?? 0);
      if (waiting >= P.waitingPerPerson) return fail(reply, 'rateLimited', `You can have ${P.waitingPerPerson} proposals waiting at a time.`);
      if ((await ctx.db.query('SELECT 1 FROM kin_groups WHERE removed_at IS NULL AND declined_at IS NULL AND lower(name) = lower($1)', [name])).length) return fail(reply, 'conflict', 'There is already a group with that name.', { field: 'name' });
      const id = newId('kin');
      await ctx.db.query('INSERT INTO kin_groups (id, interest, name, about, proposed_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, interest, name, about || null, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true, id });
    });
    app.get('/v1/kin/proposals/mine', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await ctx.db.query<Group>(`SELECT ${GROUP} FROM kin_groups WHERE proposed_by = $1 ORDER BY created_at DESC, id DESC LIMIT 50`, [m.id]);
      return reply.send({ ok: true, proposals: rows.map((g) => ({ id: g.id, interest: g.interest, name: g.name, state: g.removed_at ? 'removed' : g.approved_at ? 'approved' : g.declined_at ? 'declined' : 'waiting', reason: g.decline_reason })) });
    });

    // Staff (content role): proposals waiting, oldest first; approve, or decline with a reason the person reads.
    app.get('/internal/v1/kin/proposals', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Group & { username: string | null }>(
        `SELECT g.id, g.interest, g.core, g.name, g.about, g.proposed_by, g.created_at, g.approved_at, g.declined_at, g.decline_reason, g.removed_at, n.name AS username
           FROM kin_groups g LEFT JOIN usernames n ON n.owner_id = g.proposed_by AND n.status = 'current'
          WHERE g.approved_at IS NULL AND g.declined_at IS NULL ORDER BY g.created_at LIMIT 100`,
      );
      return reply.send({ ok: true, items: rows.map((g) => ({ id: g.id, interest: g.interest, name: g.name, about: g.about, by: g.username, at: iso(g.created_at) })) });
    });
    app.post<{ Params: { id: string }; Body: { approve?: unknown; reason?: unknown } }>('/internal/v1/kin/proposals/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const g = (await ctx.db.query<Group>(`SELECT ${GROUP} FROM kin_groups WHERE id = $1 AND NOT core`, [req.params.id]))[0];
      if (!g) return fail(reply, 'notFound', 'There is no such proposal.');
      if (g.approved_at || g.declined_at) return fail(reply, 'conflict', 'This proposal is already answered.');
      if (g.proposed_by === staffId) return fail(reply, 'forbidden', 'Someone else must answer your own proposal.');
      const approve = req.body?.approve === true;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, P.reasonMax) : '';
      if (!approve && !reason) return fail(reply, 'invalid', 'Say why, so the person understands.', { field: 'reason' });
      const t = ctx.now();
      if (approve) await ctx.db.query('UPDATE kin_groups SET approved_at = $2, approved_by = $3 WHERE id = $1', [g.id, t.toISOString(), staffId]);
      else await ctx.db.query('UPDATE kin_groups SET declined_at = $2, decline_reason = $3 WHERE id = $1', [g.id, t.toISOString(), reason]);
      if (g.proposed_by) await notify(ctx.db, { userId: g.proposed_by, kind: 'kin-answered', subject: g.id, link: approve ? { kinId: g.id } : {}, now: t });
      return reply.send({ ok: true });
    });
    // Staff (safety role): hide a reported post, or remove a members' group.
    app.post<{ Params: { pid: string } }>('/internal/v1/kin/posts/:pid/hide', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const done = await ctx.db.query('UPDATE kin_posts SET hidden_at = $2, hidden_by = $3 WHERE id = $1 AND hidden_at IS NULL RETURNING id', [req.params.pid, ctx.now().toISOString(), staffId]);
      if (!done.length) return fail(reply, 'notFound', 'There is no such post, or it is already hidden.');
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/kin/:id/remove', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const done = await ctx.db.query('UPDATE kin_groups SET removed_at = $2 WHERE id = $1 AND NOT core AND removed_at IS NULL RETURNING id', [req.params.id, ctx.now().toISOString()]);
      if (!done.length) return fail(reply, 'notFound', 'Only members’ groups can be removed.');
      await ctx.db.query('UPDATE yuh_spaces SET kin_id = NULL WHERE kin_id = $1', [req.params.id]);
      return reply.send({ ok: true });
    });
  };
}
