import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { languageCodes, reportReason, safety } from '@yuhshi/registers';
import { events as E } from '@yuhshi/registers/events';
import { canOpen, endsBy, explore as X, overlaps, remindersDue, timeAllowed, type ExploreAudience } from '@yuhshi/registers/explore';
import { NOTIFICATION_KINDS, type NotificationKind } from '@yuhshi/registers/notifications';
import { now as NOW } from '@yuhshi/registers/now';
import { requireSession } from '../auth';
import { backUntil, cancelOrder, priceHere } from '../learn-sales';
import { livePicture, pruneLive, sendLivePicture, sendPicture } from '../live-pictures';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { clearBetween, notify, type Link } from './notifications';
import { offPlatform, people } from './posts';
import { roomPass, roomServer, tellRoomServer } from './rooms';
import { blockedEitherWay } from './safety';

/**
 * YuhExplore (registers/explore.v1.json): live, small group experiences people host from where they live. An
 * experience is what is offered; its sessions are the times it happens; a person books a place in one session and can
 * move to another or give it up until it starts. The room is a YuhEvent's (the same stage, hands, passes and safety,
 * at `/v1/explore/sessions/:id`): guests are seen and heard only after the host asks and they say yes.
 *
 * A paid place is never given by booking: it comes from a confirmed payment (../learn-sales.ts), and its money goes back
 * when the time is cancelled or the guest gives it up early enough. No numbers for anyone but the host.
 */
const DAY = 86_400_000;
const MIN = 60_000;
const roomOf = (id: string) => `explore-${id}`;

export type Experience = {
  id: string; host_id: string; title: string; about: string | null; kind: string; place: string | null; language: string | null; minutes: number; group_size: number;
  ready: string[]; price_cents: number | null; audience: ExploreAudience; created_at: string | Date; updated_at: string | Date; closed_at: string | Date | null;
};
type Session = { id: string; experience_id: string; starts_at: string | Date; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null };
type Person = { session_id: string; user_id: string; booked_at: string | Date | null; paid: boolean; order_id: string | null; back_until: string | Date | null; reminded: string[]; joined_at: string | Date | null; left_at: string | Date | null; on_stage: boolean; invited_at: string | Date | null; hand_at: string | Date | null; removed_at: string | Date | null };
type Member = { id: string; age_checked_at: string | Date | null };

const NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.';
const AGE = 'Check your age first. YuhExplore is for adults.';
const tidy = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const long = (s: string, max: number) => [...s].length > max;
/** The longest a session can still be on after its start: older ones are never looked at. */
const PAST = (Math.max(...X.minutes) + E.graceMinutesAfter) * MIN;

const experienceOf = async (db: Db, id: string) => (isId(id, 'experience') ? ((await db.query<Experience>('SELECT * FROM explore_experiences WHERE id = $1', [id]))[0] ?? null) : null);
const sessionOf = async (db: Db, id: string) => (isId(id, 'exploreSession') ? ((await db.query<Session>('SELECT * FROM explore_sessions WHERE id = $1', [id]))[0] ?? null) : null);
const personOf = async (db: Db, sessionId: string, userId: string) => (await db.query<Person>('SELECT * FROM explore_people WHERE session_id = $1 AND user_id = $2', [sessionId, userId]))[0] ?? null;

/** The people with a place: anyone blocked by or blocking the host no longer holds one. */
const SEATED = `booked_at IS NOT NULL AND removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = $2 AND b.blocked_id = p.user_id) OR (b.blocker_id = p.user_id AND b.blocked_id = $2))`;
async function seatsTaken(db: Db, sessionId: string, hostId: string): Promise<number> {
  return Number((await db.query<{ n: number | string }>(`SELECT count(*) AS n FROM explore_people p WHERE session_id = $1 AND ${SEATED}`, [sessionId, hostId]))[0]?.n ?? 0);
}
/** When a session is over at the latest, whether or not anyone closed it. */
export const overBy = (s: { starts_at: string | Date; minutes: number }) => endsBy({ startsAt: new Date(s.starts_at), minutes: s.minutes });
const over = (x: Experience, s: Session, now: Date) => Boolean(s.ended_at) || now > overBy({ starts_at: s.starts_at, minutes: x.minutes });
const isLive = (x: Experience, s: Session, now: Date) => Boolean(s.started_at && !s.cancelled_at && !over(x, s, now));

/** The host; anyone for public; people who keep up both ways for Keep ups only; never across a block. */
async function maySee(db: Db, x: Experience, userId: string): Promise<boolean> {
  if (x.host_id === userId) return true;
  if (await blockedEitherWay(db, x.host_id, userId)) return false;
  // Someone with a place still sees it, whatever the host changed since.
  if ((await db.query('SELECT 1 FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id WHERE s.experience_id = $1 AND p.user_id = $2 AND p.booked_at IS NOT NULL LIMIT 1', [x.id, userId])).length) return true;
  if (x.closed_at) return false;
  return x.audience === 'public' || (await mutualsOf(db, userId)).includes(x.host_id);
}

/**
 * Gives someone a place in a session: free ones when they book; paid ones only from the payment door, after a
 * confirmed payment. The session's row is held while the places are counted, so two people never get the last one.
 * 'full', 'over' or 'removed' mean no place was given (a paid one is then paid back by the payment door).
 */
export type Seated = 'given' | 'full' | 'over' | 'removed';
export const giveSeat = (db: Db, userId: string, sessionId: string, paid: boolean, now: Date): Promise<Seated> => db.transaction((tx) => giveSeatIn(tx, userId, sessionId, paid, now));
/** The same, inside a transaction that is already open (the payment's). */
export async function giveSeatIn(tx: Db, userId: string, sessionId: string, paid: boolean, now: Date): Promise<Seated> {
  const s = (await tx.query<Session>('SELECT * FROM explore_sessions WHERE id = $1 FOR UPDATE', [sessionId]))[0];
  const x = s ? await experienceOf(tx, s.experience_id) : null;
  if (!s || !x || s.cancelled_at || over(x, s, now)) return 'over';
  const me = await personOf(tx, s.id, userId);
  if (me?.removed_at) return 'removed';
  if (!me?.booked_at && (await seatsTaken(tx, s.id, x.host_id)) >= x.group_size) return 'full';
  await tx.query(
    `INSERT INTO explore_people (session_id, user_id, booked_at, paid) VALUES ($1, $2, $3, $4)
     ON CONFLICT (session_id, user_id) DO UPDATE SET booked_at = coalesce(explore_people.booked_at, $3), paid = explore_people.paid OR $4`,
    [s.id, userId, now.toISOString(), paid],
  );
  return 'given';
}
/** The price of one place, for the payment door: US dollar cents, or null when free, full, over or not for this person. */
export async function seatPrice(db: Db, userId: string, sessionId: string, now: Date): Promise<{ cents: number; hostId: string; title: string } | null> {
  const s = await sessionOf(db, sessionId);
  const x = s ? await experienceOf(db, s.experience_id) : null;
  if (!s || !x || !x.price_cents || s.cancelled_at || s.started_at || new Date(s.starts_at) <= now || x.host_id === userId || !(await maySee(db, x, userId))) return null;
  const me = await personOf(db, s.id, userId);
  if (me?.booked_at || me?.removed_at) return null;
  return (await seatsTaken(db, s.id, x.host_id)) < x.group_size ? { cents: x.price_cents, hostId: x.host_id, title: x.title } : null;
}

/**
 * Reminders and changes are sent once the notifications register lists their kinds (the bell is another session's
 * file: claude/patches/m4-explore-doors.patch); until then nothing is sent and the app promises nothing.
 */
const TELLS = (NOTIFICATION_KINDS as readonly string[]).includes('explore-reminder');
async function tell(ctx: AppContext, kind: 'explore-reminder' | 'explore-live' | 'explore-changed', x: Experience, s: Session, userId: string): Promise<boolean> {
  if (!TELLS) return false;
  return notify(ctx.db, { userId, kind: kind as NotificationKind, subject: s.id, actorId: x.host_id, link: { experienceId: x.id } as Link, now: ctx.now() });
}
async function tellGuests(ctx: AppContext, kind: 'explore-live' | 'explore-changed', x: Experience, s: Session) {
  for (const g of await ctx.db.query<{ user_id: string }>(`SELECT user_id FROM explore_people p WHERE session_id = $1 AND ${SEATED}`, [s.id, x.host_id])) await tell(ctx, kind, x, s, g.user_id);
}

async function sessionView(ctx: AppContext, x: Experience, s: Session, userId: string) {
  const now = ctx.now();
  const own = x.host_id === userId;
  const me = await personOf(ctx.db, s.id, userId);
  const taken = await seatsTaken(ctx.db, s.id, x.host_id);
  const guests = own ? await ctx.db.query<{ user_id: string }>(`SELECT user_id FROM explore_people p WHERE session_id = $1 AND ${SEATED} ORDER BY booked_at`, [s.id, x.host_id]) : [];
  const found = guests.length ? await people(ctx.db, guests.map((g) => g.user_id), now) : new Map();
  return {
    id: s.id,
    startsAt: new Date(s.starts_at).toISOString(),
    live: isLive(x, s, now),
    canOpen: own && !s.started_at && !s.cancelled_at && canOpen({ startsAt: new Date(s.starts_at), minutes: x.minutes, now }),
    cancelled: Boolean(s.cancelled_at),
    ended: !s.cancelled_at && over(x, s, now),
    booked: Boolean(me?.booked_at && !me.removed_at),
    removed: Boolean(me?.removed_at),
    // Their own payment: its order, until when giving up brings the money back, and whether it is going back.
    ...(me?.order_id ? { orderId: me.order_id, backUntil: me.back_until ? new Date(me.back_until).toISOString() : null, moneyBack: (await ctx.db.query("SELECT 1 FROM market_orders WHERE id = $1 AND money IN ('refund', 'refunded')", [me.order_id])).length > 0 } : {}),
    // Full is said in words, never as a count, to everyone but the host.
    full: !me?.booked_at && taken >= x.group_size,
    // Who has a place: only the host sees this.
    guests: own ? guests.map((g) => { const p = found.get(g.user_id); return { userId: g.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null }; }) : null,
  };
}

async function view(ctx: AppContext, x: Experience, userId: string, only?: 'booked') {
  const now = ctx.now();
  const own = x.host_id === userId;
  const host = (await people(ctx.db, [x.host_id], now)).get(x.host_id);
  const rows = await ctx.db.query<Session>('SELECT * FROM explore_sessions WHERE experience_id = $1 AND starts_at > $2 ORDER BY starts_at, id', [x.id, new Date(now.getTime() - PAST).toISOString()]);
  const all = [];
  for (const s of rows) {
    const v = await sessionView(ctx, x, s, userId);
    // A cancelled or finished time stays only for someone who had a place in it, so they know.
    if ((v.cancelled || v.ended) && !v.booked) continue;
    if (only === 'booked' && !v.booked) continue;
    all.push(v);
  }
  return {
    id: x.id,
    title: x.title,
    about: x.about,
    kind: x.kind,
    place: x.place,
    language: x.language,
    minutes: x.minutes,
    groupSize: x.group_size,
    ready: x.ready,
    // The host's own price; everyone else sees what they would pay where they live.
    priceCents: own || !x.price_cents ? x.price_cents : await priceHere(ctx.db, userId, x.price_cents),
    audience: x.audience,
    host: host ? { userId: host.userId, username: host.username, displayName: host.displayName, country: host.country } : null,
    youHost: own,
    closed: Boolean(x.closed_at),
    cover: Boolean(await livePicture(ctx, x.id, 'event', own)),
    sessions: all,
    // Whether YuhShi will really remind the person (see TELLS).
    reminds: TELLS,
  };
}

async function roomView(ctx: AppContext, x: Experience, s: Session, userId: string) {
  const rows = await ctx.db.query<Person>('SELECT * FROM explore_people WHERE session_id = $1 AND joined_at IS NOT NULL AND left_at IS NULL AND removed_at IS NULL', [s.id]);
  const own = x.host_id === userId;
  const stage = rows.filter((r) => r.on_stage || r.user_id === x.host_id);
  const hands = own ? rows.filter((r) => r.hand_at && !r.on_stage && r.user_id !== x.host_id).sort((a, b) => new Date(a.hand_at!).getTime() - new Date(b.hand_at!).getTime()) : [];
  const found = await people(ctx.db, [...new Set([...stage, ...hands].map((r) => r.user_id))], ctx.now());
  const say = (r: Person) => {
    const p = found.get(r.user_id);
    return { userId: r.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null, isHost: r.user_id === x.host_id, isYou: r.user_id === userId };
  };
  const me = rows.find((r) => r.user_id === userId);
  return {
    eventId: s.id,
    title: x.title,
    live: isLive(x, s, ctx.now()),
    youAreHost: own,
    youInRoom: Boolean(me),
    youOnStage: Boolean(me && (me.on_stage || own)),
    yourHand: Boolean(me?.hand_at),
    youInvited: Boolean(me?.invited_at && !me.on_stage),
    stage: stage.sort((a, b) => Number(b.user_id === x.host_id) - Number(a.user_id === x.host_id)).map(say),
    hands: hands.map(say),
    inRoom: own ? rows.length : null,
  };
}

type Fields = { title: string; about: string | null; kind: string; place: string | null; language: string | null; minutes: number; group_size: number; ready: string[]; price_cents: number | null; audience: ExploreAudience };
/** Checks and tidies what a host typed, or says which field is wrong and why. */
function fieldsFrom(b: Record<string, unknown>): Fields | { field: string; problem: string } {
  const no = (field: string, problem: string) => ({ field, problem });
  const title = tidy(b.title);
  if ([...title].length < 3 || long(title, X.titleMax)) return no('title', `Give it a title of 3 to ${X.titleMax} characters.`);
  if (offPlatform(title)) return no('title', NO_CONTACT);
  const about = typeof b.about === 'string' ? b.about.trim() : '';
  if (long(about, X.aboutMax)) return no('about', `Keep the description under ${X.aboutMax} characters.`);
  if (offPlatform(about)) return no('about', NO_CONTACT);
  if (!X.kinds.includes(String(b.kind))) return no('kind', 'Choose what kind of experience it is.');
  const place = typeof b.place === 'string' && b.place ? b.place : null;
  if (place && !isCountryCode(place)) return no('place', 'Choose a place from the list.');
  const language = typeof b.language === 'string' && b.language ? b.language : null;
  if (language && !(languageCodes as readonly string[]).includes(language)) return no('language', 'Choose a language from the list.');
  if (!X.minutes.includes(Number(b.minutes))) return no('minutes', 'Choose how long it lasts.');
  const group = Number(b.groupSize);
  if (!Number.isInteger(group) || group < X.group.min || group > X.group.max) return no('groupSize', `Choose a group of ${X.group.min} to ${X.group.max} guests.`);
  const ready = (Array.isArray(b.ready) ? b.ready : []).map(tidy).filter(Boolean);
  if (ready.length > X.ready.max) return no('ready', `Write at most ${X.ready.max} things to have ready.`);
  if (ready.some((r) => long(r, X.ready.maxChars))) return no('ready', `Keep each one under ${X.ready.maxChars} characters.`);
  if (offPlatform(ready.join('\n'))) return no('ready', NO_CONTACT);
  const price = b.priceCents === null || b.priceCents === undefined ? null : Number(b.priceCents);
  if (price !== null && (!Number.isInteger(price) || price < X.paid.minCents || price > X.paid.maxCents)) return no('priceCents', `Set a price from US$${X.paid.minCents / 100} to US$${X.paid.maxCents / 100}, or make it free.`);
  const audience = b.audience ?? X.defaultAudience;
  if (!X.audiences.includes(String(audience))) return no('audience', 'Choose who can see it.');
  return { title, about: about || null, kind: String(b.kind), place, language, minutes: Number(b.minutes), group_size: group, ready, price_cents: price, audience: audience as ExploreAudience };
}

export function exploreModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      return s ? ((await ctx.db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    /** The person and an experience they may see (or host), or null after the problem was sent. */
    async function at(req: FastifyRequest, reply: FastifyReply, hosting = false): Promise<{ m: Member; x: Experience } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const x = await experienceOf(ctx.db, (req.params as { id: string }).id);
      if (!x || !(await maySee(ctx.db, x, m.id))) return (fail(reply, 'notFound', 'This experience is not available.'), null);
      if (hosting && x.host_id !== m.id) return (fail(reply, 'forbidden', 'Only the host can do this.'), null);
      if (hosting && x.closed_at) return (fail(reply, 'conflict', 'You are no longer offering this.'), null);
      return { m, x };
    }
    /** The same for one session. */
    async function on(req: FastifyRequest, reply: FastifyReply, hosting = false): Promise<{ m: Member; x: Experience; s: Session } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const s = await sessionOf(ctx.db, (req.params as { id: string }).id);
      const x = s ? await experienceOf(ctx.db, s.experience_id) : null;
      if (!s || !x || !(await maySee(ctx.db, x, m.id))) return (fail(reply, 'notFound', 'This experience is not available.'), null);
      if (hosting && x.host_id !== m.id) return (fail(reply, 'forbidden', 'Only the host can do this.'), null);
      return { m, x, s };
    }
    const send = async (reply: FastifyReply, id: string, userId: string) => reply.send({ ok: true, experience: await view(ctx, (await experienceOf(ctx.db, id))!, userId) });

    /** A time as asked for, or null after the problem was sent: allowed, not overlapping the host's others, not too many. */
    async function timeFrom(raw: unknown, x: Pick<Experience, 'host_id' | 'minutes'> & { id?: string }, reply: FastifyReply, except?: string): Promise<Date | null> {
      const startsAt = typeof raw === 'string' ? new Date(raw) : new Date(NaN);
      const now = ctx.now();
      if (Number.isNaN(startsAt.getTime()) || !timeAllowed(startsAt, now)) return (fail(reply, 'invalid', `Choose a time from ${X.times.aheadMinutes} minutes to ${X.times.aheadDays} days from now.`, { field: 'startsAt' }), null);
      const others = await ctx.db.query<{ id: string; experience_id: string; starts_at: string | Date; minutes: number }>('SELECT s.id, s.experience_id, s.starts_at, x.minutes FROM explore_sessions s JOIN explore_experiences x ON x.id = s.experience_id WHERE x.host_id = $1 AND s.cancelled_at IS NULL AND s.ended_at IS NULL AND s.starts_at > $2', [x.host_id, new Date(now.getTime() - PAST).toISOString()]);
      if (others.some((o) => o.id !== except && overlaps({ startsAt, minutes: x.minutes }, { startsAt: new Date(o.starts_at), minutes: o.minutes }))) return (fail(reply, 'conflict', 'You are already hosting at that time.', { field: 'startsAt' }), null);
      if (!except && x.id && others.filter((o) => o.experience_id === x.id && new Date(o.starts_at) > now).length >= X.times.upcomingPerExperience) return (fail(reply, 'rateLimited', `You can have up to ${X.times.upcomingPerExperience} times ahead.`, { field: 'startsAt' }), null);
      return startsAt;
    }

    // What you can book (soonest first; one kind, place or language), what you booked, or what you host.
    app.get<{ Querystring: { view?: string; kind?: string; place?: string; language?: string; host?: string } }>('/v1/explore/experiences', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const now = ctx.now();
      const since = new Date(now.getTime() - PAST).toISOString();
      const which = req.query.view === 'booked' || req.query.view === 'hosting' ? req.query.view : 'open';
      let rows: Experience[];
      if (which === 'hosting') rows = await ctx.db.query<Experience>('SELECT * FROM explore_experiences WHERE host_id = $1 AND closed_at IS NULL ORDER BY created_at DESC LIMIT 100', [m.id]);
      else if (which === 'booked') rows = await ctx.db.query<Experience>('SELECT x.* FROM explore_experiences x JOIN (SELECT s.experience_id, min(s.starts_at) AS first FROM explore_sessions s JOIN explore_people p ON p.session_id = s.id AND p.user_id = $1 AND p.booked_at IS NOT NULL AND p.removed_at IS NULL WHERE s.starts_at > $2 GROUP BY s.experience_id) n ON n.experience_id = x.id ORDER BY n.first, x.id LIMIT 100', [m.id, since]);
      else
        rows = await ctx.db.query<Experience>(
          `SELECT x.* FROM explore_experiences x JOIN (SELECT experience_id, min(starts_at) AS first FROM explore_sessions WHERE cancelled_at IS NULL AND ended_at IS NULL AND started_at IS NULL AND starts_at > $1 GROUP BY experience_id) n ON n.experience_id = x.id
           WHERE x.closed_at IS NULL AND ($6::text IS NULL AND x.host_id <> $2 OR x.host_id = $6) AND ($3::text IS NULL OR x.kind = $3) AND ($4::text IS NULL OR x.place = $4) AND ($5::text IS NULL OR x.language = $5) ORDER BY n.first, x.id LIMIT 300`,
          [now.toISOString(), m.id, req.query.kind || null, req.query.place || null, req.query.language || null, req.query.host || null],
        );
      const out = [];
      for (const x of rows) {
        if (!(await maySee(ctx.db, x, m.id))) continue;
        const v = await view(ctx, x, m.id, which === 'booked' ? 'booked' : undefined);
        if (which === 'booked' && !v.sessions.length) continue;
        out.push(v);
        if (out.length >= X.listMax) break;
      }
      return reply.send({ ok: true, experiences: out });
    });

    app.get('/v1/explore/experiences/:id', async (req, reply) => {
      const r = await at(req, reply);
      return r ? send(reply, r.x.id, r.m.id) : reply;
    });

    // Host an experience: any age-checked adult. It needs its first time, so nothing is listed that can't be booked.
    app.post<{ Body: Record<string, unknown> }>('/v1/explore/experiences', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      const f = fieldsFrom(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      if (Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM explore_experiences WHERE host_id = $1 AND closed_at IS NULL', [m.id]))[0]?.n ?? 0) >= X.experiencesPerHost) return fail(reply, 'rateLimited', `You can offer up to ${X.experiencesPerHost} experiences.`);
      const startsAt = await timeFrom(req.body?.startsAt, { host_id: m.id, minutes: f.minutes }, reply);
      if (!startsAt) return reply;
      const now = ctx.now().toISOString();
      const id = newId('experience');
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO explore_experiences (id, host_id, title, about, kind, place, language, minutes, group_size, ready, price_cents, audience, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)', [id, m.id, f.title, f.about, f.kind, f.place, f.language, f.minutes, f.group_size, f.ready, f.price_cents, f.audience, now]);
        await tx.query('INSERT INTO explore_sessions (id, experience_id, starts_at, created_at) VALUES ($1, $2, $3, $4)', [newId('exploreSession'), id, startsAt.toISOString(), now]);
      });
      return send(reply, id, m.id);
    });

    // Change it. What people booked is kept: the length and price stay while someone has a place, and the group never shrinks below them.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/explore/experiences/:id', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      const f = fieldsFrom(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      const ahead = await ctx.db.query<Session>('SELECT * FROM explore_sessions WHERE experience_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2', [r.x.id, new Date(ctx.now().getTime() - PAST).toISOString()]);
      const most = Math.max(0, ...(await Promise.all(ahead.map((s) => seatsTaken(ctx.db, s.id, r.x.host_id)))));
      if (most && f.minutes !== r.x.minutes) return fail(reply, 'conflict', 'People have booked this length. Change it once those times are over.', { field: 'minutes' });
      if (most && f.price_cents !== r.x.price_cents) return fail(reply, 'conflict', 'People have booked at this price. Change it once those times are over.', { field: 'priceCents' });
      if (f.group_size < most) return fail(reply, 'conflict', 'More people than that have already booked.', { field: 'groupSize' });
      if (f.minutes !== r.x.minutes && ahead.some((a) => ahead.some((b) => a.id !== b.id && overlaps({ startsAt: new Date(a.starts_at), minutes: f.minutes }, { startsAt: new Date(b.starts_at), minutes: f.minutes })))) return fail(reply, 'conflict', 'With that length two of your times would overlap.', { field: 'minutes' });
      await ctx.db.query('UPDATE explore_experiences SET title = $2, about = $3, kind = $4, place = $5, language = $6, minutes = $7, group_size = $8, ready = $9, price_cents = $10, audience = $11, updated_at = $12 WHERE id = $1', [r.x.id, f.title, f.about, f.kind, f.place, f.language, f.minutes, f.group_size, f.ready, f.price_cents, f.audience, ctx.now().toISOString()]);
      return send(reply, r.x.id, r.m.id);
    });

    async function cancelSession(x: Experience, s: Session) {
      const now = ctx.now();
      // Everyone who paid for this time gets all of it back, in the same step.
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE explore_sessions SET cancelled_at = $2, ended_at = CASE WHEN started_at IS NOT NULL THEN coalesce(ended_at, $2::timestamptz) END WHERE id = $1', [s.id, now.toISOString()]);
        for (const p of await tx.query<{ order_id: string }>('SELECT order_id FROM explore_people WHERE session_id = $1 AND order_id IS NOT NULL', [s.id])) await cancelOrder(tx, now, p.order_id, 'seller', x.host_id);
      });
      await tellGuests(ctx, 'explore-changed', x, s);
      if (s.started_at) await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(s.id) });
    }
    // Stop offering it: every time still ahead is cancelled and the people who booked are told.
    app.delete('/v1/explore/experiences/:id', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      for (const s of await ctx.db.query<Session>('SELECT * FROM explore_sessions WHERE experience_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2', [r.x.id, new Date(ctx.now().getTime() - PAST).toISOString()])) if (!over(r.x, s, ctx.now())) await cancelSession(r.x, s);
      await ctx.db.query('UPDATE explore_experiences SET closed_at = $2 WHERE id = $1', [r.x.id, ctx.now().toISOString()]);
      await pruneLive(ctx, r.x.id, true, 'event');
      return reply.send({ ok: true });
    });

    app.post<{ Params: { id: string }; Body: { startsAt?: unknown } }>('/v1/explore/experiences/:id/sessions', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      const startsAt = await timeFrom(req.body?.startsAt, r.x, reply);
      if (!startsAt) return reply;
      await ctx.db.query('INSERT INTO explore_sessions (id, experience_id, starts_at, created_at) VALUES ($1, $2, $3, $4)', [newId('exploreSession'), r.x.id, startsAt.toISOString(), ctx.now().toISOString()]);
      return send(reply, r.x.id, r.m.id);
    });
    // The host moves one time: everyone keeps their place, is told, and is reminded again.
    app.put<{ Params: { id: string }; Body: { startsAt?: unknown } }>('/v1/explore/sessions/:id', async (req, reply) => {
      const r = await on(req, reply, true);
      if (!r) return reply;
      if (r.s.cancelled_at || r.s.started_at || over(r.x, r.s, ctx.now())) return fail(reply, 'conflict', 'This time can no longer be changed.');
      const startsAt = await timeFrom(req.body?.startsAt, r.x, reply, r.s.id);
      if (!startsAt) return reply;
      if (startsAt.getTime() !== new Date(r.s.starts_at).getTime()) {
        await ctx.db.query('UPDATE explore_sessions SET starts_at = $2 WHERE id = $1', [r.s.id, startsAt.toISOString()]);
        // It isn't the time they paid for any more: the money can come back until it starts.
        await ctx.db.query(`UPDATE explore_people SET reminded = '{}', back_until = CASE WHEN order_id IS NOT NULL THEN $2::timestamptz END WHERE session_id = $1`, [r.s.id, startsAt.toISOString()]);
        await tellGuests(ctx, 'explore-changed', r.x, r.s);
      }
      return send(reply, r.x.id, r.m.id);
    });
    app.post('/v1/explore/sessions/:id/cancel', async (req, reply) => {
      const r = await on(req, reply, true);
      if (!r) return reply;
      if (r.s.cancelled_at || over(r.x, r.s, ctx.now())) return fail(reply, 'conflict', 'This time has already finished or been cancelled.');
      await cancelSession(r.x, r.s);
      return send(reply, r.x.id, r.m.id);
    });

    const REFUSED = { full: 'This time is full. Try another one.', over: 'This time has finished or been cancelled.', removed: 'The host took you out of this one.' } as const;
    // Book a free place, or give up a place (until it starts).
    app.post<{ Params: { id: string }; Body: { on?: unknown; noMoney?: unknown } }>('/v1/explore/sessions/:id/book', async (req, reply) => {
      const r = await on(req, reply);
      if (!r) return reply;
      if (r.x.host_id === r.m.id) return fail(reply, 'conflict', 'You are hosting this.');
      if (req.body?.on === false) {
        if (r.s.started_at && !r.s.cancelled_at) return fail(reply, 'conflict', 'This has already started. You can leave the room at any time.');
        const me = await personOf(ctx.db, r.s.id, r.m.id);
        if (me?.order_id && !r.s.cancelled_at) {
          const inTime = me.back_until !== null && new Date(me.back_until) > ctx.now();
          // Too late for the money: only when they say they know. The place stays paid, so they can take it again.
          if (!inTime && req.body?.noMoney !== true) return fail(reply, 'conflict', 'It’s too late to get your money back for this time. You can still move to another one.', { field: 'noMoney' });
          if (inTime) {
            await ctx.db.transaction(async (tx) => {
              if (await cancelOrder(tx, ctx.now(), me.order_id!, 'buyer', r.m.id, 'seller')) await tx.query('UPDATE explore_people SET booked_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE session_id = $1 AND user_id = $2', [r.s.id, r.m.id]);
            });
            return send(reply, r.x.id, r.m.id);
          }
        }
        await ctx.db.query('UPDATE explore_people SET booked_at = NULL WHERE session_id = $1 AND user_id = $2', [r.s.id, r.m.id]);
        return reply.send({ ok: true });
      }
      if (!r.m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      if (r.x.price_cents && !(await personOf(ctx.db, r.s.id, r.m.id))?.paid) return fail(reply, 'conflict', 'This one is paid. Buy your place from its page.');
      const said = await giveSeat(ctx.db, r.m.id, r.s.id, false, ctx.now());
      if (said !== 'given') return fail(reply, said === 'removed' ? 'forbidden' : 'conflict', REFUSED[said]);
      return send(reply, r.x.id, r.m.id);
    });
    // Move a place to another time of the same experience, in one step: the old place is given up only once the new one is theirs.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/explore/sessions/:id/move', async (req, reply) => {
      const r = await on(req, reply);
      if (!r) return reply;
      const me = await personOf(ctx.db, r.s.id, r.m.id);
      if (!me?.booked_at || me.removed_at) return fail(reply, 'conflict', 'You don’t have a place at this time.');
      if (r.s.started_at && !r.s.cancelled_at) return fail(reply, 'conflict', 'This has already started.');
      const to = await sessionOf(ctx.db, String(req.body?.to ?? ''));
      if (!to || to.id === r.s.id || to.experience_id !== r.x.id || new Date(to.starts_at) <= ctx.now()) return fail(reply, 'invalid', 'Choose another time of this experience.', { field: 'to' });
      if (me.order_id && r.s.cancelled_at) return fail(reply, 'conflict', 'This time was cancelled and your money is on its way back. Buy a place at another time.');
      // The payment moves with the place. Moving never brings back a money-back time that has passed.
      const paidAt = me.order_id ? (await ctx.db.query<{ created_at: string | Date }>('SELECT created_at FROM market_orders WHERE id = $1', [me.order_id]))[0]!.created_at : null;
      const back = paidAt ? (me.back_until && new Date(me.back_until) > ctx.now() ? backUntil(to.starts_at, paidAt) : (me.back_until && new Date(me.back_until))) : null;
      const said = await ctx.db.transaction(async (tx) => {
        const s = await giveSeatIn(tx, r.m.id, to.id, me.paid, ctx.now());
        if (s !== 'given') return s;
        await tx.query('UPDATE explore_people SET booked_at = NULL, paid = false, order_id = NULL, back_until = NULL WHERE session_id = $1 AND user_id = $2', [r.s.id, r.m.id]);
        if (me.order_id) await tx.query('UPDATE explore_people SET order_id = $3, back_until = $4 WHERE session_id = $1 AND user_id = $2', [to.id, r.m.id, me.order_id, back ? back.toISOString() : null]);
        return s;
      });
      if (said !== 'given') return fail(reply, said === 'removed' ? 'forbidden' : 'conflict', REFUSED[said]);
      return send(reply, r.x.id, r.m.id);
    });

    // The cover: one wide picture, checked like every picture.
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/explore/experiences/:id/cover', { bodyLimit: 600 * 1024 }, async (req, reply) => {
      const r = await at(req, reply, true);
      return r ? sendLivePicture(ctx, scanner, reply, r.m.id, r.x.id, req.body?.data, 'event') : reply;
    });
    app.delete('/v1/explore/experiences/:id/cover', async (req, reply) => {
      const r = await at(req, reply, true);
      if (!r) return reply;
      await pruneLive(ctx, r.x.id, true, 'event');
      return reply.send({ ok: true });
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/explore/experiences/:id/cover', async (req, reply) => {
      const r = await at(req, reply);
      if (!r) return reply;
      return (await sendPicture(ctx, reply, await livePicture(ctx, r.x.id, 'event', r.x.host_id === r.m.id), Number(req.query.w))) ?? fail(reply, 'notFound', 'There is no cover.');
    });

    // ---- The room (a YuhEvent's, at this address) ----
    async function enter(r: { m: Member; x: Experience; s: Session }, reply: FastifyReply) {
      await ctx.db.query(
        `INSERT INTO explore_people (session_id, user_id, joined_at, on_stage) VALUES ($1, $2, $3, $4) ON CONFLICT (session_id, user_id) DO UPDATE SET joined_at = $3, left_at = NULL`,
        [r.s.id, r.m.id, ctx.now().toISOString(), r.x.host_id === r.m.id],
      );
      return reply.send({ ok: true, room: await roomView(ctx, r.x, r.s, r.m.id) });
    }
    app.post('/v1/explore/sessions/:id/start', async (req, reply) => {
      const r = await on(req, reply, true);
      if (!r) return reply;
      if (r.s.cancelled_at || over(r.x, r.s, ctx.now())) return fail(reply, 'conflict', 'This time has finished or been cancelled.');
      if (!r.s.started_at) {
        if (!canOpen({ startsAt: new Date(r.s.starts_at), minutes: r.x.minutes, now: ctx.now() })) return fail(reply, 'conflict', `You can open the room from ${E.hostOpensMinutesBefore} minutes before the start.`);
        await ctx.db.query('UPDATE explore_sessions SET started_at = $2 WHERE id = $1', [r.s.id, ctx.now().toISOString()]);
        r.s.started_at = ctx.now();
        await tellGuests(ctx, 'explore-live', r.x, r.s);
      }
      return enter(r, reply);
    });
    app.post('/v1/explore/sessions/:id/enter', async (req, reply) => {
      const r = await on(req, reply);
      if (!r) return reply;
      if (!r.m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      if (!isLive(r.x, r.s, ctx.now())) return fail(reply, 'conflict', r.s.started_at ? 'This time has finished.' : "The host hasn't opened the room yet.");
      const me = await personOf(ctx.db, r.s.id, r.m.id);
      if (me?.removed_at) return fail(reply, 'forbidden', REFUSED.removed);
      if (r.x.host_id !== r.m.id && !me?.booked_at) return fail(reply, 'forbidden', 'Book a place first.');
      return enter(r, reply);
    });
    async function inside(req: FastifyRequest, reply: FastifyReply, hosting = false): Promise<{ m: Member; x: Experience; s: Session; me: Person } | null> {
      const r = await on(req, reply, hosting);
      if (!r) return null;
      const me = await personOf(ctx.db, r.s.id, r.m.id);
      if (!me?.joined_at || me.left_at || me.removed_at || !isLive(r.x, r.s, ctx.now())) return (fail(reply, 'conflict', 'You are not in this room right now.'), null);
      return { ...r, me };
    }
    const room = async (reply: FastifyReply, r: { m: Member; x: Experience; s: Session }) => reply.send({ ok: true, room: await roomView(ctx, r.x, r.s, r.m.id) });
    const speak = (s: Session, identity: string, yes: boolean) => tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(s.id), identity, permission: { canPublish: yes, canSubscribe: true, canPublishData: yes } });

    app.get('/v1/explore/sessions/:id/room', async (req, reply) => {
      const r = await on(req, reply);
      return r ? room(reply, r) : reply;
    });
    // A short pass to the room server: people on stage may send picture and sound, everyone else only receives.
    app.get('/v1/explore/sessions/:id/pass', async (req, reply) => {
      const r = await inside(req, reply);
      if (!r) return reply;
      const server = await roomServer(ctx);
      if (!server) return fail(reply, 'unavailable', 'YuhExplore rooms are not open yet. Try again soon.');
      const name = (await people(ctx.db, [r.m.id], ctx.now())).get(r.m.id)?.displayName ?? undefined;
      const speaks = r.me.on_stage || r.x.host_id === r.m.id;
      const pass = roomPass({ key: server.key, secret: server.secret, identity: r.m.id, name, room: roomOf(r.s.id), grants: { roomJoin: true, canPublish: speaks, canSubscribe: true, canPublishData: speaks }, now: ctx.now(), minutes: NOW.calls.relayCredentialMinutes });
      return reply.send({ ok: true, url: server.url, speaks, ...pass });
    });
    app.post<{ Params: { id: string }; Body: { up?: unknown } }>('/v1/explore/sessions/:id/hand', async (req, reply) => {
      const r = await inside(req, reply);
      if (!r) return reply;
      if (r.me.on_stage) return fail(reply, 'conflict', 'You are already on stage.');
      await ctx.db.query('UPDATE explore_people SET hand_at = $3 WHERE session_id = $1 AND user_id = $2', [r.s.id, r.m.id, req.body?.up === false ? null : ctx.now().toISOString()]);
      return room(reply, r);
    });
    app.post<{ Params: { id: string }; Body: { userId?: unknown; action?: unknown } }>('/v1/explore/sessions/:id/stage', async (req, reply) => {
      const r = await inside(req, reply, true);
      if (!r) return reply;
      const target = String(req.body?.userId ?? '');
      const them = target && target !== r.m.id ? await personOf(ctx.db, r.s.id, target) : null;
      if (!them?.joined_at || them.left_at || them.removed_at) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      if (req.body?.action === 'remove') {
        await ctx.db.query('UPDATE explore_people SET on_stage = false, invited_at = NULL, hand_at = NULL WHERE session_id = $1 AND user_id = $2', [r.s.id, target]);
        await speak(r.s, target, false);
      } else await ctx.db.query('UPDATE explore_people SET invited_at = $3 WHERE session_id = $1 AND user_id = $2', [r.s.id, target, ctx.now().toISOString()]);
      return room(reply, r);
    });
    // Nobody is seen or heard before saying yes. The whole group fits on the stage, so it is never full.
    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/v1/explore/sessions/:id/stage/answer', async (req, reply) => {
      const r = await inside(req, reply);
      if (!r) return reply;
      if (!r.me.invited_at) return fail(reply, 'conflict', 'Nobody has invited you on stage.');
      const yes = req.body?.yes === true;
      await ctx.db.query('UPDATE explore_people SET on_stage = $3, invited_at = NULL, hand_at = NULL WHERE session_id = $1 AND user_id = $2', [r.s.id, r.m.id, yes]);
      if (yes) await speak(r.s, r.m.id, true);
      return room(reply, r);
    });
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/explore/sessions/:id/remove', async (req, reply) => {
      const r = await inside(req, reply, true);
      if (!r) return reply;
      const target = String(req.body?.userId ?? '');
      if (!target || target === r.m.id || !(await personOf(ctx.db, r.s.id, target))) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      await ctx.db.query('UPDATE explore_people SET removed_at = $3, on_stage = false, invited_at = NULL, hand_at = NULL, left_at = coalesce(left_at, $3) WHERE session_id = $1 AND user_id = $2', [r.s.id, target, ctx.now().toISOString()]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(r.s.id), identity: target });
      return room(reply, r);
    });
    async function leave(x: Experience, s: Session, userId: string) {
      await ctx.db.query('UPDATE explore_people SET left_at = $3, on_stage = $4, invited_at = NULL, hand_at = NULL WHERE session_id = $1 AND user_id = $2', [s.id, userId, ctx.now().toISOString(), x.host_id === userId]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(s.id), identity: userId });
    }
    app.post('/v1/explore/sessions/:id/leave', async (req, reply) => {
      const r = await on(req, reply);
      if (!r) return reply;
      await leave(r.x, r.s, r.m.id);
      return reply.send({ ok: true });
    });
    app.post('/v1/explore/sessions/:id/end', async (req, reply) => {
      const r = await on(req, reply, true);
      if (!r) return reply;
      if (!r.s.started_at) return fail(reply, 'conflict', 'This has not started. Cancel the time instead.');
      const now = ctx.now().toISOString();
      await ctx.db.query('UPDATE explore_sessions SET ended_at = coalesce(ended_at, $2) WHERE id = $1', [r.s.id, now]);
      await ctx.db.query('UPDATE explore_people SET left_at = coalesce(left_at, $2), invited_at = NULL, hand_at = NULL WHERE session_id = $1 AND joined_at IS NOT NULL', [r.s.id, now]);
      await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(r.s.id) });
      return reply.send({ ok: true });
    });
    /** Report the host or someone on stage; in the room, you leave it at once. */
    async function report(r: { m: Member; x: Experience; s: Session | null }, body: { target?: unknown; reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown } | undefined, reply: FastifyReply) {
      const target = typeof body?.target === 'string' && body.target ? body.target : r.x.host_id;
      const onStage = target === r.x.host_id || Boolean(r.s && (await personOf(ctx.db, r.s.id, target))?.on_stage);
      if (target === r.m.id || !onStage) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      const reason = reportReason(String(body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const now = ctx.now();
      const id = newId('report');
      const keys: string[] = [];
      for (const f of Array.isArray(body?.frames) && r.s ? body.frames.slice(0, NOW.safety.reportEvidenceSeconds) : []) {
        if (typeof f !== 'string') continue;
        const bytes = Uint8Array.from(Buffer.from(f.replace(/^data:image\/(jpeg|webp);base64,/, ''), 'base64'));
        const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const webp = bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('ascii') === 'WEBP';
        if (!(jpeg || webp) || bytes.length > 60_000) continue;
        const key = `safety/now/${id}/${keys.length}`;
        await ctx.files.put(key, bytes, jpeg ? 'image/jpeg' : 'image/webp');
        keys.push(key);
      }
      const note = typeof body?.note === 'string' ? body.note.trim().slice(0, safety.noteMaxChars) : null;
      await ctx.db.transaction(async (tx) => {
        await tx.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, r.m.id, target, 'experience', r.s?.id ?? r.x.id, reason.id, note || null, reason.queue, now.toISOString()]);
        if (keys.length && r.s) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [id, r.s.id, keys, now.toISOString(), new Date(now.getTime() + 90 * DAY).toISOString()]);
        if (body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [r.m.id, target, now.toISOString()]);
          await clearBetween(tx, r.m.id, target);
        }
      });
      const me = r.s ? await personOf(ctx.db, r.s.id, r.m.id) : null;
      if (r.s && me?.joined_at && !me.left_at) await leave(r.x, r.s, r.m.id);
      return reply.send({ ok: true, reportId: id, evidence: keys.length });
    }
    app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/explore/experiences/:id/report', async (req, reply) => {
      const r = await at(req, reply);
      return r ? report({ ...r, s: null }, req.body, reply) : reply;
    });
    app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/explore/sessions/:id/report', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
      const r = await on(req, reply);
      return r ? report(r, req.body, reply) : reply;
    });
    app.post<{ Params: { id: string }; Body: { target?: unknown } }>('/v1/explore/sessions/:id/block', async (req, reply) => {
      const r = await on(req, reply);
      if (!r) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : r.x.host_id;
      const known = target === r.x.host_id || Boolean(await personOf(ctx.db, r.s.id, target));
      if (target === r.m.id || !known) return fail(reply, 'invalid', 'Choose who you want to block.', { field: 'target' });
      await ctx.db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [r.m.id, target, ctx.now().toISOString()]);
      await clearBetween(ctx.db, r.m.id, target);
      await leave(r.x, r.s, r.m.id);
      return reply.send({ ok: true });
    });
  };
}

/** Reminders a day and 10 minutes before (a YuhEvent's), each sent once, to everyone with a place. */
export async function sweepExploreReminders(ctx: AppContext): Promise<{ sent: number }> {
  if (!TELLS) return { sent: 0 };
  const now = ctx.now();
  const until = new Date(now.getTime() + Math.max(...E.reminders.map((r) => r.minutesBefore)) * MIN).toISOString();
  const rows = await ctx.db.query<{ session_id: string; user_id: string; reminded: string[] }>(
    'SELECT p.session_id, p.user_id, p.reminded FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id WHERE p.booked_at IS NOT NULL AND p.removed_at IS NULL AND s.cancelled_at IS NULL AND s.started_at IS NULL AND s.starts_at > $1 AND s.starts_at <= $2',
    [now.toISOString(), until],
  );
  let sent = 0;
  for (const r of rows) {
    const s = (await sessionOf(ctx.db, r.session_id))!;
    const due = remindersDue({ startsAt: new Date(s.starts_at), now, sent: r.reminded });
    if (!due.length) continue;
    const near = E.reminders.find((x) => x.id === due[0])!.minutesBefore;
    await ctx.db.query('UPDATE explore_people SET reminded = $3 WHERE session_id = $1 AND user_id = $2', [r.session_id, r.user_id, [...new Set([...r.reminded, ...E.reminders.filter((x) => x.minutesBefore >= near).map((x) => x.id)])]]);
    if (await tell(ctx, 'explore-reminder', (await experienceOf(ctx.db, s.experience_id))!, s, r.user_id)) sent++;
  }
  return { sent };
}
