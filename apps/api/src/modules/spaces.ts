import { coverOf, coversOf, markWords, nameProblem, wordsRefused, type Cover } from '../public-words';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { mayCreateSpace, spaceCount, spaceFindable, spaceLimitWords, spaceOff } from '../space-violations';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes, reportReason, safety } from '@yuhshi/registers';
import { allowed, can, canGive, spaces as S, type SpaceAccess, type SpaceAction, type SpaceRole } from '@yuhshi/registers/spaces';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { openKinGroup } from './kin';
import { notify } from './notifications';
import { offPlatformWords, people } from './posts';

/**
 * YuhSpace part 1 (MVP2 5.5; owner 2026-12-16: "Two parts", "Any adult, up to 5", "Age-checked adults",
 * "No member limit"; registers/spaces.v1.json). Communities with four access models and eight roles: membership,
 * a feed, discussions, a library, the space's events, contact, reports and a moderation queue. Who belongs to a space
 * is shown only to its own members; there are no public numbers. Blocked people never see each other's words.
 */
const L = S.limits;
const ROLES = new Set<string>(S.roles);

export type Space = { id: string; founder_id: string; name: string; about: string | null; type: string; access: SpaceAccess; places: string[]; languages: string[]; rules: string[]; kin_id: string | null; created_at: string | Date; deleted_at: string | Date | null };
type Member = { id: string; age_checked_at: string | Date | null };
const SPACE = 'id, founder_id, name, about, type, access, places, languages, rules, kin_id, created_at, deleted_at';
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);

export async function getSpace(db: Db, id: string): Promise<Space | null> {
  return (await db.query<Space>(`SELECT ${SPACE} FROM yuh_spaces WHERE id = $1 AND deleted_at IS NULL`, [id]))[0] ?? null;
}
export async function roleIn(db: Db, spaceId: string, userId: string): Promise<SpaceRole | null> {
  return ((await db.query<{ role: SpaceRole }>('SELECT role FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [spaceId, userId]))[0]?.role ?? null);
}
export async function blockedWith(db: Db, userId: string): Promise<Set<string>> {
  const r = await db.query<{ other: string }>('SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS other FROM blocks WHERE blocker_id = $1 OR blocked_id = $1', [userId]);
  return new Set(r.map((x) => x.other));
}
/** Where people write to people, web links are fine; ways to reach someone outside YuhShi are not (registers/link-previews.v1.json). */
export const SPACE_NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People reach you on YuhShi.';
export const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\r\n/g, '\n').slice(0, max + 1) : '');

/** The words with their cover; nothing of what is held from everyone but its writer. */
export const said = (covers: Map<string, Cover>, id: string, body: string, mine: boolean): { body: string; kindWords?: Cover } => {
  const { hide, ...kind } = coverOf(covers.get(id), mine);
  return { body: hide ? '' : body, ...kind };
};
const saidTitle = (covers: Map<string, Cover>, id: string, title: string, mine: boolean): { title: string; kindWords?: Cover } => {
  const { body, ...kind } = said(covers, id, title, mine);
  return { title: body, ...kind };
};

export function spacesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }

    /** The space as this person may see it: listed ones and their own; an invitation-only one only to members and invitees. */
    async function seeable(id: string, userId: string, reply: FastifyReply): Promise<{ sp: Space; role: SpaceRole | null } | null> {
      const sp = await getSpace(ctx.db, id);
      const role = sp ? await roleIn(ctx.db, sp.id, userId) : null;
      const invited = sp && !role && sp.access === 'invitation' ? (await ctx.db.query("SELECT 1 FROM yuh_space_asks WHERE space_id = $1 AND user_id = $2 AND kind = 'invite' AND answered_at IS NULL", [sp.id, userId])).length > 0 : false;
      if (!sp || (!S.access[sp.access].listed && !role && !invited)) {
        fail(reply, 'notFound', 'This space is not available.');
        return null;
      }
      return { sp, role };
    }
    async function allowedTo(id: string, userId: string, action: SpaceAction, reply: FastifyReply) {
      const r = await seeable(id, userId, reply);
      if (!r) return null;
      if (!can(r.role, action, r.sp.access)) {
        fail(reply, 'forbidden', r.role ? 'Your role in this space can’t do this.' : 'Join the space first.');
        return null;
      }
      return r as { sp: Space; role: SpaceRole };
    }

    async function spaceView(sp: Space, userId: string, role: SpaceRole | null) {
      const founder = (await people(ctx.db, [sp.founder_id], ctx.now())).get(sp.founder_id);
      const asks = await ctx.db.query<{ kind: string }>('SELECT kind FROM yuh_space_asks WHERE space_id = $1 AND user_id = $2 AND answered_at IS NULL', [sp.id, userId]);
      const banned = (await ctx.db.query('SELECT 1 FROM yuh_space_bans WHERE space_id = $1 AND user_id = $2', [sp.id, userId])).length > 0;
      const mine = role ? (await ctx.db.query<{ notify_discussions: boolean; notify_events: boolean }>('SELECT notify_discussions, notify_events FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [sp.id, userId]))[0] : null;
      return {
        id: sp.id,
        name: sp.name,
        about: sp.about,
        type: sp.type,
        access: sp.access,
        places: sp.places,
        languages: sp.languages,
        rules: sp.rules,
        kinId: sp.kin_id,
        createdAt: iso(sp.created_at),
        founder: founder ? { userId: founder.userId, username: founder.username, displayName: founder.displayName, country: founder.country } : null,
        yourRole: role,
        // Ads in this space's feed: off unless its founder or an owner switched them on (YuhAds, places.space).
        adsOn: (sp as { ads_on?: boolean }).ads_on === true,
        can: allowed(role, sp.access),
        requested: asks.some((a) => a.kind === 'request'),
        invited: asks.some((a) => a.kind === 'invite'),
        banned,
        // What is off in the whole space now (registers/violations.v1.json spaces); only those who run it learn why.
        off: (await spaceOff(ctx.db, sp.id, ctx.now())).filter((o) => role || o.limit === 'join'),
        warned: can(role, 'moderate', sp.access) ? (await spaceCount(ctx.db, sp.id, ctx.now())) > 0 : undefined,
        notify: mine ? { discussions: mine.notify_discussions, events: mine.notify_events } : null,
      };
    }

    /** What a host typed for a space, checked; sends the problem when something is wrong. */
    async function fields(b: Record<string, unknown>, reply: FastifyReply, partial: boolean) {
      const out: Partial<{ kin_id: string | null; name: string; about: string | null; type: string; access: SpaceAccess; places: string[]; languages: string[]; rules: string[] }> = {};
      const bad = (message: string, field: string) => (fail(reply, 'invalid', message, { field }), null);
      if (!partial || b.name !== undefined) {
        const name = cleanText(b.name, L.nameMax).replace(/\s+/g, ' ');
        if (name.length < L.nameMin || name.length > L.nameMax) return bad(`Give the space a name of ${L.nameMin} to ${L.nameMax} characters.`, 'name');
        out.name = name;
      }
      if (!partial || b.about !== undefined) {
        const about = cleanText(b.about, L.aboutMax);
        if (about.length > L.aboutMax) return bad(`Keep the description under ${L.aboutMax} characters.`, 'about');
        out.about = about || null;
      }
      if (!partial || b.type !== undefined) {
        if (typeof b.type !== 'string' || !(S.types as readonly string[]).includes(b.type)) return bad('Choose what kind of community it is.', 'type');
        out.type = b.type;
      }
      if (!partial || b.access !== undefined) {
        if (typeof b.access !== 'string' || !(b.access in S.access)) return bad('Choose who can join.', 'access');
        out.access = b.access as SpaceAccess;
      }
      if (!partial || b.places !== undefined) {
        const places = Array.isArray(b.places) ? [...new Set(b.places.filter((x): x is string => typeof x === 'string'))] : [];
        if (places.length > S.placesMax || places.some((x) => !isCountryCode(x))) return bad(`Choose up to ${S.placesMax} places from the list.`, 'places');
        out.places = places;
      }
      if (!partial || b.languages !== undefined) {
        const langs = Array.isArray(b.languages) ? [...new Set(b.languages.filter((x): x is string => typeof x === 'string'))] : [];
        if (langs.length > S.languagesMax || langs.some((x) => !(languageCodes as readonly string[]).includes(x))) return bad(`Choose up to ${S.languagesMax} languages from the list.`, 'languages');
        out.languages = langs;
      }
      // The YuhKin group it belongs to (optional): an open group.
      if (!partial || b.kinId !== undefined) {
        const kinId = typeof b.kinId === 'string' && b.kinId ? b.kinId : null;
        if (kinId && !(await openKinGroup(ctx.db, kinId, ctx.now()))) return bad('Choose a YuhKin group from the list.', 'kinId');
        out.kin_id = kinId;
      }
      if (!partial || b.rules !== undefined) {
        const rules = Array.isArray(b.rules) ? b.rules.map((x) => cleanText(x, L.ruleMax)).filter(Boolean) : [];
        if (rules.length > L.rulesMax || rules.some((x) => x.length > L.ruleMax)) return bad(`Up to ${L.rulesMax} rules of up to ${L.ruleMax} characters each.`, 'rules');
        out.rules = rules;
      }
      return out;
    }

    // Spaces to discover (listed ones, filtered by kind or place) or your own.
    app.get<{ Querystring: { view?: string; type?: string; place?: string } }>('/v1/spaces', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const mine = req.query.view === 'mine';
      const type = typeof req.query.type === 'string' && (S.types as readonly string[]).includes(req.query.type) ? req.query.type : null;
      const place = typeof req.query.place === 'string' && isCountryCode(req.query.place) ? req.query.place : null;
      const rows = mine
        ? await ctx.db.query<Space & { role: SpaceRole }>(`SELECT ${SPACE.split(', ').map((c) => 's.' + c).join(', ')}, m.role FROM yuh_spaces s JOIN yuh_space_members m ON m.space_id = s.id AND m.user_id = $1 WHERE s.deleted_at IS NULL ORDER BY s.name LIMIT 200`, [m.id])
        : await ctx.db.query<Space & { role: SpaceRole | null }>(
            `SELECT ${SPACE.split(', ').map((c) => 's.' + c).join(', ')}, m.role FROM yuh_spaces s LEFT JOIN yuh_space_members m ON m.space_id = s.id AND m.user_id = $1
             WHERE s.deleted_at IS NULL AND s.access <> 'invitation' AND ($2::text IS NULL OR s.type = $2) AND ($3::text IS NULL OR $3 = ANY(s.places)) AND (m.role IS NOT NULL OR ${spaceFindable('s.id', '$4')})
             ORDER BY s.created_at DESC, s.id LIMIT 200`,
            [m.id, type, place, ctx.now().toISOString()],
          );
      return reply.send({ ok: true, spaces: rows.map((s) => ({ id: s.id, name: s.name, type: s.type, access: s.access, places: s.places, languages: s.languages, about: s.about, yourRole: s.role })) });
    });

    app.post<{ Body: Record<string, unknown> }>('/v1/spaces', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhSpace is for adults.');
      const f = await fields(req.body ?? {}, reply, false);
      if (!f) return reply;
      const unkindName = nameProblem([req.body?.name, req.body?.about].filter((x) => typeof x === 'string').join('\n'));
      if (unkindName) return fail(reply, 'invalid', unkindName, { field: 'name' });
      const count = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_spaces WHERE founder_id = $1 AND deleted_at IS NULL', [m.id]))[0]?.n ?? 0);
      if (count >= S.createPerPerson) return fail(reply, 'rateLimited', `You can create up to ${S.createPerPerson} spaces.`);
      if (!(await mayCreateSpace(ctx.db, m.id, ctx.now()))) return fail(reply, 'forbidden', 'A space you ran was closed because of broken rules. You can create a new one 30 days after that.');
      const id = newId('space');
      const t = ctx.now().toISOString();
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO yuh_spaces (id, founder_id, name, about, type, access, places, languages, rules, kin_id, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)', [id, m.id, f.name, f.about, f.type, f.access, f.places, f.languages, f.rules, f.kin_id ?? null, t]);
        await tx.query(`INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, 'founder', $3)`, [id, m.id, t]);
        await tx.query(`INSERT INTO yuh_space_channels (id, space_id, name, general, created_by, created_at) VALUES ($1, $2, $3, true, $4, $5)`, [newId('channel'), id, S.chat.general, m.id, t]);
      });
      return reply.send({ ok: true, space: await spaceView((await getSpace(ctx.db, id))!, m.id, 'founder') });
    });

    app.get<{ Params: { id: string } }>('/v1/spaces/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await seeable(req.params.id, m.id, reply);
      if (!r) return reply;
      return reply.send({ ok: true, space: await spaceView(r.sp, m.id, r.role) });
    });

    // Settings: administrators and above.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/spaces/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'manage', reply);
      if (!r) return reply;
      const f = await fields(req.body ?? {}, reply, true);
      if (!f) return reply;
      const unkindName = nameProblem([req.body?.name, req.body?.about].filter((x) => typeof x === 'string').join('\n'));
      if (unkindName) return fail(reply, 'invalid', unkindName, { field: 'name' });
      const cols = Object.keys(f) as (keyof typeof f)[];
      if (cols.length) await ctx.db.query(`UPDATE yuh_spaces SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = $${cols.length + 2} WHERE id = $1`, [r.sp.id, ...cols.map((c) => f[c]), ctx.now().toISOString()]);
      return reply.send({ ok: true, space: await spaceView((await getSpace(ctx.db, r.sp.id))!, m.id, r.role) });
    });

    // Delete: the owner (or the founder while they own it). Everything in it goes from view.
    app.delete<{ Params: { id: string } }>('/v1/spaces/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'delete', reply);
      if (!r) return reply;
      await ctx.db.query('UPDATE yuh_spaces SET deleted_at = $2 WHERE id = $1', [r.sp.id, ctx.now().toISOString()]);
      await ctx.db.query('UPDATE yuh_space_rooms SET closed_at = $2 WHERE space_id = $1 AND closed_at IS NULL', [r.sp.id, ctx.now().toISOString()]);
      await ctx.db.query(`UPDATE yuh_events SET cancelled_at = $2 WHERE space_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL`, [r.sp.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    async function addMember(sp: Space, userId: string, by: string | null) {
      const t = ctx.now().toISOString();
      await ctx.db.query(`INSERT INTO yuh_space_members (space_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [sp.id, userId, S.access[sp.access].role, t]);
      await ctx.db.query('UPDATE yuh_space_asks SET answered_at = $3, answer = true WHERE space_id = $1 AND user_id = $2 AND answered_at IS NULL', [sp.id, userId, t]);
      if (by) await notify(ctx.db, { userId, kind: 'space-approved', subject: sp.id, actorId: by, link: { spaceId: sp.id }, now: ctx.now() });
    }

    // Join: open and read-only at once; approval sends a request; invitation-only needs an invitation. Rules first.
    app.post<{ Params: { id: string }; Body: { acceptRules?: unknown } }>('/v1/spaces/:id/join', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await seeable(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhSpace is for adults.');
      if (r.role) return reply.send({ ok: true, state: 'member', space: await spaceView(r.sp, m.id, r.role) });
      if ((await ctx.db.query('SELECT 1 FROM yuh_space_bans WHERE space_id = $1 AND user_id = $2', [r.sp.id, m.id])).length) return fail(reply, 'forbidden', 'The moderators of this space have removed you from it.');
      if (r.sp.rules.length && req.body?.acceptRules !== true) return fail(reply, 'invalid', 'Agree to the space’s rules to join.', { field: 'acceptRules' });
      const how = S.access[r.sp.access].join;
      const invited = (await ctx.db.query("SELECT 1 FROM yuh_space_asks WHERE space_id = $1 AND user_id = $2 AND kind = 'invite' AND answered_at IS NULL", [r.sp.id, m.id])).length > 0;
      if (how === 'instant' || invited) {
        await addMember(r.sp, m.id, null);
        const role = await roleIn(ctx.db, r.sp.id, m.id);
        return reply.send({ ok: true, state: 'member', space: await spaceView(r.sp, m.id, role) });
      }
      if (how === 'invite') return fail(reply, 'forbidden', 'This space is by invitation only.');
      await ctx.db.query(`INSERT INTO yuh_space_asks (space_id, user_id, kind, by_id, at) VALUES ($1, $2, 'request', $2, $3) ON CONFLICT (space_id, user_id, kind) DO UPDATE SET at = $3, answered_at = NULL, answer = NULL`, [r.sp.id, m.id, ctx.now().toISOString()]);
      const mods = await ctx.db.query<{ user_id: string; role: SpaceRole }>('SELECT user_id, role FROM yuh_space_members WHERE space_id = $1', [r.sp.id]);
      for (const x of mods) if (can(x.role, 'moderate', r.sp.access)) await notify(ctx.db, { userId: x.user_id, kind: 'space-request', subject: r.sp.id, actorId: m.id, link: { spaceId: r.sp.id }, now: ctx.now() });
      return reply.send({ ok: true, state: 'requested', space: await spaceView(r.sp, m.id, null) });
    });

    // Leave. The founder or the owner hands ownership on first.
    app.post<{ Params: { id: string } }>('/v1/spaces/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await seeable(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.role === 'founder' || r.role === 'owner') return fail(reply, 'conflict', 'Hand ownership to someone else before you leave, or delete the space.');
      await ctx.db.query('DELETE FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [r.sp.id, m.id]);
      await ctx.db.query("UPDATE yuh_space_asks SET answered_at = $3, answer = false WHERE space_id = $1 AND user_id = $2 AND answered_at IS NULL", [r.sp.id, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Members: only the space's own members see who belongs, never a count; blocked people are left out.
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/members', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const rows = await ctx.db.query<{ user_id: string; role: SpaceRole; joined_at: string | Date }>('SELECT user_id, role, joined_at FROM yuh_space_members WHERE space_id = $1 ORDER BY joined_at LIMIT 2000', [r.sp.id]);
      const blocked = await blockedWith(ctx.db, m.id);
      const list = rows.filter((x) => !blocked.has(x.user_id));
      const found = await people(ctx.db, list.map((x) => x.user_id), ctx.now());
      const order = (role: SpaceRole) => S.roles.indexOf(role);
      return reply.send({
        ok: true,
        members: list
          .sort((a, b) => order(a.role) - order(b.role))
          .map((x) => {
            const p = found.get(x.user_id);
            return { userId: x.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null, role: x.role, isYou: x.user_id === m.id, joinedAt: iso(x.joined_at) };
          }),
      });
    });

    // Give someone a role (administrators and above, only downwards; the owner hands on ownership and becomes an administrator).
    app.post<{ Params: { id: string; userId: string }; Body: { role?: unknown } }>('/v1/spaces/:id/members/:userId/role', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'manage', reply);
      if (!r) return reply;
      const to = typeof req.body?.role === 'string' && ROLES.has(req.body.role) ? (req.body.role as SpaceRole) : null;
      const from = await roleIn(ctx.db, r.sp.id, req.params.userId);
      if (!to || !from || req.params.userId === m.id) return fail(reply, 'invalid', 'Choose a member and a role.', { field: 'role' });
      if (!canGive(r.role, from, to)) return fail(reply, 'forbidden', 'You can only give roles below your own.');
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE yuh_space_members SET role = $3 WHERE space_id = $1 AND user_id = $2', [r.sp.id, req.params.userId, to]);
        if (to === 'owner') await tx.query(`UPDATE yuh_space_members SET role = 'administrator' WHERE space_id = $1 AND user_id = $2`, [r.sp.id, m.id]);
      });
      return reply.send({ ok: true });
    });

    // Remove someone (moderators and above, never someone at or above their own role); with ban they can't come back.
    app.post<{ Params: { id: string; userId: string }; Body: { ban?: unknown } }>('/v1/spaces/:id/members/:userId/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'moderate', reply);
      if (!r) return reply;
      const theirs = await roleIn(ctx.db, r.sp.id, req.params.userId);
      if (!theirs || req.params.userId === m.id) return fail(reply, 'invalid', 'Choose a member.', { field: 'userId' });
      if (S.roles.indexOf(theirs) <= S.roles.indexOf(r.role)) return fail(reply, 'forbidden', 'You can only remove people below your own role.');
      await ctx.db.query('DELETE FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [r.sp.id, req.params.userId]);
      if (req.body?.ban === true) await ctx.db.query('INSERT INTO yuh_space_bans (space_id, user_id, by_id, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [r.sp.id, req.params.userId, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Invite someone (moderators and above): only people who keep up with them both ways, never across a block.
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/spaces/:id/invites', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'invite', reply);
      if (!r) return reply;
      const to = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!to || !(await mutualsOf(ctx.db, m.id)).includes(to)) return fail(reply, 'forbidden', 'You can invite people who keep up with you too.', { field: 'userId' });
      if (await roleIn(ctx.db, r.sp.id, to)) return fail(reply, 'conflict', 'They are already in this space.', { field: 'userId' });
      if ((await ctx.db.query('SELECT 1 FROM yuh_space_bans WHERE space_id = $1 AND user_id = $2', [r.sp.id, to])).length) return fail(reply, 'conflict', 'They were removed from this space.', { field: 'userId' });
      await ctx.db.query(`INSERT INTO yuh_space_asks (space_id, user_id, kind, by_id, at) VALUES ($1, $2, 'invite', $3, $4) ON CONFLICT (space_id, user_id, kind) DO UPDATE SET by_id = $3, at = $4, answered_at = NULL, answer = NULL`, [r.sp.id, to, m.id, ctx.now().toISOString()]);
      await notify(ctx.db, { userId: to, kind: 'space-invite', subject: r.sp.id, actorId: m.id, link: { spaceId: r.sp.id }, now: ctx.now() });
      return reply.send({ ok: true });
    });

    // Say no to an invitation (yes is joining).
    app.post<{ Params: { id: string } }>('/v1/spaces/:id/invites/decline', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.query("UPDATE yuh_space_asks SET answered_at = $3, answer = false WHERE space_id = $1 AND user_id = $2 AND kind = 'invite' AND answered_at IS NULL", [req.params.id, m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Answer a request to join (moderators and above).
    app.post<{ Params: { id: string; userId: string }; Body: { yes?: unknown } }>('/v1/spaces/:id/requests/:userId', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'moderate', reply);
      if (!r) return reply;
      const open = (await ctx.db.query("SELECT 1 FROM yuh_space_asks WHERE space_id = $1 AND user_id = $2 AND kind = 'request' AND answered_at IS NULL", [r.sp.id, req.params.userId])).length > 0;
      if (!open) return fail(reply, 'conflict', 'This request has been answered.');
      const shut = req.body?.yes === true ? (await spaceOff(ctx.db, r.sp.id, ctx.now())).find((o) => o.limit === 'join') : undefined;
      if (shut) return fail(reply, 'forbidden', spaceLimitWords(shut), { field: 'space-limited' });
      if (req.body?.yes === true) await addMember(r.sp, req.params.userId, m.id);
      else await ctx.db.query("UPDATE yuh_space_asks SET answered_at = $3, answer = false WHERE space_id = $1 AND user_id = $2 AND kind = 'request'", [r.sp.id, req.params.userId, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Your own notification choices for this space.
    app.put<{ Params: { id: string }; Body: { discussions?: unknown; events?: unknown } }>('/v1/spaces/:id/notify', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      await ctx.db.query('UPDATE yuh_space_members SET notify_discussions = coalesce($3, notify_discussions), notify_events = coalesce($4, notify_events) WHERE space_id = $1 AND user_id = $2', [r.sp.id, m.id, typeof req.body?.discussions === 'boolean' ? req.body.discussions : null, typeof req.body?.events === 'boolean' ? req.body.events : null]);
      return reply.send({ ok: true, space: await spaceView(r.sp, m.id, r.role) });
    });

    /** Hurtful words while a Warning runs: refused, with the rule. */
    const unkind = async (userId: string, words: string, reply: FastifyReply): Promise<boolean> => {
      const why = await wordsRefused(ctx.db, userId, words, ctx.now());
      if (why) fail(reply, 'forbidden', why, { field: 'body' });
      return Boolean(why);
    };
    /** Whether a moderator reads this person's posts first now (registers/violations.v1.json spaces.limits.approve). */
    const readFirst = async (r: { sp: Space; role: SpaceRole }): Promise<boolean> => !can(r.role, 'moderate', r.sp.access) && (await spaceOff(ctx.db, r.sp.id, ctx.now())).some((o) => o.limit === 'approve');
    /** People's names for a list of authors, and the people this reader must never see. */
    async function authors(ids: string[], readerId: string) {
      const found = await people(ctx.db, [...new Set(ids)], ctx.now());
      const blocked = await blockedWith(ctx.db, readerId);
      const view = (id: string) => {
        const p = found.get(id);
        return { userId: id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null };
      };
      return { view, blocked };
    }

    // The feed: members read; posting by role (members, or contributors in read-only spaces).
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/posts', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const mod = can(r.role, 'moderate', r.sp.access);
      const rows = await ctx.db.query<{ id: string; author_id: string; body: string; video_id: string | null; created_at: string | Date; hidden_at: string | Date | null; waits: boolean }>(
        `SELECT id, author_id, body, video_id, created_at, hidden_at, waits FROM yuh_space_posts WHERE space_id = $1 AND ($2 OR (hidden_at IS NULL AND (NOT waits OR author_id = $3))) ORDER BY created_at DESC, id DESC LIMIT 100`,
        [r.sp.id, mod, m.id],
      );
      const a = await authors(rows.map((x) => x.author_id), m.id);
      const covers = await coversOf(ctx.db, 'space-post', rows.map((x) => x.id));
      return reply.send({ ok: true, posts: rows.filter((x) => !a.blocked.has(x.author_id)).map((x) => ({ id: x.id, author: a.view(x.author_id), ...said(covers, x.id, x.body, x.author_id === m.id), videoId: x.video_id, at: iso(x.created_at), hidden: Boolean(x.hidden_at), waits: x.waits && !x.hidden_at, yours: x.author_id === m.id })) });
    });
    app.post<{ Params: { id: string }; Body: { body?: unknown; videoId?: unknown } }>('/v1/spaces/:id/posts', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'post', reply);
      if (!r) return reply;
      const body = cleanText(req.body?.body, L.postMax);
      if (!body || body.length > L.postMax) return fail(reply, 'invalid', `Write up to ${L.postMax} characters.`, { field: 'body' });
      if (offPlatformWords(body)) return fail(reply, 'invalid', SPACE_NO_CONTACT, { field: 'body' });
      const videoId = typeof req.body?.videoId === 'string' && req.body.videoId ? req.body.videoId : null;
      if (videoId && !(await ctx.db.query("SELECT 1 FROM video_posts WHERE id = $1 AND owner_id = $2 AND status = 'posted' AND deleted_at IS NULL AND removed_at IS NULL", [videoId, m.id])).length) return fail(reply, 'invalid', 'Choose one of your own videos.', { field: 'videoId' });
      if (await unkind(m.id, body, reply)) return reply;
      const id = newId('spacePost');
      const waits = await readFirst(r);
      await ctx.db.query('INSERT INTO yuh_space_posts (id, space_id, author_id, body, video_id, created_at, waits) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, r.sp.id, m.id, body, videoId, ctx.now().toISOString(), waits]);
      await markWords(ctx.db, { kind: 'space-post', id, userId: m.id, words: body, now: ctx.now() });
      return reply.send({ ok: true, id, waits });
    });

    // Discussions: newest activity first, pinned on top; replies in the order written.
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/discussions', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const mod = can(r.role, 'moderate', r.sp.access);
      const rows = await ctx.db.query<{ id: string; author_id: string; title: string; created_at: string | Date; last_at: string | Date; pinned: boolean; locked: boolean; hidden_at: string | Date | null; waits: boolean }>(
        `SELECT id, author_id, title, created_at, last_at, pinned, locked, hidden_at, waits FROM yuh_space_discussions WHERE space_id = $1 AND ($2 OR (hidden_at IS NULL AND (NOT waits OR author_id = $3))) ORDER BY pinned DESC, last_at DESC, id DESC LIMIT 100`,
        [r.sp.id, mod, m.id],
      );
      const a = await authors(rows.map((x) => x.author_id), m.id);
      const covers = await coversOf(ctx.db, 'space-discussion', rows.map((x) => x.id));
      return reply.send({ ok: true, discussions: rows.filter((x) => !a.blocked.has(x.author_id)).map((x) => ({ id: x.id, ...saidTitle(covers, x.id, x.title, x.author_id === m.id), author: a.view(x.author_id), at: iso(x.created_at), lastAt: iso(x.last_at), pinned: x.pinned, locked: x.locked, hidden: Boolean(x.hidden_at), waits: x.waits && !x.hidden_at })) });
    });
    app.post<{ Params: { id: string }; Body: { title?: unknown; body?: unknown } }>('/v1/spaces/:id/discussions', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'post', reply);
      if (!r) return reply;
      const title = cleanText(req.body?.title, L.titleMax).replace(/\s+/g, ' ');
      const body = cleanText(req.body?.body, L.discussionMax);
      if (title.length < 3 || title.length > L.titleMax) return fail(reply, 'invalid', `Give it a title of 3 to ${L.titleMax} characters.`, { field: 'title' });
      if (!body || body.length > L.discussionMax) return fail(reply, 'invalid', `Write up to ${L.discussionMax} characters.`, { field: 'body' });
      if (offPlatformWords(`${title}\n${body}`)) return fail(reply, 'invalid', SPACE_NO_CONTACT, { field: 'body' });
      if (await unkind(m.id, `${title}\n${body}`, reply)) return reply;
      const id = newId('discussion');
      const t = ctx.now().toISOString();
      await ctx.db.query('INSERT INTO yuh_space_discussions (id, space_id, author_id, title, body, created_at, last_at, waits) VALUES ($1, $2, $3, $4, $5, $6, $6, $7)', [id, r.sp.id, m.id, title, body, t, await readFirst(r)]);
      await markWords(ctx.db, { kind: 'space-discussion', id, userId: m.id, words: `${title}\n${body}`, now: ctx.now() });
      return reply.send({ ok: true, id });
    });
    async function discussionIn(spaceId: string, did: string) {
      return (await ctx.db.query<{ id: string; author_id: string; title: string; body: string; created_at: string | Date; pinned: boolean; locked: boolean; hidden_at: string | Date | null; waits: boolean }>('SELECT id, author_id, title, body, created_at, pinned, locked, hidden_at, waits FROM yuh_space_discussions WHERE id = $1 AND space_id = $2', [did, spaceId]))[0] ?? null;
    }
    app.get<{ Params: { id: string; did: string } }>('/v1/spaces/:id/discussions/:did', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const mod = can(r.role, 'moderate', r.sp.access);
      const d = await discussionIn(r.sp.id, req.params.did);
      if (!d || (d.hidden_at && !mod) || (d.waits && !mod && d.author_id !== m.id)) return fail(reply, 'notFound', 'This discussion is not available.');
      const replies = await ctx.db.query<{ id: string; author_id: string; body: string; created_at: string | Date; hidden_at: string | Date | null }>(`SELECT id, author_id, body, created_at, hidden_at FROM yuh_space_replies WHERE discussion_id = $1 AND ($2 OR hidden_at IS NULL) ORDER BY created_at, id LIMIT 500`, [d.id, mod]);
      const a = await authors([d.author_id, ...replies.map((x) => x.author_id)], m.id);
      const [top, covers] = [await coversOf(ctx.db, 'space-discussion', [d.id]), await coversOf(ctx.db, 'space-reply', replies.map((x) => x.id))];
      if (a.blocked.has(d.author_id)) return fail(reply, 'notFound', 'This discussion is not available.');
      return reply.send({
        ok: true,
        discussion: { id: d.id, ...saidTitle(top, d.id, d.title, d.author_id === m.id), ...said(top, d.id, d.body, d.author_id === m.id), author: a.view(d.author_id), at: iso(d.created_at), pinned: d.pinned, locked: d.locked, hidden: Boolean(d.hidden_at), waits: d.waits && !d.hidden_at, yours: d.author_id === m.id },
        replies: replies.filter((x) => !a.blocked.has(x.author_id)).map((x) => ({ id: x.id, author: a.view(x.author_id), ...said(covers, x.id, x.body, x.author_id === m.id), at: iso(x.created_at), hidden: Boolean(x.hidden_at), yours: x.author_id === m.id })),
      });
    });
    app.post<{ Params: { id: string; did: string }; Body: { body?: unknown } }>('/v1/spaces/:id/discussions/:did/replies', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'reply', reply);
      if (!r) return reply;
      const d = await discussionIn(r.sp.id, req.params.did);
      if (!d || d.hidden_at || (d.waits && d.author_id !== m.id && !can(r.role, 'moderate', r.sp.access))) return fail(reply, 'notFound', 'This discussion is not available.');
      if (d.locked) return fail(reply, 'conflict', 'This discussion is closed to new replies.');
      if (await blockedWith(ctx.db, m.id).then((b) => b.has(d.author_id))) return fail(reply, 'notFound', 'This discussion is not available.');
      const body = cleanText(req.body?.body, L.replyMax);
      if (!body || body.length > L.replyMax) return fail(reply, 'invalid', `Write up to ${L.replyMax} characters.`, { field: 'body' });
      if (offPlatformWords(body)) return fail(reply, 'invalid', SPACE_NO_CONTACT, { field: 'body' });
      if (await unkind(m.id, body, reply)) return reply;
      const id = newId('spaceReply');
      const t = ctx.now();
      await ctx.db.query('INSERT INTO yuh_space_replies (id, discussion_id, space_id, author_id, body, created_at) VALUES ($1, $2, $3, $4, $5, $6)', [id, d.id, r.sp.id, m.id, body, t.toISOString()]);
      await ctx.db.query('UPDATE yuh_space_discussions SET last_at = $2 WHERE id = $1', [d.id, t.toISOString()]);
      // Held until a person has looked: nobody is called to it.
      if ((await markWords(ctx.db, { kind: 'space-reply', id, userId: m.id, words: body, now: t }))?.state === 'held') return reply.send({ ok: true, id });
      const wants = (await ctx.db.query<{ notify_discussions: boolean }>('SELECT notify_discussions FROM yuh_space_members WHERE space_id = $1 AND user_id = $2', [r.sp.id, d.author_id]))[0]?.notify_discussions;
      if (wants) await notify(ctx.db, { userId: d.author_id, kind: 'space-reply', subject: d.id, actorId: m.id, link: { spaceId: r.sp.id, discussionId: d.id }, now: t });
      return reply.send({ ok: true, id });
    });

    // Moderators: hide or show a post, discussion or reply; pin or lock a discussion.
    app.post<{ Params: { id: string }; Body: { kind?: unknown; itemId?: unknown; action?: unknown; on?: unknown } }>('/v1/spaces/:id/moderate', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'moderate', reply);
      if (!r) return reply;
      const table = { post: 'yuh_space_posts', discussion: 'yuh_space_discussions', reply: 'yuh_space_replies', message: 'yuh_space_messages' }[String(req.body?.kind)] as string | undefined;
      const action = String(req.body?.action);
      const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId : '';
      const on = req.body?.on !== false;
      if (!table || !itemId || !['hide', 'pin', 'lock', 'approve'].includes(action) || (action === 'approve' && table !== 'yuh_space_posts' && table !== 'yuh_space_discussions') || (['pin', 'lock'].includes(action) && table !== 'yuh_space_discussions')) return fail(reply, 'invalid', 'Choose what to change.');
      const t = ctx.now().toISOString();
      // What YuhShi took away after a violation isn't a moderator's to put back; an appeal is.
      if (action === 'hide' && !on && (await ctx.db.query('SELECT 1 FROM decisions WHERE subject_id = $1 AND taken IS NOT NULL AND reversed_at IS NULL', [itemId])).length) return fail(reply, 'forbidden', 'YuhShi took this away because it broke a rule. Its writer can appeal.');
      const done =
        action === 'hide'
          ? await ctx.db.query(`UPDATE ${table} SET hidden_at = $3, hidden_by = $4 WHERE id = $1 AND space_id = $2 RETURNING id`, [itemId, r.sp.id, on ? t : null, on ? m.id : null])
          : action === 'approve' ? await ctx.db.query(`UPDATE ${table} SET waits = false WHERE id = $1 AND space_id = $2 RETURNING id`, [itemId, r.sp.id])
          : await ctx.db.query(`UPDATE yuh_space_discussions SET ${action === 'pin' ? 'pinned' : 'locked'} = $3 WHERE id = $1 AND space_id = $2 RETURNING id`, [itemId, r.sp.id, on]);
      if (!done.length) return fail(reply, 'notFound', 'This item is not in this space.');
      return reply.send({ ok: true });
    });

    // The library: contributors and above add; moderators and whoever added an item take it out.
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/library', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const rows = await ctx.db.query<{ id: string; added_by: string; title: string; note: string | null; video_id: string | null; created_at: string | Date }>('SELECT id, added_by, title, note, video_id, created_at FROM yuh_space_library WHERE space_id = $1 AND removed_at IS NULL ORDER BY created_at DESC LIMIT 200', [r.sp.id]);
      const a = await authors(rows.map((x) => x.added_by), m.id);
      return reply.send({ ok: true, items: rows.filter((x) => !a.blocked.has(x.added_by)).map((x) => ({ id: x.id, title: x.title, note: x.note, videoId: x.video_id, by: a.view(x.added_by), at: iso(x.created_at), yours: x.added_by === m.id })) });
    });
    app.post<{ Params: { id: string }; Body: { title?: unknown; note?: unknown; videoId?: unknown } }>('/v1/spaces/:id/library', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'library', reply);
      if (!r) return reply;
      const title = cleanText(req.body?.title, L.titleMax).replace(/\s+/g, ' ');
      const note = cleanText(req.body?.note, L.libraryNoteMax);
      const videoId = typeof req.body?.videoId === 'string' && req.body.videoId ? req.body.videoId : null;
      if (title.length < 3 || title.length > L.titleMax) return fail(reply, 'invalid', `Give it a title of 3 to ${L.titleMax} characters.`, { field: 'title' });
      if (note.length > L.libraryNoteMax) return fail(reply, 'invalid', `Keep the note under ${L.libraryNoteMax} characters.`, { field: 'note' });
      if (!note && !videoId) return fail(reply, 'invalid', 'Add a note or a video.', { field: 'note' });
      if (videoId && !(await ctx.db.query("SELECT 1 FROM video_posts WHERE id = $1 AND status = 'posted' AND visibility = 'everyone' AND deleted_at IS NULL AND removed_at IS NULL", [videoId])).length) return fail(reply, 'invalid', 'Choose a public YuhShi video.', { field: 'videoId' });
      const id = newId('libraryItem');
      await ctx.db.query('INSERT INTO yuh_space_library (id, space_id, added_by, title, note, video_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, r.sp.id, m.id, title, note || null, videoId, ctx.now().toISOString()]);
      return reply.send({ ok: true, id });
    });
    app.post<{ Params: { id: string; lid: string } }>('/v1/spaces/:id/library/:lid/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const item = (await ctx.db.query<{ added_by: string }>('SELECT added_by FROM yuh_space_library WHERE id = $1 AND space_id = $2 AND removed_at IS NULL', [req.params.lid, r.sp.id]))[0];
      if (!item) return fail(reply, 'notFound', 'This item is not in the library.');
      if (item.added_by !== m.id && !can(r.role, 'moderate', r.sp.access)) return fail(reply, 'forbidden', 'Only whoever added it or a moderator can take it out.');
      await ctx.db.query('UPDATE yuh_space_library SET removed_at = $2 WHERE id = $1', [req.params.lid, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // The space's events (YuhEvents only its members see).
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/events', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'read', reply);
      if (!r) return reply;
      const rows = await ctx.db.query<{ id: string; title: string; starts_at: string | Date; minutes: number; cancelled_at: string | Date | null; started_at: string | Date | null; ended_at: string | Date | null }>(
        `SELECT id, title, starts_at, minutes, cancelled_at, started_at, ended_at FROM yuh_events WHERE space_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2 ORDER BY starts_at LIMIT 100`,
        [r.sp.id, new Date(ctx.now().getTime() - 5 * 3600_000).toISOString()],
      );
      return reply.send({ ok: true, events: rows.map((e) => ({ id: e.id, title: e.title, startsAt: iso(e.starts_at), minutes: e.minutes, live: Boolean(e.started_at && !e.ended_at) })) });
    });

    // Contact the moderators (anyone who can see the space).
    app.post<{ Params: { id: string }; Body: { body?: unknown } }>('/v1/spaces/:id/contact', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await seeable(req.params.id, m.id, reply);
      if (!r) return reply;
      const body = cleanText(req.body?.body, L.contactMax);
      if (!body || body.length > L.contactMax) return fail(reply, 'invalid', `Write up to ${L.contactMax} characters.`, { field: 'body' });
      await ctx.db.query('INSERT INTO yuh_space_contacts (id, space_id, from_id, body, created_at) VALUES ($1, $2, $3, $4, $5)', [newId('spaceContact'), r.sp.id, m.id, body, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    // Report the space, or something in it, to YuhShi's safety team. Moderators see that it was reported, never by whom.
    app.post<{ Params: { id: string }; Body: { kind?: unknown; itemId?: unknown; reason?: unknown; note?: unknown } }>('/v1/spaces/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await seeable(req.params.id, m.id, reply);
      if (!r) return reply;
      const kind = String(req.body?.kind ?? 'space');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      let subjectKind = 'space';
      let subjectId = r.sp.id;
      let target = r.sp.founder_id;
      if (kind !== 'space') {
        const table = { post: 'yuh_space_posts', discussion: 'yuh_space_discussions', reply: 'yuh_space_replies', message: 'yuh_space_messages' }[kind];
        const itemId = typeof req.body?.itemId === 'string' ? req.body.itemId : '';
        const row = table ? (await ctx.db.query<{ author_id: string }>(`SELECT author_id FROM ${table} WHERE id = $1 AND space_id = $2`, [itemId, r.sp.id]))[0] : undefined;
        if (!row) return fail(reply, 'invalid', 'Choose what you are reporting.', { field: 'itemId' });
        subjectKind = `space-${kind}`;
        subjectId = itemId;
        target = row.author_id;
      }
      if (target === m.id) return fail(reply, 'invalid', 'You can’t report your own words.', { field: 'itemId' });
      const reportId = newId('report');
      await ctx.db.query(`INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [reportId, m.id, target, subjectKind, subjectId, reason.id, note || null, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // The moderation queue: requests to join, reported items in this space (never who reported) and messages to the moderators.
    app.get<{ Params: { id: string } }>('/v1/spaces/:id/moderation', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'moderate', reply);
      if (!r) return reply;
      const requests = await ctx.db.query<{ user_id: string; at: string | Date }>("SELECT user_id, at FROM yuh_space_asks WHERE space_id = $1 AND kind = 'request' AND answered_at IS NULL ORDER BY at", [r.sp.id]);
      const reported = await ctx.db.query<{ kind: string; id: string; body: string; author_id: string }>(
        `SELECT DISTINCT 'post' AS kind, p.id, p.body, p.author_id FROM reports x JOIN yuh_space_posts p ON x.subject_kind = 'space-post' AND x.subject_id = p.id WHERE p.space_id = $1 AND p.hidden_at IS NULL
         UNION SELECT DISTINCT 'discussion', d.id, d.title, d.author_id FROM reports x JOIN yuh_space_discussions d ON x.subject_kind = 'space-discussion' AND x.subject_id = d.id WHERE d.space_id = $1 AND d.hidden_at IS NULL
         UNION SELECT DISTINCT 'reply', y.id, y.body, y.author_id FROM reports x JOIN yuh_space_replies y ON x.subject_kind = 'space-reply' AND x.subject_id = y.id WHERE y.space_id = $1 AND y.hidden_at IS NULL
         UNION SELECT DISTINCT 'message', g.id, g.body, g.author_id FROM reports x JOIN yuh_space_messages g ON x.subject_kind = 'space-message' AND x.subject_id = g.id WHERE g.space_id = $1 AND g.hidden_at IS NULL AND g.deleted_at IS NULL`,
        [r.sp.id],
      );
      const waiting = await ctx.db.query<{ kind: string; id: string; body: string; author_id: string }>(
        `SELECT * FROM (SELECT 'post' AS kind, id, body, author_id, created_at FROM yuh_space_posts WHERE space_id = $1 AND waits AND hidden_at IS NULL
          UNION ALL SELECT 'discussion', id, title || E'\\n' || body, author_id, created_at FROM yuh_space_discussions WHERE space_id = $1 AND waits AND hidden_at IS NULL) x ORDER BY created_at LIMIT 100`,
        [r.sp.id],
      );
      const contacts = await ctx.db.query<{ id: string; from_id: string; body: string; created_at: string | Date }>('SELECT id, from_id, body, created_at FROM yuh_space_contacts WHERE space_id = $1 AND handled_at IS NULL ORDER BY created_at', [r.sp.id]);
      const a = await authors([...requests.map((x) => x.user_id), ...reported.map((x) => x.author_id), ...waiting.map((x) => x.author_id), ...contacts.map((x) => x.from_id)], m.id);
      return reply.send({
        ok: true,
        requests: requests.map((x) => ({ person: a.view(x.user_id), at: iso(x.at) })),
        reported: reported.map((x) => ({ kind: x.kind, id: x.id, text: x.body.slice(0, 300), author: a.view(x.author_id) })),
        waiting: waiting.map((x) => ({ kind: x.kind, id: x.id, text: x.body.slice(0, 2000), author: a.view(x.author_id) })),
        messages: contacts.map((x) => ({ id: x.id, from: a.view(x.from_id), body: x.body, at: iso(x.created_at) })),
      });
    });
    app.post<{ Params: { id: string; cid: string } }>('/v1/spaces/:id/messages/:cid/done', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await allowedTo(req.params.id, m.id, 'moderate', reply);
      if (!r) return reply;
      await ctx.db.query('UPDATE yuh_space_contacts SET handled_at = $3 WHERE id = $1 AND space_id = $2', [req.params.cid, r.sp.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
  };
}
