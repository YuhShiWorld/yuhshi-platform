import { awayNow, modesOf } from '../profile-mode';
import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { reportReason, safety } from '@yuhshi/registers';
import { featureOnFor } from '../switches';
import { launchBarMissing } from '@yuhshi/registers/launch-bar';
import { allowedPreference, callHeight, canMatch, dailyCallsLeft, now as NOW, type Gender, type GenderPreference, type Seeker } from '@yuhshi/registers/now';
import { aboutOf, calls as CALLS, callBackAt, isLater, videoSecondsLeft } from '@yuhshi/registers/calls';
import { requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { inRoom, isRecording, isShared, moveAs, movedAs, talkTo, roomInvite, roomMoving, roomVideoToday } from './calls-shared';
import { awardCallMinutes } from './points';
import { clearBetween, notify } from './notifications';
import { NOTIFICATION_KINDS, type NotificationKind } from '@yuhshi/registers/notifications';
import { people } from './posts';

/**
 * YuhHop (owner, 2026-12-09; registers/now.v1.json): instant 1:1 video with a stranger who also tapped it.
 * The server only matches, passes the connection messages between the two phones and keeps the safety record;
 * the picture and sound go phone to relay to phone (TURN only, so nobody sees the other's internet address) and
 * are never recorded, except the evidence a reporter sends. Gender is never shown and never returned to anyone else.
 */
const DAY = 86_400_000;
const PAID = new Set(['plus', 'pro', 'max', 'fam', 'life', 'team', 'business', 'enterprise']);
const GENDERS = new Set<string>(NOW.gender.choices);
const WANTS = new Set<string>(NOW.gender.preferences);
const SIGNALS = new Set(['offer', 'answer', 'candidate']);
const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;

type Me = { id: string; session: string; country: string | null; gender: Gender | null; plan: string; created_at: string | Date; age_checked_at: string | Date | null; languages: string[] };
type Call = {
  id: string;
  a_id: string;
  b_id: string;
  started_at: string | Date;
  a_ready: boolean;
  b_ready: boolean;
  ended_at: string | Date | null;
  end_reason: string | null;
  ended_by?: string | null;
  /** hop: YuhHop with a stranger; go: YuhGo with someone you keep up with both ways (registers/calls.v1.json). */
  kind: 'hop' | 'go';
  answered_at: string | Date | null;
  a_break: boolean;
  b_break: boolean;
  wrap_at: string | Date | null;
  /** When the call was really on: both pictures clear (YuhHop) or answered (YuhGo). */
  on_at: string | Date | null;
  /** From when each side's weak connection switches the call to sound only (registers/calls.v1.json weakConnection). */
  a_weak_from: string | Date | null;
  b_weak_from: string | Date | null;
  /** Someone chose Keep video during a countdown: no more switching in this call. */
  weak_kept: boolean;
  /** Why the caller calls (registers/calls.v1.json incoming.about). */
  about: string | null;
  /** Declined by the person rung. The caller hears it ring on and is never told. */
  declined_at: string | Date | null;
  /** The sign-in that holds the call on each side, until when it is offered to that person's other devices, and which connection. */
  a_session: string | null;
  b_session: string | null;
  a_move_until: string | Date | null;
  b_move_until: string | Date | null;
  line: number;
};
const CALL = 'id, a_id, b_id, started_at, a_ready, b_ready, ended_at, ended_by, end_reason, kind, answered_at, a_break, b_break, wrap_at, on_at, a_weak_from, b_weak_from, weak_kept, about, declined_at, a_session, b_session, a_move_until, b_move_until, line';

const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const startOfDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

async function me(db: Db, id: string): Promise<Omit<Me, 'session'> | null> {
  return (await db.query<Omit<Me, 'session'>>('SELECT id, country, gender, pass_plan AS plan, created_at, age_checked_at, languages FROM users WHERE id = $1', [id]))[0] ?? null;
}

/** In tests and previews always; live only when the whole launch bar is met. Which countries: Console, Switches. */
const isOpen = async (ctx: AppContext, country: string | null) => (ctx.environment !== 'live' || (country !== null && launchBarMissing().length === 0)) && (await featureOnFor(ctx, 'yuhhop', country));

/** The notice when YuhHop opens in your country (B9); its kind joins the notifications register through M. */
const HOP_OPEN = 'hop-open';
const hopOpenKind = (): NotificationKind | null => ((NOTIFICATION_KINDS as readonly string[]).includes(HOP_OPEN) ? (HOP_OPEN as NotificationKind) : null);

/**
 * Tells everyone who was waiting for YuhHop in their country once it opens there, then forgets them (B9). Runs every
 * hour. A person whose country changed is told only if their country now is open. Until the notice kind is in the
 * register, nobody is dropped from the list, so nobody misses it.
 */
export async function hopOpenSweep(ctx: AppContext, open: (country: string | null) => boolean | Promise<boolean> = (c) => isOpen(ctx, c)): Promise<{ told: number }> {
  const kind = hopOpenKind();
  if (!kind) return { told: 0 };
  const rows = await ctx.db.query<{ user_id: string; country: string | null }>(
    'SELECT w.user_id, u.country FROM now_waitlist w JOIN users u ON u.id = w.user_id',
  );
  const t = ctx.now();
  let told = 0;
  for (const r of rows) {
    if (!(await open(r.country))) continue;
    if (await notify(ctx.db, { userId: r.user_id, kind, subject: `hop-open:${r.country}`, actorId: null, link: r.country ? { country: r.country } : {}, now: t })) told++;
    await ctx.db.query('DELETE FROM now_waitlist WHERE user_id = $1', [r.user_id]);
  }
  return { told };
}
const isPreview = (ctx: AppContext) => ctx.environment !== 'live';

async function callsToday(db: Db, userId: string, now: Date): Promise<number> {
  const r = await db.query<{ n: number | string }>("SELECT count(*) AS n FROM now_calls WHERE kind = 'hop' AND (a_id = $1 OR b_id = $1) AND started_at >= $2", [userId, startOfDay(now).toISOString()]);
  return Number(r[0]?.n ?? 0);
}

async function hoursToday(db: Db, userId: string, now: Date): Promise<number> {
  const r = await db.query<{ s: number | string | null }>(
    `SELECT sum(EXTRACT(EPOCH FROM (coalesce(ended_at, $3::timestamptz) - started_at))) AS s FROM now_calls WHERE kind = 'hop' AND (a_id = $1 OR b_id = $1) AND started_at >= $2`,
    [userId, startOfDay(now).toISOString(), now.toISOString()],
  );
  return Number(r[0]?.s ?? 0) / 3600;
}

/** Never matched: blocked or reported either way, met in the last 7 days, or one doesn't want to be reminded of the other. */
async function keptApart(db: Db, a: string, b: string, now: Date): Promise<boolean> {
  const r = await db.query(
    `SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
     UNION ALL SELECT 1 FROM reports WHERE (reporter_id = $1 AND target_id = $2) OR (reporter_id = $2 AND target_id = $1)
     UNION ALL SELECT 1 FROM kind_pauses WHERE (user_id = $1 AND person_id = $2) OR (user_id = $2 AND person_id = $1)
     UNION ALL SELECT 1 FROM now_calls WHERE kind = 'hop' AND ((a_id = $1 AND b_id = $2) OR (a_id = $2 AND b_id = $1)) AND started_at > $3
     LIMIT 1`,
    [a, b, new Date(now.getTime() - NOW.matching.notTwiceWithinDays * DAY).toISOString()],
  );
  return r.length > 0;
}

/** A YuhGo nobody answered within ringSeconds stops ringing ("didn't answer"). */
async function stopRinging(db: Db, now: Date) {
  const stopped = await db.query<{ id: string; a_id: string; b_id: string; declined_at: unknown }>(
    `UPDATE now_calls SET ended_at = $1, end_reason = 'no-answer', about = NULL WHERE kind = 'go' AND answered_at IS NULL AND ended_at IS NULL AND started_at < $2 RETURNING id, a_id, b_id, declined_at`,
    [now.toISOString(), new Date(now.getTime() - CALLS.yuhgo.ringSeconds * 1000).toISOString()],
  );
  for (const c of stopped) if (!c.declined_at) await missedCall(db, c, now);
}

/** The person rung by a YuhGo that wasn't answered is told, with Call back (registers/calls.v1.json yuhgo.missedCall). */
async function missedCall(db: Db, c: { id: string; a_id: string; b_id: string }, now: Date) {
  await notify(db, { userId: c.b_id, kind: 'missed-call', subject: c.id, actorId: c.a_id, now });
}

/**
 * A passport stamp for each other's country after a call that was really on for at least minMinutes (registers/calls
 * stamps): once per country and kind, never after a Report or a Block, never between people of the same country.
 */
async function callStamps(db: Db, c: Call, reason: string, now: Date) {
  const rule = CALLS.stamps;
  if (!c.on_at || (rule.noStampWhen as readonly string[]).includes(reason)) return;
  if (now.getTime() - new Date(c.on_at).getTime() < rule.minMinutes * 60_000) return;
  const kind = rule.kinds[c.kind];
  const rows = await db.query<{ id: string; country: string | null }>('SELECT id, country FROM users WHERE id = ANY($1)', [[c.a_id, c.b_id]]);
  const country = new Map(rows.map((r) => [r.id, r.country]));
  for (const [person, other] of [[c.a_id, c.b_id], [c.b_id, c.a_id]] as const) {
    const theirs = country.get(other);
    if (!theirs || theirs === country.get(person)) continue;
    const added = await db.query('INSERT INTO passport_stamps (user_id, country, kind, exchange_id, awarded_at) VALUES ($1, $2, $3, NULL, $4) ON CONFLICT DO NOTHING RETURNING country', [person, theirs, kind, now.toISOString()]);
    if (!added.length) continue;
    await notify(db, { userId: person, kind: 'stamp', subject: `${c.id}:${theirs}`, actorId: null, link: { country: theirs }, now });
    await appendToStream(db, person, { id: newId('event', now.getTime()), type: 'stamp.awarded', occurredAt: now.toISOString(), actor: { kind: 'server', id: 'social' }, subject: person, payload: { country: theirs, kind } });
  }
}

export async function currentCall(db: Db, userId: string, now: Date): Promise<Call | null> {
  await stopRinging(db, now);
  // The one that is on, or that they are ringing, before one that rings them; a declined one is over for whoever declined it.
  return (await db.query<Call>(`SELECT ${CALL} FROM now_calls WHERE (a_id = $1 OR (b_id = $1 AND declined_at IS NULL)) AND ended_at IS NULL ORDER BY (kind = 'hop' OR answered_at IS NOT NULL OR a_id = $1) DESC, started_at, id LIMIT 1`, [userId]))[0] ?? null;
}

/** The YuhGo that rings this person first, also while they are in another call. */
async function ringingFor(db: Db, userId: string, now: Date): Promise<Call | null> {
  await stopRinging(db, now);
  return (await db.query<Call>(`SELECT ${CALL} FROM now_calls WHERE b_id = $1 AND kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL ORDER BY started_at, id LIMIT 1`, [userId]))[0] ?? null;
}

/** Seconds of YuhGo and G-YuhGo video used today (from each answer to its end), for Free's daily video. */
export async function goVideoToday(db: Db, userId: string, now: Date): Promise<number> {
  const r = await db.query<{ s: number | string | null }>(
    `SELECT sum(EXTRACT(EPOCH FROM (coalesce(ended_at, $3::timestamptz) - answered_at))) AS s FROM now_calls
     WHERE kind = 'go' AND (a_id = $1 OR b_id = $1) AND answered_at >= $2`,
    [userId, startOfDay(now).toISOString(), now.toISOString()],
  );
  // G-YuhGo rooms share the same daily video.
  return Number(r[0]?.s ?? 0) + (await roomVideoToday(db, userId, now));
}

/** What the other person may see: name, username and country, the languages they share; never gender. */
async function callView(ctx: AppContext, c: Call, userId: string, session?: string) {
  const otherId = c.a_id === userId ? c.b_id : c.a_id;
  const other = (await people(ctx.db, [otherId], ctx.now())).get(otherId) ?? null;
  const langs = (await ctx.db.query<{ languages: string[] }>('SELECT languages FROM users WHERE id = $1', [otherId]))[0]?.languages ?? [];
  const mine = c.a_id === userId;
  const plan = c.kind === 'go' ? (await ctx.db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [userId]))[0]?.plan ?? 'free' : 'free';
  return {
    id: c.id,
    kind: c.kind,
    startedAt: iso(c.started_at),
    // YuhGo: ringing until the other answers; the call's time (and YuhCheck) counts from the answer.
    ringing: c.kind === 'go' && !c.answered_at,
    answeredAt: iso(c.answered_at),
    youCalled: mine,
    youBreak: mine ? c.a_break : c.b_break,
    // A weak connection: from when the call goes to sound only, for each side (both phones show the same countdown).
    youWeakFrom: iso(mine ? c.a_weak_from : c.b_weak_from),
    theyWeakFrom: iso(mine ? c.b_weak_from : c.a_weak_from),
    videoKept: c.weak_kept,
    theyBreak: mine ? c.b_break : c.a_break,
    // Wrap Up in 5 Minutes: the same countdown on both sides; nothing ends when it runs out.
    wrapUntil: c.wrap_at ? new Date(new Date(c.wrap_at).getTime() + CALLS.yuhcheck.wrapUp.minutes * 60_000).toISOString() : null,
    videoSecondsLeft: c.kind === 'go' ? videoSecondsLeft({ paid: PAID.has(plan), usedSecondsToday: await goVideoToday(ctx.db, userId, ctx.now()) }) : null,
    other: other && { userId: other.userId, username: other.username, displayName: other.displayName, country: other.country, languages: langs },
    // The picture stays softened until both have tapped ready.
    youReady: mine ? c.a_ready : c.b_ready,
    theyReady: mine ? c.b_ready : c.a_ready,
    ended: c.ended_at ? { at: iso(c.ended_at), reason: c.end_reason } : null,
    // The one who joined the queue first makes the offer.
    makesOffer: mine,
    about: c.about,
    // A new line: the call moved to another device, so both make the connection again.
    line: c.line,
    // The call went on on another device of this person.
    movedAway: session ? movedAway(c, mine, session) : false,
  };
}

/** Held by another sign-in of the same person: this device has nothing to do with it any more. */
const movedAway = (c: Call, mine: boolean, session: string): boolean => {
  const holder = mine ? c.a_session : c.b_session;
  return holder !== null && holder !== session;
};

async function endCall(db: Db, c: Call, by: string, reason: string, now: Date) {
  const ended = await db.query('UPDATE now_calls SET ended_at = $2, ended_by = $3, end_reason = $4, about = NULL WHERE id = $1 AND ended_at IS NULL RETURNING id', [c.id, now.toISOString(), by, reason]);
  await db.query('DELETE FROM now_signals WHERE call_id = $1', [c.id]);
  if (!ended.length) return;
  // The caller stopped ringing before an answer: a missed call for the other person (a decline is not one).
  if (c.kind === 'go' && !c.answered_at && !c.declined_at && by === c.a_id) await missedCall(db, c, now);
  await callStamps(db, c, reason, now);
  // YuhPoints for an answered YuhGo call, every 10 minutes, for both people (registers/points.v1.json).
  if (ended.length && c.kind === 'go' && c.answered_at) {
    const minutes = (now.getTime() - new Date(c.answered_at).getTime()) / 60_000;
    for (const id of [c.a_id, c.b_id]) await awardCallMinutes(db, 'yuhgo-10-minutes', id, c.id, minutes, now);
  }
}

/** Short-lived relay passwords (TURN REST): the relay checks them with the shared secret; nothing is stored. */
export function relayCredential(secret: string, userId: string, now: Date) {
  const expires = Math.floor(now.getTime() / 1000) + NOW.calls.relayCredentialMinutes * 60;
  const username = `${expires}:${userId}`;
  return { username, credential: createHmac('sha1', secret).update(username).digest('base64'), expiresAt: new Date(expires * 1000).toISOString() };
}

const plusOf = (m: Me) => PAID.has(m.plan);

export function nowModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Me | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      const m = await me(ctx.db, s.userId);
      if (!m) {
        fail(reply, 'notFound', 'Your account was not found.');
        return null;
      }
      return { ...m, session: s.sessionId };
    }

    // Where the person stands: open here, their gender setting (only to them), plan, picture quality and today's cap.
    app.get('/v1/now', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      const left = dailyCallsLeft({ joinedAt: m.created_at, callsToday: await callsToday(ctx.db, m.id, t), now: t });
      const genderOpen = await featureOnFor(ctx, 'hop-gender', m.country);
      const open = await isOpen(ctx, m.country);
      // "We'll tell you when": the person is kept on the list for their country until it opens there (B9).
      if (!open && m.country) {
        await ctx.db.query('INSERT INTO now_waitlist (user_id, country, asked_at) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET country = $2', [m.id, m.country, t.toISOString()]);
      }
      return reply.send({
        ok: true,
        open,
        preview: isPreview(ctx),
        ageChecked: Boolean(m.age_checked_at),
        plus: plusOf(m),
        gender: m.gender,
        genderMatching: genderOpen ? { open: true, womenOnlyFree: m.gender === 'woman' } : { open: false },
        callsLeftToday: left,
        quality: { wifi: callHeight({ plus: plusOf(m), wifi: true, hoursToday: await hoursToday(ctx.db, m.id, t) }), mobile: NOW.quality.free.height },
        ads: !plusOf(m),
        call: await (async () => {
          const c = await currentCall(ctx.db, m.id, ctx.now());
          return c ? callView(ctx, c, m.id, m.session) : null;
        })(),
      });
    });

    // The person's own gender description: private, used only for matching they choose.
    app.put<{ Body: { gender?: unknown } }>('/v1/me/gender', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const g = req.body?.gender;
      if (g !== null && !(typeof g === 'string' && GENDERS.has(g))) return fail(reply, 'invalid', 'Choose one of the options, or leave it empty.', { field: 'gender' });
      await ctx.db.query('UPDATE users SET gender = $2 WHERE id = $1', [m.id, g]);
      return reply.send({ ok: true, gender: g });
    });

    // Relay addresses and a 10-minute password: calls only ever go through the relay.
    app.get('/v1/now/relay', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const env = ctx.environment;
      const secret = (await ctx.vault.get(`relay/${env}/secret`)) ?? (env === 'live' ? undefined : 'test-relay-secret');
      if (!secret) return fail(reply, 'unavailable', 'Calls are not set up yet. Try again soon.');
      const c = relayCredential(secret, m.id, ctx.now());
      // Staging's own relay (relay.staging.yuhshi.com) is named in the vault by infra/anywhere/update.sh; live uses the register's.
      const urls = env === 'live' ? NOW.calls.relay.urls : ((await ctx.vault.get(`relay/${env}/urls`))?.split(',').filter(Boolean) ?? NOW.calls.relay.urls);
      return reply.send({ ok: true, iceServers: [{ urls, username: c.username, credential: c.credential }], iceTransportPolicy: 'relay', expiresAt: c.expiresAt });
    });

    // Ask for a match. Matches straight away when someone fits; otherwise the person waits and asks again.
    app.post<{ Body: { wants?: unknown; countries?: unknown; learning?: unknown } }>('/v1/now/queue', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      if (!m.age_checked_at) return fail(reply, 'forbidden', 'Check your age first. YuhHop is for adults only.');
      if (!m.country) return fail(reply, 'invalid', 'Choose your country first.');
      if (!(await isOpen(ctx, m.country))) return fail(reply, 'notOpenYet', 'YuhHop opens in your country soon. We will tell you when.');
      const left = dailyCallsLeft({ joinedAt: m.created_at, callsToday: await callsToday(ctx.db, m.id, t), now: t });
      if (left === 0) return fail(reply, 'rateLimited', 'New accounts can meet a set number of people a day. You can meet more tomorrow.');
      const open = await currentCall(ctx.db, m.id, ctx.now());
      // A YuhGo that only rings is not the person met.
      if (open && (open.kind === 'hop' || open.answered_at || open.a_id === m.id)) return reply.send({ ok: true, state: 'matched', call: await callView(ctx, open, m.id, m.session) });
      if ((await inRoom(ctx.db, m.id, t))?.state === 'in') return fail(reply, 'conflict', 'You are already on a call.');

      const b = req.body ?? {};
      const asked = typeof b.wants === 'string' && WANTS.has(b.wants) ? (b.wants as GenderPreference) : 'anyone';
      const wants = allowedPreference({ asked, gender: m.gender, plus: plusOf(m), open: await featureOnFor(ctx, 'hop-gender', m.country) });
      const countries = Array.isArray(b.countries) ? b.countries.filter((c): c is string => typeof c === 'string' && /^[A-Z]{2}$/.test(c)).slice(0, 20) : [];
      const learning = typeof b.learning === 'string' && LANG.test(b.learning) ? b.learning : null;
      const self: Seeker = { userId: m.id, gender: m.gender, wants, countries, country: m.country, learning, speaks: m.languages };

      await ctx.db.query(
        `INSERT INTO now_queue (user_id, country, gender, wants, countries, learning, speaks, joined_at, seen_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
         ON CONFLICT (user_id) DO UPDATE SET country = $2, gender = $3, wants = $4, countries = $5, learning = $6, speaks = $7, seen_at = $8`,
        [m.id, m.country, m.gender, wants, countries, learning, m.languages, t.toISOString()],
      );
      const stale = new Date(t.getTime() - NOW.matching.queueStaleSeconds * 1000).toISOString();
      await ctx.db.query('DELETE FROM now_queue WHERE seen_at < $1', [stale]);

      // Oldest first; the first who fits both ways (and isn't kept apart) is matched.
      const waiting = await ctx.db.query<{ user_id: string; country: string | null; gender: Gender | null; wants: GenderPreference; countries: string[]; learning: string | null; speaks: string[] }>(
        'SELECT user_id, country, gender, wants, countries, learning, speaks FROM now_queue WHERE user_id <> $1 ORDER BY joined_at LIMIT 200',
        [m.id],
      );
      for (const w of waiting) {
        const other: Seeker = { userId: w.user_id, gender: w.gender, wants: w.wants, countries: w.countries, country: w.country, learning: w.learning, speaks: w.speaks };
        if (!canMatch(self, other) || (await keptApart(ctx.db, m.id, w.user_id, t))) continue;
        const id = newId('call');
        const made = await ctx.db.transaction(async (tx) => {
          const gone = await tx.query('DELETE FROM now_queue WHERE user_id = ANY($1) RETURNING user_id', [[m.id, w.user_id]]);
          if (gone.length !== 2) return false;
          await tx.query('INSERT INTO now_calls (id, a_id, b_id, started_at) VALUES ($1, $2, $3, $4)', [id, w.user_id, m.id, t.toISOString()]);
          return true;
        });
        if (!made) break;
        const c = (await currentCall(ctx.db, m.id, ctx.now()))!;
        return reply.send({ ok: true, state: 'matched', call: await callView(ctx, c, m.id, m.session), wants });
      }
      return reply.send({ ok: true, state: 'waiting', wants, checkAgainMs: NOW.calls.signalPollMs, sayAfterSeconds: NOW.matching.waitSeconds.say });
    });

    app.delete('/v1/now/queue', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.query('DELETE FROM now_queue WHERE user_id = $1', [m.id]);
      return reply.send({ ok: true });
    });

    // The call and its waiting connection messages (taken once).
    app.get('/v1/now/call', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.query('UPDATE now_queue SET seen_at = $2 WHERE user_id = $1', [m.id, ctx.now().toISOString()]);
      const c = await currentCall(ctx.db, m.id, ctx.now());
      if (!c) {
        const last = (await ctx.db.query<Call>(`SELECT ${CALL} FROM now_calls WHERE a_id = $1 OR b_id = $1 ORDER BY started_at DESC, id DESC LIMIT 1`, [m.id]))[0];
        const queued = (await ctx.db.query('SELECT 1 FROM now_queue WHERE user_id = $1', [m.id])).length > 0;
        // How the last call ended, so the caller of a YuhGo can be told "didn't answer" or "can't talk right now".
        // A G-YuhGo ringing for you (the same sheet answers it).
        const invite = await roomInvite(ctx, m.id);
        return reply.send({ ok: true, call: null, waiting: queued, invite, lastCall: last && last.ended_at ? { id: last.id, ended: true, kind: last.kind, reason: last.end_reason, endedBy: last.ended_by === m.id ? 'you' : 'them' } : null });
      }
      // Only the device that holds the call takes its connection messages, and only those of the connection that is on.
      const away = movedAway(c, c.a_id === m.id, m.session);
      const signals = away ? [] : (await ctx.db.query<{ id: string; kind: string; body: unknown; line: number }>('DELETE FROM now_signals WHERE call_id = $1 AND to_id = $2 RETURNING id, kind, body, line', [c.id, m.id])).filter((s) => s.line === c.line);
      return reply.send({ ok: true, call: await callView(ctx, c, m.id, m.session), signals: signals.sort((x, y) => (x.id < y.id ? -1 : 1)).map((s) => ({ kind: s.kind, body: s.body })) });
    });

    async function myCall(id: string, userId: string, reply: FastifyReply): Promise<Call | null> {
      const c = (await ctx.db.query<Call>(`SELECT ${CALL} FROM now_calls WHERE id = $1`, [id]))[0];
      if (!c || (c.a_id !== userId && c.b_id !== userId)) {
        fail(reply, 'notFound', 'This call has ended.');
        return null;
      }
      return c;
    }

    // A connection message for the other phone: only offers, answers and relay candidates, never anything else.
    app.post<{ Params: { id: string }; Body: { kind?: unknown; body?: unknown; line?: unknown } }>('/v1/now/calls/:id/signal', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      if (c.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      if (movedAway(c, c.a_id === m.id, m.session)) return fail(reply, 'conflict', 'This call goes on on your other device.');
      // Meant for a connection that has been replaced: nobody waits for it.
      if (typeof req.body?.line === 'number' && req.body.line !== c.line) return reply.send({ ok: true });
      const kind = String(req.body?.kind ?? '');
      if (!SIGNALS.has(kind)) return fail(reply, 'invalid', 'This connection message is not known.');
      const body = req.body?.body;
      const text = JSON.stringify(body ?? null);
      if (text.length > 20_000) return fail(reply, 'invalid', 'This connection message is too long.');
      // Relay only: a candidate that isn't a relay one is refused, so no internet address is ever passed on.
      if (kind === 'candidate' && body && typeof body === 'object' && 'candidate' in body && typeof (body as { candidate: unknown }).candidate === 'string') {
        const cand = (body as { candidate: string }).candidate;
        if (cand && !/ typ relay\b/.test(cand)) return fail(reply, 'invalid', 'Calls only go through the YuhShi relay.');
      }
      const to = c.a_id === m.id ? c.b_id : c.a_id;
      await ctx.db.query('INSERT INTO now_signals (id, call_id, to_id, kind, body, created_at, line) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('event'), c.id, to, kind, text, ctx.now().toISOString(), c.line]);
      return reply.send({ ok: true });
    });

    // Ready: the picture stays softened until both people tap it.
    app.post<{ Params: { id: string } }>('/v1/now/calls/:id/ready', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      await ctx.db.query(`UPDATE now_calls SET ${c.a_id === m.id ? 'a_ready' : 'b_ready'} = true WHERE id = $1 AND ended_at IS NULL`, [c.id]);
      // Both clear: the call is really on from now (passport stamps count from here).
      await ctx.db.query('UPDATE now_calls SET on_at = $2 WHERE id = $1 AND on_at IS NULL AND a_ready AND b_ready AND ended_at IS NULL', [c.id, ctx.now().toISOString()]);
      const fresh = (await myCall(c.id, m.id, reply))!;
      return reply.send({ ok: true, call: await callView(ctx, fresh, m.id, m.session) });
    });

    // Next or End: the call ends for both; Next puts the person straight back in the queue on their phone.
    for (const action of ['next', 'end'] as const) {
      app.post<{ Params: { id: string } }>(`/v1/now/calls/:id/${action}`, async (req, reply) => {
        const m = await who(req, reply);
        if (!m) return reply;
        const c = await myCall(req.params.id, m.id, reply);
        if (!c) return reply;
        await endCall(ctx.db, c, m.id, action, ctx.now());
        return reply.send({ ok: true });
      });
    }

    // Your connection is weak (or better again), measured on your phone: both phones count down noticeSeconds, then the
    // call goes to sound only; weak: false brings video back (registers/calls.v1.json weakConnection).
    // Keep video (either person, during the countdown): the call stays on video and is not switched again.
    app.post<{ Params: { id: string }; Body: { weak?: unknown; keep?: unknown } }>('/v1/now/calls/:id/connection', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      if (c.ended_at || !c.on_at) return fail(reply, 'conflict', c.ended_at ? 'This call has ended.' : 'This call has not started yet.');
      const t = ctx.now();
      if (req.body?.keep === true) {
        const counting = [c.a_weak_from, c.b_weak_from].some((f) => f && new Date(f).getTime() > t.getTime());
        if (!counting) return fail(reply, 'conflict', 'The call is not switching to sound only.');
        await ctx.db.query('UPDATE now_calls SET a_weak_from = NULL, b_weak_from = NULL, weak_kept = true WHERE id = $1', [c.id]);
        const kept = (await myCall(c.id, m.id, reply))!;
        return reply.send({ ok: true, call: await callView(ctx, kept, m.id, m.session) });
      }
      if (typeof req.body?.weak !== 'boolean') return fail(reply, 'invalid', 'Say whether the connection is weak.', { field: 'weak' });
      // Video was kept on purpose: a weak reading no longer switches this call.
      if (req.body.weak && c.weak_kept) return reply.send({ ok: true, call: await callView(ctx, c, m.id, m.session) });
      const col = c.a_id === m.id ? 'a_weak_from' : 'b_weak_from';
      const from = req.body.weak ? new Date(ctx.now().getTime() + CALLS.weakConnection.noticeSeconds * 1000).toISOString() : null;
      // Saying weak again keeps the first countdown, so the other phone's note never jumps.
      await ctx.db.query(`UPDATE now_calls SET ${col} = ${req.body.weak ? `coalesce(${col}, $2)` : '$2'} WHERE id = $1`, [c.id, from]);
      const fresh = (await myCall(c.id, m.id, reply))!;
      return reply.send({ ok: true, call: await callView(ctx, fresh, m.id, m.session) });
    });

    // Report: ends the call, never matches them again, can block too, and keeps the evidence the phone sends.
    app.post<{ Params: { id: string }; Body: { reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown } }>('/v1/now/calls/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      const t = ctx.now();
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const frames = Array.isArray(req.body?.frames) ? req.body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : [];
      const pictures: Uint8Array[] = [];
      for (const f of frames) {
        if (typeof f !== 'string') continue;
        const bytes = Uint8Array.from(Buffer.from(f.replace(/^data:image\/(jpeg|webp);base64,/, ''), 'base64'));
        const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const webp = bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP';
        if ((jpeg || webp) && bytes.length <= 60_000) pictures.push(bytes);
      }
      const target = c.a_id === m.id ? c.b_id : c.a_id;
      const reportId = newId('report');
      const keys: string[] = [];
      for (const [i, p] of pictures.entries()) {
        const key = `safety/now/${reportId}/${i}`;
        await ctx.files.put(key, p, p[0] === 0xff ? 'image/jpeg' : 'image/webp');
        keys.push(key);
      }
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'call', $4, $5, $6, $7, $8)`,
          [reportId, m.id, target, c.id, reason.id, note || null, reason.queue, t.toISOString()],
        );
        if (keys.length) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [reportId, c.id, keys, t.toISOString(), new Date(t.getTime() + 90 * DAY).toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, t.toISOString()]);
          await clearBetween(tx, m.id, target);
        }
      });
      await endCall(ctx.db, c, m.id, 'report', t);
      return reply.send({ ok: true, reportId, evidence: keys.length });
    });

    // Block from a call: ends it and they never meet again.
    app.post<{ Params: { id: string } }>('/v1/now/calls/:id/block', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      const target = c.a_id === m.id ? c.b_id : c.a_id;
      await ctx.db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, ctx.now().toISOString()]);
      await clearBetween(ctx.db, m.id, target);
      await endCall(ctx.db, c, m.id, 'block', ctx.now());
      return reply.send({ ok: true });
    });

    // A short break (YuhCheck's Take a Break): your camera and microphone pause on your phone; the other side is told.
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/now/calls/:id/break', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      if (c.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      await ctx.db.query(`UPDATE now_calls SET ${c.a_id === m.id ? 'a_break' : 'b_break'} = $2 WHERE id = $1`, [c.id, req.body?.on === true]);
      return reply.send({ ok: true, youBreak: req.body?.on === true });
    });

    // Wrap Up in 5 Minutes (YuhCheck at 60 minutes and every 30 after): either person; both see the countdown.
    app.post<{ Params: { id: string } }>('/v1/now/calls/:id/wrap', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      if (c.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      await ctx.db.query('UPDATE now_calls SET wrap_at = $2 WHERE id = $1', [c.id, ctx.now().toISOString()]);
      const fresh = (await myCall(c.id, m.id, reply))!;
      return reply.send({ ok: true, call: await callView(ctx, fresh, m.id, m.session) });
    });

    // ---- YuhGo (owner 2026-12-08, MVP2; registers/calls.v1.json): a private call between two people who keep up
    // with each other. Same record, relay, connection messages, Report and Block as YuhHop; no softened start.

    const mutuals = (userId: string) => talkTo(ctx.db, userId);

    // Who you can call, most recent Keep up first.
    app.get('/v1/go/people', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ids = await mutuals(m.id);
      const found = await people(ctx.db, ids, ctx.now());
      // Someone hidden isn't in the list at all: it must read as if they weren't there. Unavailable now, and not letting this
      // person through: said in the list, so nobody waits for a call that can't ring.
      const modes = await modesOf(ctx.db, ids, ctx.now());
      const away = (id: string) => { const x = modes.get(id); return x?.now === 'away' && !x.reach.includes(m.id); };
      return reply.send({ ok: true, people: ids.filter((id) => modes.get(id)?.now !== 'hidden').map((id) => found.get(id)).filter(Boolean).map((p) => ({ userId: p!.userId, username: p!.username, displayName: p!.displayName, country: p!.country, ...(away(p!.userId) ? { away: true } : {}) })) });
    });

    // Ring someone. Only between people who keep up with each other, both age-checked, neither on another call.
    app.post<{ Body: { to?: unknown; about?: unknown } }>('/v1/go/calls', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Calls are for adults only.');
      const to = typeof req.body?.to === 'string' ? req.body.to : '';
      if (!to || to === m.id || !(await mutuals(m.id)).includes(to)) return fail(reply, 'forbidden', 'You can call people who keep up with you too.', { field: 'to' });
      const them = await me(ctx.db, to);
      if (!them?.age_checked_at) return fail(reply, 'forbidden', "This person can't take calls yet.", { field: 'to' });
      // Unavailable now (their profile says so): it doesn't ring, except from the people they chose.
      if (await awayNow(ctx.db, to, m.id, t)) return fail(reply, 'conflict', "They aren't available now. You can write in YuhChat; they will see it when they are back.", { field: 'to' });
      // Both call each other at the same moment: one call, and it is on.
      const met = async () => {
        const theirs = (await ctx.db.query<Call>(`SELECT ${CALL} FROM now_calls WHERE a_id = $1 AND b_id = $2 AND kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL ORDER BY started_at, id LIMIT 1`, [to, m.id]))[0];
        return theirs && (await answer(theirs, m, t)) ? await callView(ctx, (await myCall(theirs.id, m.id, reply))!, m.id, m.session) : null;
      };
      const mine = await currentCall(ctx.db, m.id, t);
      if (mine?.a_id === to && !mine.answered_at && mine.kind === 'go') {
        const call = await met();
        if (call) return reply.send({ ok: true, call });
      }
      if (mine || (await inRoom(ctx.db, m.id, t))) return fail(reply, 'conflict', 'You are already on a call.');
      // Someone in a call is rung too, and chooses; someone who is ringing or being rung is not.
      const theirCall = await currentCall(ctx.db, to, t);
      if ((theirCall && theirCall.kind === 'go' && !theirCall.answered_at) || (await inRoom(ctx.db, to, t))?.state === 'ringing') return fail(reply, 'conflict', 'They are on another call.', { field: 'to' });
      const id = newId('call');
      // No softened start between people who know each other: both count as ready.
      await ctx.db.query(`INSERT INTO now_calls (id, a_id, b_id, started_at, a_ready, b_ready, kind, about, a_session) VALUES ($1, $2, $3, $4, true, true, 'go', $5, $6)`, [id, m.id, to, t.toISOString(), aboutOf(req.body?.about), m.session]);
      // The other's call came in between: both servers keep the same one of the two, the lower ID.
      const crossed = (await ctx.db.query<{ id: string }>(`SELECT id FROM now_calls WHERE a_id = $1 AND b_id = $2 AND kind = 'go' AND answered_at IS NULL AND declined_at IS NULL AND ended_at IS NULL ORDER BY id LIMIT 1`, [to, m.id]))[0];
      if (crossed && crossed.id < id) {
        await ctx.db.query("UPDATE now_calls SET ended_at = $2, end_reason = 'met', about = NULL WHERE id = $1", [id, t.toISOString()]);
        const call = await met();
        if (call) return reply.send({ ok: true, call });
      }
      const c = (await myCall(id, m.id, reply))!;
      return reply.send({ ok: true, call: await callView(ctx, c, m.id, m.session) });
    });

    /** Answered on this device, once: false when someone, or another device, was quicker. */
    const answer = async (c: Call, m: Me, t: Date): Promise<boolean> => (await ctx.db.query('UPDATE now_calls SET answered_at = $2, on_at = $2, b_session = $3 WHERE id = $1 AND answered_at IS NULL AND ended_at IS NULL AND declined_at IS NULL RETURNING id', [c.id, t.toISOString(), m.session])).length > 0;

    // Who rings now, also while this person is in another call; and a call of theirs waiting to go on on this device.
    // It takes no connection messages, so a second device that only listens never disturbs a call.
    app.get('/v1/go/ringing', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      const c = await ringingFor(ctx.db, m.id, t);
      const on = await currentCall(ctx.db, m.id, t);
      const mine = on?.a_id === m.id;
      const until = on && (mine ? on.a_move_until : on.b_move_until);
      const moving = on && until && new Date(until) > t && (mine ? on.a_session : on.b_session) !== m.session && !(await isShared(ctx.db, m.session)) ? await callView(ctx, on, m.id, m.session) : null;
      return reply.send({ ok: true, call: c ? await callView(ctx, c, m.id, m.session) : null, invite: c ? null : await roomInvite(ctx, m.id), moving, movingRoom: moving ? null : await roomMoving(ctx, m.id, m.session) });
    });

    // Go on on another device: offered from the one that holds the call, taken on another that is signed in and not shared.
    app.post<{ Params: { id: string }; Body: { on?: unknown; camera?: unknown; mic?: unknown } }>('/v1/now/calls/:id/move', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      const side = c.a_id === m.id ? 'a' : 'b';
      if (c.kind !== 'go' || !c.answered_at || c.ended_at) return fail(reply, 'conflict', 'This call has ended.');
      if (movedAway(c, side === 'a', m.session)) return fail(reply, 'conflict', 'This call goes on on your other device.');
      if (req.body?.on !== false && (await isRecording(ctx.db, 'yuhgo', c.id))) return fail(reply, 'conflict', 'Stop recording first, then move the call.');
      const until = req.body?.on === false ? null : new Date(ctx.now().getTime() + CALLS.incoming.move.offerSeconds * 1000).toISOString();
      await ctx.db.query(`UPDATE now_calls SET ${side}_move_until = $2, ${side}_session = $3, ${side}_move_as = $4 WHERE id = $1`, [c.id, until, m.session, moveAs(req.body)]);
      return reply.send({ ok: true, until });
    });
    app.post<{ Params: { id: string } }>('/v1/now/calls/:id/take', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const c = await myCall(req.params.id, m.id, reply);
      if (!c) return reply;
      const side = c.a_id === m.id ? 'a' : 'b';
      if (await isShared(ctx.db, m.session)) return fail(reply, 'forbidden', "A call can't be moved to a shared device.");
      if (await isRecording(ctx.db, 'yuhgo', c.id)) return fail(reply, 'conflict', 'This call is being recorded on your other device.');
      const taken = await ctx.db.query<{ as: string | null }>(`UPDATE now_calls SET ${side}_session = $2, ${side}_move_until = NULL, line = line + 1 WHERE id = $1 AND ended_at IS NULL AND ${side}_move_until > $3 RETURNING ${side}_move_as AS as`, [c.id, m.session, ctx.now().toISOString()]);
      if (!taken.length) return fail(reply, 'conflict', 'This call is no longer waiting for another device.');
      await ctx.db.query('DELETE FROM now_signals WHERE call_id = $1', [c.id]);
      return reply.send({ ok: true, call: await callView(ctx, (await myCall(c.id, m.id, reply))!, m.id, m.session), as: movedAs(taken[0]!.as) });
    });

    // The person being rung answers or declines; only they can. "I'll call you back" and a line in YuhChat are said to
    // the caller; a plain decline never is: their side rings on and ends as if nobody had heard it.
    for (const action of ['answer', 'decline'] as const) {
      app.post<{ Params: { id: string }; Body: { later?: unknown; zone?: unknown; wrote?: unknown } | null }>(`/v1/now/calls/:id/${action}`, async (req, reply) => {
        const m = await who(req, reply);
        if (!m) return reply;
        const t = ctx.now();
        await stopRinging(ctx.db, t);
        const c = await myCall(req.params.id, m.id, reply);
        if (!c) return reply;
        if (c.kind !== 'go' || c.b_id !== m.id) return fail(reply, 'forbidden', 'Only the person being called can answer.');
        if (c.ended_at || c.answered_at || c.declined_at) return fail(reply, 'conflict', c.answered_at ? 'This call was already answered.' : 'This call has ended.');
        if (action === 'decline') {
          const later = req.body?.later;
          if (isLater(later)) {
            const at = callBackAt(later, t, typeof req.body?.zone === 'string' ? req.body.zone : null);
            await ctx.db.query('INSERT INTO call_backs (call_id, user_id, with_id, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [c.id, m.id, c.a_id, at.toISOString()]);
            await endCall(ctx.db, c, m.id, `later-${later}`, t);
            return reply.send({ ok: true, at: at.toISOString() });
          }
          if (later !== undefined) return fail(reply, 'invalid', 'Choose one of the times.', { field: 'later' });
          if (req.body?.wrote === true) await endCall(ctx.db, c, m.id, 'wrote', t);
          else await ctx.db.query('UPDATE now_calls SET declined_at = $2 WHERE id = $1 AND answered_at IS NULL AND ended_at IS NULL', [c.id, t.toISOString()]);
          return reply.send({ ok: true });
        }
        // One call at a time: the other one is ended first, on purpose.
        const other = await currentCall(ctx.db, m.id, t);
        if ((other && other.id !== c.id && (other.a_id === m.id || other.answered_at || other.kind === 'hop')) || (await inRoom(ctx.db, m.id, t))?.state === 'in') return fail(reply, 'conflict', 'You are already on a call.');
        if (!(await answer(c, m, t))) return fail(reply, 'conflict', 'This call was already answered.');
        const fresh = (await myCall(c.id, m.id, reply))!;
        return reply.send({ ok: true, call: await callView(ctx, fresh, m.id, m.session) });
      });
    }
  };
}

/** "I'll call you back": told at that time, if the two still keep up with each other and nobody blocked; forgotten a day later. */
export async function sendCallBacks(ctx: AppContext): Promise<{ told: number }> {
  const now = ctx.now();
  let told = 0;
  for (const b of await ctx.db.query<{ call_id: string; user_id: string; with_id: string }>('UPDATE call_backs SET told_at = $1 WHERE told_at IS NULL AND at <= $1 RETURNING call_id, user_id, with_id', [now.toISOString()])) {
    if (!(await talkTo(ctx.db, b.user_id)).includes(b.with_id)) continue;
    if (await notify(ctx.db, { userId: b.user_id, kind: 'call-back', subject: b.call_id, actorId: b.with_id, now })) told += 1;
  }
  await ctx.db.query('DELETE FROM call_backs WHERE told_at < $1', [new Date(now.getTime() - DAY).toISOString()]);
  return { told };
}

/** Evidence past its keeping time is deleted unless a case still holds it (daily). */
export async function sweepNowEvidence(ctx: AppContext): Promise<{ removed: number }> {
  const t = ctx.now().toISOString();
  const rows = await ctx.db.query<{ report_id: string; keys: string[] }>(
    `SELECT e.report_id, e.keys FROM now_evidence e WHERE e.delete_after < $1 AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.report_id = e.report_id AND d.decided_at > $2)`,
    [t, new Date(ctx.now().getTime() - 90 * DAY).toISOString()],
  );
  for (const r of rows) {
    for (const k of r.keys) await ctx.files.remove(k);
    await ctx.db.query('DELETE FROM now_evidence WHERE report_id = $1', [r.report_id]);
  }
  return { removed: rows.length };
}
