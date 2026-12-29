/**
 * YuhWork (Services) on the server (registers/work.v1.json; Orders and Delivery Framework, L18). A person at YuhShi
 * checks every service. Someone asks for a quote; the seller answers with a price, days, changes and up to 5 stages;
 * each stage that is paid becomes its own order (../market/orders.ts), so held money, the 7-day review, problems and
 * appeals work as everywhere else. Everything about the work stays inside it: contact details, outside links and payment
 * details are refused, and nobody but its two people can open it, except a reviewer settling its problem or report.
 */
import { ruleIn, violate } from '../violations';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { languageByCode, orderKind, reportReason } from '@yuhshi/registers';
import { market } from '@yuhshi/registers/market';
import { findMatches } from '@yuhshi/registers/find';
import { codeLength, isCode, newCode } from '@yuhshi/registers/links';
import { changeDays, isWorkCategory, quoteProblem, work as W, workKept, workShare, type QuoteStage } from '@yuhshi/registers/work';
import { cleanRebuild, decode, sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { serveStored } from '../large-files';
import { mimeOf } from '../market/item-files';
import { readLang, sayIn, type Words } from '../market/words';
import { answerProblem, cancelOrder, orderById, placePaidOrder, receive, recordStep, sellerFull, type Order } from '../market/orders';
import { inspect, sizeProblem } from '../pictures';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { anyHarmful, checksOf, CHECKING_WORDS, HARMFUL_WORDS } from '../market/file-check';
import { joinFile, keepPiece, type WorkFile } from '../work/files';
import { pausedForReview } from './exchanges';
import { notify } from './notifications';
import { decidePhoto } from './photos';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

const DAY = 86_400_000;
const PIECE = market.files.pieceBytes;
const L = W.service;
const Q = W.quote;
const KIND = 'listing-preview' as const;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const later = (from: Date, days: number) => new Date(from.getTime() + days * DAY);

type Live = { category: string; title: string; about: string; languages: string[]; pictures: string[]; from_price: number | null; days: number | null };
type Service = Live & { id: string; owner_id: string; code: string; state: 'draft' | 'waiting' | 'listed' | 'declined' | 'removed'; decline_reason: string | null; live: Live | null; paused_at: string | Date | null; taken_down_at: string | Date | null };
type Picture = { id: string; service_id: string; status: string; storage_key: string; sizes: string; width: number; height: number };
export type Job = {
  id: string; service_id: string; buyer_id: string; seller_id: string; title: string; category: string; brief: string; wanted_days: number | null; budget: number | null; state: 'asked' | 'quoted' | 'agreed' | 'done' | 'closed'; closed_why: string | null;
  quote_note: string | null; quote_until: string | Date | null; buyer_new: boolean; seller_new: boolean; moved_at: string | Date; created_at: string | Date;
};
export type Stage = { id: string; job_id: string; n: number; title: string; what: string; amount: number; days: number; revisions: number; revisions_used: number; order_id: string | null; due_at: string | Date | null; started_at: string | Date | null; late_at: string | Date | null; new_due_at: string | Date | null; cancel_asked: string | null };
type Delivery = { id: string; stage_id: string; n: number; words: string; changes: string | null; at: string | Date };
type Member = { id: string; age_checked_at: string | Date | null; languages: string[] };

const LIVE: ReadonlyArray<keyof Live> = ['category', 'title', 'about', 'languages', 'pictures', 'from_price', 'days'];
const workingCopy = (s: Service): Live => Object.fromEntries(LIVE.map((k) => [k, s[k]])) as unknown as Live;
/** People see a service while it is approved, not hidden or taken down, and its seller passed the checks. */
export const SHOWN = "s.live IS NOT NULL AND s.paused_at IS NULL AND s.taken_down_at IS NULL AND s.state <> 'removed' AND EXISTS (SELECT 1 FROM market_sellers m WHERE m.user_id = s.owner_id AND m.approved_at IS NOT NULL AND m.paused_at IS NULL)";
const CLEAR = 'can’t share phone numbers, addresses, other apps, links or payment details. Everything stays in the order.';
const FINISHED = ['received', 'paid-out'];

const serviceOf = async (db: Db, idOrCode: string): Promise<Service | null> => (await db.query<Service>(`SELECT * FROM work_services WHERE ${isCode(idOrCode) ? 'code = lower($1)' : 'id = $1'} AND state <> 'removed'`, [idOrCode]))[0] ?? null;
const stagesOf = (db: Db, jobId: string) => db.query<Stage>('SELECT * FROM work_stages WHERE job_id = $1 ORDER BY n', [jobId]);

/**
 * One line of time for the work, and a notice to the other person: once, until they have looked, so ten short messages
 * never ring ten times.
 */
export async function moved(db: Db, now: Date, j: Pick<Job, 'id' | 'buyer_id' | 'seller_id'>, by: string | null, o: { event?: string; words?: string }): Promise<void> {
  await db.query('INSERT INTO work_notes (id, job_id, user_id, event, words, at) VALUES ($1, $2, $3, $4, $5, $6)', [newId('workNote', now.getTime()), j.id, by, o.event ?? null, o.words ?? '', now.toISOString()]);
  const fresh = (await db.query<Job>('SELECT * FROM work_jobs WHERE id = $1', [j.id]))[0]!;
  for (const [userId, isNew] of [[j.buyer_id, fresh.buyer_new], [j.seller_id, fresh.seller_new]] as const) {
    if (userId === by) continue;
    if (o.event || !isNew) await notify(db, { userId, kind: 'work-moved', subject: j.id, actorId: by, now });
  }
  await db.query('UPDATE work_jobs SET moved_at = $2, buyer_new = buyer_new OR $3, seller_new = seller_new OR $4 WHERE id = $1', [j.id, now.toISOString(), by !== j.buyer_id, by !== j.seller_id]);
}

/** Asks a seller for a quote: from their service, or from a project they answered (registers/talent.v1.json). */
export async function newJob(tx: Db, now: Date, o: { service: { id: string; ownerId: string; title: string; category: string }; buyerId: string; brief: string; wantedDays: number | null; budget: number | null }): Promise<string> {
  const id = newId('workJob', now.getTime());
  await tx.query('INSERT INTO work_jobs (id, service_id, buyer_id, seller_id, title, category, brief, wanted_days, budget, moved_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)', [id, o.service.id, o.buyerId, o.service.ownerId, o.service.title, o.service.category, o.brief, o.wantedDays, o.budget, now.toISOString()]);
  await moved(tx, now, { id, buyer_id: o.buyerId, seller_id: o.service.ownerId }, o.buyerId, { event: 'asked' });
  return id;
}
/** Quotes someone is waiting for. */
export const openAsks = async (db: Db, userId: string): Promise<number> => Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM work_jobs WHERE buyer_id = $1 AND state IN ('asked', 'quoted')", [userId]))[0]!.n);

// ---- The money doors (session M5's pay.ts and entitlements.ts) ----

/** What the checkout is told for one stage: only its buyer, only the next one, and only while the quote stands. Null: not now. */
export async function stagePrice(db: Db, stageId: string, buyerId: string, now: Date): Promise<{ amount: number; currency: string; title: string; option: string; sellerId: string; sellerGets: number; sellerShare: number } | null> {
  const s = (await db.query<Stage>('SELECT * FROM work_stages WHERE id = $1', [stageId]))[0];
  const j = s && (await db.query<Job>('SELECT * FROM work_jobs WHERE id = $1 AND buyer_id = $2', [s.job_id, buyerId]))[0];
  if (!s || !j || s.order_id) return null;
  const all = await stagesOf(db, j.id);
  if (all.find((x) => !x.order_id)?.id !== s.id) return null;
  if (s.n === 1) {
    if (j.state !== 'quoted' || !j.quote_until || new Date(j.quote_until) <= now) return null;
    if (await sellerFull(db, j.seller_id)) return null;
  } else {
    const before = all[s.n - 2]!;
    const o = before.order_id ? await orderById(db, before.order_id) : null;
    if (j.state !== 'agreed' || !o || !FINISHED.includes(o.step)) return null;
  }
  const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [j.seller_id]))[0]?.plan ?? 'free';
  return { amount: s.amount, currency: Q.currency, title: j.title, option: s.title, sellerId: j.seller_id, sellerGets: workKept(s.amount, plan), sellerShare: workShare(plan) };
}
/** A paid stage: its order is made once for each payment, the seller's quote counts as accepting it, and its days start now. */
export async function fulfilStage(ctx: AppContext, p: { userId: string; stageId: string; amount: number; currency: string; paymentRef: string; sellerGets?: number }): Promise<Order> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const again = (await tx.query<Order>('SELECT * FROM market_orders WHERE payment_ref = $1', [p.paymentRef]))[0];
    if (again) return again;
    const s = (await tx.query<Stage>('SELECT * FROM work_stages WHERE id = $1 FOR UPDATE', [p.stageId]))[0];
    const price = s && (await stagePrice(tx, s.id, p.userId, now));
    if (!s || !price) throw new Error('This stage can’t be paid now');
    const j = (await tx.query<Job>('SELECT * FROM work_jobs WHERE id = $1', [s.job_id]))[0]!;
    const { order } = await placePaidOrder(tx, now, { kind: 'service', subjectId: s.id, buyerId: p.userId, sellerId: j.seller_id, title: s.title && s.title !== j.title ? `${j.title}: ${s.title}` : j.title, way: 'once', terms: null, amount: p.amount, currency: p.currency, sellerGets: p.sellerGets ?? price.sellerGets, paymentRef: p.paymentRef });
    await recordStep(tx, now, order.id, 'accepted', 'seller', j.seller_id);
    await tx.query('UPDATE work_stages SET order_id = $2, due_at = $3 WHERE id = $1', [s.id, order.id, later(now, s.days).toISOString()]);
    await tx.query("UPDATE work_jobs SET state = 'agreed', quote_until = NULL WHERE id = $1", [j.id]);
    await moved(tx, now, j, p.userId, { event: 'paid', words: s.title });
    return (await orderById(tx, order.id))!;
  });
}

/** Every few minutes: dates that passed are said, quotes and questions that ran out close, pictures left Checking are looked at again. */
export async function sweepWork(ctx: AppContext): Promise<{ late: number; closed: number; done: number; scanned: number }> {
  const now = ctx.now();
  const out = { late: 0, closed: 0, done: 0, scanned: 0 };
  for (const s of await ctx.db.query<Stage>("SELECT w.* FROM work_stages w JOIN market_orders o ON o.id = w.order_id WHERE w.late_at IS NULL AND w.due_at <= $1 AND o.step IN ('accepted', 'in-progress') LIMIT 200", [now.toISOString()])) {
    await ctx.db.transaction(async (tx) => {
      await tx.query('UPDATE work_stages SET late_at = $2 WHERE id = $1', [s.id, now.toISOString()]);
      // Late is a step beside the others: the work itself stays where it is.
      await tx.query("INSERT INTO market_order_steps (order_id, step, by_who, at) VALUES ($1, 'late', 'yuhshi', $2) ON CONFLICT DO NOTHING", [s.order_id, now.toISOString()]);
      await moved(tx, now, (await tx.query<Job>('SELECT * FROM work_jobs WHERE id = $1', [s.job_id]))[0]!, null, { event: 'late', words: s.title });
    });
    out.late += 1;
  }
  for (const j of await ctx.db.query<Job>("SELECT * FROM work_jobs WHERE (state = 'quoted' AND quote_until <= $1) OR (state = 'asked' AND created_at <= $2) LIMIT 200", [now.toISOString(), later(now, -W.ask.answerDays).toISOString()])) {
    await close(ctx.db, now, j, null, j.state === 'quoted' ? 'quote-ended' : 'no-answer');
    out.closed += 1;
  }
  // The last stage was received (by hand or at the end of its review days), or its money went back: the work has ended.
  for (const j of await ctx.db.query<Job>("SELECT * FROM work_jobs WHERE state = 'agreed' ORDER BY moved_at LIMIT 500")) if (await settle(ctx.db, now, j)) out.done += 1;
  const scanner = ctx.providers.imageScan ?? new TestImageScanner();
  for (const p of await ctx.db.query<Picture & { owner_id: string }>("SELECT p.*, s.owner_id FROM work_pictures p JOIN work_services s ON s.id = p.service_id WHERE p.status = 'checking' ORDER BY p.created_at LIMIT 20")) {
    const file = await ctx.files.get(`${p.storage_key}in`);
    if (file && (await scanPicture(ctx, scanner, p, p.owner_id, file.bytes)) !== 'checking') out.scanned += 1;
  }
  return out;
}
async function close(db: Db, now: Date, j: Job, by: string | null, why: string): Promise<void> {
  await db.transaction(async (tx) => {
    const done = await tx.query("UPDATE work_jobs SET state = 'closed', closed_why = $2, quote_until = NULL WHERE id = $1 AND state NOT IN ('done', 'closed') RETURNING id", [j.id, why]);
    if (done.length) await moved(tx, now, j, by, { event: `closed-${why}` });
  });
}
/** Ends the work when nothing is left to do in it. */
async function settle(db: Db, now: Date, j: Job): Promise<boolean> {
  const stages = await stagesOf(db, j.id);
  const orders = await Promise.all(stages.map((s) => (s.order_id ? orderById(db, s.order_id) : null)));
  if (orders.some((o) => o && (o.money === 'refund' || o.money === 'refunded'))) {
    await close(db, now, j, null, 'refunded');
    return true;
  }
  if (!orders.length || !orders.every((o) => o && FINISHED.includes(o.step))) return false;
  await db.transaction(async (tx) => {
    const done = await tx.query("UPDATE work_jobs SET state = 'done' WHERE id = $1 AND state = 'agreed' RETURNING id", [j.id]);
    if (done.length) await moved(tx, now, j, null, { event: 'done' });
  });
  return true;
}

async function scanPicture(ctx: AppContext, scanner: ImageScanner, p: Picture, ownerId: string, raw: Uint8Array): Promise<string> {
  let labels: ImageLabel[];
  const seen = inspect(raw);
  if (!seen.ok) return 'refused';
  try {
    labels = await scanner.scan({ original: raw, pixels: await decode(raw, seen.type), about: { use: 'listing', place: 'work_pictures', id: p.id, ownerId } });
  } catch {
    return 'checking';
  }
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    const key = `evidence/${ownerId}/${p.id}`;
    await ctx.files.put(key, raw, 'application/octet-stream');
    await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, $3, 'escalated', $4, $5, $6, $7, $7)", [newId('photo'), ownerId, KIND, key, raw.length, d.rule, ctx.now().toISOString()]);
  }
  if (d.status === 'escalated' || d.status === 'refused') for (const s of p.sizes.split(',')) await ctx.files.remove(`${p.storage_key}${s}.webp`);
  await ctx.files.remove(`${p.storage_key}in`);
  await ctx.db.query('UPDATE work_pictures SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.status === 'held' ? d.rule : null]);
  return d.status;
}

/** Everything in one piece of work, as one of its two people sees it. Only the seller sees what they get. */
async function jobView(ctx: AppContext, j: Job, viewerId: string) {
  const { db } = ctx;
  const now = ctx.now();
  const buyer = j.buyer_id === viewerId;
  const stages = await stagesOf(db, j.id);
  const who = await people(db, [j.buyer_id, j.seller_id], now);
  const files = await db.query<WorkFile>('SELECT * FROM work_files WHERE job_id = $1 ORDER BY created_at', [j.id]);
  const deliveries = await db.query<Delivery>('SELECT d.* FROM work_deliveries d JOIN work_stages s ON s.id = d.stage_id WHERE s.job_id = $1 ORDER BY d.at', [j.id]);
  const notes = await db.query<{ id: string; user_id: string | null; event: string | null; words: string; at: string | Date }>('SELECT * FROM work_notes WHERE job_id = $1 ORDER BY at DESC, id DESC LIMIT 200', [j.id]);
  const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [j.seller_id]))[0]?.plan ?? 'free';
  const checkOf = await checksOf(ctx, files.map((f) => f.storage_key));
  const fileView = (f: WorkFile) => ({ id: f.id, name: f.name, bytes: Number(f.bytes), ext: f.ext, check: checkOf(f.storage_key) });
  const next = stages.find((s) => !s.order_id);
  const orders = new Map(await Promise.all(stages.filter((s) => s.order_id).map(async (s) => [s.id, await orderById(db, s.order_id!)] as const)));
  return {
    id: j.id, serviceId: j.service_id, title: j.title, category: j.category, brief: j.brief, wantedDays: j.wanted_days, budget: j.budget, currency: Q.currency, state: j.state, closedWhy: j.closed_why, role: buyer ? ('buyer' as const) : ('seller' as const),
    other: who.get(buyer ? j.seller_id : j.buyer_id) ?? null, quoteNote: j.quote_note, quoteUntil: iso(j.quote_until), at: iso(j.created_at), briefFiles: files.filter((f) => f.with_brief).map(fileView),
    drafts: files.filter((f) => !f.with_brief && !f.delivery_id && f.owner_id === viewerId).map(fileView), closedToWords: (await blockedWith(db, viewerId)).has(buyer ? j.seller_id : j.buyer_id) || ((j.state === 'done' || j.state === 'closed') && now.getTime() - new Date(j.moved_at).getTime() > 30 * DAY),
    stages: stages.map((s) => {
      const o = orders.get(s.id) ?? null;
      return {
        id: s.id, n: s.n, title: s.title, what: s.what, amount: s.amount, days: s.days, revisions: s.revisions, revisionsLeft: s.revisions - s.revisions_used, ...(buyer ? {} : { youGet: o?.seller_gets ?? workKept(s.amount, plan) }),
        orderId: s.order_id, number: o?.number ?? null, step: o ? o.step : null, money: o?.money ?? null, dueAt: iso(s.due_at), late: Boolean(s.late_at) && Boolean(o) && ['accepted', 'in-progress'].includes(o!.step), newDueAt: iso(s.new_due_at), cancelAsked: s.cancel_asked, reviewUntil: iso(o?.review_until ?? null),
        // The next stage is paid only once the one before it was received.
        payable: buyer && next?.id === s.id && (s.n === 1 ? j.state === 'quoted' : j.state === 'agreed' && FINISHED.includes(orders.get(stages[s.n - 2]!.id)?.step ?? '')),
        deliveries: deliveries.filter((d) => d.stage_id === s.id).map((d) => ({ id: d.id, n: d.n, words: d.words, changes: d.changes, at: iso(d.at), files: files.filter((f) => f.delivery_id === d.id).map(fileView) })),
      };
    }),
    notes: notes.reverse().map((n) => ({ id: n.id, mine: n.user_id === viewerId, by: n.user_id === null ? null : n.user_id === j.buyer_id ? ('buyer' as const) : ('seller' as const), event: n.event, words: n.words, at: iso(n.at) })),
  };
}

export function workModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    app.addContentTypeParser('application/x-yuhshi-piece', { parseAs: 'buffer', bodyLimit: PIECE + 1024 }, (_req, body, done) => done(null, body));
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at, languages FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    async function cards(rows: Service[], m: Member) {
      const by = await people(ctx.db, [...new Set(rows.map((s) => s.owner_id))], ctx.now());
      const shown = new Set((await ctx.db.query<{ id: string }>("SELECT id FROM work_pictures WHERE service_id = ANY($1) AND status = 'shown'", [rows.map((s) => s.id)])).map((p) => p.id));
      const checked = new Set((await ctx.db.query<{ user_id: string }>('SELECT user_id FROM market_sellers WHERE user_id = ANY($1) AND identity_at IS NOT NULL AND approved_at IS NOT NULL AND paused_at IS NULL', [rows.map((s) => s.owner_id)])).map((s) => s.user_id));
      return rows.map((s) => {
        const v = s.live!;
        return { id: s.id, code: s.code, category: v.category, title: v.title, line: [...v.about.replace(/\s+/g, ' ')].slice(0, 160).join(''), from: v.from_price, days: v.days, currency: Q.currency, languages: v.languages, picture: v.pictures.find((p) => shown.has(p)) ?? null, person: by.get(s.owner_id) ?? null, verified: checked.has(s.owner_id), mine: s.owner_id === m.id };
      });
    }

    // ---- Looking ----
    app.get<{ Querystring: { category?: string; q?: string; after?: string; seller?: string } }>('/v1/work', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(ctx.db, m.id);
      const q = String(req.query.q ?? '').trim().slice(0, 100);
      let rows = (await ctx.db.query<Service>(`SELECT s.* FROM work_services s WHERE ${SHOWN} ORDER BY s.listed_at DESC, s.id DESC LIMIT 2000`)).filter((s) => !blocked.has(s.owner_id));
      if (req.query.category) rows = rows.filter((s) => s.live!.category === req.query.category);
      // One person's own, for their shop.
      if (req.query.seller) rows = rows.filter((s) => s.owner_id === req.query.seller);
      if (q) {
        const by = await people(ctx.db, [...new Set(rows.map((s) => s.owner_id))], ctx.now());
        rows = findMatches(rows, q, { name: (s) => s.live!.title, also: (s) => { const c = W.categories.find((x) => x.id === s.live!.category); return [c?.label.en, ...(c?.search ?? []), by.get(s.owner_id)?.displayName, by.get(s.owner_id)?.username]; } });
      } else {
        const mine = (s: Service) => (s.live!.languages.some((l) => m.languages.includes(l)) ? 1 : 0);
        rows = rows.map((s, i) => ({ s, i })).sort((a, b) => mine(b.s) - mine(a.s) || a.i - b.i).map((x) => x.s);
      }
      const from = req.query.after ? rows.findIndex((s) => s.id === req.query.after) + 1 : 0;
      const busy = (await ctx.db.query('SELECT 1 FROM work_jobs WHERE buyer_id = $1 OR seller_id = $1 LIMIT 1', [m.id])).length > 0;
      const offers = (await ctx.db.query("SELECT 1 FROM work_services WHERE owner_id = $1 AND state <> 'removed' LIMIT 1", [m.id])).length > 0;
      return reply.send({ ok: true, items: await cards(rows.slice(from, from + 24), m), more: rows.length > from + 24, yours: busy, offers });
    });
    const isShown = async (id: string) => (await ctx.db.query(`SELECT 1 FROM work_services s WHERE s.id = $1 AND ${SHOWN}`, [id])).length > 0;
    async function open(id: string, m: Member): Promise<Service | null> {
      const s = await serviceOf(ctx.db, id);
      if (!s?.live) return null;
      if (s.owner_id === m.id) return s;
      return !(await blockedWith(ctx.db, m.id)).has(s.owner_id) && (await isShown(s.id)) ? s : null;
    }
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/work/services/:id/translate', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const s = await open(req.params.id, m);
      if (!s) return fail(reply, 'notFound', 'This service isn’t available.');
      return reply.send({ ok: true, said: await sayIn(ctx, m.id, to, [{ id: s.id, kind: 'market-listings', owner: s.owner_id, texts: { title: s.live!.title, about: s.live!.about } }]) });
    });
    app.get<{ Params: { id: string } }>('/v1/work/services/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await open(req.params.id, m);
      if (!s) return fail(reply, 'notFound', 'This service isn’t available.');
      const pics = await ctx.db.query<Picture>("SELECT * FROM work_pictures WHERE id = ANY($1) AND status = 'shown'", [s.live!.pictures]);
      const openJob = (await ctx.db.query<{ id: string }>("SELECT id FROM work_jobs WHERE service_id = $1 AND buyer_id = $2 AND state IN ('asked', 'quoted', 'agreed') ORDER BY created_at DESC LIMIT 1", [s.id, m.id]))[0]?.id ?? null;
      return reply.send({ ok: true, service: { ...(await cards([s], m))[0]!, about: s.live!.about, shown: await isShown(s.id), pictures: s.live!.pictures.map((id) => pics.find((p) => p.id === id)).filter((p): p is Picture => !!p).map((p) => ({ id: p.id, width: p.width, height: p.height })), openJob } });
    });
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/work/services/:id/pictures/:pid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await serviceOf(ctx.db, req.params.id);
      const own = s?.owner_id === m.id;
      const p = s && (await ctx.db.query<Picture>(`SELECT * FROM work_pictures WHERE id = $1 AND service_id = $2 AND ${own ? "status NOT IN ('escalated', 'refused')" : "status = 'shown'"}`, [req.params.pid, s.id]))[0];
      const file = p && (own || s.live?.pictures.includes(p.id)) ? await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), Number(req.query.w) || 640)}.webp`) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('cache-control', 'private, max-age=3600').send(Buffer.from(file.bytes));
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown } }>('/v1/work/services/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await open(req.params.id, m);
      if (!s) return fail(reply, 'notFound', 'This service isn’t available.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      if (s.owner_id === m.id) return fail(reply, 'invalid', 'You can’t report yourself.');
      const reportId = newId('report');
      await ctx.db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'work-service', $4, $5, NULL, $6, $7)", [reportId, m.id, s.owner_id, s.id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- Asking ----
    app.post<{ Params: { id: string }; Body: { brief?: unknown; wantedDays?: unknown; budget?: unknown } }>('/v1/work/services/:id/ask', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Work between people on YuhShi is for adults.');
      const s = await open(req.params.id, m);
      if (!s || !(await isShown(s.id))) return fail(reply, 'notFound', 'This service isn’t available.');
      if (s.owner_id === m.id) return fail(reply, 'invalid', 'This is your own service.');
      if (await pausedForReview(ctx.db, m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.');
      const brief = cleanText(req.body?.brief, W.ask.briefMax);
      if (brief.length < W.ask.briefMin) return fail(reply, 'invalid', 'Say a little more, so they can give you a fair price.', { field: 'brief' });
      if (brief.length > W.ask.briefMax) return fail(reply, 'invalid', `Keep it under ${W.ask.briefMax} characters.`, { field: 'brief' });
      if (offPlatform(brief)) return fail(reply, 'invalid', `What you need ${CLEAR}`, { field: 'brief' });
      const days = req.body?.wantedDays == null ? null : Number(req.body.wantedDays);
      if (days !== null && !W.ask.wantedDays.includes(days)) return fail(reply, 'invalid', 'Choose when you need it.', { field: 'wantedDays' });
      const budget = req.body?.budget == null ? null : Number(req.body.budget);
      if (budget !== null && (!Number.isInteger(budget) || budget < Q.minCents || budget > Q.maxCents * Q.maxStages)) return fail(reply, 'invalid', `Write an amount of $${Q.minCents / 100} or more, or leave it empty.`, { field: 'budget' });
      if ((await openAsks(ctx.db, m.id)) >= W.ask.openAsks) return fail(reply, 'rateLimited', `You can wait for ${W.ask.openAsks} quotes at a time. Close one first.`);
      const id = await ctx.db.transaction((tx) => newJob(tx, ctx.now(), { service: { id: s.id, ownerId: s.owner_id, title: s.live!.title, category: s.live!.category }, buyerId: m.id, brief, wantedDays: days, budget }));
      reply.status(201);
      return reply.send({ ok: true, jobId: id });
    });

    // ---- Your work ----
    app.get<{ Querystring: { as?: string } }>('/v1/work/jobs', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const selling = req.query.as === 'seller';
      const rows = await ctx.db.query<Job & { step: string | null; late: boolean }>(
        `SELECT j.*, x.step, coalesce(x.late_at IS NOT NULL AND x.step IN ('accepted', 'in-progress'), false) AS late FROM work_jobs j
         LEFT JOIN LATERAL (SELECT o.step, s.late_at FROM work_stages s JOIN market_orders o ON o.id = s.order_id WHERE s.job_id = j.id ORDER BY s.n DESC LIMIT 1) x ON true
         WHERE j.${selling ? 'seller_id' : 'buyer_id'} = $1 ORDER BY (j.state IN ('done', 'closed')), j.moved_at DESC LIMIT 200`,
        [m.id],
      );
      const by = await people(ctx.db, [...new Set(rows.map((j) => (selling ? j.buyer_id : j.seller_id)))], ctx.now());
      return reply.send({ ok: true, jobs: rows.map((j) => ({ id: j.id, title: j.title, category: j.category, state: j.state, closedWhy: j.closed_why, step: j.step, late: j.late, role: selling ? 'seller' : 'buyer', other: by.get(selling ? j.buyer_id : j.seller_id) ?? null, movedAt: iso(j.moved_at), isNew: selling ? j.seller_new : j.buyer_new })) });
    });
    /** One of its two people, by the work's own id or by a stage's (an order points to its stage). */
    async function part(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; j: Job; buyer: boolean } | null> {
      const m = await who(req, reply);
      if (!m) return null;
      const id = (req.params as { id: string }).id;
      const j = (await ctx.db.query<Job>('SELECT * FROM work_jobs WHERE (id = $1 OR id = (SELECT job_id FROM work_stages WHERE id = $1)) AND (buyer_id = $2 OR seller_id = $2)', [id, m.id]))[0];
      if (!j) return fail(reply, 'notFound', 'This work isn’t here.'), null;
      return { m, j, buyer: j.buyer_id === m.id };
    }
    const sendJob = async (reply: FastifyReply, id: string, m: Member) => reply.send({ ok: true, job: await jobView(ctx, (await ctx.db.query<Job>('SELECT * FROM work_jobs WHERE id = $1', [id]))[0]!, m.id) });
    type JobReq = { Params: { id: string }; Body: Record<string, unknown> | undefined };

    app.get<{ Params: { id: string } }>('/v1/work/jobs/:id', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      if (x.j.state === 'agreed') await settle(ctx.db, ctx.now(), x.j);
      await ctx.db.query(`UPDATE work_jobs SET ${x.buyer ? 'buyer_new' : 'seller_new'} = false WHERE id = $1`, [x.j.id]);
      return sendJob(reply, x.j.id, x.m);
    });
    // What the other person wrote in this work, in the reader's language. What they agreed on is always the original.
    app.post<JobReq>('/v1/work/jobs/:id/translate', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const { j } = x;
      const notes = await ctx.db.query<{ id: string; user_id: string; words: string }>("SELECT id, user_id, words FROM work_notes WHERE job_id = $1 AND event IS NULL AND user_id IS NOT NULL AND user_id <> $2 AND words <> '' ORDER BY at DESC, id DESC LIMIT 20", [j.id, x.m.id]);
      const stages = await ctx.db.query<{ id: string; title: string; what: string }>('SELECT id, title, what FROM work_stages WHERE job_id = $1 ORDER BY n', [j.id]);
      const handed = await ctx.db.query<{ id: string; words: string; changes: string | null }>('SELECT d.id, d.words, d.changes FROM work_deliveries d JOIN work_stages s ON s.id = d.stage_id WHERE s.job_id = $1 ORDER BY d.at DESC LIMIT 10', [j.id]);
      const groups: Words[] = [
        { id: j.id, kind: 'messages', owner: j.buyer_id, texts: { brief: j.brief } },
        { id: `${j.id}-quote`, kind: 'messages', owner: j.seller_id, texts: { note: j.quote_note } },
        ...stages.map((s) => ({ id: s.id, kind: 'messages' as const, owner: j.seller_id, texts: { title: stages.length > 1 ? s.title : null, what: s.what } })),
        ...handed.map((d) => ({ id: d.id, kind: 'messages' as const, owner: j.seller_id, texts: { words: d.words } })),
        ...handed.map((d) => ({ id: `${d.id}-changes`, kind: 'messages' as const, owner: j.buyer_id, texts: { changes: d.changes } })),
        ...notes.map((n) => ({ id: n.id, kind: 'messages' as const, owner: n.user_id, texts: { words: n.words } })),
      ];
      return reply.send({ ok: true, said: await sayIn(ctx, x.m.id, to, groups) });
    });
    app.post<JobReq>('/v1/work/jobs/:id/words', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      const words = cleanText(req.body?.words, W.talk.wordsMax);
      if (!words || words.length > W.talk.wordsMax) return fail(reply, 'invalid', `Write up to ${W.talk.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `Messages here ${CLEAR}`, { field: 'words' });
      if ((await jobView(ctx, x.j, x.m.id)).closedToWords) return fail(reply, 'conflict', 'This conversation is closed.');
      await moved(ctx.db, ctx.now(), x.j, x.m.id, { words });
      return sendJob(reply, x.j.id, x.m);
    });
    app.post<JobReq>('/v1/work/jobs/:id/report', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const reportId = newId('report');
      await ctx.db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'work-job', $4, $5, NULL, $6, $7)", [reportId, x.m.id, x.buyer ? x.j.seller_id : x.j.buyer_id, x.j.id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });
    /** Ends it while nothing is being worked on: a question, a quote, or the rest of the stages. Nothing more is paid. */
    app.post<JobReq>('/v1/work/jobs/:id/stop', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      const stages = await stagesOf(ctx.db, x.j.id);
      const last = [...stages].reverse().find((s) => s.order_id);
      const o = last ? await orderById(ctx.db, last.order_id!) : null;
      if (x.j.state === 'done' || x.j.state === 'closed') return fail(reply, 'conflict', 'This work has ended already.');
      if (o && !FINISHED.includes(o.step)) return fail(reply, 'conflict', 'A stage is still open. Finish or cancel it first.');
      await close(ctx.db, ctx.now(), x.j, x.m.id, x.buyer ? 'by-buyer' : 'by-seller');
      return sendJob(reply, x.j.id, x.m);
    });

    // Files, with the brief or for a delivery.
    app.post<{ Params: { id: string }; Querystring: { set?: string; n?: string }; Body: Buffer }>('/v1/work/jobs/:id/pieces', { bodyLimit: PIECE + 1024 }, async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      const why = await keepPiece(ctx, x.m.id, req.query, req.body);
      return why ? fail(reply, 'invalid', why, { field: 'files' }) : reply.send({ ok: true, n: Number(req.query.n) });
    });
    app.post<JobReq>('/v1/work/jobs/:id/files', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      if (x.j.state === 'done' || x.j.state === 'closed') return fail(reply, 'conflict', 'This work has ended already.');
      // The buyer's files explain what they need; the seller's wait beside the work until they deliver.
      const mine = Number((await ctx.db.query<{ n: string | number }>('SELECT count(*) AS n FROM work_files WHERE job_id = $1 AND owner_id = $2 AND delivery_id IS NULL', [x.j.id, x.m.id]))[0]!.n);
      if (mine >= W.delivery.maxFiles) return fail(reply, 'invalid', `You can add up to ${W.delivery.maxFiles} files. Put more in one zip.`, { field: 'files' });
      const r = await joinFile(ctx, scanner, { jobId: x.j.id, userId: x.m.id, set: req.body?.set, count: req.body?.count, name: req.body?.name, withBrief: x.buyer });
      if (!r.ok) return r.have ? reply.status(422).send({ ok: false, code: 'invalid', field: 'pieces', message: r.message, have: r.have }) : fail(reply, 'invalid', r.message, { field: 'files' });
      if (x.buyer) await moved(ctx.db, ctx.now(), x.j, x.m.id, { event: 'file' });
      return sendJob(reply, x.j.id, x.m);
    });
    app.delete<{ Params: { id: string; fid: string } }>('/v1/work/jobs/:id/files/:fid', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      // Only what hasn't been handed over: a delivery and the brief stay with the order as proof.
      const f = (await ctx.db.query<WorkFile>('DELETE FROM work_files WHERE id = $1 AND job_id = $2 AND owner_id = $3 AND delivery_id IS NULL AND NOT with_brief RETURNING *', [req.params.fid, x.j.id, x.m.id]))[0];
      if (f) await ctx.files.remove(f.storage_key);
      return sendJob(reply, x.j.id, x.m);
    });
    const giveFile = async (req: FastifyRequest, reply: FastifyReply, f: WorkFile | undefined) => {
      if (!f) return fail(reply, 'notFound', 'There is nothing here.');
      // Nobody at YuhShi looks at these first, so a file waits for its check before anyone opens it.
      const check = (await checksOf(ctx, [f.storage_key]))(f.storage_key);
      if (check === 'harmful') return fail(reply, 'forbidden', HARMFUL_WORDS);
      if (check === 'checking') return fail(reply, 'conflict', CHECKING_WORDS);
      reply.header('content-disposition', `attachment; filename="${encodeURIComponent(f.name)}"; filename*=UTF-8''${encodeURIComponent(f.name)}`).header('x-content-type-options', 'nosniff');
      return (await serveStored(req, reply, ctx.files, f.storage_key, mimeOf(f.ext))) ?? fail(reply, 'notFound', 'There is nothing here.');
    };
    app.get<{ Params: { id: string; fid: string } }>('/v1/work/jobs/:id/files/:fid', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      return giveFile(req, reply, (await ctx.db.query<WorkFile>('SELECT * FROM work_files WHERE id = $1 AND job_id = $2 AND (owner_id = $3 OR delivery_id IS NOT NULL OR with_brief)', [req.params.fid, x.j.id, x.m.id]))[0]);
    });

    // ---- The quote ----
    const sellerOf = async (id: string) => (await ctx.db.query<{ identity_at: unknown; payout_at: unknown; approved_at: unknown; asked_at: unknown; paused_at: unknown; paused_reason: string | null }>('SELECT * FROM market_sellers WHERE user_id = $1', [id]))[0] ?? null;
    app.post<JobReq>('/v1/work/jobs/:id/quote', async (req, reply) => {
      const x = await part(req, reply);
      if (!x) return reply;
      if (x.buyer) return fail(reply, 'forbidden', 'Only the person offering the service can send a quote.');
      if (x.j.state !== 'asked' && x.j.state !== 'quoted') return fail(reply, 'conflict', 'This work is already agreed or has ended.');
      const s = await sellerOf(x.m.id);
      if (!s?.approved_at || s.paused_at) return fail(reply, 'forbidden', 'Finish the seller checks before you send a quote.', { field: 'checks' });
      const given = Array.isArray(req.body?.stages) ? (req.body.stages as Record<string, unknown>[]) : [];
      const stages: QuoteStage[] = given.slice(0, 20).map((g) => ({ title: cleanText(g?.title, Q.stageTitleMax).replace(/\s+/g, ' '), what: cleanText(g?.what, Q.stageWhatMax), amount: Number(g?.amount), days: Number(g?.days), revisions: Number(g?.revisions) }));
      const p = quoteProblem(stages);
      if (p) return fail(reply, 'invalid', { stages: 'Add at least one stage, up to 5.', title: 'Give each stage a short name.', what: `Keep what you’ll do under ${Q.stageWhatMax} characters.`, amount: p.why === 'low' ? `The lowest price is $${Q.minCents / 100}.` : `A stage can cost up to $${Q.maxCents / 100}. Use more stages for bigger work.`, days: `Write how many days, 1 to ${Q.daysMax}.`, revisions: `Write how many rounds of changes, 0 to ${Q.revisionsMax}.` }[p.field], { field: `stages.${p.stage}.${p.field}` });
      const note = cleanText(req.body?.note, Q.noteMax);
      if (note.length > Q.noteMax) return fail(reply, 'invalid', `Keep the note under ${Q.noteMax} characters.`, { field: 'note' });
      if ([note, ...stages.flatMap((g) => [g.title, g.what])].some((t) => t && offPlatform(t))) return fail(reply, 'invalid', `A quote ${CLEAR}`, { field: 'note' });
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        // A new quote takes the place of the last one: nothing of it was paid.
        await tx.query('DELETE FROM work_stages WHERE job_id = $1 AND order_id IS NULL', [x.j.id]);
        for (const [i, g] of stages.entries()) await tx.query('INSERT INTO work_stages (id, job_id, n, title, what, amount, days, revisions) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [newId('workStage', now.getTime() + i), x.j.id, i + 1, g.title || x.j.title, g.what, g.amount, g.days, g.revisions]);
        await tx.query("UPDATE work_jobs SET state = 'quoted', quote_note = $2, quote_until = $3 WHERE id = $1", [x.j.id, note || null, later(now, Q.validDays).toISOString()]);
        await moved(tx, now, x.j, x.m.id, { event: 'quoted' });
      });
      return sendJob(reply, x.j.id, x.m);
    });

    // ---- A stage under way ----
    /** The stage with its order, locked, for one of its two people. */
    async function stage(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, only: 'buyer' | 'seller' | null): Promise<{ m: Member; j: Job; s: Stage; o: Order; buyer: boolean } | null> {
      const x = await part(req, reply);
      if (!x) return null;
      if (only && (only === 'buyer') !== x.buyer) return fail(reply, 'forbidden', 'This is for the other person in this work.'), null;
      const s = (await ctx.db.query<Stage>('SELECT * FROM work_stages WHERE id = $1 AND job_id = $2', [(req.params as { id: string }).id, x.j.id]))[0];
      const o = s?.order_id ? await orderById(ctx.db, s.order_id) : null;
      if (!s || !o) return fail(reply, 'conflict', 'This stage hasn’t started yet.'), null;
      return { ...x, s, o };
    }
    app.post<JobReq>('/v1/work/stages/:id/start', async (req, reply) => {
      const x = await stage(req, reply, 'seller');
      if (!x) return reply;
      if (x.o.step === 'accepted')
        await ctx.db.transaction(async (tx) => {
          await recordStep(tx, ctx.now(), x.o.id, 'in-progress', 'seller', x.m.id);
          await tx.query('UPDATE work_stages SET started_at = $2 WHERE id = $1', [x.s.id, ctx.now().toISOString()]);
          await moved(tx, ctx.now(), x.j, x.m.id, { event: 'started', words: x.s.title });
        });
      return sendJob(reply, x.j.id, x.m);
    });
    app.post<JobReq>('/v1/work/stages/:id/deliver', async (req, reply) => {
      const x = await stage(req, reply, 'seller');
      if (!x) return reply;
      const fixing = x.o.step === 'in-dispute' && !x.o.decision;
      if (!fixing && !['accepted', 'in-progress'].includes(x.o.step)) return fail(reply, 'conflict', 'This stage can’t be delivered now.');
      const words = cleanText(req.body?.words, W.delivery.wordsMax);
      if (words.length > W.delivery.wordsMax) return fail(reply, 'invalid', `Keep it under ${W.delivery.wordsMax} characters.`, { field: 'words' });
      if (words && offPlatform(words)) return fail(reply, 'invalid', `A delivery ${CLEAR}`, { field: 'words' });
      const files = await ctx.db.query<WorkFile>('SELECT * FROM work_files WHERE job_id = $1 AND owner_id = $2 AND delivery_id IS NULL AND NOT with_brief', [x.j.id, x.m.id]);
      if (await anyHarmful(ctx.db, files.map((f) => f.storage_key))) return fail(reply, 'invalid', 'YuhCheck found something harmful in a file. Take that file out before you deliver.', { field: 'files' });
      if (!files.length && words.length < 20) return fail(reply, 'invalid', 'Add the finished files, or write the work itself here.', { field: 'files' });
      const now = ctx.now();
      if (fixing) {
        const r = await answerProblem(ctx, x.o.id, x.m.id, { note: words || 'The work was delivered again.' });
        if (!r.ok) return fail(reply, r.code, r.message);
      }
      await ctx.db.transaction(async (tx) => {
        const n = Number((await tx.query<{ n: string | number }>('SELECT count(*) AS n FROM work_deliveries WHERE stage_id = $1', [x.s.id]))[0]!.n) + 1;
        const id = newId('workDelivery', now.getTime());
        await tx.query('INSERT INTO work_deliveries (id, stage_id, n, words, at) VALUES ($1, $2, $3, $4, $5)', [id, x.s.id, n, words, now.toISOString()]);
        await tx.query('UPDATE work_files SET delivery_id = $2 WHERE id = ANY($1)', [files.map((f) => f.id), id]);
        if (!fixing) {
          await recordStep(tx, now, x.o.id, 'in-progress', 'seller', x.m.id);
          // The first delivery is a step of the order; later rounds of changes only open its review days again.
          await recordStep(tx, now, x.o.id, 'delivered', 'seller', x.m.id);
          await tx.query("UPDATE market_orders SET step = 'delivered', review_until = $2, updated_at = $3 WHERE id = $1", [x.o.id, later(now, orderKind('service').reviewWindowDays).toISOString(), now.toISOString()]);
          await tx.query('UPDATE work_stages SET started_at = coalesce(started_at, $2), new_due_at = NULL, cancel_asked = NULL WHERE id = $1', [x.s.id, now.toISOString()]);
        }
        await moved(tx, now, x.j, x.m.id, { event: 'delivered', words: x.s.title });
      });
      return sendJob(reply, x.j.id, x.m);
    });
    app.post<JobReq>('/v1/work/stages/:id/changes', async (req, reply) => {
      const x = await stage(req, reply, 'buyer');
      if (!x) return reply;
      if (x.o.step !== 'delivered' || !x.o.review_until || new Date(x.o.review_until) <= ctx.now()) return fail(reply, 'conflict', 'Changes can be asked for after a delivery, while its review days run.');
      if (x.s.revisions_used >= x.s.revisions) return fail(reply, 'conflict', 'The rounds of changes in this quote are used up. You can still report a problem.');
      const words = cleanText(req.body?.words, W.delivery.changesMax);
      if (words.length < 5 || words.length > W.delivery.changesMax) return fail(reply, 'invalid', 'Say what should change.', { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', `What should change ${CLEAR}`, { field: 'words' });
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE work_deliveries SET changes = $2 WHERE stage_id = $1 AND n = (SELECT max(n) FROM work_deliveries WHERE stage_id = $1)', [x.s.id, words]);
        await tx.query('UPDATE work_stages SET revisions_used = revisions_used + 1, due_at = $2, late_at = NULL WHERE id = $1', [x.s.id, later(now, changeDays(x.s.days)).toISOString()]);
        await tx.query("UPDATE market_orders SET step = 'in-progress', review_until = NULL, updated_at = $2 WHERE id = $1", [x.o.id, now.toISOString()]);
        await moved(tx, now, x.j, x.m.id, { event: 'changes', words: x.s.title });
      });
      return sendJob(reply, x.j.id, x.m);
    });
    app.post<JobReq>('/v1/work/stages/:id/received', async (req, reply) => {
      const x = await stage(req, reply, 'buyer');
      if (!x) return reply;
      const r = await receive(ctx, x.o.id, x.m.id);
      if (!r.ok) return fail(reply, r.code, r.message);
      if (!FINISHED.includes(x.o.step)) await moved(ctx.db, ctx.now(), x.j, x.m.id, { event: 'received', words: x.s.title });
      await settle(ctx.db, ctx.now(), (await ctx.db.query<Job>('SELECT * FROM work_jobs WHERE id = $1', [x.j.id]))[0]!);
      return sendJob(reply, x.j.id, x.m);
    });
    // A new date: the seller asks for more days, the buyer agrees or not.
    app.post<JobReq>('/v1/work/stages/:id/date', async (req, reply) => {
      const x = await stage(req, reply, null);
      if (!x) return reply;
      if (!['accepted', 'in-progress'].includes(x.o.step)) return fail(reply, 'conflict', 'This stage isn’t being worked on now.');
      const now = ctx.now();
      if (!x.buyer) {
        const days = Number(req.body?.days);
        if (!Number.isInteger(days) || days < 1 || days > Q.daysMax) return fail(reply, 'invalid', `Write how many days from today, 1 to ${Q.daysMax}.`, { field: 'days' });
        await ctx.db.query('UPDATE work_stages SET new_due_at = $2 WHERE id = $1', [x.s.id, later(now, days).toISOString()]);
        await moved(ctx.db, now, x.j, x.m.id, { event: 'date-asked', words: x.s.title });
      } else {
        if (!x.s.new_due_at) return fail(reply, 'conflict', 'No new date was asked for.');
        const yes = req.body?.agree === true;
        await ctx.db.query(yes ? 'UPDATE work_stages SET due_at = new_due_at, new_due_at = NULL, late_at = NULL WHERE id = $1' : 'UPDATE work_stages SET new_due_at = NULL WHERE id = $1', [x.s.id]);
        await moved(ctx.db, now, x.j, x.m.id, { event: yes ? 'date-agreed' : 'date-refused', words: x.s.title });
      }
      return sendJob(reply, x.j.id, x.m);
    });
    /**
     * Stopping a paid stage before it is delivered (registers/work.v1.json cancel): either side before it starts, the
     * seller at any time, the buyer when it is late; otherwise the buyer asks and the seller may agree. Always all of
     * the payment back.
     */
    app.post<JobReq>('/v1/work/stages/:id/cancel', async (req, reply) => {
      const x = await stage(req, reply, null);
      if (!x) return reply;
      if (!['accepted', 'in-progress'].includes(x.o.step)) return fail(reply, 'conflict', x.o.step === 'delivered' ? 'It has been delivered. You can report a problem instead.' : 'This stage has ended already.');
      const now = ctx.now();
      const free = !x.buyer || x.o.step === 'accepted' || Boolean(x.s.late_at);
      if (!x.buyer && req.body?.agree === false) {
        if (!x.s.cancel_asked) return fail(reply, 'conflict', 'Nobody asked to stop.');
        await ctx.db.query('UPDATE work_stages SET cancel_asked = NULL WHERE id = $1', [x.s.id]);
        await moved(ctx.db, now, x.j, x.m.id, { event: 'cancel-refused', words: x.s.title });
        return sendJob(reply, x.j.id, x.m);
      }
      if (!free) {
        const words = cleanText(req.body?.words, 500);
        if (words.length < 5) return fail(reply, 'invalid', 'Say why you would like to stop.', { field: 'words' });
        if (offPlatform(words)) return fail(reply, 'invalid', `Your reason ${CLEAR}`, { field: 'words' });
        await ctx.db.query('UPDATE work_stages SET cancel_asked = $2 WHERE id = $1', [x.s.id, words]);
        await moved(ctx.db, now, x.j, x.m.id, { event: 'cancel-asked', words: x.s.title });
        return sendJob(reply, x.j.id, x.m);
      }
      const done = await ctx.db.transaction(async (tx) => {
        if (!(await cancelOrder(tx, now, x.o.id, x.buyer ? 'buyer' : 'seller', x.m.id))) return false;
        await tx.query("UPDATE work_jobs SET state = 'closed', closed_why = $2 WHERE id = $1", [x.j.id, x.buyer ? 'by-buyer' : 'by-seller']);
        await tx.query('UPDATE work_stages SET cancel_asked = NULL, new_due_at = NULL WHERE id = $1', [x.s.id]);
        await moved(tx, now, x.j, x.m.id, { event: 'cancelled', words: x.s.title });
        return true;
      });
      return done ? sendJob(reply, x.j.id, x.m) : fail(reply, 'conflict', 'This stage can’t be stopped now.');
    });

    // ---- Offering ----
    const rulesRead = async (id: string) => (await ctx.db.query('SELECT 1 FROM work_sellers WHERE user_id = $1', [id])).length > 0;
    async function offering(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const m = await who(req, reply);
      if (!m) return null;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Work between people on YuhShi is for adults.'), null;
      if (!(await rulesRead(m.id))) return fail(reply, 'forbidden', 'Read the rules first.', { field: 'rules' }), null;
      const s = await sellerOf(m.id);
      if (s?.paused_at) return fail(reply, 'forbidden', `Selling is paused: ${s.paused_reason ?? 'a person is looking at your account.'}`), null;
      if (await pausedForReview(ctx.db, m.id)) return fail(reply, 'forbidden', 'This is paused while a person reviews your account.'), null;
      return m;
    }
    async function own(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; s: Service } | null> {
      const m = await offering(req, reply);
      if (!m) return null;
      const s = await serviceOf(ctx.db, (req.params as { id: string }).id);
      if (!s || s.owner_id !== m.id) return fail(reply, 'notFound', 'This service isn’t here.'), null;
      return { m, s };
    }
    const missing = (s: Service) => [s.title.length < L.titleMin && 'title', s.about.length < L.aboutMin && 'about', !s.languages.length && 'languages'].filter((x): x is string => !!x);
    async function mineView(s: Service) {
      const pics = await ctx.db.query<Picture>("SELECT * FROM work_pictures WHERE service_id = $1 AND status <> 'escalated'", [s.id]);
      return { id: s.id, code: s.code, category: s.category, title: s.title, about: s.about, languages: s.languages, from: s.from_price, days: s.days, state: s.state, reason: s.decline_reason, takenDown: Boolean(s.taken_down_at), paused: Boolean(s.paused_at), hasLive: Boolean(s.live), missing: missing(s), pictures: s.pictures.map((id) => pics.find((p) => p.id === id)).filter((p): p is Picture => !!p).map((p) => ({ id: p.id, status: p.status, width: p.width, height: p.height })) };
    }
    const sendMine = async (reply: FastifyReply, id: string) => reply.send({ ok: true, service: await mineView((await serviceOf(ctx.db, id))!) });
    const changed = (s: Service) => ctx.db.query("UPDATE work_services SET updated_at = $2, state = 'draft', sent_at = NULL WHERE id = $1", [s.id, ctx.now().toISOString()]);
    app.get('/v1/work/offers', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await sellerOf(m.id);
      const plan = (await ctx.db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [m.id]))[0]?.plan ?? 'free';
      const rows = await ctx.db.query<Service>("SELECT * FROM work_services WHERE owner_id = $1 AND state <> 'removed' ORDER BY created_at DESC, id DESC", [m.id]);
      return reply.send({ ok: true, seller: { ageChecked: Boolean(m.age_checked_at), rulesRead: await rulesRead(m.id), asked: Boolean(s?.asked_at), identity: Boolean(s?.identity_at), payout: Boolean(s?.payout_at), approved: Boolean(s?.approved_at), paused: s?.paused_at ? (s.paused_reason ?? '') : null, keepsPercent: workKept(100, plan) }, services: await Promise.all(rows.map(mineView)) });
    });
    app.post('/v1/work/offers/rules', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Work between people on YuhShi is for adults.');
      await ctx.db.query('INSERT INTO work_sellers (user_id, rules_at) VALUES ($1, $2) ON CONFLICT DO NOTHING', [m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    /** The same checks as for YuhMarket: the partner's identity and payout checks, then two people at YuhShi. */
    app.post('/v1/work/offers/checks', async (req, reply) => {
      const m = await offering(req, reply);
      if (!m) return reply;
      const now = ctx.now().toISOString();
      await ctx.db.query('INSERT INTO market_sellers (user_id, asked_at) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET asked_at = coalesce(market_sellers.asked_at, EXCLUDED.asked_at)', [m.id, now]);
      return reply.send({ ok: true });
    });
    function read(b: Record<string, unknown>, isNew: boolean): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      if (isNew || b.category !== undefined) {
        if (!isWorkCategory(b.category)) return { field: 'category', message: 'Choose what kind of work it is.' };
        set.category = b.category;
      }
      for (const [key, max, what] of [['title', L.titleMax, 'title'], ['about', L.aboutMax, 'description']] as const) {
        if (b[key] === undefined) continue;
        const t = cleanText(b[key], max);
        if (t.length > max) return { field: key, message: `Keep the ${what} under ${max} characters.` };
        if (offPlatform(t)) return { field: key, message: `The ${what} ${CLEAR}` };
        set[key] = key === 'title' ? t.replace(/\s+/g, ' ') : t;
      }
      if (b.languages !== undefined) {
        if (!Array.isArray(b.languages) || b.languages.length > L.maxLanguages || !b.languages.every((x) => typeof x === 'string' && languageByCode(x))) return { field: 'languages', message: 'Choose languages from the list.' };
        set.languages = [...new Set(b.languages)];
      }
      if (b.from !== undefined) {
        if (b.from !== null && (!Number.isInteger(b.from) || Number(b.from) < Q.minCents || Number(b.from) > Q.maxCents)) return { field: 'from', message: `Write a price from $${Q.minCents / 100} to $${Q.maxCents / 100}, or leave it empty.` };
        set.from_price = b.from;
      }
      if (b.days !== undefined) {
        if (b.days !== null && (!Number.isInteger(b.days) || Number(b.days) < 1 || Number(b.days) > Q.daysMax)) return { field: 'days', message: `Write how many days, 1 to ${Q.daysMax}, or leave it empty.` };
        set.days = b.days;
      }
      return { set };
    }
    app.post<{ Body: Record<string, unknown> }>('/v1/work/offers', async (req, reply) => {
      const m = await offering(req, reply);
      if (!m) return reply;
      const n = Number((await ctx.db.query<{ n: string | number }>("SELECT count(*) AS n FROM work_services WHERE owner_id = $1 AND state <> 'removed'", [m.id]))[0]!.n);
      if (n >= L.maxServices) return fail(reply, 'rateLimited', `You can offer up to ${L.maxServices} services.`);
      const r = read(req.body ?? {}, true);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const total = Number((await ctx.db.query<{ n: string | number }>('SELECT count(*) AS n FROM work_services'))[0]!.n);
      let code = '';
      do code = newCode((k) => new Uint8Array(randomBytes(k)), codeLength(total));
      while ((await ctx.db.query('SELECT 1 FROM work_services WHERE code = $1', [code])).length);
      const id = newId('workService', ctx.now().getTime());
      const cols = Object.keys(r.set);
      await ctx.db.query(`INSERT INTO work_services (id, owner_id, code, created_at, updated_at, ${cols.join(', ')}) VALUES ($1, $2, $3, $4, $4, ${cols.map((_, k) => `$${k + 5}`).join(', ')})`, [id, m.id, code, ctx.now().toISOString(), ...Object.values(r.set)]);
      reply.status(201);
      return sendMine(reply, id);
    });
    app.put<{ Params: { id: string }; Body: Record<string, unknown> }>('/v1/work/offers/:id', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const r = read(req.body ?? {}, false);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      if (Array.isArray(req.body?.pictures)) r.set.pictures = x.s.pictures.filter((p) => (req.body.pictures as unknown[]).includes(p));
      const cols = Object.keys(r.set);
      if (cols.length) await ctx.db.query(`UPDATE work_services SET ${cols.map((c, k) => `${c} = $${k + 2}`).join(', ')} WHERE id = $1`, [x.s.id, ...Object.values(r.set)]);
      await changed(x.s);
      return sendMine(reply, x.s.id);
    });
    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/work/offers/:id/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      if (x.s.pictures.length >= L.maxPictures) return fail(reply, 'invalid', `You can add up to ${L.maxPictures} pictures.`, { field: 'pictures' });
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'pictures' });
      const raw = Uint8Array.from(Buffer.from(req.body.data, 'base64'));
      const seen = inspect(raw);
      if (!seen.ok) return fail(reply, 'invalid', 'This file is not a picture we can use. Choose a still PNG, JPEG or WebP picture.', { field: 'pictures' });
      const size = sizeProblem(KIND, seen.width, seen.height, raw.length);
      if (size) return fail(reply, 'invalid', size.reason === 'too-small' ? `This picture is too small. Choose one at least ${size.limit} pixels wide.` : 'This picture is too large or too long. Choose another one.', { field: 'pictures' });
      let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
      try {
        rebuilt = await cleanRebuild(raw, seen.type, KIND);
      } catch {
        return fail(reply, 'invalid', 'This picture couldn’t be read. Try another one.', { field: 'pictures' });
      }
      const id = newId('photo', ctx.now().getTime());
      const prefix = `work/services/${x.s.id}/${id}/`;
      for (const s of rebuilt.sizes) await ctx.files.put(`${prefix}${s.width}.webp`, s.bytes, 'image/webp');
      await ctx.files.put(`${prefix}in`, raw, seen.type);
      const p: Picture = { id, service_id: x.s.id, status: 'checking', storage_key: prefix, sizes: rebuilt.sizes.map((s) => s.width).join(','), width: rebuilt.upright.width, height: rebuilt.upright.height };
      await ctx.db.query("INSERT INTO work_pictures (id, service_id, status, storage_key, sizes, width, height, created_at) VALUES ($1, $2, 'checking', $3, $4, $5, $6, $7)", [id, x.s.id, prefix, p.sizes, p.width, p.height, ctx.now().toISOString()]);
      const status = await scanPicture(ctx, scanner, p, x.m.id, raw);
      if (status === 'refused' || status === 'escalated') return fail(reply, 'invalid', 'This picture can’t be used on YuhWork. Choose another one.', { field: 'pictures' });
      await ctx.db.query('UPDATE work_services SET pictures = array_append(pictures, $2) WHERE id = $1', [x.s.id, id]);
      await changed(x.s);
      return sendMine(reply, x.s.id);
    });
    app.post<{ Params: { id: string } }>('/v1/work/offers/:id/send', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const need = missing(x.s);
      if (need.length) return fail(reply, 'invalid', 'Finish the parts marked below first.', { field: need[0]! });
      // Sellers are checked before their first order (orders.v1.json), so nobody asks someone who can't answer yet.
      if (!(await sellerOf(x.m.id))?.approved_at) return fail(reply, 'forbidden', 'Finish the seller checks first. Your service is kept as a draft until then.', { field: 'checks' });
      await ctx.db.query("UPDATE work_services SET state = 'waiting', decline_reason = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [x.s.id, ctx.now().toISOString()]);
      return sendMine(reply, x.s.id);
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/work/offers/:id/pause', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      await ctx.db.query('UPDATE work_services SET paused_at = $2 WHERE id = $1', [x.s.id, req.body?.on === false ? null : ctx.now().toISOString()]);
      return sendMine(reply, x.s.id);
    });
    app.delete<{ Params: { id: string } }>('/v1/work/offers/:id', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      await ctx.db.query("UPDATE work_services SET state = 'removed', updated_at = $2 WHERE id = $1", [x.s.id, ctx.now().toISOString()]);
      // Questions and quotes close with it; work already agreed goes on to its end.
      for (const j of await ctx.db.query<Job>("SELECT * FROM work_jobs WHERE service_id = $1 AND state IN ('asked', 'quoted')", [x.s.id])) await close(ctx.db, ctx.now(), j, x.m.id, 'by-seller');
      return reply.send({ ok: true });
    });

    // ---- The staff desk ----
    app.get('/internal/v1/work/services', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Service>("SELECT * FROM work_services WHERE state = 'waiting' ORDER BY sent_at LIMIT 100");
      const by = await people(ctx.db, rows.map((s) => s.owner_id), ctx.now());
      return reply.send({ ok: true, items: await Promise.all(rows.map(async (s) => ({ ...(await mineView(s)), by: by.get(s.owner_id)?.username ?? null, country: by.get(s.owner_id)?.country ?? null, own: s.owner_id === staffId, isUpdate: Boolean(s.live) }))) });
    });
    app.get<{ Params: { id: string; pid: string } }>('/internal/v1/work/services/:id/picture/:pid', async (req, reply) => {
      if (!(await requireStaffRole(ctx, req, reply, 'content'))) return reply;
      const p = (await ctx.db.query<Picture>("SELECT * FROM work_pictures WHERE id = $1 AND service_id = $2 AND status NOT IN ('escalated', 'refused')", [req.params.pid, req.params.id]))[0];
      const f = p && (await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), 640)}.webp`));
      return f ? reply.header('content-type', 'image/webp').send(Buffer.from(f.bytes)) : fail(reply, 'notFound', 'There is nothing here.');
    });
    app.post<{ Params: { id: string }; Body: { approve?: unknown; reason?: unknown } }>('/internal/v1/work/services/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const s = await serviceOf(ctx.db, req.params.id);
      if (!s || s.state !== 'waiting') return fail(reply, 'conflict', 'This service is already answered, or its owner is changing it.');
      if (s.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must check your own service.');
      const now = ctx.now();
      if (req.body?.approve !== true) {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
        if (!reason) return fail(reply, 'invalid', 'Say why, so they can put it right.', { field: 'reason' });
        await ctx.db.query("UPDATE work_services SET state = 'declined', decline_reason = $2, checked_by = $3, updated_at = $4 WHERE id = $1", [s.id, reason, staffId, now.toISOString()]);
      } else {
        if ((await ctx.db.query("SELECT 1 FROM work_pictures WHERE id = ANY($1) AND status = 'checking'", [s.pictures])).length) return fail(reply, 'conflict', 'A picture is still being checked. Try again in a minute.');
        await ctx.db.query("UPDATE work_pictures SET status = 'shown' WHERE id = ANY($1) AND status = 'held'", [s.pictures]);
        await ctx.db.query("UPDATE work_services SET live = $2, state = 'listed', listed_at = coalesce(listed_at, $3), taken_down_at = NULL, checked_by = $4, updated_at = $3 WHERE id = $1", [s.id, JSON.stringify(workingCopy(s)), now.toISOString(), staffId]);
      }
      await notify(ctx.db, { userId: s.owner_id, kind: 'work-answered', subject: s.id, now });
      return reply.send({ ok: true });
    });
    app.get<{ Querystring: { q?: string } }>('/internal/v1/work/find', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const q = (req.query.q ?? '').trim().replace(/^@/, '').slice(0, 80);
      const told = await ctx.db.query<{ subject_kind: string; subject_id: string; reason: string }>("SELECT DISTINCT subject_kind, subject_id, reason FROM reports WHERE subject_kind IN ('work-service', 'work-job') AND status = 'open'");
      const owner = q ? (await ctx.db.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE name = lower($1)', [q]))[0]?.owner_id : undefined;
      const all = (await ctx.db.query<Service>("SELECT * FROM work_services WHERE live IS NOT NULL AND state <> 'removed' ORDER BY listed_at DESC LIMIT 2000"));
      const rows = (q ? all.filter((s) => s.code === q.toLowerCase() || s.owner_id === owner) : all.filter((s) => told.some((t) => t.subject_id === s.id))).slice(0, 100);
      const by = await people(ctx.db, rows.map((s) => s.owner_id), ctx.now());
      const why = (id: string) => told.filter((t) => t.subject_id === id).map((t) => t.reason);
      return reply.send({
        ok: true,
        items: await Promise.all(rows.map(async (s) => ({ id: s.id, code: s.code, title: s.live!.title, category: s.live!.category, by: by.get(s.owner_id)?.username ?? null, shown: await isShown(s.id), takenDown: Boolean(s.taken_down_at), own: s.owner_id === staffId, reasons: why(s.id) }))),
        // Work someone reported, or with a problem or an appeal open: the only work a reviewer can open.
        jobs: q ? [] : (await ctx.db.query<Job & { problem: boolean }>("SELECT DISTINCT j.*, (o.step = 'in-dispute') AS problem FROM work_jobs j LEFT JOIN work_stages s ON s.job_id = j.id LEFT JOIN market_orders o ON o.id = s.order_id AND o.step = 'in-dispute' AND (o.decision IS NULL OR o.appealed_at IS NOT NULL) WHERE o.id IS NOT NULL OR j.id = ANY($1) LIMIT 100", [told.filter((t) => t.subject_kind === 'work-job').map((t) => t.subject_id)])).map((j) => ({ id: j.id, title: j.title, problem: Boolean(j.problem), reasons: why(j.id) })),
      });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; rule?: unknown } }>('/internal/v1/work/services/:id/take-down', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      if (!reason) return fail(reply, 'invalid', 'Say why: the person offering it reads this.', { field: 'reason' });
      const s = await serviceOf(ctx.db, req.params.id);
      if (!s?.live) return fail(reply, 'notFound', 'There is no such service.');
      if (s.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must decide on your own service.');
      // Counted when the reviewer names the rule it breaks (registers/violations.v1.json tracks.selling).
      const rule = ruleIn(req.body?.rule);
      if (rule) await ctx.db.transaction((tx) => violate(tx as unknown as Db, { userId: s.owner_id, rule, what: 'work-service', subjectId: s.id, by: staffId }, ctx.now()));
      await ctx.db.query("UPDATE work_services SET taken_down_at = $2, state = 'declined', decline_reason = $3, updated_at = $2 WHERE id = $1", [s.id, ctx.now().toISOString(), reason]);
      if (!rule) await notify(ctx.db, { userId: s.owner_id, kind: 'work-answered', subject: s.id, now: ctx.now() });
      return reply.send({ ok: true });
    });
    /** A reviewer may open work only while it has an open problem or report; each look is written down. */
    async function look(req: FastifyRequest, reply: FastifyReply, id: string): Promise<Job | null> {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return null;
      const j = (await ctx.db.query<Job>("SELECT j.* FROM work_jobs j WHERE (j.id = $1 OR j.id = (SELECT job_id FROM work_stages WHERE id = $1)) AND (EXISTS (SELECT 1 FROM reports r WHERE r.subject_kind = 'work-job' AND r.subject_id = j.id AND r.status = 'open') OR EXISTS (SELECT 1 FROM work_stages s JOIN market_orders o ON o.id = s.order_id WHERE s.job_id = j.id AND o.step = 'in-dispute' AND (o.decision IS NULL OR o.appealed_at IS NOT NULL)))", [id]))[0];
      if (!j) return fail(reply, 'notFound', 'There is no open problem or report on this work.'), null;
      if (j.buyer_id === staffId || j.seller_id === staffId) return fail(reply, 'forbidden', 'Someone else must look at your own work.'), null;
      await ctx.db.query('INSERT INTO work_looks (staff_id, job_id, at) VALUES ($1, $2, $3)', [staffId, j.id, ctx.now().toISOString()]);
      return j;
    }
    app.get<{ Params: { id: string } }>('/internal/v1/work/jobs/:id', async (req, reply) => {
      const j = await look(req, reply, req.params.id);
      return j ? reply.send({ ok: true, job: { ...(await jobView(ctx, j, j.buyer_id)), other: undefined, drafts: [] } }) : reply;
    });
    app.get<{ Params: { id: string; fid: string } }>('/internal/v1/work/jobs/:id/files/:fid', async (req, reply) => {
      const j = await look(req, reply, req.params.id);
      return j ? giveFile(req, reply, (await ctx.db.query<WorkFile>('SELECT * FROM work_files WHERE id = $1 AND job_id = $2 AND (delivery_id IS NOT NULL OR with_brief)', [req.params.fid, j.id]))[0]) : reply;
    });
  };
}
