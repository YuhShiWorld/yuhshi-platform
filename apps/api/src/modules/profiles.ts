import type { FastifyInstance } from 'fastify';
import { isId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { endOf, LENGTHS, partShown, PARTS, profileModes as R, REASONS, STATES, type AwayLength, type AwayWeek, type PartFor, type ProfileMode, type ProfilePart, type ProfileState } from '@yuhshi/registers/profile-modes';
import { WEEKDAYS, type Weekday } from '@yuhshi/registers/push';
import { requireUser } from '../auth';
import { awayNow, goesOn, lookAt, modeOf, settleVideos, writing } from '../profile-mode';
import { fail, type AppContext } from '../server';
import { notify } from './notifications';
import { people } from './posts';

/**
 * A person's profile page and the modes of one's own (registers/profile-modes.v1.json). The answer for someone blocked,
 * hidden or not there is the same, so it never tells which. It says what can be done, never a number of people.
 */
const NOBODY = 'This profile isn’t here.';
const isWeek = (x: unknown): x is AwayWeek => {
  const w = x as AwayWeek;
  const hour = (h: unknown) => Number.isInteger(h) && (h as number) >= 0 && (h as number) <= 24;
  return !!w && typeof w === 'object' && hour(w.from) && hour(w.to) && w.from !== w.to && w.from < 24 && Array.isArray(w.days) && w.days.length > 0 && w.days.every((d) => WEEKDAYS.includes(d as Weekday));
};

export function profilesModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const mine = async (me: string) => {
      const { now: state, ...mode } = await modeOf(db, me, ctx.now());
      const asks = await db.query<{ asker_id: string; at: string | Date }>(
        `SELECT asker_id, at FROM keep_asks a WHERE person_id = $1 AND no_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = a.asker_id) OR (b.blocker_id = a.asker_id AND b.blocked_id = $1)) ORDER BY at DESC LIMIT 200`,
        [me],
      );
      const who = await people(db, [...mode.reach, ...asks.map((a) => a.asker_id)], ctx.now());
      return {
        ok: true, mode, state,
        reach: mode.reach.map((id) => who.get(id)).filter(Boolean),
        asks: asks.map((a) => ({ person: who.get(a.asker_id)!, at: new Date(a.at).toISOString() })).filter((a) => a.person),
      };
    };
    app.get('/v1/me/profile-mode', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      return me ? reply.send(await mine(me)) : reply;
    });

    // Before hiding: what other people are in with them, by name (profile-mode.ts goesOn).
    app.get('/v1/me/profile-mode/goes-on', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const { items, more } = await goesOn(db, me, ctx.now());
      const who = await people(db, items.map((i) => i.other).filter((x): x is string => !!x), ctx.now());
      return reply.send({ ok: true, more, items: items.map(({ other, ...i }) => ({ ...i, with: other ? (who.get(other)?.displayName ?? null) : null })) });
    });

    app.put<{ Body: { private?: unknown; state?: unknown; length?: unknown; day?: unknown; reason?: unknown; week?: unknown; reach?: unknown; parts?: unknown } }>('/v1/me/profile-mode', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const b = req.body ?? {};
      const now = ctx.now();
      const { now: _state, ...was } = await modeOf(db, me, now);
      const next: ProfileMode = { ...was, parts: { ...was.parts } };
      if (b.private !== undefined) {
        if (typeof b.private !== 'boolean') return fail(reply, 'invalid', 'Choose Public or Private.', { field: 'private' });
        next.private = b.private;
      }
      if (b.state !== undefined) {
        if (!STATES.includes(b.state as ProfileState)) return fail(reply, 'invalid', 'Choose Available, Unavailable or Hidden.', { field: 'state' });
        next.state = b.state as ProfileState;
        if (next.state === 'here') [next.until, next.reason] = [null, null];
        else {
          if (!LENGTHS.includes(b.length as AwayLength)) return fail(reply, 'invalid', 'Choose for how long.', { field: 'length' });
          const until = endOf(b.length as AwayLength, now, typeof b.day === 'string' ? b.day : null);
          if (until === false) return fail(reply, 'invalid', 'Choose a day from tomorrow, at most a year ahead.', { field: 'day' });
          next.until = until;
          next.reason = null;
        }
      }
      if (b.reason !== undefined && b.reason !== null) {
        if (!REASONS.includes(b.reason as never)) return fail(reply, 'invalid', 'Choose a reason from the list, or none.', { field: 'reason' });
        next.reason = next.state === 'away' ? (b.reason as ProfileMode['reason']) : null;
      } else if (b.reason === null) next.reason = null;
      if (b.week !== undefined) {
        if (b.week !== null && !isWeek(b.week)) return fail(reply, 'invalid', 'Choose the days and two different hours.', { field: 'week' });
        next.week = b.week === null ? null : { from: (b.week as AwayWeek).from, to: (b.week as AwayWeek).to, days: WEEKDAYS.filter((d) => (b.week as AwayWeek).days.includes(d)) };
      }
      if (b.reach !== undefined) {
        const ids = Array.isArray(b.reach) ? [...new Set(b.reach)] : null;
        if (!ids || ids.length > R.reach.max || !ids.every((id) => isId(id as string, 'user') && id !== me)) return fail(reply, 'invalid', `Choose up to ${R.reach.max} people.`, { field: 'reach' });
        const known = await db.query<{ id: string }>('SELECT creator_id AS id FROM keep_up WHERE user_id = $1 AND creator_id = ANY($2) UNION SELECT user_id FROM keep_up WHERE creator_id = $1 AND user_id = ANY($2)', [me, ids]);
        if (known.length !== ids.length) return fail(reply, 'forbidden', 'Choose people you keep up with, or who keep up with you.', { field: 'reach' });
        next.reach = ids as string[];
      }
      if (b.parts !== undefined) {
        const p = b.parts as Record<string, unknown>;
        if (!p || typeof p !== 'object' || !Object.entries(p).every(([k, v]) => PARTS.includes(k as ProfilePart) && R.partOptions.includes(v as string))) return fail(reply, 'invalid', 'Choose who sees each part.', { field: 'parts' });
        next.parts = { ...next.parts, ...(p as Record<ProfilePart, PartFor>) };
      }
      await db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO profile_modes (user_id, private, state, until, reason, week, reach, parts, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (user_id) DO UPDATE SET private = $2, state = $3, until = $4, reason = $5, week = $6, reach = $7, parts = $8, at = $9`,
          [me, next.private, next.state, next.until, next.reason, next.week ? JSON.stringify(next.week) : null, next.reach, JSON.stringify(next.parts), now.toISOString()],
        );
        if (was.private !== next.private || (was.state === 'hidden') !== (next.state === 'hidden')) await settleVideos(tx, me);
        // Public again: whoever still waits can keep up now, and nobody is told that there was a question.
        if (was.private && !next.private) {
          await tx.query('INSERT INTO keep_up (user_id, creator_id, at) SELECT asker_id, person_id, $2 FROM keep_asks a WHERE person_id = $1 AND no_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = a.asker_id) OR (b.blocker_id = a.asker_id AND b.blocked_id = $1)) ON CONFLICT DO NOTHING', [me, now.toISOString()]);
          await tx.query('DELETE FROM keep_asks WHERE person_id = $1', [me]);
          await tx.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'keep-ask'", [me]);
        }
      });
      return reply.send(await mine(me));
    });

    // Yes or no to someone who asked to keep up. A no is kept quietly and never told.
    app.post<{ Params: { userId: string }; Body: { yes?: unknown } }>('/v1/me/keep-asks/:userId', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const asker = req.params.userId;
      if (typeof req.body?.yes !== 'boolean') return fail(reply, 'invalid', 'Choose yes or no.');
      const yes = req.body.yes;
      const now = ctx.now();
      await db.transaction(async (tx) => {
        const open = isId(asker, 'user') && (await tx.query(yes ? 'DELETE FROM keep_asks WHERE asker_id = $1 AND person_id = $2 AND no_at IS NULL RETURNING asker_id' : 'UPDATE keep_asks SET no_at = $3 WHERE asker_id = $1 AND person_id = $2 AND no_at IS NULL RETURNING asker_id', yes ? [asker, me] : [asker, me, now.toISOString()])).length > 0;
        if (open && yes) {
          await tx.query('INSERT INTO keep_up (user_id, creator_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [asker, me, now.toISOString()]);
          await notify(tx, { userId: asker, kind: 'keep-yes', subject: me, actorId: me, now });
        }
        await tx.query("DELETE FROM notifications WHERE user_id = $1 AND kind = 'keep-ask' AND actor_id = $2", [me, asker]);
      });
      return reply.send(await mine(me));
    });

    // Someone stops keeping up with you, without a block. They are not told; on a private profile they would ask again.
    app.post<{ Params: { userId: string } }>('/v1/people/:userId/stop-them', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      await db.query('DELETE FROM keep_up WHERE user_id = $1 AND creator_id = $2', [req.params.userId, me]);
      return reply.send({ ok: true });
    });

    /** By id, or by "@username", an old one too. */
    const find = async (db_: Db, who: string): Promise<string | null> => {
      if (isId(who, 'user')) return (await db_.query('SELECT 1 FROM users WHERE id = $1 AND display_name IS NOT NULL', [who])).length ? who : null;
      return (await db_.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE lower(name) = $1', [who.replace(/^@/, '').toLowerCase()]))[0]?.owner_id ?? null;
    };
    app.get<{ Params: { who: string } }>('/v1/profiles/:who', async (req, reply) => {
      const me = await requireUser(db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const id = await find(db, req.params.who);
      const look = id ? await lookAt(db, me, id, now) : 'gone';
      const p = id && look !== 'gone' ? (await people(db, [id], now)).get(id) : undefined;
      if (!id || !p || !p.displayName) return fail(reply, 'notFound', NOBODY);
      const self = look === 'self';
      const m = await modeOf(db, id, now);
      const keepsUp = (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [me, id])).length > 0;
      const withYou = (await db.query('SELECT 1 FROM keep_up WHERE user_id = $1 AND creator_id = $2', [id, me])).length > 0;
      const asked = !keepsUp && (await db.query('SELECT 1 FROM keep_asks WHERE asker_id = $1 AND person_id = $2', [me, id])).length > 0;
      const asksYou = (await db.query('SELECT 1 FROM keep_asks WHERE asker_id = $2 AND person_id = $1 AND no_at IS NULL', [me, id])).length > 0;
      const u = (await db.query<{ languages: string[]; age_checked_at: unknown }>('SELECT languages, age_checked_at FROM users WHERE id = $1', [id]))[0]!;
      const shows = (part: ProfilePart) => look !== 'closed' && partShown(m.parts[part], { self, keepsUp });
      const write = self ? 'no' : await writing(db, me, id);
      const away = self ? (m.now === 'here' ? null : { until: m.until, reason: m.reason }) : m.now === 'here' ? null : await awayNow(db, id, me, now);
      const { country, ...person } = p;
      return reply.send({
        ok: true,
        person: { ...person, country: shows('country') ? country : null },
        self, private: m.private, closed: look === 'closed', state: self ? m.now : m.now === 'away' ? 'away' : 'here', away,
        keepsUp, withYou, asked, asksYou,
        // What the page offers: writing as it stands between the two, and a call only when it would ring.
        write, call: write === 'yes' && !away && !!u.age_checked_at,
        languages: shows('languages') ? u.languages : [],
        lists: shows('lists'), collections: shows('collections'), videos: look !== 'closed',
      });
    });
  };
}
