import { coverOf, coversOf, markWords, wordsRefused } from '../public-words';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { liveHoursFor, liveRules, newId, planAllowances } from '@yuhshi/contracts';
import { familyOwner } from '../billing-plans';
import type { Db } from '@yuhshi/db';
import { placeByCode, reportReason, safety } from '@yuhshi/registers';
import { now as NOW } from '@yuhshi/registers/now';
import { calls as CALLS } from '@yuhshi/registers/calls';
import { minutesUsed, planCanGoLive, pub as P, type PubAudience } from '@yuhshi/registers/pub';
import { requireSession } from '../auth';
import { noRoomFor } from '../kept-files';
import { awayFor } from '../kindly';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { isCountryCode } from '@yuhshi/geo';
import { markImportant } from './important-live';
import { clearBetween, notify } from './notifications';
import { people } from './posts';
import { codeLength, newCode, shareLink } from '@yuhshi/registers/links';
import { roomPass, roomServer, tellRoomServer } from './rooms';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { intake } from '../video';
import { sendVideo } from './exchanges';
import { decidePhoto } from './photos';
import { checkSound, soundSections } from './rights';
import { scanVideo } from './videos';
import { teamHours } from '../org-hours';
import { closeOutside, openPubRoom, stopOutside, tellOutside } from '../pub-outside';
import { livePicture, pruneLive, sendLivePicture, sendPicture, sweepLiveStills } from '../live-pictures';

/**
 * YuhPub, Public Live (registers/pub.v1.json; built under rule 47 so it works the moment YuhShi's room server is on).
 * A member on Plus or above goes live to Public, Keep ups only or Private, with Except…; everyone watching gets a short
 * pass to the room server that lets them watch only. The host can bring up to 3 people on screen, who say yes first.
 * Minutes count by people watching (one for every 20, at least one); only the host sees numbers. Live chat sits beside
 * the picture; Report and Block are one tap away for everyone.
 */
const DAY = 86_400_000;
const SEEN_MS = 60_000;
type Stream = {
  id: string; host_id: string; title: string | null; audience: PubAudience; except_ids: string[]; invited_ids: string[]; country: string | null; keep_replay: boolean;
  started_at: string | Date; ended_at: string | Date | null; end_reason: string | null; counted_at: string | Date; used_minutes: number; replay_status: string | null; replay_key: string | null;
  replay_egress: string | null; replay_seconds: number | null; replay_rule: string | null; replay_until: string | Date | null; replay_attempts: number; code: string | null; reactions: boolean;
};
type Person = { user_id: string; joined_at: string | Date; seen_at: string | Date; left_at: string | Date | null; invited_at: string | Date | null; on_screen: boolean; removed_at: string | Date | null };
type Member = { id: string; plan: string; country: string | null; age_checked_at: string | Date | null };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const COLS = 'id, host_id, title, audience, except_ids, invited_ids, country, keep_replay, started_at, ended_at, end_reason, counted_at, used_minutes, replay_status, replay_key, replay_egress, replay_seconds, replay_rule, replay_until, replay_attempts, code, reactions';
const roomOf = (id: string) => `pub-${id}`;

async function getStream(db: Pick<Db, 'query'>, id: string): Promise<Stream | null> {
  return (await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE id = $1`, [id]))[0] ?? null;
}
async function personOf(db: Pick<Db, 'query'>, streamId: string, userId: string): Promise<Person | null> {
  return (await db.query<Person>('SELECT user_id, joined_at, seen_at, left_at, invited_at, on_screen, removed_at FROM pub_people WHERE stream_id = $1 AND user_id = $2', [streamId, userId]))[0] ?? null;
}
async function blockedEither(db: Pick<Db, 'query'>, a: string, b: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b])).length > 0;
}

/** The free code of a Public YuhPub's address (yuhshi.com/live/…), made as it starts. */
async function pubCode(db: Pick<Db, 'query'>): Promise<string> {
  const count = (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM pub_streams WHERE code IS NOT NULL'))[0]?.n ?? 0;
  for (;;) {
    const code = newCode((n) => new Uint8Array(randomBytes(n)), codeLength(count));
    if (!(await db.query('SELECT 1 FROM pub_streams WHERE code = $1', [code])).length) return code;
  }
}

/** Who may watch: the host's audience, never anyone left out with Except…, never across a block, adults who finished the age check. */
export async function maySeePub(db: Db, s: Stream, viewer: Member): Promise<boolean> {
  if (s.host_id === viewer.id) return true;
  if (!viewer.age_checked_at) return false;
  if (s.except_ids.includes(viewer.id)) return false;
  if (await blockedEither(db, s.host_id, viewer.id)) return false;
  if ((await personOf(db, s.id, viewer.id))?.removed_at) return false;
  if (s.audience === 'public') return true;
  if (s.audience === 'private') return s.invited_ids.includes(viewer.id);
  return (await mutualsOf(db, viewer.id)).includes(s.host_id);
}

/** The live YuhPub at this address, when this person may watch it. Over, private or left out reads as nothing. */
export async function pubByCode(db: Db, code: string, userId: string): Promise<string | null> {
  const s = (await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE code = $1 AND ended_at IS NULL`, [code]))[0];
  const viewer = s && (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [userId]))[0];
  return s && viewer && (await maySeePub(db, s, viewer)) ? s.id : null;
}

/**
 * Whose minutes these are (YuhPub hours in YuhPass Fam, M's list 2026-12-23): a family's YuhPub hours belong to the
 * family together, so the pool is the family's owner and everyone in it; anyone else is a pool of one.
 */
export async function pubPool(db: Pick<Db, 'query'>, userId: string): Promise<{ owner: string; people: string[] }> {
  const owner = (await familyOwner(db as Db, userId)) ?? userId;
  const members = (await db.query<{ member_id: string }>("SELECT member_id FROM pay_family WHERE owner_id = $1 AND state = 'in'", [owner])).map((r) => r.member_id);
  return { owner, people: [...new Set([owner, ...members])] };
}

/** The pool's YuhPub minutes for this calendar month: what its plan includes, what it used, and bought minutes left. */
async function poolMinutes(db: Pick<Db, 'query'>, userId: string, now: Date): Promise<{ included: number; usedMonth: number; bought: number; people: string[] }> {
  // A seat in a business: its team's hours together, and the bought ones of this person alone (org-hours.ts).
  const team = await teamHours(db, userId, now);
  const pool = team ? { owner: userId, people: [userId] } : await pubPool(db, userId);
  const owner = (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [pool.owner]))[0];
  const plan = owner?.plan ?? 'free';
  const tier = (plan in planAllowances ? plan : ['team', 'business', 'enterprise'].includes(plan) ? 'org' : 'free') as keyof typeof planAllowances | 'org';
  const band = ((owner?.country && placeByCode(owner.country)?.priceBand) || 'A') as keyof typeof liveRules.hoursShareByBand;
  const included = team ? team.included : tier === 'org' ? liveRules.orgHoursPerSeat * 60 : liveHoursFor(tier, band) * 60;
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const usedMonth = Number((await (team
    ? db.query<{ n: number | string }>('SELECT coalesce(sum(used_minutes), 0) AS n FROM pub_streams WHERE org_id = $1 AND started_at >= $2', [team.orgId, monthStart])
    : db.query<{ n: number | string }>('SELECT coalesce(sum(used_minutes), 0) AS n FROM pub_streams WHERE host_id = ANY($1) AND org_id IS NULL AND started_at >= $2', [pool.people, monthStart])))[0]?.n ?? 0);
  // Bought minutes never end with the month: everything bought by the pool's people, less what they used of it.
  const boughtAll = Number((await db.query<{ n: number | string }>('SELECT coalesce(sum(minutes), 0) AS n FROM pub_hour_credits WHERE user_id = ANY($1)', [pool.people]))[0]?.n ?? 0);
  const spent = Number((await db.query<{ n: number | string }>('SELECT coalesce(sum(minutes), 0) AS n FROM pub_hour_spent WHERE user_id = ANY($1)', [pool.people]))[0]?.n ?? 0);
  return { included, usedMonth, bought: Math.max(0, boughtAll - spent), people: pool.people };
}

/** YuhPub minutes left for this member: the included minutes left this month, plus the bought minutes still unused. */
export async function minutesLeft(db: Pick<Db, 'query'>, m: Member, now: Date): Promise<number> {
  const p = await poolMinutes(db, m.id, now);
  return Math.max(0, Math.floor(Math.max(0, p.included - p.usedMonth) + p.bought));
}

/** Counts minutes a host used: those past the month's included minutes come out of the bought minutes, which carry on. */
async function spend(db: Pick<Db, 'query'>, hostId: string, used: number, now: Date): Promise<void> {
  if (used <= 0) return;
  const p = await poolMinutes(db, hostId, now);
  const past = Math.max(0, p.usedMonth + used - p.included) - Math.max(0, p.usedMonth - p.included);
  let take = Math.min(past, p.bought);
  // Spent from whoever bought them, oldest first, so someone who leaves a family takes only what is left of theirs.
  const owners = await db.query<{ user_id: string; bought: number | string; spent: number | string }>(
    `SELECT c.user_id, sum(c.minutes) AS bought, coalesce(max(s.minutes), 0) AS spent FROM pub_hour_credits c LEFT JOIN pub_hour_spent s ON s.user_id = c.user_id
      WHERE c.user_id = ANY($1) GROUP BY c.user_id ORDER BY min(c.at), c.user_id`,
    [p.people],
  );
  for (const o of owners) {
    if (take <= 0) break;
    const mine = Math.min(take, Math.max(0, Number(o.bought) - Number(o.spent)));
    if (mine <= 0) continue;
    await db.query('INSERT INTO pub_hour_spent (user_id, minutes) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET minutes = pub_hour_spent.minutes + $2', [o.user_id, mine]);
    take -= mine;
  }
}

async function watchingNow(db: Pick<Db, 'query'>, s: Stream, now: Date): Promise<number> {
  return Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM pub_people WHERE stream_id = $1 AND user_id <> $2 AND left_at IS NULL AND removed_at IS NULL AND seen_at >= $3', [s.id, s.host_id, new Date(now.getTime() - SEEN_MS).toISOString()]))[0]?.n ?? 0);
}

/** Ends a YuhPub, and every copy of it elsewhere (registers/live-elsewhere.v1.json): at once when it is stopped for safety or nobody is there, otherwise after the closing. */
export async function endPub(ctx: AppContext, id: string, reason: string): Promise<void> {
  const db = ctx.db;
  const t = ctx.now().toISOString();
  const done = await db.query<{ id: string; replay_egress: string | null }>("UPDATE pub_streams SET ended_at = $2, end_reason = $3, replay_status = CASE WHEN keep_replay AND replay_egress IS NULL THEN 'failed' ELSE replay_status END WHERE id = $1 AND ended_at IS NULL RETURNING id, replay_egress", [id, t, reason]);
  if (!done.length) return;
  await db.query('UPDATE pub_people SET left_at = $2 WHERE stream_id = $1 AND left_at IS NULL', [id, t]);
  await db.query('UPDATE pub_people SET reaction = NULL, reacted_at = NULL WHERE stream_id = $1 AND reacted_at IS NOT NULL', [id]);
  if (done[0]!.replay_egress) await egressCall(ctx, 'StopEgress', { egress_id: done[0]!.replay_egress }, roomOf(id));
  const takeAway = () => tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(id) });
  if (reason === 'safety' || reason === 'host-away') {
    await Promise.all([stopOutside(ctx, id), takeAway()]);
  } else if (!(await closeOutside(ctx, id, takeAway))) await takeAway();
  // The live stills go with it (held ones stay for the safety team).
  await pruneLive(ctx, id, true);
}

/** Whether YuhShi's safety team stopped this person from going live for now (suspended or removed). */
export async function liveStopped(db: Pick<Db, 'query'>, userId: string, now: Date): Promise<boolean> {
  return (await db.query("SELECT 1 FROM decisions WHERE target_id = $1 AND outcome IN ('suspension', 'removal') AND reversed_at IS NULL AND (until IS NULL OR until > $2) LIMIT 1", [userId, now.toISOString()])).length > 0;
}

/** A safety decision stops what is live: the reported YuhPub, or everything a suspended or removed person has on. */
export async function stopLivesFor(ctx: AppContext, d: { outcome: string; targetId: string | null; subjectKind: string; subjectId: string }): Promise<number> {
  const all = ['suspension', 'removal'].includes(d.outcome);
  if (!all && !(d.outcome === 'content-removed' && d.subjectKind === 'pub')) return 0;
  const rows = await ctx.db.query<{ id: string }>('SELECT id FROM pub_streams WHERE ended_at IS NULL AND (id = $1 OR ($2 AND host_id = $3))', [d.subjectKind === 'pub' ? d.subjectId : '', all, d.targetId]);
  for (const r of rows) await endPub(ctx, r.id, 'safety');
  return rows.length;
}

export function pubModule(ctx: AppContext) {
  const pictureScanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async function (app: FastifyInstance) {
    const db = ctx.db;
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return null;
      return (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    async function seeable(id: string, m: Member, reply: FastifyReply): Promise<Stream | null> {
      const s = await getStream(db, id);
      if (!s || !(await maySeePub(db, s, m))) {
        fail(reply, 'notFound', 'This YuhPub is not available.');
        return null;
      }
      return s;
    }

    /** Counts the minutes since the last count and ends the YuhPub when they run out or it reaches its longest. */
    async function tick(s: Stream): Promise<Stream> {
      if (s.ended_at) return s;
      const t = ctx.now();
      const since = (t.getTime() - new Date(s.counted_at).getTime()) / 60_000;
      if (since > 0) {
        const used = since * minutesUsed(await watchingNow(db, s, t), liveRules.viewersPerHour);
        // Bought minutes are spent first only past the month's included ones, before this count is added.
        await spend(db, s.host_id, used, t);
        await db.query('UPDATE pub_streams SET used_minutes = used_minutes + $2, counted_at = $3 WHERE id = $1', [s.id, used, t.toISOString()]);
      }
      const host = (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [s.host_id]))[0]!;
      if ((await minutesLeft(db, host, t)) <= 0) await end(s, 'out-of-minutes');
      else if (t.getTime() - new Date(s.started_at).getTime() >= P.maxMinutes * 60_000) await end(s, 'longest');
      return (await getStream(db, s.id))!;
    }

    const end = (s: Stream, reason: string) => endPub(ctx, s.id, reason);

    async function view(s: Stream, m: Member) {
      const t = ctx.now();
      const youAreHost = s.host_id === m.id;
      const all = await db.query<Person>('SELECT user_id, joined_at, seen_at, left_at, invited_at, on_screen, removed_at FROM pub_people WHERE stream_id = $1', [s.id]);
      const onScreen = all.filter((p) => p.on_screen && !p.left_at && !p.removed_at).map((p) => p.user_id);
      const found = await people(db, [s.host_id, ...onScreen], t);
      const person = (id: string) => {
        const p = found.get(id);
        return { userId: id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null };
      };
      const me = all.find((p) => p.user_id === m.id);
      // The host's list of people watching now (newest first), to bring someone on screen or take them out.
      const fresh = t.getTime() - SEEN_MS;
      const watchingIds = youAreHost ? all.filter((p) => p.user_id !== m.id && !p.left_at && !p.removed_at && !p.on_screen && new Date(p.seen_at).getTime() >= fresh).sort((a, b) => new Date(b.joined_at).getTime() - new Date(a.joined_at).getTime()).slice(0, 50).map((p) => p.user_id) : [];
      const invitedIds = new Set(all.filter((p) => p.invited_at && !p.on_screen).map((p) => p.user_id));
      if (watchingIds.length) for (const [k, v] of await people(db, watchingIds, t)) found.set(k, v);
      const host = youAreHost ? (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [m.id]))[0]! : null;
      const left = host ? await minutesLeft(db, host, t) : null;
      return {
        id: s.id,
        title: s.title,
        audience: youAreHost ? s.audience : undefined,
        // Only a Public YuhPub has an address anyone may share, and only while it is live.
        link: s.code && s.audience === 'public' && !s.ended_at ? shareLink('live', { code: s.code }) : null,
        host: person(s.host_id),
        youAreHost,
        startedAt: iso(s.started_at),
        live: !s.ended_at,
        reactions: s.reactions,
        ended: s.ended_at ? { at: iso(s.ended_at), reason: s.end_reason } : null,
        onScreen: onScreen.map(person),
        watchers: youAreHost ? watchingIds.map((id) => ({ ...person(id), invited: invitedIds.has(id) })) : null,
        youOnScreen: Boolean(me?.on_screen && !me.left_at),
        youInvited: Boolean(me?.invited_at && !me.on_screen && !me.left_at),
        // Only the host sees numbers: how many are watching and how many minutes are left this month.
        counts: youAreHost ? { watching: await watchingNow(db, s, t), minutesLeft: left, warn: left !== null && left <= P.warnMinutesLeft } : null,
        replay: youAreHost ? s.replay_status : null,
      };
    }

    // Whether this member can go live now, and with how many minutes (shown on the Go live panel).
    app.get('/v1/pub/me', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const can = planCanGoLive(m.plan);
      const live = (await db.query<{ id: string }>('SELECT id FROM pub_streams WHERE host_id = $1 AND ended_at IS NULL LIMIT 1', [m.id]))[0]?.id ?? null;
      return reply.send({ ok: true, plan: can ? 'ok' : 'needs-plus', ageChecked: Boolean(m.age_checked_at), minutesLeft: can ? await minutesLeft(db, m, ctx.now()) : 0, shared: can ? (await teamHours(db, m.id, ctx.now())) !== null || (await pubPool(db, m.id)).people.length > 1 : false, team: can && (await teamHours(db, m.id, ctx.now())) !== null, live, roomsOpen: Boolean(await roomServer(ctx)) });
    });

    // Go live.
    app.post<{ Body: { title?: unknown; audience?: unknown; except?: unknown; invited?: unknown; keepReplay?: unknown; important?: unknown; place?: unknown } }>('/v1/pub', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'forbidden', 'Finish the age check before going live. It takes a minute.');
      if (!planCanGoLive(m.plan)) return fail(reply, 'forbidden', 'YuhPub is on YuhPass Plus and above.');
      const t = ctx.now();
      if (await liveStopped(db, m.id, t)) return fail(reply, 'forbidden', 'You can\'t go live while your account is suspended. You can appeal the decision in Settings › Safety.');
      if ((await minutesLeft(db, m, t)) <= 0) return fail(reply, 'forbidden', 'Your YuhPub minutes for this month are used. YuhAddon YuhPub Hours add more.');
      if ((await db.query('SELECT 1 FROM pub_streams WHERE host_id = $1 AND ended_at IS NULL', [m.id])).length) return fail(reply, 'conflict', 'You are already live. End that YuhPub first.');
      // Nobody is told and no minutes are used until YuhShi's room server is on (rule 47: built, honest until connected).
      if (!(await roomServer(ctx))) return fail(reply, 'unavailable', "YuhPub opens when YuhShi's live server is switched on.");
      const audience = (P.audiences as readonly unknown[]).includes(req.body?.audience) ? (req.body!.audience as PubAudience) : (P.defaultAudience as PubAudience);
      const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== m.id))].slice(0, 500) : []);
      const invited = ids(req.body?.invited);
      if (audience === 'private' && !invited.length) return fail(reply, 'invalid', 'Choose who you are inviting to your Private YuhPub.', { field: 'invited' });
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().replace(/\s+/g, ' ').slice(0, 100) || null : null;
      const id = newId('pub', t.getTime());
      await db.query(
        `INSERT INTO pub_streams (id, host_id, title, audience, except_ids, invited_ids, country, keep_replay, started_at, counted_at, code) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10)`,
        [id, m.id, title, audience, audience === 'private' ? [] : ids(req.body?.except), audience === 'private' ? invited : [], m.country, req.body?.keepReplay === true, t.toISOString(), audience === 'public' ? await pubCode(db) : null],
      );
      const team = await teamHours(db, m.id, t);
      if (team) await db.query('UPDATE pub_streams SET org_id = $2 WHERE id = $1', [id, team.orgId]);
      await db.query('INSERT INTO pub_people (stream_id, user_id, joined_at, seen_at, on_screen) VALUES ($1, $2, $3, $3, true)', [id, m.id, t.toISOString()]);
      // "Important", once a week (Keep up settings, improvement 32).
      const important = req.body?.important === true && (await markImportant(db, m.id, id, t));
      // "Live from {place}", only a YuhAtlas place the host chose (improvement 25).
      const place = typeof req.body?.place === 'string' && isCountryCode(req.body.place) ? req.body.place : null;
      if (place) await db.query('UPDATE pub_streams SET place = $2 WHERE id = $1', [id, place]);
      // Tell the people who may watch: the invited for Private, otherwise everyone who keeps up with the host.
      const s = (await getStream(db, id))!;
      const audienceIds = audience === 'private' ? invited : (await db.query<{ user_id: string }>('SELECT user_id FROM keep_up WHERE creator_id = $1 LIMIT 5000', [m.id])).map((r) => r.user_id);
      for (const uid of audienceIds) {
        const viewer = (await db.query<Member>('SELECT id, pass_plan AS plan, country, age_checked_at FROM users WHERE id = $1', [uid]))[0];
        if (viewer && (await maySeePub(db, s, viewer))) await notify(db, { userId: uid, kind: 'pub-live', subject: id, actorId: m.id, link: { pubId: id, ...(place ? { country: place } : {}) }, important, now: t });
      }
      return reply.send({ ok: true, pub: await view(s, m) });
    });

    // YuhPubs live now that you may watch: from people you keep up with first, then public ones.
    app.get('/v1/pub/live', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 200`);
      const keeping = new Set((await db.query<{ creator_id: string }>('SELECT creator_id FROM keep_up WHERE user_id = $1', [m.id])).map((r) => r.creator_id));
      const out = [];
      const away = await awayFor(db, m.id);
      for (const s of rows) {
        if (s.host_id === m.id || away.has(s.host_id) || !(await maySeePub(db, s, m))) continue;
        const host = (await people(db, [s.host_id], ctx.now())).get(s.host_id);
        out.push({ id: s.id, title: s.title, startedAt: iso(s.started_at), keepingUp: keeping.has(s.host_id), picture: Boolean(await livePicture(ctx, s.id)), host: { userId: s.host_id, username: host?.username ?? null, displayName: host?.displayName ?? null, country: host?.country ?? null } });
      }
      out.sort((a, b) => Number(b.keepingUp) - Number(a.keepingUp));
      return reply.send({ ok: true, live: out.slice(0, 50) });
    });

    // The live picture (owner, 2026-12-19): the host's app sends a still of its camera while live; YuhLive cards show
    // the newest one that passed YuhShi's own scan, to the people who may watch.
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/pub/:id/picture', { bodyLimit: 400 * 1024 }, async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s || s.host_id !== m.id) return fail(reply, 'notFound', 'This YuhPub is not available.');
      if (s.ended_at) return fail(reply, 'conflict', 'This YuhPub has ended.');
      return sendLivePicture(ctx, pictureScanner, reply, m.id, s.id, req.body?.data);
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/pub/:id/picture', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      const sent = s.ended_at ? null : await sendPicture(ctx, reply, await livePicture(ctx, s.id), Number(req.query.w));
      return sent ?? fail(reply, 'notFound', 'There is no picture yet.');
    });

    // One YuhPub: watching it says you are here (every few seconds), and the host's look counts the minutes.
    app.get<{ Params: { id: string } }>('/v1/pub/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      let s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      const t = ctx.now().toISOString();
      if (!s.ended_at) {
        await db.query('INSERT INTO pub_people (stream_id, user_id, joined_at, seen_at) VALUES ($1, $2, $3, $3) ON CONFLICT (stream_id, user_id) DO UPDATE SET seen_at = $3, left_at = NULL WHERE pub_people.removed_at IS NULL', [s.id, m.id, t]);
        s = await tick(s);
      }
      return reply.send({ ok: true, pub: await view(s, m) });
    });

    // A pass to the room server: the host and people on screen may send; everyone else only watches.
    app.get<{ Params: { id: string } }>('/v1/pub/:id/pass', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      if (s.ended_at) return fail(reply, 'conflict', 'This YuhPub has ended.');
      const server = await roomServer(ctx);
      if (!server) return fail(reply, 'unavailable', 'YuhPub is not open yet. Try again soon.');
      const me = await personOf(db, s.id, m.id);
      const sends = s.host_id === m.id || Boolean(me?.on_screen && !me.left_at);
      const name = (await people(db, [m.id], ctx.now())).get(m.id)?.displayName ?? undefined;
      const pass = roomPass({ key: server.key, secret: server.secret, identity: m.id, name, room: roomOf(s.id), grants: { roomJoin: true, canPublish: sends, canSubscribe: true, canPublishData: sends }, now: ctx.now(), minutes: NOW.calls.relayCredentialMinutes });
      // Keep a replay: the room server's recorder starts once, when the host first joins (the room exists from then).
      if (s.host_id === m.id && s.keep_replay && !s.replay_egress) {
        await openPubRoom(ctx, s.id);
        await startReplay(ctx, s);
      }
      return reply.send({ ok: true, url: server.url, sends, ...pass });
    });

    app.post<{ Params: { id: string } }>('/v1/pub/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s) return fail(reply, 'notFound', 'This YuhPub is not available.');
      if (s.host_id === m.id) await end(s, 'host');
      else {
        await db.query('UPDATE pub_people SET left_at = $3, on_screen = false WHERE stream_id = $1 AND user_id = $2', [s.id, m.id, ctx.now().toISOString()]);
        await tellOutside(ctx, s.id);
        await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(s.id), identity: m.id, permission: { canPublish: false, canSubscribe: true, canPublishData: false } });
      }
      return reply.send({ ok: true });
    });

    // The host brings someone watching on screen; they say yes first. At most `guests.max` at a time.
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/pub/:id/invite', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s || s.host_id !== m.id || s.ended_at) return fail(reply, 'forbidden', 'Only the host can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      const p = await personOf(db, s.id, target);
      if (!p || p.left_at || p.removed_at || target === m.id) return fail(reply, 'invalid', 'Choose someone who is watching.', { field: 'userId' });
      const on = Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM pub_people WHERE stream_id = $1 AND on_screen AND user_id <> $2 AND left_at IS NULL', [s.id, m.id]))[0]?.n ?? 0);
      if (on >= P.guests.max) return fail(reply, 'conflict', `Up to ${P.guests.max} people can be on screen with you.`);
      await db.query('UPDATE pub_people SET invited_at = $3 WHERE stream_id = $1 AND user_id = $2', [s.id, target, ctx.now().toISOString()]);
      await notify(db, { userId: target, kind: 'pub-guest', subject: s.id, actorId: m.id, link: { pubId: s.id }, now: ctx.now() });
      return reply.send({ ok: true });
    });

    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/v1/pub/:id/invite/answer', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      const me = await personOf(db, s.id, m.id);
      if (!me?.invited_at || s.ended_at) return fail(reply, 'conflict', 'There is no invitation to answer.');
      const yes = req.body?.yes === true;
      await db.query('UPDATE pub_people SET on_screen = $3, invited_at = NULL WHERE stream_id = $1 AND user_id = $2', [s.id, m.id, yes]);
      await tellOutside(ctx, s.id);
      if (yes) await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(s.id), identity: m.id, permission: { canPublish: true, canSubscribe: true, canPublishData: true } });
      return reply.send({ ok: true, pub: await view((await getStream(db, s.id))!, m) });
    });

    // Off the screen: a guest goes back to watching, or the host takes them off.
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/pub/:id/off', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s) return fail(reply, 'notFound', 'This YuhPub is not available.');
      const target = s.host_id === m.id && typeof req.body?.userId === 'string' ? req.body.userId : m.id;
      if (target === s.host_id) return fail(reply, 'invalid', 'Choose who goes off the screen.', { field: 'userId' });
      await db.query('UPDATE pub_people SET on_screen = false, invited_at = NULL WHERE stream_id = $1 AND user_id = $2', [s.id, target]);
      await tellOutside(ctx, s.id);
      await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(s.id), identity: target, permission: { canPublish: false, canSubscribe: true, canPublishData: false } });
      return reply.send({ ok: true });
    });

    // The host takes someone out of the YuhPub; they can't come back to this one.
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/pub/:id/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s || s.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!target || target === m.id) return fail(reply, 'invalid', 'Choose who to take out.', { field: 'userId' });
      await db.query('UPDATE pub_people SET removed_at = $3, left_at = $3, on_screen = false WHERE stream_id = $1 AND user_id = $2', [s.id, target, ctx.now().toISOString()]);
      await tellOutside(ctx, s.id);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(s.id), identity: target });
      return reply.send({ ok: true });
    });

    // Live chat: newest lines (with names), and writing one, at most one every few seconds.
    app.get<{ Params: { id: string }; Querystring: { after?: string } }>('/v1/pub/:id/chat', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      const after = typeof req.query.after === 'string' && !Number.isNaN(Date.parse(req.query.after)) ? req.query.after : '1970-01-01T00:00:00Z';
      const rows = await db.query<{ id: string; user_id: string; words: string; at: string | Date }>(
        `SELECT c.id, c.user_id, c.words, c.at FROM pub_chat c WHERE c.stream_id = $1 AND c.removed_at IS NULL AND c.at > $2
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $3 AND b.blocked_id = c.user_id) OR (b.blocker_id = c.user_id AND b.blocked_id = $3))
         ORDER BY c.at DESC LIMIT ${P.chat.keep}`,
        [s.id, after, m.id],
      );
      // Reactions of the last moment, newest first, a few at most: never how many there were.
      const reacted = s.reactions && !s.ended_at ? await db.query<{ user_id: string; reaction: string; reacted_at: string | Date }>(
        `SELECT p.user_id, p.reaction, p.reacted_at FROM pub_people p WHERE p.stream_id = $1 AND p.reacted_at > $2 AND p.user_id <> $3 AND p.removed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $3 AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = $3))
         ORDER BY p.reacted_at DESC LIMIT ${CALLS.reactions.atOnce}`,
        [s.id, new Date(ctx.now().getTime() - CALLS.reactions.freshMs).toISOString(), m.id]) : [];
      const found = await people(db, [...new Set([...rows, ...reacted].map((r) => r.user_id))], ctx.now());
      const covers = await coversOf(db, 'pub-line', rows.map((r) => r.id));
      const person = (id: string) => ({ userId: id, name: found.get(id)?.displayName ?? (found.get(id)?.username ? `@${found.get(id)!.username}` : null), country: found.get(id)?.country ?? null });
      return reply.send({ ok: true, reactions: reacted.map((r) => ({ ...person(r.user_id), id: r.reaction, at: iso(r.reacted_at) })), lines: rows.reverse().filter((r) => !coverOf(covers.get(r.id), r.user_id === m.id).hide).map((r) => ({ ...(covers.has(r.id) ? { kindWords: covers.get(r.id) } : {}), id: r.id, userId: r.user_id, name: found.get(r.user_id)?.displayName ?? (found.get(r.user_id)?.username ? `@${found.get(r.user_id)!.username}` : null), isHost: r.user_id === s.host_id, words: r.words, at: iso(r.at) })) });
    });

    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/pub/:id/chat', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      if (s.ended_at) return fail(reply, 'conflict', 'This YuhPub has ended.');
      const words = typeof req.body?.words === 'string' ? req.body.words.trim() : '';
      if (!words) return fail(reply, 'invalid', 'Write something first.', { field: 'words' });
      if (words.length > P.chat.maxChars) return fail(reply, 'invalid', `Keep it under ${P.chat.maxChars} characters.`, { field: 'words' });
      const t = ctx.now();
      const recent = (await db.query('SELECT 1 FROM pub_chat WHERE stream_id = $1 AND user_id = $2 AND at > $3', [s.id, m.id, new Date(t.getTime() - P.chat.everySeconds * 1000).toISOString()])).length;
      if (recent) return fail(reply, 'conflict', 'One moment before your next line.');
      const unkind = await wordsRefused(db, m.id, words, t);
      if (unkind) return fail(reply, 'forbidden', unkind, { field: 'words' });
      const id = newId('pubChat', t.getTime());
      await db.query('INSERT INTO pub_chat (id, stream_id, user_id, words, at) VALUES ($1, $2, $3, $4, $5)', [id, s.id, m.id, words, t.toISOString()]);
      await markWords(db, { kind: 'pub-line', id, userId: m.id, words, now: t });
      return reply.send({ ok: true, id });
    });

    // One of the eight, shown for a moment to everyone watching. Only each person's newest is held, and none once it ends.
    app.post<{ Params: { id: string }; Body: { react?: unknown } }>('/v1/pub/:id/react', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      if (s.ended_at) return fail(reply, 'conflict', 'This YuhPub has ended.');
      if (!s.reactions) return fail(reply, 'conflict', 'Reactions are off in this YuhPub.');
      const one = CALLS.reactions.all.find((x) => x.id === req.body?.react)?.id;
      if (!one) return fail(reply, 'invalid', 'Choose one of the reactions.', { field: 'react' });
      const t = ctx.now();
      // Tapped again too soon: nothing goes out, and nothing is wrong.
      await db.query('UPDATE pub_people SET reaction = $3, reacted_at = $4 WHERE stream_id = $1 AND user_id = $2 AND removed_at IS NULL AND (reacted_at IS NULL OR reacted_at <= $5)', [s.id, m.id, one, t.toISOString(), new Date(t.getTime() - CALLS.reactions.everyMs).toISOString()]);
      return reply.send({ ok: true });
    });
    // The host turns them off, or on again, for everyone.
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/pub/:id/reactions', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s || s.host_id !== m.id) return fail(reply, 'notFound', 'This YuhPub is not available.');
      if (typeof req.body?.on !== 'boolean') return fail(reply, 'invalid', 'Say whether reactions are on.', { field: 'on' });
      await db.query('UPDATE pub_streams SET reactions = $2 WHERE id = $1', [s.id, req.body.on]);
      if (!req.body.on) await db.query('UPDATE pub_people SET reaction = NULL, reacted_at = NULL WHERE stream_id = $1 AND reacted_at IS NOT NULL', [s.id]);
      return reply.send({ ok: true, pub: await view((await getStream(db, s.id))!, m) });
    });

    app.delete<{ Params: { id: string; line: string } }>('/v1/pub/:id/chat/:line', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s) return fail(reply, 'notFound', 'This YuhPub is not available.');
      const done = await db.query<{ id: string }>('UPDATE pub_chat SET removed_at = $4 WHERE id = $1 AND stream_id = $2 AND (user_id = $3 OR $5) AND removed_at IS NULL RETURNING id', [req.params.line, s.id, m.id, ctx.now().toISOString(), s.host_id === m.id]);
      if (!done.length) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.send({ ok: true });
    });

    // Report the host, someone on screen or a chat line; the last 10 seconds of the picture go to the safety team.
    app.post<{ Params: { id: string }; Body: { target?: unknown; reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown; line?: unknown } }>('/v1/pub/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await seeable(req.params.id, m, reply);
      if (!s) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : s.host_id;
      if (target === m.id) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const t = ctx.now();
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const reportId = newId('report');
      const keys: string[] = [];
      for (const f of Array.isArray(req.body?.frames) ? req.body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : []) {
        if (typeof f !== 'string') continue;
        const bytes = Uint8Array.from(Buffer.from(f.replace(/^data:image\/(jpeg|webp);base64,/, ''), 'base64'));
        const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const webp = bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP';
        if (!(jpeg || webp) || bytes.length > 60_000) continue;
        const key = `safety/now/${reportId}/${keys.length}`;
        await ctx.files.put(key, bytes, jpeg ? 'image/jpeg' : 'image/webp');
        keys.push(key);
      }
      const line = typeof req.body?.line === 'string' ? req.body.line : null;
      await db.transaction(async (tx) => {
        await tx.query(`INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'pub', $4, $5, $6, $7, $8)`, [reportId, m.id, target, line ?? s.id, reason.id, note || null, reason.queue, t.toISOString()]);
        if (keys.length) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [reportId, s.id, keys, t.toISOString(), new Date(t.getTime() + 90 * DAY).toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, t.toISOString()]);
          await clearBetween(tx, m.id, target);
        }
      });
      return reply.send({ ok: true, reportId, evidence: keys.length });
    });

    // Block: you never see each other again; a viewer blocking the host leaves at once.
    app.post<{ Params: { id: string }; Body: { target?: unknown } }>('/v1/pub/:id/block', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await getStream(db, req.params.id);
      if (!s) return fail(reply, 'notFound', 'This YuhPub is not available.');
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : s.host_id;
      if (target === m.id) return fail(reply, 'invalid', 'Choose who you want to block.', { field: 'target' });
      await db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, ctx.now().toISOString()]);
      await clearBetween(db, m.id, target);
      const gone = target === s.host_id ? m.id : target;
      await db.query('UPDATE pub_people SET left_at = $3, on_screen = false WHERE stream_id = $1 AND user_id = $2', [s.id, gone, ctx.now().toISOString()]);
      await tellOutside(ctx, s.id);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(s.id), identity: gone });
      return reply.send({ ok: true });
    });

    // The room server's signed notices (LiveKit webhooks): a recorder that finished hands its file over for the checks.
    // The notice is signed with the room server's secret over a hash of its exact words, so nobody else can send one.
    app.addContentTypeParser('application/webhook+json', { parseAs: 'string' }, (_req, body, done) => done(null, body));
    app.post<{ Body: string }>('/internal/v1/rooms/notices', async (req, reply) => {
      const server = await roomServer(ctx);
      const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? null);
      if (!server || !noticeSigned(raw, String(req.headers.authorization ?? ''), server, ctx.now())) return fail(reply, 'forbidden', 'Not allowed.');
      let event: { event?: string; egressInfo?: { egressId?: string; roomName?: string; status?: string; error?: string; fileResults?: { filename?: string; duration?: string | number }[]; file?: { filename?: string } } };
      try {
        event = JSON.parse(raw);
      } catch {
        return fail(reply, 'invalid', 'Not a notice.');
      }
      const e = event.egressInfo;
      if (event.event === 'egress_ended' && e?.egressId && e.roomName?.startsWith('pub-')) {
        const s = (await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE replay_egress = $1`, [e.egressId]))[0];
        const file = e.fileResults?.[0]?.filename ?? e.file?.filename;
        if (s && s.replay_status === 'recording') {
          if (e.status === 'EGRESS_COMPLETE' && file) await db.query("UPDATE pub_streams SET replay_status = 'checking', replay_key = $2 WHERE id = $1", [s.id, file]);
          else await db.query("UPDATE pub_streams SET replay_status = 'failed' WHERE id = $1", [s.id]);
        }
      }
      return reply.send({ ok: true });
    });

    // The host's replays: checking, ready (kept 30 days unless kept), removed by the checks, or the recording failed.
    app.get('/v1/pub/replays', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE host_id = $1 AND keep_replay AND replay_status IS NOT NULL AND replay_status <> 'deleted' ORDER BY started_at DESC LIMIT 100`, [m.id]);
      const out = [];
      for (const r of rows) out.push({ id: r.id, title: r.title, startedAt: iso(r.started_at), status: r.replay_status, seconds: r.replay_seconds, until: iso(r.replay_until), rule: r.replay_status === 'removed' ? r.replay_rule : null, sound: r.replay_status === 'ready' ? await soundSections(db, r.id) : [] });
      return reply.send({ ok: true, replays: out });
    });
    const ownReplay = async (id: string, m: Member) => (await db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE id = $1 AND host_id = $2 AND replay_status IS NOT NULL AND replay_status <> 'deleted'`, [id, m.id]))[0] ?? null;
    app.get<{ Params: { id: string } }>('/v1/pub/replays/:id/file', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await ownReplay(req.params.id, m);
      const file = r?.replay_status === 'ready' && r.replay_key ? await ctx.files.get(r.replay_key) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return sendVideo(req, reply, file);
    });
    // Keep: no longer deleted after 30 days (it stays until the host deletes it).
    app.post<{ Params: { id: string } }>('/v1/pub/replays/:id/keep', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await ownReplay(req.params.id, m);
      if (!r || r.replay_status !== 'ready') return fail(reply, 'notFound', 'There is nothing here.');
      // Kept for good, it counts as storage (registers/kept-files.v1.json).
      const full = r.replay_until ? await noRoomFor(ctx, m.id, Number((await db.query<{ n: number | string | null }>('SELECT replay_bytes AS n FROM pub_streams WHERE id = $1', [r.id]))[0]?.n ?? 0)) : null;
      if (full) return fail(reply, 'conflict', full, { field: 'storage' });
      await db.query('UPDATE pub_streams SET replay_until = NULL WHERE id = $1', [r.id]);
      return reply.send({ ok: true });
    });
    app.delete<{ Params: { id: string } }>('/v1/pub/replays/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await ownReplay(req.params.id, m);
      if (!r) return fail(reply, 'notFound', 'There is nothing here.');
      await dropReplay(ctx, r, 'deleted');
      return reply.send({ ok: true });
    });
  };
}

/** One call to the room server's recorder (LiveKit Egress), signed like every other room server call. */
async function egressCall(ctx: AppContext, method: 'StartRoomCompositeEgress' | 'StopEgress', body: Record<string, unknown>, room: string): Promise<{ egress_id?: string } | null> {
  const s = await roomServer(ctx);
  if (!s?.api) return null;
  const { token } = roomPass({ key: s.key, secret: s.secret, identity: 'yuhshi-api', room, grants: { roomRecord: true }, now: ctx.now(), minutes: 1 });
  try {
    const r = await ctx.httpFetch(`${s.api}/twirp/livekit.Egress/${method}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as { egress_id?: string }) : null;
  } catch {
    return null;
  }
}

/** Starts the recorder: the room as people see it (speaker layout), one MP4 written to YuhShi's media storage. */
async function startReplay(ctx: AppContext, s: Stream) {
  const r = await egressCall(ctx, 'StartRoomCompositeEgress', { room_name: roomOf(s.id), layout: P.replay.layout, file_outputs: [{ file_type: 'MP4', filepath: `pub-replays/raw/${s.id}.mp4` }] }, roomOf(s.id));
  if (r?.egress_id) await ctx.db.query("UPDATE pub_streams SET replay_egress = $2, replay_status = 'recording' WHERE id = $1 AND replay_egress IS NULL", [s.id, r.egress_id]);
}

/** A room server notice is genuine when its token is signed with the room server's secret over the notice's own hash. */
export function noticeSigned(raw: string, authorization: string, server: { key: string; secret: string }, now: Date): boolean {
  const token = authorization.replace(/^Bearer\s+/i, '');
  const [head, body, sig] = token.split('.');
  if (!head || !body || !sig) return false;
  const want = createHmac('sha256', server.secret).update(`${head}.${body}`).digest('base64url');
  if (want.length !== sig.length || !timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return false;
  let claims: { iss?: string; exp?: number; nbf?: number; sha256?: string };
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return false;
  }
  const t = Math.floor(now.getTime() / 1000);
  if (claims.iss !== server.key || (claims.exp !== undefined && claims.exp < t) || (claims.nbf !== undefined && claims.nbf > t + 60)) return false;
  return claims.sha256 === createHash('sha256').update(raw).digest('base64');
}

async function dropReplay(ctx: AppContext, s: Stream, status: 'deleted' | 'expired') {
  if (s.replay_key) await ctx.files.remove(s.replay_key);
  await ctx.files.remove(`pub-replays/raw/${s.id}.mp4`);
  await ctx.db.query('UPDATE pub_streams SET replay_status = $2, replay_key = NULL, replay_until = NULL WHERE id = $1', [s.id, status]);
}

/**
 * Checks each finished recording like any upload (registers/pub.v1.json replay): read and cleaned (FFmpeg), its
 * pictures through YuhShi's image scan, its sound through the copyright check (rule 44). A refused or escalated
 * replay never reaches the host; an escalated one is kept only as evidence, as for videos. Ready replays are deleted
 * after 30 days unless the host keeps them. Runs every minute; safe to run twice.
 */
export async function checkPubReplays(ctx: AppContext): Promise<{ checked: number; expired: number }> {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  const now = ctx.now();
  let checked = 0;
  for (const s of await ctx.db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE replay_status = 'checking' ORDER BY ended_at LIMIT 3`)) {
    const later = async () => {
      const gaveUp = s.replay_attempts + 1 >= P.replay.attempts;
      await ctx.db.query(`UPDATE pub_streams SET replay_attempts = replay_attempts + 1${gaveUp ? ", replay_status = 'failed'" : ''} WHERE id = $1`, [s.id]);
    };
    const raw = s.replay_key ? await ctx.files.get(s.replay_key) : null;
    if (!raw) {
      await later();
      continue;
    }
    const seen = await intake(raw.bytes, 'video/mp4', { maxSeconds: P.maxMinutes * 60 + 120, minSidePx: 144, maxSidePx: 4096 });
    if (!seen.ok) {
      await later();
      continue;
    }
    const labels = await scanVideo(scanner, seen.clean, 'video/mp4', seen.info);
    if (!labels) {
      await later();
      continue;
    }
    const d = decidePhoto(labels);
    if (d.status === 'escalated') {
      await ctx.files.put(`evidence/${s.host_id}/${s.id}`, raw.bytes, 'application/octet-stream');
      await ctx.files.remove(s.replay_key!);
      await ctx.db.query("UPDATE pub_streams SET replay_status = 'escalated', replay_key = NULL, replay_rule = $2 WHERE id = $1", [s.id, d.rule]);
    } else if (d.status === 'refused' || d.status === 'held') {
      await ctx.files.remove(s.replay_key!);
      await ctx.db.query("UPDATE pub_streams SET replay_status = 'removed', replay_key = NULL, replay_rule = $2 WHERE id = $1", [s.id, d.rule]);
    } else {
      const key = `pub-replays/${s.host_id}/${s.id}.mp4`;
      await ctx.files.put(key, seen.clean, 'video/mp4');
      if (s.replay_key !== key) await ctx.files.remove(s.replay_key!);
      await checkSound(ctx.db, now, s.id, s.host_id, seen.print);
      await ctx.db.query("UPDATE pub_streams SET replay_status = 'ready', replay_key = $2, replay_seconds = $3, replay_until = $4, replay_bytes = $5 WHERE id = $1", [s.id, key, Math.round(seen.info.seconds), new Date(now.getTime() + P.replay.keptDays * DAY).toISOString(), seen.clean.length]);
    }
    checked += 1;
  }
  const old = await ctx.db.query<Stream>(`SELECT ${COLS} FROM pub_streams WHERE replay_status = 'ready' AND replay_until IS NOT NULL AND replay_until < $1 LIMIT 100`, [now.toISOString()]);
  for (const s of old) await dropReplay(ctx, s, 'expired');
  return { checked, expired: old.length };
}

/** Ends YuhPubs nobody has looked at for a while (the host's phone went away) and counts their last minutes. */
export async function sweepPubs(ctx: AppContext): Promise<{ ended: number }> {
  const stale = new Date(ctx.now().getTime() - 2 * SEEN_MS).toISOString();
  const rows = await ctx.db.query<{ id: string }>(`SELECT s.id FROM pub_streams s JOIN pub_people p ON p.stream_id = s.id AND p.user_id = s.host_id WHERE s.ended_at IS NULL AND p.seen_at < $1`, [stale]);
  for (const r of rows) {
    await endPub(ctx, r.id, 'host-away');
  }
  await sweepLiveStills(ctx);
  return { ended: rows.length };
}
