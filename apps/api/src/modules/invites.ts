import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { invites as I, isCover, type CoverId } from '@yuhshi/registers/invites';
import { isCode } from '@yuhshi/registers/links';
import { earnRule } from '@yuhshi/registers/points';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { notify } from './notifications';
import { award } from './points';
import { freeCode, offPlatform, people } from './posts';

/**
 * Inviting friends (registers/invites.v1.json): a blank passport with a note, shared by the person themselves. Joining
 * from one is told only by the person who joined. Thanks are passport covers; points only if the points register says so.
 */
const DAY = 86_400_000;
type Invite = { id: string; user_id: string; code: string; note: string | null; cover: CoverId; created_at: string | Date; ends_at: string | Date; back_at: string | Date | null };
const iso = (d: string | Date) => new Date(d).toISOString();

const joined = async (db: Db, inviteId: string) => Number((await db.query<{ n: number }>('SELECT count(*)::int AS n FROM invite_joins WHERE invite_id = $1', [inviteId]))[0]!.n);
/** An invitation that still opens: not taken back, not past its days, not used up, and its maker's account is running. */
async function openInvite(db: Db, code: string, now: Date): Promise<Invite | null> {
  if (!isCode(code)) return null;
  const v = (await db.query<Invite>('SELECT i.* FROM invites i JOIN users u ON u.id = i.user_id WHERE i.code = $1 AND i.back_at IS NULL AND i.ends_at > $2 AND u.frozen_at IS NULL', [code, now.toISOString()]))[0];
  return v && (await joined(db, v.id)) < I.open.usesEach ? v : null;
}
/** The covers someone may use: YuhShi's plain one, and the thank-yous once a person they invited finished the age check. */
async function thanked(db: Db, userId: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM invite_joins WHERE inviter_id = $1 AND checked_at IS NOT NULL LIMIT 1', [userId])).length > 0;
}

/** Every minute: who joined from an invitation and has finished the age check since, and the points if they are switched on. */
export async function sweepInvites(ctx: AppContext): Promise<{ checked: number }> {
  const now = ctx.now();
  const checked = (await ctx.db.query('UPDATE invite_joins j SET checked_at = $1 FROM users u WHERE u.id = j.user_id AND u.age_checked_at IS NOT NULL AND j.checked_at IS NULL RETURNING j.user_id', [now.toISOString()])).length;
  const since = new Date(now.getTime() - I.points.backDays * DAY).toISOString();
  for (const id of ['referral-verified', 'referral-pass'] as const) {
    if (!earnRule(id).active) continue;
    const rows = await ctx.db.query<{ user_id: string; inviter_id: string }>(
      `SELECT j.user_id, j.inviter_id FROM invite_joins j WHERE j.checked_at IS NOT NULL AND j.at > $1
          AND ($2 = 'referral-verified' OR EXISTS (SELECT 1 FROM pay_orders o WHERE o.user_id = j.user_id AND o.kind = 'plan' AND o.status = 'paid' AND o.amount_minor > 0))
          AND NOT EXISTS (SELECT 1 FROM points_ledger l WHERE l.user_id = j.inviter_id AND l.rule = $2 AND l.ref = j.user_id) ORDER BY j.at LIMIT 200`,
      [since, id],
    );
    for (const r of rows) {
      const month = Number((await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM points_ledger WHERE user_id = $1 AND rule = $2 AND at >= date_trunc('month', $3::timestamptz)", [r.inviter_id, id, now.toISOString()]))[0]!.n);
      if (month < I.points.friendsAMonth) await award(ctx.db, r.inviter_id, id, r.user_id, now);
    }
  }
  return { checked };
}

export function invitesModule(ctx: AppContext) {
  const db = ctx.db;
  async function mine(userId: string) {
    const now = ctx.now();
    const list = await db.query<Invite>('SELECT * FROM invites WHERE user_id = $1 AND back_at IS NULL AND ends_at > $2 ORDER BY created_at DESC, id DESC', [userId, now.toISOString()]);
    const who = await db.query<{ user_id: string }>('SELECT user_id FROM invite_joins WHERE inviter_id = $1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $1 AND b.blocked_id = user_id) OR (b.blocker_id = user_id AND b.blocked_id = $1)) ORDER BY at DESC LIMIT 50', [userId]);
    const known = await people(db, who.map((w) => w.user_id), now);
    return {
      ok: true,
      covers: [I.covers.own, ...((await thanked(db, userId)) ? I.covers.thanks : [])],
      invites: list.map((v) => ({ id: v.id, code: v.code, note: v.note, cover: v.cover, link: `${ctx.siteOrigin}/invite/${v.code}`, at: iso(v.created_at), endsAt: iso(v.ends_at) })),
      joined: who.map((w) => known.get(w.user_id)).filter(Boolean),
    };
  }
  /** What someone who opens an invitation sees: who sent it, their country and note. Nothing else about them. */
  async function shown(v: Invite) {
    const p = (await people(db, [v.user_id], ctx.now())).get(v.user_id);
    return { name: p?.displayName ?? null, country: p?.country ?? null, note: v.note, cover: v.cover };
  }

  return async (app: FastifyInstance) => {
    app.get('/v1/invites', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      return userId ? reply.send(await mine(userId)) : reply;
    });
    app.post<{ Body: { note?: unknown; cover?: unknown } }>('/v1/invites', async (req, reply) => {
      const now = ctx.now();
      const userId = await requireUser(db, now, req, reply);
      if (!userId) return reply;
      if (!(await db.query('SELECT 1 FROM users WHERE id = $1 AND age_checked_at IS NOT NULL', [userId])).length) return fail(reply, 'ageCheckNeeded', 'Check your age once, then you can invite friends.');
      const note = typeof req.body?.note === 'string' ? req.body.note.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
      if ([...note].length > I.note.maxChars) return fail(reply, 'invalid', `Keep your note to ${I.note.maxChars} letters.`, { field: 'note' });
      // The page is open to anyone with the link, so a note never carries a way to reach or pay someone.
      if (offPlatform(note)) return fail(reply, 'invalid', 'A note can’t share phone numbers, addresses, other apps or payment details.', { field: 'note' });
      const cover = req.body?.cover ?? I.covers.own;
      if (!isCover(cover) || (cover !== I.covers.own && !(await thanked(db, userId)))) return fail(reply, 'invalid', 'Choose one of your covers.', { field: 'cover' });
      const said = await db.transaction(async (tx) => {
        // One at a time for each person, so two taps can't pass the limit together.
        await tx.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const open = Number((await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM invites WHERE user_id = $1 AND back_at IS NULL AND ends_at > $2', [userId, now.toISOString()]))[0]!.n);
        if (open >= I.open.most) return false;
        let code = await freeCode(tx);
        while ((await tx.query('SELECT 1 FROM invites WHERE code = $1', [code])).length) code = await freeCode(tx);
        await tx.query('INSERT INTO invites (id, user_id, code, note, cover, created_at, ends_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('invite'), userId, code, note || null, cover, now.toISOString(), new Date(now.getTime() + I.open.days * DAY).toISOString()]);
        return true;
      });
      if (!said) return fail(reply, 'conflict', `You have ${I.open.most} open invitations. Take one back to make another.`);
      return reply.send(await mine(userId));
    });
    /** Taking one back closes its page. People who already joined from it stay joined. */
    app.delete<{ Params: { id: string } }>('/v1/invites/:id', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      await db.query('UPDATE invites SET back_at = $3 WHERE id = $1 AND user_id = $2 AND back_at IS NULL', [req.params.id, userId, ctx.now().toISOString()]);
      return reply.send(await mine(userId));
    });

    /** For someone who has just joined: the invitation they opened, if they can still say so. */
    async function claimable(userId: string, code: string): Promise<Invite | null> {
      const v = await openInvite(db, code, ctx.now());
      if (!v || v.user_id === userId) return null;
      const fresh = await db.query('SELECT 1 FROM users WHERE id = $1 AND created_at > $2', [userId, new Date(ctx.now().getTime() - I.claim.withinDaysOfJoining * DAY).toISOString()]);
      const before = await db.query('SELECT 1 FROM invite_joins WHERE user_id = $1', [userId]);
      const blocked = await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)', [userId, v.user_id]);
      return fresh.length && !before.length && !blocked.length ? v : null;
    }
    app.get<{ Params: { code: string } }>('/v1/invites/from/:code', async (req, reply) => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return reply;
      const v = await claimable(userId, req.params.code.toLowerCase());
      return v ? reply.send({ ok: true, invite: await shown(v) }) : fail(reply, 'notFound', 'This invitation is closed.');
    });
    /** "Tell them you joined": only now does the person who invited them learn it. */
    app.post<{ Params: { code: string } }>('/v1/invites/from/:code', async (req, reply) => {
      const now = ctx.now();
      const userId = await requireUser(db, now, req, reply);
      if (!userId) return reply;
      const v = await claimable(userId, req.params.code.toLowerCase());
      if (!v) return fail(reply, 'notFound', 'This invitation is closed.');
      const done = await db.query('INSERT INTO invite_joins (user_id, invite_id, inviter_id, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING user_id', [userId, v.id, v.user_id, now.toISOString()]);
      if (done.length) await notify(db, { userId: v.user_id, kind: 'invite-joined', subject: userId, actorId: userId, now });
      return reply.send({ ok: true, person: (await people(db, [v.user_id], now)).get(v.user_id) ?? null });
    });

    /** For yuhshi.com/invite/{code}: only what the sender put on it. */
    app.get<{ Params: { code: string } }>('/v1/public/invites/:code', async (req, reply) => {
      const v = await openInvite(db, req.params.code.toLowerCase(), ctx.now());
      reply.header('cache-control', 'no-store');
      return v ? reply.send({ ok: true, invite: await shown(v) }) : fail(reply, 'notFound', 'This invitation is closed.');
    });
  };
}
