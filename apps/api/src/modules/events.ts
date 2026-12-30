import { spaceLimitWords, spaceOff } from '../space-violations';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { languageCodes, reportReason, safety } from '@yuhshi/registers';
import { canOpen, capacityFor, endsBy, events as E, remindersDue, startAllowed, ticketPrice, type EventAudience } from '@yuhshi/registers/events';
import { now as NOW } from '@yuhshi/registers/now';
import { can, type SpaceAccess } from '@yuhshi/registers/spaces';
import { requireSession } from '../auth';
import { noRoomFor } from '../kept-files';
import { awayFor } from '../kindly';
import { fail, type AppContext } from '../server';
import { mutualsOf } from './calls-shared';
import { clearBetween, notify } from './notifications';
import { ownedBy, shopAsked } from '../shops';
import { people } from './posts';
import { roomPass, roomServer, tellRoomServer } from './rooms';
import { roleIn } from './spaces';
import { TestImageScanner, type ImageScanner } from '@yuhshi/providers';
import { cancelTickets, giveUpPlace, sellEvents, takePlace, ticketPriceHere } from '../event-tickets';
import { dropRecording, mayWatch, startRecording, stopRecording, type RecordingStatus } from '../event-recordings';
import { serveStored } from '../large-files';
import { soundSections } from './rights';
import { livePicture, pruneLive, sendLivePicture, sendPicture } from '../live-pictures';

/**
 * YuhEvents (MVP2, owner 2026-12-16: "Event room", "Free events first", "Any adult, 100; Extras 1,000";
 * registers/events.v1.json). Online events: any age-checked adult hosts, anyone age-checked goes, times are kept in UTC
 * and shown in each reader's own time zone, reminders a day and 10 minutes before, attendance from who came in. The
 * event room runs on YuhShi's own group server (LiveKit): the host and up to 9 speakers publish, everyone else only
 * watches and listens. Nobody but the host sees numbers. Report and Block take you out of the room at once.
 */
const DAY = 86_400_000;
const roomOf = (id: string) => `event-${id}`;

type Ev = {
  id: string;
  host_id: string;
  title: string;
  about: string | null;
  topic: string;
  place: string | null;
  language: string | null;
  starts_at: string | Date;
  minutes: number;
  audience: EventAudience | 'space';
  space_id: string | null;
  extras: boolean;
  cancelled_at: string | Date | null;
  started_at: string | Date | null;
  ended_at: string | Date | null;
  price_cents: number | null;
  record: boolean;
  recording_status: RecordingStatus | null;
  recording_key: string | null;
  recording_seconds: number | null;
  recording_until: string | Date | null;
  recording_shared: boolean;
};
type Person = { event_id: string; user_id: string; going_at: string | Date | null; reminded: string[]; joined_at: string | Date | null; left_at: string | Date | null; attended: boolean; on_stage: boolean; invited_at: string | Date | null; hand_at: string | Date | null; removed_at: string | Date | null; paid: boolean; order_id: string | null; back_until: string | Date | null };
type Member = { id: string; age_checked_at: string | Date | null };

const EV = 'id, host_id, title, about, topic, place, language, starts_at, minutes, audience, space_id, extras, cancelled_at, started_at, ended_at, price_cents, record, recording_status, recording_key, recording_seconds, recording_until, recording_shared';
const PERSON = 'event_id, user_id, going_at, reminded, joined_at, left_at, attended, on_stage, invited_at, hand_at, removed_at, paid, order_id, back_until';

async function getEvent(db: Db, id: string): Promise<Ev | null> {
  return (await db.query<Ev>(`SELECT ${EV} FROM yuh_events WHERE id = $1`, [id]))[0] ?? null;
}
async function personOf(db: Db, eventId: string, userId: string): Promise<Person | null> {
  return (await db.query<Person>(`SELECT ${PERSON} FROM yuh_event_people WHERE event_id = $1 AND user_id = $2`, [eventId, userId]))[0] ?? null;
}
async function blockedEither(db: Db, a: string, b: string): Promise<boolean> {
  return (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b])).length > 0;
}

/**
 * Whether this person may see the event: the host; a YuhSpace's members for its events; anyone for public; mutual Keep
 * ups for keep-ups; never across a block.
 */
export async function maySee(db: Db, ev: Ev, userId: string): Promise<boolean> {
  if (ev.host_id === userId) return true;
  if (await blockedEither(db, ev.host_id, userId)) return false;
  // Someone with a ticket still sees it, whatever they or the host changed since.
  if (ev.price_cents && (await db.query('SELECT 1 FROM yuh_event_people WHERE event_id = $1 AND user_id = $2 AND paid', [ev.id, userId])).length) return true;
  if (ev.space_id) return (await db.query('SELECT 1 FROM yuh_space_members m JOIN yuh_spaces s ON s.id = m.space_id AND s.deleted_at IS NULL WHERE m.space_id = $1 AND m.user_id = $2', [ev.space_id, userId])).length > 0;
  if (ev.audience === 'public') return true;
  return (await mutualsOf(db, userId)).includes(ev.host_id);
}

/** Live: the host opened the room and it hasn't ended (or run past its time). */
function isLive(ev: Ev, now: Date): boolean {
  return Boolean(ev.started_at && !ev.ended_at && !ev.cancelled_at && now <= endsBy({ startsAt: new Date(ev.starts_at), minutes: ev.minutes }));
}

async function goingCount(db: Db, id: string): Promise<number> {
  return Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND going_at IS NOT NULL', [id]))[0]?.n ?? 0);
}

/** What the reader sees of an event. Numbers only for the host. */
async function eventView(ctx: AppContext, ev: Ev, userId: string) {
  const now = ctx.now();
  const host = (await people(ctx.db, [ev.host_id], now)).get(ev.host_id);
  const me = await personOf(ctx.db, ev.id, userId);
  const going = await goingCount(ctx.db, ev.id);
  const youAreHost = ev.host_id === userId;
  const startsAt = new Date(ev.starts_at);
  const attended = youAreHost ? Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND attended', [ev.id]))[0]?.n ?? 0) : null;
  return {
    id: ev.id,
    title: ev.title,
    about: ev.about,
    topic: ev.topic,
    place: ev.place,
    language: ev.language,
    startsAt: startsAt.toISOString(),
    minutes: ev.minutes,
    audience: ev.audience,
    spaceId: ev.space_id,
    host: host ? { userId: host.userId, username: host.username, displayName: host.displayName, country: host.country } : null,
    youAreHost,
    youAreGoing: Boolean(me?.going_at),
    // Full is said in words, never as a count, to everyone but the host.
    full: !youAreHost && !me?.going_at && going >= capacityFor(ev.extras),
    live: isLive(ev, now),
    canOpen: youAreHost && !ev.started_at && !ev.cancelled_at && canOpen({ startsAt, minutes: ev.minutes, now }),
    cancelled: Boolean(ev.cancelled_at),
    ended: Boolean(ev.ended_at) || (!ev.cancelled_at && now > endsBy({ startsAt, minutes: ev.minutes })),
    removed: Boolean(me?.removed_at),
    counts: youAreHost ? { going, attended, capacity: capacityFor(ev.extras) } : null,
    // Its cover (chosen by the host) and, while live, the live picture (owner, 2026-12-19): only whether there is one.
    cover: Boolean(await livePicture(ctx, ev.id, 'event', youAreHost)),
    picture: isLive(ev, now) ? Boolean(await livePicture(ctx, ev.id)) : false,
    // The host's own price; everyone else sees what they would pay where they live. Null for a free event.
    priceCents: youAreHost || !ev.price_cents ? ev.price_cents : await ticketPriceHere(ctx.db, userId, ev.price_cents),
    // Their own ticket: its order, until when giving it up brings the money back, and whether it is going back.
    ticket: me?.order_id
      ? { orderId: me.order_id, backUntil: me.back_until ? new Date(me.back_until).toISOString() : null, moneyBack: (await ctx.db.query("SELECT 1 FROM market_orders WHERE id = $1 AND money IN ('refund', 'refunded')", [me.order_id])).length > 0 }
      : null,
    // What the tickets brought in: only the host, and only their own part.
    sales: youAreHost && ev.price_cents ? await salesOf(ctx.db, ev.id) : null,
    // Everyone is told before they come in.
    record: ev.record,
    extras: youAreHost ? ev.extras : null,
    recording: await recordingView(ctx.db, ev, userId),
  };
}

/** The host's part of the tickets sold, in US cents, while it is held, on its way or theirs. */
async function salesOf(db: Db, id: string): Promise<{ tickets: number; yoursMinor: number }> {
  const s = (await db.query<{ n: number | string; sum: number | string | null }>("SELECT count(*) AS n, sum(o.seller_gets) AS sum FROM yuh_event_people p JOIN market_orders o ON o.id = p.order_id WHERE p.event_id = $1 AND o.money NOT IN ('refund', 'refunded')", [id]))[0]!;
  return { tickets: Number(s.n), yoursMinor: Number(s.sum ?? 0) };
}
/** The recording as this person may know of it: the host everything, the others only one they can watch. */
async function recordingView(db: Db, ev: Ev, userId: string) {
  if (!ev.recording_status || ev.recording_status === 'deleted') return null;
  if (ev.host_id !== userId) return (await mayWatch(db, ev, userId)) ? { status: 'ready', seconds: ev.recording_seconds } : null;
  const sound = ev.recording_status === 'ready' ? (await soundSections(db, ev.id)).map((x) => ({ from: x.from, to: x.to })) : [];
  return { status: ev.recording_status === 'escalated' ? 'removed' : ev.recording_status, seconds: ev.recording_seconds, until: ev.recording_until ? new Date(ev.recording_until).toISOString() : null, shared: ev.recording_shared, sound };
}

/** Who is in the room now: the stage (host and speakers) for everyone; raised hands for the host only. */
async function roomView(ctx: AppContext, ev: Ev, userId: string) {
  const rows = await ctx.db.query<Person>(`SELECT ${PERSON} FROM yuh_event_people WHERE event_id = $1 AND joined_at IS NOT NULL AND left_at IS NULL AND removed_at IS NULL`, [ev.id]);
  const youAreHost = ev.host_id === userId;
  const stage = rows.filter((r) => r.on_stage || r.user_id === ev.host_id);
  const hands = youAreHost ? rows.filter((r) => r.hand_at && !r.on_stage && r.user_id !== ev.host_id).sort((a, b) => new Date(a.hand_at!).getTime() - new Date(b.hand_at!).getTime()) : [];
  const found = await people(ctx.db, [...new Set([...stage, ...hands].map((r) => r.user_id))], ctx.now());
  const view = (r: Person) => {
    const p = found.get(r.user_id);
    return { userId: r.user_id, username: p?.username ?? null, displayName: p?.displayName ?? null, country: p?.country ?? null, isHost: r.user_id === ev.host_id, isYou: r.user_id === userId };
  };
  const me = rows.find((r) => r.user_id === userId);
  return {
    eventId: ev.id,
    title: ev.title,
    live: isLive(ev, ctx.now()),
    youAreHost,
    youInRoom: Boolean(me),
    youOnStage: Boolean(me && (me.on_stage || youAreHost)),
    yourHand: Boolean(me?.hand_at),
    // Invited on stage and not answered yet: the person says yes first.
    youInvited: Boolean(me?.invited_at && !me.on_stage),
    stage: stage.sort((a, b) => (a.user_id === ev.host_id ? -1 : b.user_id === ev.host_id ? 1 : 0)).map(view),
    hands: hands.map(view),
    // Only the host sees how many are in the room.
    inRoom: youAreHost ? rows.length : null,
    // Said in the room for as long as it lasts.
    recording: ev.recording_status === 'recording',
  };
}

export function eventsModule(ctx: AppContext) {
  sellEvents(async (db, id, userId) => {
    const ev = await getEvent(db, id);
    return Boolean(ev && (await maySee(db, ev, userId)));
  });
  const pictureScanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    async function who(req: Parameters<typeof requireSession>[2], reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }

    async function seeable(id: string, userId: string, reply: FastifyReply): Promise<Ev | null> {
      const ev = await getEvent(ctx.db, id);
      if (!ev || !(await maySee(ctx.db, ev, userId))) {
        fail(reply, 'notFound', 'This event is not available.');
        return null;
      }
      return ev;
    }

    async function hosting(id: string, userId: string, reply: FastifyReply): Promise<Ev | null> {
      const ev = await seeable(id, userId, reply);
      if (!ev) return null;
      if (ev.host_id !== userId) {
        fail(reply, 'forbidden', 'Only the host can do this.');
        return null;
      }
      return ev;
    }

    /** Checks and tidies what a host typed; returns the clean fields or sends the problem. */
    function fields(b: Record<string, unknown>, reply: FastifyReply, partial: boolean) {
      const out: Partial<{ title: string; about: string | null; topic: string; place: string | null; language: string | null; starts_at: string; minutes: number; audience: EventAudience; price_cents: number | null; record: boolean }> = {};
      if (!partial || b.title !== undefined) {
        const title = typeof b.title === 'string' ? b.title.trim().replace(/\s+/g, ' ') : '';
        if (title.length < 3 || title.length > E.titleMax) return (fail(reply, 'invalid', `Give the event a title of 3 to ${E.titleMax} characters.`, { field: 'title' }), null);
        out.title = title;
      }
      if (!partial || b.about !== undefined) {
        const about = typeof b.about === 'string' ? b.about.trim() : '';
        if (about.length > E.aboutMax) return (fail(reply, 'invalid', `Keep the description under ${E.aboutMax} characters.`, { field: 'about' }), null);
        out.about = about || null;
      }
      if (!partial || b.topic !== undefined) {
        if (typeof b.topic !== 'string' || !(E.topics as readonly string[]).includes(b.topic)) return (fail(reply, 'invalid', 'Choose what kind of event it is.', { field: 'topic' }), null);
        out.topic = b.topic;
      }
      if (!partial || b.place !== undefined) {
        const place = typeof b.place === 'string' && b.place ? b.place : null;
        if (place && !isCountryCode(place)) return (fail(reply, 'invalid', 'Choose a place from the list.', { field: 'place' }), null);
        out.place = place;
      }
      if (!partial || b.language !== undefined) {
        const language = typeof b.language === 'string' && b.language ? b.language : null;
        if (language && !(languageCodes as readonly string[]).includes(language)) return (fail(reply, 'invalid', 'Choose a language from the list.', { field: 'language' }), null);
        out.language = language;
      }
      if (!partial || b.startsAt !== undefined) {
        const startsAt = typeof b.startsAt === 'string' ? new Date(b.startsAt) : new Date(NaN);
        if (Number.isNaN(startsAt.getTime()) || !startAllowed(startsAt, ctx.now())) return (fail(reply, 'invalid', `Choose a time from ${E.startsAtLeastMinutesAhead} minutes to ${E.startsAtMostDaysAhead} days from now.`, { field: 'startsAt' }), null);
        out.starts_at = startsAt.toISOString();
      }
      if (!partial || b.minutes !== undefined) {
        if (!E.minutes.includes(Number(b.minutes))) return (fail(reply, 'invalid', 'Choose how long it lasts.', { field: 'minutes' }), null);
        out.minutes = Number(b.minutes);
      }
      if (!partial || b.audience !== undefined) {
        const audience = b.audience === undefined && !partial ? E.defaultAudience : b.audience;
        if (!(E.audiences as readonly unknown[]).includes(audience)) return (fail(reply, 'invalid', 'Choose who can see the event.', { field: 'audience' }), null);
        out.audience = audience as EventAudience;
      }
      if (b.priceCents !== undefined) {
        const p = ticketPrice(b.priceCents);
        if (p === 'invalid') return (fail(reply, 'invalid', `Choose a price from US$${E.tickets.minCents / 100} to US$${E.tickets.maxCents / 100}, or make it free.`, { field: 'priceCents' }), null);
        out.price_cents = p.cents;
      }
      if (b.record !== undefined) out.record = b.record === true;
      return out;
    }

    // Public event pages on yuhshi.com (registers/events.v1.json publicPages): only events the host made public, never
    // inside a YuhSpace, never a count, nothing about who is going. Anyone can read them; going needs YuhShi.
    const publicView = async (ev: Ev) => {
      const t = ctx.now();
      const startsAt = new Date(ev.starts_at);
      const host = (await people(ctx.db, [ev.host_id], t)).get(ev.host_id);
      return {
        id: ev.id,
        title: ev.title,
        about: ev.about,
        topic: ev.topic,
        place: ev.place,
        language: ev.language,
        startsAt: startsAt.toISOString(),
        minutes: ev.minutes,
        live: isLive(ev, t),
        ended: Boolean(ev.ended_at) || t > endsBy({ startsAt, minutes: ev.minutes }),
        // The host's price in US cents; null when it is free.
        priceCents: ev.price_cents,
        host: host ? { username: host.username, displayName: host.displayName, country: host.country } : null,
      };
    };
    const isPublic = (ev: Ev | null): ev is Ev => Boolean(ev && ev.audience === 'public' && !ev.space_id);
    app.get<{ Querystring: { place?: string; topic?: string; shop?: string } }>('/v1/public/events', async (req, reply) => {
      const t = ctx.now();
      const place = typeof req.query.place === 'string' && isCountryCode(req.query.place) ? req.query.place : null;
      const topic = typeof req.query.topic === 'string' && (E.topics as readonly string[]).includes(req.query.topic) ? req.query.topic : null;
      const since = new Date(t.getTime() - (Math.max(...E.minutes) + E.graceMinutesAfter) * 60_000).toISOString();
      const rows = await ctx.db.query<Ev>(
        `SELECT ${EV} FROM yuh_events WHERE audience = 'public' AND space_id IS NULL AND cancelled_at IS NULL AND starts_at > $1 AND ($2::text IS NULL OR place = $2) AND ($3::text IS NULL OR topic = $3) AND ${ownedBy('host_id', 4)} ORDER BY starts_at, id LIMIT ${E.publicPages.listMax * 2}`,
        [since, place, topic, shopAsked(req.query.shop)],
      );
      const out = [];
      for (const ev of rows) {
        const v = await publicView(ev);
        if (v.ended || !v.host) continue;
        out.push(v);
        if (out.length >= E.publicPages.listMax) break;
      }
      reply.header('cache-control', `public, max-age=${E.publicPages.cacheSeconds}`);
      return reply.send({ ok: true, events: out });
    });
    app.get<{ Params: { id: string } }>('/v1/public/events/:id', async (req, reply) => {
      const ev = await getEvent(ctx.db, req.params.id);
      if (!isPublic(ev)) return fail(reply, 'notFound', 'This event is not available.');
      // A cancelled event says so (410), so links and search engines let it go.
      if (ev.cancelled_at) return reply.status(410).send({ ok: false, code: 'gone', message: 'This event was cancelled.' });
      const v = await publicView(ev);
      if (!v.host) return fail(reply, 'notFound', 'This event is not available.');
      reply.header('cache-control', `public, max-age=${E.publicPages.cacheSeconds}`);
      return reply.send({ ok: true, event: v });
    });

    // Upcoming events you can see (one place or everywhere), the ones you're going to, or the ones you host.
    app.get<{ Querystring: { view?: string; place?: string; host?: string } }>('/v1/events', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const t = ctx.now();
      if (req.query.view === 'recordings') {
        // Recordings outlive their event: the host's own, and those shared with people who were going.
        const rows = await ctx.db.query<Ev>(
          `SELECT ${EV.split(', ').map((c) => 'e.' + c).join(', ')} FROM yuh_events e LEFT JOIN yuh_event_people p ON p.event_id = e.id AND p.user_id = $1
            WHERE (e.host_id = $1 AND e.recording_status IS NOT NULL AND e.recording_status <> 'deleted') OR (e.recording_status = 'ready' AND e.recording_shared AND p.user_id IS NOT NULL) ORDER BY e.starts_at DESC LIMIT 100`,
          [m.id],
        );
        const out = [];
        for (const ev of rows) if (ev.host_id === m.id || ((await mayWatch(ctx.db, ev, m.id)) && !(await blockedEither(ctx.db, ev.host_id, m.id)))) out.push(await eventView(ctx, ev, m.id));
        return reply.send({ ok: true, events: out });
      }
      const view = req.query.view === 'going' || req.query.view === 'hosting' ? req.query.view : 'upcoming';
      const place = typeof req.query.place === 'string' && isCountryCode(req.query.place) ? req.query.place : null;
      // Not past: started no earlier than the longest event plus grace ago; the exact end is checked per event.
      const since = new Date(t.getTime() - (Math.max(...E.minutes) + E.graceMinutesAfter) * 60_000).toISOString();
      let rows: Ev[];
      if (view === 'hosting') rows = await ctx.db.query<Ev>(`SELECT ${EV} FROM yuh_events WHERE host_id = $1 AND starts_at > $2 ORDER BY starts_at, id LIMIT 100`, [m.id, since]);
      else if (view === 'going')
        rows = await ctx.db.query<Ev>(
          `SELECT ${EV.split(', ').map((c) => 'e.' + c).join(', ')} FROM yuh_events e JOIN yuh_event_people p ON p.event_id = e.id AND p.user_id = $1 AND p.going_at IS NOT NULL WHERE e.starts_at > $2 ORDER BY e.starts_at, e.id LIMIT 100`,
          [m.id, since],
        );
      else rows = await ctx.db.query<Ev>(`SELECT ${EV} FROM yuh_events WHERE cancelled_at IS NULL AND space_id IS NULL AND starts_at > $1 AND ($2::text IS NULL OR place = $2) AND ($3::text IS NULL OR host_id = $3) ORDER BY starts_at, id LIMIT 300`, [since, place, req.query.host || null]);
      const out = [];
      const away = view === 'upcoming' && !req.query.host ? await awayFor(ctx.db, m.id) : new Set<string>();
      for (const ev of rows) {
        if (away.has(ev.host_id) || !(await maySee(ctx.db, ev, m.id))) continue;
        const v = await eventView(ctx, ev, m.id);
        if (v.ended && view !== 'hosting') continue;
        out.push(v);
        if (out.length >= 100) break;
      }
      return reply.send({ ok: true, events: out });
    });

    app.get<{ Params: { id: string } }>('/v1/events/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      return reply.send({ ok: true, event: await eventView(ctx, ev, m.id) });
    });

    // Host an event: any age-checked adult, free.
    app.post<{ Body: Record<string, unknown> }>('/v1/events', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Events are for adults.');
      // A YuhSpace's event: hosts and above in that space; only its members see it.
      const spaceId = typeof req.body?.spaceId === 'string' && req.body.spaceId ? req.body.spaceId : null;
      if (spaceId) {
        const sp = (await ctx.db.query<{ access: SpaceAccess }>('SELECT access FROM yuh_spaces WHERE id = $1 AND deleted_at IS NULL', [spaceId]))[0];
        if (!sp || !can(await roleIn(ctx.db, spaceId, m.id), 'events', sp.access)) return fail(reply, 'forbidden', 'Hosts and above can create this space’s events.', { field: 'spaceId' });
        const off = (await spaceOff(ctx.db, spaceId, ctx.now())).find((o) => o.limit === 'live');
        if (off) return fail(reply, 'forbidden', spaceLimitWords(off), { field: 'space-limited' });
      }
      const f = fields({ ...(req.body ?? {}), ...(spaceId ? { audience: undefined } : {}) }, reply, false);
      if (!f) return reply;
      if (spaceId) f.audience = 'space' as EventAudience;
      const t = ctx.now();
      const upcoming = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_events WHERE host_id = $1 AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2', [m.id, t.toISOString()]))[0]?.n ?? 0);
      if (upcoming >= E.upcomingPerHost) return fail(reply, 'rateLimited', `You can have up to ${E.upcomingPerHost} upcoming events.`);
      if (f.record) return fail(reply, 'conflict', 'Recording comes with YuhAddon Event Extras. Create the event first, then add it.', { field: 'record' });
      const id = newId('yuhEvent');
      await ctx.db.query(
        `INSERT INTO yuh_events (id, host_id, title, about, topic, place, language, starts_at, minutes, audience, space_id, created_at, updated_at, price_cents) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13)`,
        [id, m.id, f.title, f.about, f.topic, f.place, f.language, f.starts_at, f.minutes, f.audience, spaceId, t.toISOString(), f.price_cents ?? null],
      );
      return reply.send({ ok: true, event: await eventView(ctx, (await getEvent(ctx.db, id))!, m.id) });
    });

    // Change it; a new time tells everyone going.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/events/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (ev.cancelled_at || ev.started_at) return fail(reply, 'conflict', 'This event can no longer be changed.');
      if (ev.space_id && req.body?.audience !== undefined) return fail(reply, 'invalid', 'A space’s events are for its members.', { field: 'audience' });
      const f = fields(req.body ?? {}, reply, true);
      if (!f) return reply;
      if (f.record && !ev.extras) return fail(reply, 'conflict', 'Recording comes with YuhAddon Event Extras.', { field: 'record' });
      if (f.price_cents !== undefined && f.price_cents !== ev.price_cents && (await goingCount(ctx.db, ev.id))) return fail(reply, 'conflict', 'People are already going at this price. Cancel this event and make a new one to change it.', { field: 'priceCents' });
      const cols = Object.keys(f) as (keyof typeof f)[];
      if (cols.length) await ctx.db.query(`UPDATE yuh_events SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = $${cols.length + 2} WHERE id = $1`, [ev.id, ...cols.map((c) => f[c]), ctx.now().toISOString()]);
      if (f.starts_at && f.starts_at !== new Date(ev.starts_at).toISOString()) {
        // It isn't the time they paid for any more: the money can come back until it starts.
        await ctx.db.query(`UPDATE yuh_event_people SET reminded = '{}', back_until = CASE WHEN order_id IS NOT NULL THEN $2::timestamptz END WHERE event_id = $1`, [ev.id, f.starts_at]);
        await tellGoing(ev, 'event-changed');
      }
      return reply.send({ ok: true, event: await eventView(ctx, (await getEvent(ctx.db, ev.id))!, m.id) });
    });

    async function tellGoing(ev: Ev, kind: 'event-changed' | 'event-live') {
      const going = await ctx.db.query<{ user_id: string }>('SELECT user_id FROM yuh_event_people WHERE event_id = $1 AND going_at IS NOT NULL', [ev.id]);
      for (const g of going) await notify(ctx.db, { userId: g.user_id, kind, subject: ev.id, actorId: ev.host_id, link: { eventId: ev.id }, now: ctx.now() });
    }

    app.post<{ Params: { id: string } }>('/v1/events/:id/cancel', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (ev.cancelled_at || ev.ended_at) return fail(reply, 'conflict', 'This event has already finished or been cancelled.');
      // Everyone who has a ticket gets all of it back, in the same step.
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE yuh_events SET cancelled_at = $2, ended_at = coalesce(ended_at, CASE WHEN started_at IS NOT NULL THEN $2::timestamptz END) WHERE id = $1', [ev.id, ctx.now().toISOString()]);
        await cancelTickets(tx, ctx.now(), ev.id, m.id);
      });
      if (ev.started_at) await stopRecording(ctx, ev.id, roomOf(ev.id));
      await tellGoing(ev, 'event-changed');
      if (ev.started_at) await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(ev.id) });
      await pruneLive(ctx, ev.id, true);
      await pruneLive(ctx, ev.id, true, 'event');
      return reply.send({ ok: true });
    });

    // Going or not going: age-checked, room for one more, not past.
    app.post<{ Params: { id: string }; Body: { on?: unknown; noMoney?: unknown } }>('/v1/events/:id/going', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      const on = req.body?.on !== false;
      const t = ctx.now();
      if (ev.host_id === m.id) return fail(reply, 'conflict', 'You are hosting this event.');
      if (on) {
        if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Events are for adults.');
        if (ev.cancelled_at || t > endsBy({ startsAt: new Date(ev.starts_at), minutes: ev.minutes }) || ev.ended_at) return fail(reply, 'conflict', 'This event has finished.');
        if (ev.price_cents && !(await personOf(ctx.db, ev.id, m.id))?.paid) return fail(reply, 'conflict', 'This event has tickets. Buy yours from its page.');
        const said = await ctx.db.transaction((tx) => takePlace(tx, m.id, ev.id, t));
        if (said === 'removed') return fail(reply, 'forbidden', 'The host took you out of this event.');
        if (said === 'full') return fail(reply, 'conflict', 'This event is full.');
        if (said !== 'given') return fail(reply, 'conflict', 'This event has finished.');
      } else {
        if (isLive(ev, t) && ev.price_cents) return fail(reply, 'conflict', 'This event has already started. You can leave the room at any time.');
        const said = await ctx.db.transaction((tx) => giveUpPlace(tx, t, ev.id, m.id, req.body?.noMoney === true));
        // Too late for the money: only when they say they know.
        if (said === 'late') return fail(reply, 'conflict', 'It’s too late to get your money back for this event.', { field: 'noMoney' });
      }
      return reply.send({ ok: true, event: await eventView(ctx, ev, m.id) });
    });

    // The host opens the room (from 15 minutes before); everyone going is told.
    app.post<{ Params: { id: string } }>('/v1/events/:id/start', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      const t = ctx.now();
      if (ev.cancelled_at || ev.ended_at) return fail(reply, 'conflict', 'This event has finished or been cancelled.');
      if (!ev.started_at) {
        if (!canOpen({ startsAt: new Date(ev.starts_at), minutes: ev.minutes, now: t })) return fail(reply, 'conflict', `You can open the room from ${E.hostOpensMinutesBefore} minutes before the start.`);
        await ctx.db.query('UPDATE yuh_events SET started_at = $2 WHERE id = $1', [ev.id, t.toISOString()]);
        await tellGoing(ev, 'event-live');
      }
      if (ev.record && ev.extras && !ev.recording_status) await startRecording(ctx, ev.id, roomOf(ev.id));
      return enter(ev.id, m, reply);
    });

    async function enter(id: string, m: Member, reply: FastifyReply) {
      const ev = (await getEvent(ctx.db, id))!;
      const t = ctx.now().toISOString();
      await ctx.db.query(
        `INSERT INTO yuh_event_people (event_id, user_id, joined_at, attended, on_stage) VALUES ($1, $2, $3, true, $4)
         ON CONFLICT (event_id, user_id) DO UPDATE SET joined_at = $3, left_at = NULL, attended = true`,
        [ev.id, m.id, t, ev.host_id === m.id],
      );
      return reply.send({ ok: true, room: await roomView(ctx, ev, m.id) });
    }

    // Come in: going (or the host), age-checked, the room open, not taken out.
    app.post<{ Params: { id: string } }>('/v1/events/:id/enter', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Events are for adults.');
      if (!isLive(ev, ctx.now())) return fail(reply, 'conflict', ev.started_at ? 'This event has finished.' : "The host hasn't opened the room yet.");
      const me = await personOf(ctx.db, ev.id, m.id);
      if (me?.removed_at) return fail(reply, 'forbidden', 'The host took you out of this event.');
      if (ev.host_id !== m.id && !me?.going_at) return fail(reply, 'forbidden', ev.price_cents ? 'You need a ticket for this event.' : 'Tap Going first.');
      return enter(ev.id, m, reply);
    });

    async function inRoom(id: string, userId: string, reply: FastifyReply): Promise<{ ev: Ev; me: Person } | null> {
      const ev = await seeable(id, userId, reply);
      if (!ev) return null;
      const me = await personOf(ctx.db, ev.id, userId);
      if (!me || !me.joined_at || me.left_at || me.removed_at || !isLive(ev, ctx.now())) {
        fail(reply, 'conflict', 'You are not in this event right now.');
        return null;
      }
      return { ev, me };
    }

    app.get<{ Params: { id: string } }>('/v1/events/:id/room', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      return reply.send({ ok: true, room: await roomView(ctx, ev, m.id), event: await eventView(ctx, ev, m.id) });
    });

    // A short pass to the group server: speakers may send picture and sound, the audience only receives.
    app.get<{ Params: { id: string } }>('/v1/events/:id/pass', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      const s = await roomServer(ctx);
      if (!s) return fail(reply, 'unavailable', 'YuhEvents are not open yet. Try again soon.');
      const name = (await people(ctx.db, [m.id], ctx.now())).get(m.id)?.displayName ?? undefined;
      const speaks = r.me.on_stage || r.ev.host_id === m.id;
      const pass = roomPass({ key: s.key, secret: s.secret, identity: m.id, name, room: roomOf(r.ev.id), grants: { roomJoin: true, canPublish: speaks, canSubscribe: true, canPublishData: speaks }, now: ctx.now(), minutes: NOW.calls.relayCredentialMinutes });
      return reply.send({ ok: true, url: s.url, speaks, ...pass });
    });

    // Raise or lower your hand (the audience only).
    app.post<{ Params: { id: string }; Body: { up?: unknown } }>('/v1/events/:id/hand', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.me.on_stage) return fail(reply, 'conflict', 'You are already on stage.');
      await ctx.db.query('UPDATE yuh_event_people SET hand_at = $3 WHERE event_id = $1 AND user_id = $2', [r.ev.id, m.id, req.body?.up === false ? null : ctx.now().toISOString()]);
      return reply.send({ ok: true, room: await roomView(ctx, r.ev, m.id) });
    });

    // The host invites someone on stage (they say yes first) or moves a speaker back to the audience.
    app.post<{ Params: { id: string }; Body: { userId?: unknown; action?: unknown } }>('/v1/events/:id/stage', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.ev.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      const them = target && target !== m.id ? await personOf(ctx.db, r.ev.id, target) : null;
      if (!them || !them.joined_at || them.left_at || them.removed_at) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      if (req.body?.action === 'remove') {
        await ctx.db.query('UPDATE yuh_event_people SET on_stage = false, invited_at = NULL, hand_at = NULL WHERE event_id = $1 AND user_id = $2', [r.ev.id, target]);
        await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(r.ev.id), identity: target, permission: { canPublish: false, canSubscribe: true, canPublishData: false } });
      } else {
        const onStage = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND on_stage AND left_at IS NULL AND removed_at IS NULL', [r.ev.id]))[0]?.n ?? 0);
        if (onStage >= E.stageMax) return fail(reply, 'conflict', `The stage has room for ${E.stageMax} people, the host included.`);
        await ctx.db.query('UPDATE yuh_event_people SET invited_at = $3 WHERE event_id = $1 AND user_id = $2', [r.ev.id, target, ctx.now().toISOString()]);
      }
      return reply.send({ ok: true, room: await roomView(ctx, r.ev, m.id) });
    });

    // Say yes (or no) to the host's invitation to the stage.
    app.post<{ Params: { id: string }; Body: { yes?: unknown } }>('/v1/events/:id/stage/answer', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (!r.me.invited_at) return fail(reply, 'conflict', 'Nobody has invited you on stage.');
      const yes = req.body?.yes === true;
      if (yes) {
        const onStage = Number((await ctx.db.query<{ n: number | string }>('SELECT count(*) AS n FROM yuh_event_people WHERE event_id = $1 AND on_stage AND left_at IS NULL AND removed_at IS NULL', [r.ev.id]))[0]?.n ?? 0);
        if (onStage >= E.stageMax) return fail(reply, 'conflict', 'The stage is full right now.');
      }
      await ctx.db.query('UPDATE yuh_event_people SET on_stage = $3, invited_at = NULL, hand_at = NULL WHERE event_id = $1 AND user_id = $2', [r.ev.id, m.id, yes]);
      if (yes) await tellRoomServer(ctx, 'UpdateParticipant', { room: roomOf(r.ev.id), identity: m.id, permission: { canPublish: true, canSubscribe: true, canPublishData: true } });
      return reply.send({ ok: true, room: await roomView(ctx, r.ev, m.id) });
    });

    // The host takes someone out of this event (they can't come back or go again).
    app.post<{ Params: { id: string }; Body: { userId?: unknown } }>('/v1/events/:id/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const r = await inRoom(req.params.id, m.id, reply);
      if (!r) return reply;
      if (r.ev.host_id !== m.id) return fail(reply, 'forbidden', 'Only the host can do this.');
      const target = typeof req.body?.userId === 'string' ? req.body.userId : '';
      if (!target || target === m.id || !(await personOf(ctx.db, r.ev.id, target))) return fail(reply, 'invalid', 'Choose someone in the room.', { field: 'userId' });
      await ctx.db.query('UPDATE yuh_event_people SET removed_at = $3, on_stage = false, going_at = NULL, invited_at = NULL, hand_at = NULL, left_at = coalesce(left_at, $3) WHERE event_id = $1 AND user_id = $2', [r.ev.id, target, ctx.now().toISOString()]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(r.ev.id), identity: target });
      return reply.send({ ok: true, room: await roomView(ctx, r.ev, m.id) });
    });

    async function leaveRoom(ev: Ev, userId: string) {
      await ctx.db.query('UPDATE yuh_event_people SET left_at = $3, on_stage = CASE WHEN $4 THEN on_stage ELSE false END, invited_at = NULL, hand_at = NULL WHERE event_id = $1 AND user_id = $2', [ev.id, userId, ctx.now().toISOString(), ev.host_id === userId]);
      await tellRoomServer(ctx, 'RemoveParticipant', { room: roomOf(ev.id), identity: userId });
    }

    app.post<{ Params: { id: string } }>('/v1/events/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      await leaveRoom(ev, m.id);
      return reply.send({ ok: true });
    });

    // The cover (owner, 2026-12-19): the host chooses one picture, checked like every picture, seen by everyone who
    // can see the event; a new one replaces it, and Remove takes it away.
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/events/:id/cover', { bodyLimit: 600 * 1024 }, async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (ev.cancelled_at || ev.ended_at) return fail(reply, 'conflict', 'This event can no longer be changed.');
      return sendLivePicture(ctx, pictureScanner, reply, m.id, ev.id, req.body?.data, 'event');
    });
    app.delete<{ Params: { id: string } }>('/v1/events/:id/cover', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      await pruneLive(ctx, ev.id, true, 'event');
      return reply.send({ ok: true });
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/events/:id/cover', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      const sent = await sendPicture(ctx, reply, await livePicture(ctx, ev.id, 'event', ev.host_id === m.id), Number(req.query.w));
      return sent ?? fail(reply, 'notFound', 'There is no cover.');
    });
    // The live picture: the host's app sends a still of its camera while the event is live.
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/events/:id/picture', { bodyLimit: 400 * 1024 }, async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (!isLive(ev, ctx.now())) return fail(reply, 'conflict', 'This event is not live.');
      return sendLivePicture(ctx, pictureScanner, reply, m.id, ev.id, req.body?.data);
    });
    app.get<{ Params: { id: string }; Querystring: { w?: string } }>('/v1/events/:id/picture', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      const sent = isLive(ev, ctx.now()) ? await sendPicture(ctx, reply, await livePicture(ctx, ev.id), Number(req.query.w)) : null;
      return sent ?? fail(reply, 'notFound', 'There is no picture yet.');
    });

    // The host ends the event for everyone.
    app.post<{ Params: { id: string } }>('/v1/events/:id/end', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      const t = ctx.now().toISOString();
      await ctx.db.query('UPDATE yuh_events SET ended_at = coalesce(ended_at, $2) WHERE id = $1', [ev.id, t]);
      await ctx.db.query('UPDATE yuh_event_people SET left_at = coalesce(left_at, $2), invited_at = NULL, hand_at = NULL WHERE event_id = $1 AND joined_at IS NOT NULL', [ev.id, t]);
      await stopRecording(ctx, ev.id, roomOf(ev.id));
      await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(ev.id) });
      await pruneLive(ctx, ev.id, true);
      return reply.send({ ok: true });
    });

    // The recording (YuhAddon Event Extras): watched by the host, and by the people who were going once it is shared.
    app.get<{ Params: { id: string } }>('/v1/events/:id/recording', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await getEvent(ctx.db, req.params.id);
      const may = ev?.recording_key && !(await blockedEither(ctx.db, ev.host_id, m.id)) && (await mayWatch(ctx.db, ev, m.id));
      return (may && (await serveStored(req, reply, ctx.files, ev.recording_key!, 'video/mp4'))) || fail(reply, 'notFound', 'There is no recording here.');
    });
    app.put<{ Params: { id: string }; Body: { shared?: unknown; keep?: unknown } }>('/v1/events/:id/recording', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (ev.recording_status !== 'ready') return fail(reply, 'conflict', 'This recording isn’t ready.');
      if (req.body?.shared === true && (await soundSections(ctx.db, ev.id)).length) return fail(reply, 'conflict', 'Part of the sound matched a registered song, so this recording can’t be shared.', { field: 'shared' });
      // Kept for good, it counts as storage (registers/kept-files.v1.json).
      const full = req.body?.keep === true ? await noRoomFor(ctx, m.id, Number((await ctx.db.query<{ n: number | string | null }>('SELECT CASE WHEN recording_until IS NULL THEN 0 ELSE recording_bytes END AS n FROM yuh_events WHERE id = $1', [ev.id]))[0]?.n ?? 0)) : null;
      if (full) return fail(reply, 'conflict', full, { field: 'storage' });
      if (typeof req.body?.shared === 'boolean') await ctx.db.query('UPDATE yuh_events SET recording_shared = $2 WHERE id = $1', [ev.id, req.body.shared]);
      if (req.body?.keep === true) await ctx.db.query('UPDATE yuh_events SET recording_until = NULL WHERE id = $1', [ev.id]);
      return reply.send({ ok: true, event: await eventView(ctx, (await getEvent(ctx.db, ev.id))!, m.id) });
    });
    app.delete<{ Params: { id: string } }>('/v1/events/:id/recording', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await hosting(req.params.id, m.id, reply);
      if (!ev) return reply;
      if (!ev.recording_status || ev.recording_status === 'recording' || ev.recording_status === 'checking') return fail(reply, 'conflict', 'This recording isn’t ready.');
      await dropRecording(ctx, ev.id);
      return reply.send({ ok: true, event: await eventView(ctx, (await getEvent(ctx.db, ev.id))!, m.id) });
    });

    // Report the event (its host) or someone on stage; in the room, you leave it at once.
    app.post<{ Params: { id: string }; Body: { target?: unknown; reason?: unknown; note?: unknown; alsoBlock?: unknown; frames?: unknown } }>('/v1/events/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : ev.host_id;
      if (target === m.id) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
      if (target !== ev.host_id && !(await personOf(ctx.db, ev.id, target))?.on_stage) return fail(reply, 'invalid', 'Choose who you are reporting.', { field: 'target' });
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
      await ctx.db.transaction(async (tx) => {
        await tx.query(`INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'event', $4, $5, $6, $7, $8)`, [reportId, m.id, target, ev.id, reason.id, note || null, reason.queue, t.toISOString()]);
        if (keys.length) await tx.query('INSERT INTO now_evidence (report_id, call_id, keys, created_at, delete_after) VALUES ($1, $2, $3, $4, $5)', [reportId, ev.id, keys, t.toISOString(), new Date(t.getTime() + 90 * DAY).toISOString()]);
        if (req.body?.alsoBlock === true) {
          await tx.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, t.toISOString()]);
          await clearBetween(tx, m.id, target);
        }
      });
      const me = await personOf(ctx.db, ev.id, m.id);
      if (me?.joined_at && !me.left_at) await leaveRoom(ev, m.id);
      return reply.send({ ok: true, reportId, evidence: keys.length });
    });

    // Block someone on stage (or the host): you leave the room and never see each other's events again.
    app.post<{ Params: { id: string }; Body: { target?: unknown } }>('/v1/events/:id/block', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const ev = await seeable(req.params.id, m.id, reply);
      if (!ev) return reply;
      const target = typeof req.body?.target === 'string' && req.body.target ? req.body.target : ev.host_id;
      if (target === m.id) return fail(reply, 'invalid', 'Choose who you want to block.', { field: 'target' });
      await ctx.db.query('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [m.id, target, ctx.now().toISOString()]);
      await clearBetween(ctx.db, m.id, target);
      await leaveRoom(ev, m.id);
      return reply.send({ ok: true });
    });
  };
}

/** Reminders a day and 10 minutes before, each sent once, to everyone going (every few minutes). */
export async function sweepEventReminders(ctx: AppContext): Promise<{ sent: number }> {
  const t = ctx.now();
  const until = new Date(t.getTime() + Math.max(...E.reminders.map((r) => r.minutesBefore)) * 60_000).toISOString();
  const rows = await ctx.db.query<{ event_id: string; user_id: string; reminded: string[]; starts_at: string | Date; host_id: string }>(
    `SELECT p.event_id, p.user_id, p.reminded, e.starts_at, e.host_id FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id
     WHERE p.going_at IS NOT NULL AND e.cancelled_at IS NULL AND e.ended_at IS NULL AND e.starts_at > $1 AND e.starts_at <= $2`,
    [t.toISOString(), until],
  );
  let sent = 0;
  for (const r of rows) {
    const due = remindersDue({ startsAt: new Date(r.starts_at), now: t, sent: r.reminded });
    if (!due.length) continue;
    // Marked as handled even if the person turned this kind off, so it is never retried.
    await ctx.db.query('UPDATE yuh_event_people SET reminded = $3 WHERE event_id = $1 AND user_id = $2', [r.event_id, r.user_id, [...new Set([...r.reminded, ...due, ...E.reminders.filter((x) => x.minutesBefore > E.reminders.find((y) => y.id === due[0])!.minutesBefore).map((x) => x.id)])]]);
    if (await notify(ctx.db, { userId: r.user_id, kind: 'event-reminder', subject: r.event_id, actorId: r.host_id, link: { eventId: r.event_id }, now: t })) sent++;
  }
  return { sent };
}

