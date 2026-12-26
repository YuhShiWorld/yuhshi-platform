import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { creatorShares, isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { languageCodes, orderKind } from '@yuhshi/registers';
import { canOpen, events as E, remindersDue } from '@yuhshi/registers/events';
import { overlaps } from '@yuhshi/registers/explore';
import { learn as L } from '@yuhshi/registers/learn';
import { openTimes, tutoring as T, weekProblem, zoneOk, type FreeRange, type TutorAudience } from '@yuhshi/registers/tutoring';
import { requireSession } from '../auth';
import { CantGive } from '../entitlements';
import { backUntil, cancelOrder, priceHere, sellerProblem } from '../learn-sales';
import { placePaidOrder, recordStep } from '../market/orders';
import { fail, type AppContext } from '../server';
import { hostedTimes, isOn, isOver, overAt, stageRoom } from '../stage-room';
import { sellTickets } from '../tickets';
import { mutualsOf } from './calls-shared';
import { notify } from './notifications';
import { readLang, sayIn } from '../market/words';
import { offPlatform, people } from './posts';
import { tellRoomServer } from './rooms';
import { blockedEitherWay } from './safety';

/**
 * Tutoring (registers/tutoring.v1.json): one-to-one lessons. A tutor says what they help with and when they are free each
 * week, in their own time zone; someone takes a free time. A free lesson is theirs at once; a paid one is kept for a few
 * minutes while they pay and is theirs once the payment is confirmed. The room is the shared one (../stage-room.ts), for
 * the two of them only. The money back is YuhExplore's (../learn-sales.ts).
 */
const MIN = 60_000;
const DAY = 1440 * MIN;
/** The longest a lesson can still be on after its start. */
const PAST = (Math.max(...T.minutes) + E.graceMinutesAfter) * MIN;
const AGE = 'Check your age first. Tutoring is for adults.';
const NO_CONTACT = 'This can’t share phone numbers, addresses, other apps or payment details. People meet you on YuhShi.';
const GONE = 'This tutor isn’t available.';
const TAKEN = 'That time was just taken. Choose another one.';
const roomOf = (id: string) => `tutor-${id}`;

type Offer = { id: string; tutor_id: string; title: string; about: string; subject: string; level: string; teaches: string | null; speaks: string[]; minutes: number; price_cents: number | null; first_free: boolean; audience: TutorAudience; closed_at: string | Date | null };
type Lesson = { id: string; offer_id: string; tutor_id: string; learner_id: string; minutes: number; starts_at: string | Date; wish: string; after: string | null; held_until: string | Date | null; booked_at: string | Date | null; order_id: string | null; back_until: string | Date | null; reminded: string[]; started_at: string | Date | null; ended_at: string | Date | null; cancelled_at: string | Date | null; cancelled_by: 'tutor' | 'learner' | 'yuhshi' | null };
type Week = { zone: string; week: FreeRange[]; paused: boolean };
type Member = { id: string; age_checked_at: string | Date | null };
type Kind = 'tutoring-booked' | 'tutoring-changed' | 'tutoring-live' | 'tutoring-reminder';

const offerOf = async (db: Db, id: string) => (isId(id, 'tutorOffer') ? ((await db.query<Offer>('SELECT * FROM tutor_offers WHERE id = $1', [id]))[0] ?? null) : null);
const lessonOf = async (db: Db, id: string, lock = false) => (isId(id, 'tutorLesson') ? ((await db.query<Lesson>(`SELECT * FROM tutor_lessons WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]))[0] ?? null) : null);
const weekOf = async (db: Db, userId: string): Promise<Week | null> => (await db.query<Week>('SELECT zone, week, paused FROM tutor_weeks WHERE user_id = $1', [userId]))[0] ?? null;
const tidy = (s: unknown) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const long = (s: string, max: number) => [...s].length > max;

/** The tutor; anyone for public; people who keep up both ways for Keep ups only; never across a block. */
async function maySee(db: Db, o: Offer, userId: string): Promise<boolean> {
  if (o.tutor_id === userId) return true;
  if (await blockedEitherWay(db, o.tutor_id, userId)) return false;
  if ((await db.query('SELECT 1 FROM account_leaving WHERE user_id = $1', [o.tutor_id])).length) return false;
  if ((await db.query('SELECT 1 FROM tutor_lessons WHERE offer_id = $1 AND learner_id = $2 AND booked_at IS NOT NULL LIMIT 1', [o.id, userId])).length) return true;
  if (o.closed_at) return false;
  return o.audience === 'public' || (await mutualsOf(db, userId)).includes(o.tutor_id);
}
/** What it costs this person: a tutor can make everyone's first lesson with them free, once. */
async function costs(db: Db, o: Offer, userId: string): Promise<number | null> {
  if (!o.price_cents) return null;
  if (!o.first_free) return o.price_cents;
  return (await db.query("SELECT 1 FROM tutor_lessons WHERE tutor_id = $1 AND learner_id = $2 AND booked_at IS NOT NULL AND (cancelled_at IS NULL OR cancelled_by = 'learner') LIMIT 1", [o.tutor_id, userId])).length ? o.price_cents : null;
}
/** What stands in the way in this tutor's days: everything they host, and times someone else is paying for. */
async function busyFor(db: Db, tutorId: string, now: Date, but: { lesson?: string | undefined; learner?: string | undefined } = {}) {
  const kept = await db.query<{ id: string; starts_at: string | Date; minutes: number }>('SELECT id, starts_at, minutes FROM tutor_lessons WHERE tutor_id = $1 AND booked_at IS NULL AND cancelled_at IS NULL AND held_until > $2 AND learner_id <> $3', [tutorId, now.toISOString(), but.learner ?? '']);
  return [...(await hostedTimes(db, tutorId, new Date(now.getTime() - PAST))), ...kept.map((k) => ({ id: k.id, of: '', startsAt: new Date(k.starts_at), minutes: k.minutes }))].filter((x) => x.id !== but.lesson);
}
async function freeTimes(db: Db, o: Offer, now: Date, learner?: string, lesson?: string): Promise<Date[]> {
  const w = await weekOf(db, o.tutor_id);
  if (!w || w.paused || o.closed_at) return [];
  return openTimes({ week: w.week, zone: w.zone, minutes: o.minutes, now, taken: await busyFor(db, o.tutor_id, now, { learner, lesson }) });
}
/** One at a time for each tutor, so two people never get the same hour. */
const hold = (tx: Db, tutorId: string) => tx.query('SELECT 1 FROM tutor_weeks WHERE user_id = $1 FOR UPDATE', [tutorId]);

async function tell(ctx: AppContext, db: Db, kind: Kind, l: Lesson, to: 'tutor' | 'learner'): Promise<boolean> {
  return notify(db, { userId: to === 'tutor' ? l.tutor_id : l.learner_id, kind, subject: l.id, actorId: to === 'tutor' ? l.learner_id : l.tutor_id, now: ctx.now() });
}
/** The lesson won't happen. A paid one gives all of the money back when it should. */
async function cancel(ctx: AppContext, tx: Db, l: Lesson, by: 'tutor' | 'learner' | 'yuhshi', money: boolean): Promise<void> {
  const now = ctx.now();
  await tx.query('UPDATE tutor_lessons SET cancelled_at = $2, cancelled_by = $3, ended_at = CASE WHEN started_at IS NOT NULL THEN coalesce(ended_at, $2::timestamptz) END WHERE id = $1', [l.id, now.toISOString(), by]);
  if (l.order_id && money) await cancelOrder(tx, now, l.order_id, by === 'tutor' ? 'seller' : by === 'learner' ? 'buyer' : 'yuhshi', by === 'yuhshi' ? null : by === 'tutor' ? l.tutor_id : l.learner_id, by === 'yuhshi' ? 'buyer' : undefined);
}

export type TutorPerson = { userId: string; username: string | null; displayName: string | null; country: string | null };
async function whoIs(ctx: AppContext, ids: string[]): Promise<Map<string, TutorPerson>> {
  const found = await people(ctx.db, [...new Set(ids)], ctx.now());
  return new Map(ids.map((id) => [id, { userId: id, username: found.get(id)?.username ?? null, displayName: found.get(id)?.displayName ?? null, country: found.get(id)?.country ?? null }]));
}
async function offerView(ctx: AppContext, o: Offer, userId: string, who: TutorPerson, next: Date | null) {
  const own = o.tutor_id === userId;
  const cents = own ? o.price_cents : await costs(ctx.db, o, userId);
  return {
    id: o.id, title: o.title, about: o.about, subject: o.subject, level: o.level, teaches: o.teaches, speaks: o.speaks, minutes: o.minutes,
    // The tutor's own price; everyone else sees what they would pay where they live.
    priceCents: own || !o.price_cents ? o.price_cents : await priceHere(ctx.db, userId, o.price_cents),
    firstFree: o.first_free,
    /** This person's next lesson with this tutor costs nothing. */
    freeNow: cents === null,
    audience: o.audience, tutor: who, yours: own, closed: Boolean(o.closed_at), next: next?.toISOString() ?? null,
  };
}
async function lessonView(ctx: AppContext, l: Lesson, o: Offer, userId: string, other: TutorPerson) {
  const now = ctx.now();
  const own = l.tutor_id === userId;
  const over = isOver(l, now);
  return {
    id: l.id, offerId: o.id, title: o.title, minutes: l.minutes, startsAt: new Date(l.starts_at).toISOString(), youTeach: own, with: other,
    wish: l.wish, after: l.after,
    live: isOn(l, now),
    canOpen: own && !l.started_at && !l.cancelled_at && canOpen({ startsAt: new Date(l.starts_at), minutes: l.minutes, now }),
    happened: Boolean(l.started_at) && over && !l.cancelled_at,
    ended: over, cancelled: l.cancelled_by, changeable: !l.cancelled_at && !l.started_at && new Date(l.starts_at) > now,
    paid: Boolean(l.order_id), ...(own || !l.order_id ? {} : { orderId: l.order_id, backUntil: l.back_until ? new Date(l.back_until).toISOString() : null }),
  };
}

type Fields = Omit<Offer, 'id' | 'tutor_id' | 'closed_at'>;
/** Checks and tidies what a tutor typed, or says which field is wrong and why. */
function fieldsFrom(b: Record<string, unknown>): Fields | { field: string; problem: string } {
  const no = (field: string, problem: string) => ({ field, problem });
  const title = tidy(b.title);
  if ([...title].length < T.words.titleMin || long(title, T.words.titleMax)) return no('title', `Say what you help with in ${T.words.titleMin} to ${T.words.titleMax} characters.`);
  if (offPlatform(title)) return no('title', NO_CONTACT);
  const about = typeof b.about === 'string' ? b.about.trim() : '';
  if (long(about, T.words.aboutMax)) return no('about', `Keep this under ${T.words.aboutMax} characters.`);
  if (offPlatform(about)) return no('about', NO_CONTACT);
  if (!L.subjects.includes(String(b.subject))) return no('subject', 'Choose a subject.');
  if (!L.levels.includes(String(b.level))) return no('level', 'Choose who it suits.');
  const known = (x: unknown): x is string => typeof x === 'string' && (languageCodes as readonly string[]).includes(x);
  const teaches = b.subject === 'languages' && b.teaches ? b.teaches : null;
  if (teaches !== null && !known(teaches)) return no('teaches', 'Choose a language from the list.');
  const speaks = [...new Set(Array.isArray(b.speaks) ? b.speaks : [])];
  if (!speaks.length || speaks.length > T.speaksMax || !speaks.every(known)) return no('speaks', `Choose 1 to ${T.speaksMax} languages you teach in.`);
  if (!T.minutes.includes(Number(b.minutes))) return no('minutes', 'Choose how long a lesson lasts.');
  const price = b.priceCents === null || b.priceCents === undefined ? null : Number(b.priceCents);
  if (price !== null && (!Number.isInteger(price) || price < T.paid.minCents || price > T.paid.maxCents)) return no('priceCents', `Set a price from US$${T.paid.minCents / 100} to US$${T.paid.maxCents / 100}, or make it free.`);
  const audience = b.audience ?? T.defaultAudience;
  if (!T.audiences.includes(String(audience))) return no('audience', 'Choose who can see it.');
  return { title, about, subject: String(b.subject), level: String(b.level), teaches, speaks: speaks as string[], minutes: Number(b.minutes), price_cents: price, first_free: price !== null && b.firstFree === true, audience: audience as TutorAudience };
}

/** Called as the server starts: a lesson is sold through the one checkout, as a place in something live. */
export function sellTutoring(): void {
  sellTickets('tls_', {
    price: async (ctx, id, buyerId) => {
      const l = await lessonOf(ctx.db, id);
      const o = l ? await offerOf(ctx.db, l.offer_id) : null;
      const now = ctx.now();
      const refuse = { refuse: 'This time can’t be booked any more. Choose another one.', code: 'notFound' as const };
      if (!l || !o || l.learner_id !== buyerId || l.booked_at || l.cancelled_at || new Date(l.starts_at) <= now || !(await maySee(ctx.db, o, buyerId))) return refuse;
      const cents = await costs(ctx.db, o, buyerId);
      if (cents === null) return refuse;
      if (!l.held_until || new Date(l.held_until) <= now) return { refuse: TAKEN, code: 'conflict' };
      return (await sellerProblem(ctx, o.tutor_id)) ?? { title: o.title, amountMinor: await priceHere(ctx.db, buyerId, cents), sellerId: o.tutor_id, sellerShare: creatorShares.market.learnThroughYuhshi };
    },
    paid: async ({ ctx, tx, order }) => {
      const now = ctx.now();
      const first = await lessonOf(tx, order.id);
      if (first) await hold(tx, first.tutor_id);
      const l = first && (await lessonOf(tx, order.id, true));
      const o = l ? await offerOf(tx, l.offer_id) : null;
      if (!l || !o || l.cancelled_at || l.booked_at || l.learner_id !== order.userId || new Date(l.starts_at) <= now) throw new CantGive('This time can’t be booked any more.');
      // Paying took longer than the time was kept: still theirs, unless someone else has it by now.
      if ((await busyFor(tx, l.tutor_id, now, { lesson: l.id, learner: l.learner_id })).some((b) => overlaps({ startsAt: new Date(l.starts_at), minutes: l.minutes }, b))) throw new CantGive('That time was taken while you were paying.');
      const placed = await placePaidOrder(tx, now, { kind: 'session', subjectId: l.id, buyerId: order.userId, sellerId: order.sellerId!, title: o.title, way: 'lesson', terms: null, amount: order.amountMinor, currency: order.currency, sellerGets: order.sellerMinor, paymentRef: order.orderId });
      await tx.query('UPDATE tutor_lessons SET booked_at = $2, held_until = NULL, order_id = $3, back_until = $4 WHERE id = $1', [l.id, now.toISOString(), placed.order.id, backUntil(l.starts_at, now).toISOString()]);
      await tell(ctx, tx, 'tutoring-booked', l, 'tutor');
    },
  });
}

export function tutoringModule(ctx: AppContext) {
  const { db } = ctx;
  sellTutoring();
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<Member>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    async function offer(req: FastifyRequest, reply: FastifyReply, own = false): Promise<{ m: Member; o: Offer } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const o = await offerOf(db, (req.params as { id: string }).id);
      if (!o || !(await maySee(db, o, m.id))) return (fail(reply, 'notFound', GONE), null);
      if (own && o.tutor_id !== m.id) return (fail(reply, 'forbidden', 'Only the tutor can do this.'), null);
      if (own && o.closed_at) return (fail(reply, 'conflict', 'You are no longer offering this.'), null);
      return { m, o };
    }
    /** A lesson that is theirs: the tutor's or the learner's, never anyone else's, and never across a block. */
    async function lesson(req: FastifyRequest, reply: FastifyReply, teaching = false): Promise<{ m: Member; l: Lesson; o: Offer } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const l = await lessonOf(db, (req.params as { id: string }).id);
      if (!l || !l.booked_at || ![l.tutor_id, l.learner_id].includes(m.id) || (await blockedEitherWay(db, l.tutor_id, l.learner_id))) return (fail(reply, 'notFound', 'This lesson isn’t here.'), null);
      if (teaching && l.tutor_id !== m.id) return (fail(reply, 'forbidden', 'Only the tutor can do this.'), null);
      return { m, l, o: (await offerOf(db, l.offer_id))! };
    }
    async function sendOffer(reply: FastifyReply, id: string, userId: string) {
      const o = (await offerOf(db, id))!;
      const times = o.tutor_id === userId || !o.closed_at ? await freeTimes(db, o, ctx.now(), userId) : [];
      const w = await weekOf(db, o.tutor_id);
      return reply.send({ ok: true, offer: await offerView(ctx, o, userId, (await whoIs(ctx, [o.tutor_id])).get(o.tutor_id)!, times[0] ?? null), times: times.map((t) => t.toISOString()), paused: Boolean(w?.paused), lessons: await lessonsOf(userId, 'offer_id', o.id) });
    }
    async function sendLesson(reply: FastifyReply, id: string, userId: string) {
      const l = (await lessonOf(db, id))!;
      const other = l.tutor_id === userId ? l.learner_id : l.tutor_id;
      return reply.send({ ok: true, lesson: await lessonView(ctx, l, (await offerOf(db, l.offer_id))!, userId, (await whoIs(ctx, [other])).get(other)!) });
    }
    /** This person's lessons, given and taken: what is ahead first, then what was, newest first. */
    async function lessonsOf(userId: string, by?: 'offer_id', of?: string) {
      const now = ctx.now();
      const rows = await db.query<Lesson>(
        `SELECT l.* FROM tutor_lessons l WHERE (l.tutor_id = $1 OR l.learner_id = $1) AND l.booked_at IS NOT NULL ${by ? 'AND l.offer_id = $2 AND l.starts_at > $3' : 'AND $2::text IS NULL AND l.starts_at > $3'}
           AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = l.tutor_id AND b.blocked_id = l.learner_id) OR (b.blocker_id = l.learner_id AND b.blocked_id = l.tutor_id)) ORDER BY l.starts_at DESC LIMIT 200`,
        [userId, of ?? null, new Date(now.getTime() - (by ? PAST : T.keepDays * DAY)).toISOString()],
      );
      const found = await whoIs(ctx, rows.map((l) => (l.tutor_id === userId ? l.learner_id : l.tutor_id)));
      const offers = new Map((rows.length ? await db.query<Offer>('SELECT * FROM tutor_offers WHERE id = ANY($1)', [[...new Set(rows.map((l) => l.offer_id))]]) : []).map((o) => [o.id, o]));
      const all = await Promise.all(rows.map((l) => lessonView(ctx, l, offers.get(l.offer_id)!, userId, found.get(l.tutor_id === userId ? l.learner_id : l.tutor_id)!)));
      // A cancelled one stays until its time has passed, so nobody waits for it.
      const ahead = all.filter((l) => !l.ended && !(l.cancelled && l.happened)).reverse();
      return by ? ahead.filter((l) => !l.cancelled) : [...ahead, ...all.filter((l) => l.happened)];
    }

    app.get<{ Querystring: { view?: string; subject?: string; teaches?: string; speaks?: string; tutor?: string } }>('/v1/tutoring/offers', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const now = ctx.now();
      const mine = req.query.view === 'mine';
      const q = req.query;
      const rows = mine
        ? await db.query<Offer>('SELECT * FROM tutor_offers WHERE tutor_id = $1 AND closed_at IS NULL ORDER BY created_at DESC', [m.id])
        : await db.query<Offer>('SELECT o.* FROM tutor_offers o JOIN tutor_weeks w ON w.user_id = o.tutor_id AND NOT w.paused WHERE o.closed_at IS NULL AND ($5::text IS NULL AND o.tutor_id <> $1 OR o.tutor_id = $5) AND ($2::text IS NULL OR o.subject = $2) AND ($3::text IS NULL OR o.teaches = $3) AND ($4::text IS NULL OR $4 = ANY(o.speaks)) ORDER BY o.created_at DESC LIMIT 300', [m.id, q.subject || null, q.teaches || null, q.speaks || null, q.tutor || null]);
      const found = await whoIs(ctx, rows.map((o) => o.tutor_id));
      const out = [];
      for (const o of rows) {
        if (!mine && !(await maySee(db, o, m.id))) continue;
        const next = (await freeTimes(db, o, now, m.id))[0] ?? null;
        // Nothing free: it isn't listed, so nobody opens a tutor they can't book. The tutor still sees their own.
        if (!mine && !next) continue;
        out.push(await offerView(ctx, o, m.id, found.get(o.tutor_id)!, next));
        if (out.length >= T.listMax) break;
      }
      // Who is free soonest comes first, so nobody is put above others.
      if (!mine) out.sort((a, b) => a.next!.localeCompare(b.next!) || a.id.localeCompare(b.id));
      return reply.send({ ok: true, offers: out });
    });
    app.get('/v1/tutoring/offers/:id', async (req, reply) => {
      const r = await offer(req, reply);
      return r ? sendOffer(reply, r.o.id, r.m.id) : reply;
    });
    app.post<{ Body: Record<string, unknown> }>('/v1/tutoring/offers', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      const f = fieldsFrom(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      if (Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM tutor_offers WHERE tutor_id = $1 AND closed_at IS NULL', [m.id]))[0]?.n ?? 0) >= T.offersPerTutor) return fail(reply, 'rateLimited', `You can offer up to ${T.offersPerTutor} kinds of lessons.`);
      const id = newId('tutorOffer');
      const now = ctx.now().toISOString();
      await db.query('INSERT INTO tutor_offers (id, tutor_id, title, about, subject, level, teaches, speaks, minutes, price_cents, first_free, audience, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)', [id, m.id, f.title, f.about, f.subject, f.level, f.teaches, f.speaks, f.minutes, f.price_cents, f.first_free, f.audience, now]);
      return sendOffer(reply, id, m.id);
    });
    // Changing it never changes a lesson someone already has: its length and price were agreed.
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/tutoring/offers/:id', async (req, reply) => {
      const r = await offer(req, reply, true);
      if (!r) return reply;
      const f = fieldsFrom(req.body ?? {});
      if ('problem' in f) return fail(reply, 'invalid', f.problem, { field: f.field });
      await db.query('UPDATE tutor_offers SET title = $2, about = $3, subject = $4, level = $5, teaches = $6, speaks = $7, minutes = $8, price_cents = $9, first_free = $10, audience = $11, updated_at = $12 WHERE id = $1', [r.o.id, f.title, f.about, f.subject, f.level, f.teaches, f.speaks, f.minutes, f.price_cents, f.first_free, f.audience, ctx.now().toISOString()]);
      return sendOffer(reply, r.o.id, r.m.id);
    });
    // Stop offering it: lessons already booked still happen.
    app.delete('/v1/tutoring/offers/:id', async (req, reply) => {
      const r = await offer(req, reply, true);
      if (!r) return reply;
      await db.query('UPDATE tutor_offers SET closed_at = $2 WHERE id = $1', [r.o.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    const sendWeek = async (reply: FastifyReply, userId: string) => reply.send({ ok: true, week: await weekOf(db, userId) });
    app.get('/v1/tutoring/week', async (req, reply) => {
      const m = await who(req, reply);
      return m ? sendWeek(reply, m.id) : reply;
    });
    app.put<{ Body: { zone?: unknown; week?: unknown; paused?: unknown } }>('/v1/tutoring/week', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      const zone = req.body?.zone;
      if (!zoneOk(zone)) return fail(reply, 'invalid', 'Choose your time zone.', { field: 'zone' });
      const week = (Array.isArray(req.body?.week) ? req.body.week : []).slice(0, 7 * (T.week.rangesPerDay + 1)).map((r: Record<string, unknown>) => ({ day: Number(r?.day), from: String(r?.from), to: String(r?.to) }));
      const why = weekProblem(week);
      if (why) return fail(reply, 'invalid', why === 'overlap' ? 'Two of your times on the same day overlap.' : why === 'many' ? `Choose up to ${T.week.rangesPerDay} times a day.` : why === 'short' ? `Make each time at least ${Math.min(...T.minutes)} minutes long.` : 'Choose a start and a later end for each time.', { field: 'week' });
      await db.query('INSERT INTO tutor_weeks (user_id, zone, week, paused, updated_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id) DO UPDATE SET zone = $2, week = $3, paused = $4, updated_at = $5', [m.id, zone, JSON.stringify(week), req.body?.paused === true, ctx.now().toISOString()]);
      return sendWeek(reply, m.id);
    });

    app.get('/v1/tutoring/lessons', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send({ ok: true, lessons: await lessonsOf(m.id) }) : reply;
    });
    app.get('/v1/tutoring/lessons/:id', async (req, reply) => {
      const r = await lesson(req, reply);
      return r ? sendLesson(reply, r.l.id, r.m.id) : reply;
    });
    // Take a free time. Free lessons are theirs at once; a paid one is kept while they pay (kind `ticket`, its own id).
    app.post<{ Params: { id: string }; Body: { startsAt?: unknown; wish?: unknown } }>('/v1/tutoring/offers/:id/lessons', async (req, reply) => {
      const r = await offer(req, reply);
      if (!r) return reply;
      if (r.o.tutor_id === r.m.id) return fail(reply, 'conflict', 'This is your own.');
      if (!r.m.age_checked_at) return fail(reply, 'ageCheckNeeded', AGE);
      const wish = typeof req.body?.wish === 'string' ? req.body.wish.trim() : '';
      if (long(wish, T.words.wishMax)) return fail(reply, 'invalid', `Keep this under ${T.words.wishMax} characters.`, { field: 'wish' });
      if (offPlatform(wish)) return fail(reply, 'invalid', NO_CONTACT, { field: 'wish' });
      const startsAt = typeof req.body?.startsAt === 'string' ? new Date(req.body.startsAt) : new Date(NaN);
      const now = ctx.now();
      const id = newId('tutorLesson');
      const cents = await costs(db, r.o, r.m.id);
      const said = await db.transaction(async (tx): Promise<string | null> => {
        await hold(tx, r.o.tutor_id);
        if (!(await freeTimes(tx, r.o, now, r.m.id)).some((t) => t.getTime() === startsAt.getTime())) return TAKEN;
        const own = await tx.query<Lesson>('SELECT * FROM tutor_lessons WHERE (learner_id = $1 OR tutor_id = $1) AND booked_at IS NOT NULL AND cancelled_at IS NULL AND ended_at IS NULL AND starts_at > $2', [r.m.id, new Date(now.getTime() - PAST).toISOString()]);
        if (own.some((l) => overlaps({ startsAt, minutes: r.o.minutes }, { startsAt: new Date(l.starts_at), minutes: l.minutes }))) return 'You already have a lesson at that time.';
        const withThem = own.filter((l) => l.tutor_id === r.o.tutor_id && new Date(l.starts_at) > now);
        if (withThem.length >= T.aheadWithOneTutor) return `You can have up to ${T.aheadWithOneTutor} lessons ahead with one tutor.`;
        // One time is kept for them while they pay, never a row of them.
        await tx.query('DELETE FROM tutor_lessons WHERE learner_id = $1 AND booked_at IS NULL', [r.m.id]);
        await tx.query('INSERT INTO tutor_lessons (id, offer_id, tutor_id, learner_id, minutes, starts_at, wish, held_until, booked_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [id, r.o.id, r.o.tutor_id, r.m.id, r.o.minutes, startsAt.toISOString(), wish, cents === null ? null : new Date(now.getTime() + T.holdMinutes * MIN).toISOString(), cents === null ? now.toISOString() : null, now.toISOString()]);
        return null;
      });
      if (said) return fail(reply, 'conflict', said, { field: 'startsAt' });
      if (cents !== null) return reply.send({ ok: true, pay: { kind: 'ticket', id }, keptMinutes: T.holdMinutes });
      await tell(ctx, db, 'tutoring-booked', (await lessonOf(db, id))!, 'tutor');
      return sendLesson(reply, id, r.m.id);
    });
    // The learner moves it to another free time of the same tutor; the payment moves with it.
    app.get('/v1/tutoring/lessons/:id/times', async (req, reply) => {
      const r = await lesson(req, reply);
      return r ? reply.send({ ok: true, times: (await freeTimes(db, { ...r.o, minutes: r.l.minutes, closed_at: null }, ctx.now(), r.l.learner_id, r.l.id)).filter((t) => t.getTime() !== new Date(r.l.starts_at).getTime()).map((t) => t.toISOString()) }) : reply;
    });
    app.post<{ Params: { id: string }; Body: { startsAt?: unknown } }>('/v1/tutoring/lessons/:id/move', async (req, reply) => {
      const r = await lesson(req, reply);
      if (!r) return reply;
      if (r.l.learner_id !== r.m.id) return fail(reply, 'forbidden', 'Only the learner can move a lesson. You can cancel it.');
      const startsAt = typeof req.body?.startsAt === 'string' ? new Date(req.body.startsAt) : new Date(NaN);
      const now = ctx.now();
      const said = await db.transaction(async (tx): Promise<string | null> => {
        await hold(tx, r.l.tutor_id);
        const l = (await lessonOf(tx, r.l.id, true))!;
        if (l.cancelled_at || l.started_at || new Date(l.starts_at) <= now) return 'This lesson can no longer be moved.';
        if (!(await freeTimes(tx, { ...r.o, minutes: l.minutes, closed_at: null }, now, l.learner_id, l.id)).some((t) => t.getTime() === startsAt.getTime())) return TAKEN;
        // Moving never brings back a money-back time that has passed.
        const paidAt = l.order_id ? (await tx.query<{ created_at: string | Date }>('SELECT created_at FROM market_orders WHERE id = $1', [l.order_id]))[0]!.created_at : null;
        const back = paidAt ? (l.back_until && new Date(l.back_until) > now ? backUntil(startsAt, paidAt).toISOString() : l.back_until) : null;
        await tx.query("UPDATE tutor_lessons SET starts_at = $2, back_until = $3, reminded = '{}' WHERE id = $1", [l.id, startsAt.toISOString(), back]);
        await tell(ctx, tx, 'tutoring-changed', l, 'tutor');
        return null;
      });
      return said ? fail(reply, 'conflict', said, { field: 'startsAt' }) : sendLesson(reply, r.l.id, r.m.id);
    });
    app.post<{ Params: { id: string }; Body: { noMoney?: unknown } }>('/v1/tutoring/lessons/:id/cancel', async (req, reply) => {
      const r = await lesson(req, reply);
      if (!r) return reply;
      const by = r.l.tutor_id === r.m.id ? 'tutor' : 'learner';
      const now = ctx.now();
      const said = await db.transaction(async (tx): Promise<{ message: string; field?: string } | null> => {
        const l = (await lessonOf(tx, r.l.id, true))!;
        if (l.cancelled_at || isOver(l, now)) return { message: 'This lesson has already finished or been cancelled.' };
        if (l.started_at && by === 'learner') return { message: 'This has already started. You can leave the room at any time.' };
        // Too late for the money: only when the learner says they know.
        const back = by === 'tutor' || !l.order_id || Boolean(l.back_until && new Date(l.back_until) > now);
        if (!back && req.body?.noMoney !== true) return { message: 'It’s too late to get your money back for this lesson. You can still move it.', field: 'noMoney' };
        await cancel(ctx, tx, l, by, back);
        // The tutor's hour is kept for nothing: paid, as if the lesson had happened.
        if (!back) await deliver(tx, now, l.order_id!);
        await tell(ctx, tx, 'tutoring-changed', l, by === 'tutor' ? 'learner' : 'tutor');
        return null;
      });
      if (said) return fail(reply, 'conflict', said.message, said.field ? { field: said.field } : {});
      if (r.l.started_at) await tellRoomServer(ctx, 'DeleteRoom', { room: roomOf(r.l.id) });
      return sendLesson(reply, r.l.id, r.m.id);
    });
    // What to practise: the tutor's words after a lesson, for this learner alone.
    app.put<{ Params: { id: string }; Body: { after?: unknown } }>('/v1/tutoring/lessons/:id/after', async (req, reply) => {
      const r = await lesson(req, reply, true);
      if (!r) return reply;
      if (!r.l.started_at) return fail(reply, 'conflict', 'You can write this once the lesson has started.');
      const after = typeof req.body?.after === 'string' ? req.body.after.trim() : '';
      if (long(after, T.words.afterMax)) return fail(reply, 'invalid', `Keep this under ${T.words.afterMax} characters.`, { field: 'after' });
      if (offPlatform(after)) return fail(reply, 'invalid', NO_CONTACT, { field: 'after' });
      await db.query('UPDATE tutor_lessons SET after = $2 WHERE id = $1', [r.l.id, after || null]);
      return sendLesson(reply, r.l.id, r.m.id);
    });

    // What the other person wrote, in the reader's language (rule 40); the title is a name and stays as written.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/tutoring/offers/:id/translate', async (req, reply) => {
      const r = await offer(req, reply);
      if (!r) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      return reply.send({ ok: true, said: r.o.about ? await sayIn(ctx, r.m.id, to, [{ kind: 'market-listings', id: r.o.id, texts: { about: r.o.about }, keep: [r.o.title], owner: r.o.tutor_id }]) : [] });
    });
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/tutoring/lessons/:id/translate', async (req, reply) => {
      const r = await lesson(req, reply);
      if (!r) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const [words, by] = r.l.tutor_id === r.m.id ? [r.l.wish, r.l.learner_id] : [r.l.after, r.l.tutor_id];
      return reply.send({ ok: true, said: words ? await sayIn(ctx, r.m.id, to, [{ kind: 'messages', id: r.l.id, texts: { words }, keep: [r.o.title], owner: by }]) : [] });
    });

    // ---- The room, for the two of them (../stage-room.ts) ----
    const { report } = stageRoom(app, ctx, {
      base: '/v1/tutoring/lessons',
      name: 'Tutoring',
      sessions: 'tutor_lessons',
      people: 'tutor_lesson_people',
      key: 'lesson_id',
      reportKind: 'tutoring',
      roomOf,
      both: true,
      known: async (id) => {
        const l = await lessonOf(db, id);
        return l ? [l.tutor_id, l.learner_id] : [];
      },
      at: async (req, reply, hosting) => {
        const r = await lesson(req, reply, hosting);
        return r && { userId: r.m.id, ageChecked: Boolean(r.m.age_checked_at), id: r.l.id, hostId: r.l.tutor_id, title: r.o.title, minutes: r.l.minutes, starts_at: r.l.starts_at, started_at: r.l.started_at, ended_at: r.l.ended_at, cancelled_at: r.l.cancelled_at };
      },
      age: AGE,
      mayEnter: async () => null,
      opened: async (r) => void (await tell(ctx, db, 'tutoring-live', (await lessonOf(db, r.id))!, 'learner')),
    });
    app.post<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/tutoring/offers/:id/report', async (req, reply) => {
      const r = await offer(req, reply);
      return r ? report({ userId: r.m.id, hostId: r.o.tutor_id, id: null, about: r.o.id }, req.body, reply) : reply;
    });
  };
}

/** Received: the learner now has the days of registers/orders.v1.json kind session to say something was wrong. */
async function deliver(tx: Db, now: Date, orderId: string): Promise<boolean> {
  if (!(await recordStep(tx, now, orderId, 'delivered', 'yuhshi', null))) return false;
  await tx.query('UPDATE market_orders SET review_until = $2 WHERE id = $1', [orderId, new Date(now.getTime() + orderKind('session').reviewWindowDays * DAY).toISOString()]);
  return true;
}

/** Every minute: reminders to both, lessons that happened are received, those that didn't are paid back, kept times nobody paid for go. */
export async function sweepTutoring(ctx: AppContext): Promise<{ reminded: number; received: number; back: number }> {
  const now = ctx.now();
  const { db } = ctx;
  let reminded = 0;
  let received = 0;
  let back = 0;
  const until = new Date(now.getTime() + Math.max(...E.reminders.map((r) => r.minutesBefore)) * MIN).toISOString();
  for (const l of await db.query<Lesson>('SELECT * FROM tutor_lessons WHERE booked_at IS NOT NULL AND cancelled_at IS NULL AND started_at IS NULL AND starts_at > $1 AND starts_at <= $2', [now.toISOString(), until])) {
    const due = remindersDue({ startsAt: new Date(l.starts_at), now, sent: l.reminded });
    if (!due.length) continue;
    const near = E.reminders.find((x) => x.id === due[0])!.minutesBefore;
    await db.query('UPDATE tutor_lessons SET reminded = $2 WHERE id = $1', [l.id, [...new Set([...l.reminded, ...E.reminders.filter((x) => x.minutesBefore >= near).map((x) => x.id)])]]);
    for (const to of ['tutor', 'learner'] as const) if (await tell(ctx, db, 'tutoring-reminder', l, to)) reminded++;
  }
  const rows = await db.query<Lesson & { blocked: boolean }>(
    `SELECT l.*, EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = l.tutor_id AND b.blocked_id = l.learner_id) OR (b.blocker_id = l.learner_id AND b.blocked_id = l.tutor_id)) AS blocked
       FROM tutor_lessons l LEFT JOIN market_orders o ON o.id = l.order_id
      WHERE l.booked_at IS NOT NULL AND (o.step = 'paid' AND o.money = 'held' OR l.order_id IS NULL AND l.cancelled_at IS NULL AND l.started_at IS NULL AND l.starts_at > $1) ORDER BY l.starts_at LIMIT 1000`,
    [new Date(now.getTime() - PAST).toISOString()],
  );
  for (const row of rows) {
    const ended = Boolean(row.ended_at) || now > overAt(row);
    // A block before it starts takes the lesson away, whoever blocked; nobody is told that.
    const lost = row.blocked && !row.started_at && !row.cancelled_at;
    if (!lost && !row.order_id) continue;
    if (!lost && !row.cancelled_at && !ended) continue;
    await db.transaction(async (tx) => {
      const l = (await lessonOf(tx, row.id, true))!;
      if (lost || (ended && !l.started_at && !l.cancelled_at)) {
        if (l.cancelled_at || l.started_at) return;
        await cancel(ctx, tx, l, 'yuhshi', true);
        back += 1;
      } else if (l.cancelled_at && l.order_id) {
        if (await cancelOrder(tx, now, l.order_id, 'yuhshi', null, 'buyer')) back += 1;
      } else if (l.order_id && (await deliver(tx, now, l.order_id))) received += 1;
    });
  }
  // A time kept while someone paid, long after any payment could still arrive.
  await db.query('DELETE FROM tutor_lessons WHERE booked_at IS NULL AND held_until < $1', [new Date(now.getTime() - DAY).toISOString()]);
  await db.query('DELETE FROM tutor_lessons WHERE starts_at < $1', [new Date(now.getTime() - T.keepDays * DAY).toISOString()]);
  return { reminded, received, back };
}
