/**
 * YuhMarket (Master Blueprint section 24, L18; registers/market.v1.json, registers/orders.v1.json; S1 assessment in
 * apps/api/README.market.md): people look, get free items and buy; sellers make listings a staff member checks before
 * anyone sees them. The original file goes only to people who have the item; everyone else gets preview copies, marked
 * with the YuhShi mark and the author's @username on zoom and download. No public counts, ratings or rankings: new items
 * come first, blocks hide both ways. Buying opens with the one checkout (M5): `fulfilSale` is what it calls once paid.
 */
import { ruleIn, violate } from '../violations';
import { randomBytes } from 'node:crypto';
import { appendFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { languageByCode, reportReason, safety } from '@yuhshi/registers';
import { findMatches } from '@yuhshi/registers/find';
import { codeLength, isCode, newCode } from '@yuhshi/registers/links';
import { media } from '@yuhshi/registers/media';
import { bandOf, canLicense, elsewhereFor, fileTypesFor, fromPrice, keptOf, market as M, marketCategories, marketCategory, orderKindOf, priceProblem, pricesIn, saleId, SALE_WAYS, type Prices, type SaleWay } from '@yuhshi/registers/market';
import { cleanRebuild, decode, encodeWebp, sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { putPath, serveStored } from '../large-files';
import { anyHarmful, approvalStop, checksOf, HARMFUL_WORDS } from '../market/file-check';
import { makeLicence, onlyRuns, soundKey } from '../market/licences';
import { mimeOf, readItemFile, safeName } from '../market/item-files';
import { markPicture } from '../market/mark';
import { answerProblem, appealProblem, decideProblem, orderById, orderView, placePaidOrder, receive, reportProblem, sellerFull, type Moved, type Order } from '../market/orders';
import { audioClip, videoClip, type Clip } from '../market/previews';
import { readLang, sayIn } from '../market/words';
import { inspect, sizeProblem } from '../pictures';
import { featureOnFor } from '../switches';
import { noRoomFor } from '../kept-files';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { audioFileType, intake, sampleFrames, takeAudioFile, type VideoType } from '../video';
import { pausedForReview } from './exchanges';
import { notify } from './notifications';
import { decidePhoto } from './photos';
import { offPlatform, people } from './posts';
import { checkSound, matchWords } from './rights';
import { blockedWith, cleanText } from './spaces';

const L = M.listing;
const F = M.files;
const KIND = 'listing-preview' as const;
const MB = 1024 * 1024;
type State = 'draft' | 'waiting' | 'listed' | 'declined' | 'removed';
type Live = { category: string; title: string; about: string; languages: string[]; offline: boolean; prices: Prices; sample: string | null; pictures: string[]; files: string[]; clip: string | null };
type Listing = {
  id: string; owner_id: string; code: string; category: string; title: string; about: string; languages: string[]; offline: boolean; prices: Prices; sample: string | null;
  pictures: string[]; files: string[]; clip: string | null; culture: 'mine' | 'advisor' | null; culture_checked_by: string | null; whats_new: string | null; state: State; decline_reason: string | null;
  live: Live | null; takes_asks: boolean; only_licence: string | null; version: number; paused_at: string | Date | null; taken_down_at: string | Date | null; created_at: string | Date; listed_at: string | Date | null; updated_at: string | Date;
};
type FileRow = { id: string; listing_id: string; name: string; ext: string; bytes: string | number; storage_key: string; role: 'item' | 'clip' };
type Preview = { id: string; listing_id: string; kind: 'picture' | 'audio' | 'video'; status: string; reason: string | null; storage_key: string | null; sizes: string | null; type: string; width: number | null; height: number | null; seconds: number | null };
type Member = { id: string; age_checked_at: string | Date | null; country: string | null };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const previewOf = (category: string) => marketCategory(category).category.preview as 'pages' | 'image' | 'sample' | 'video' | 'audio';
/** People see an item while it is live, not paused or removed, and its seller is not paused. */
export const SHOWN = "l.live IS NOT NULL AND l.paused_at IS NULL AND l.taken_down_at IS NULL AND l.state <> 'removed' AND NOT EXISTS (SELECT 1 FROM market_sellers ms WHERE ms.user_id = l.owner_id AND ms.paused_at IS NOT NULL)";

/** What a working copy would put on sale. Prices are compared apart: changing only a price needs no new check. */
const workingCopy = (l: Listing): Live => ({ category: l.category, title: l.title, about: l.about, languages: l.languages, offline: l.offline, prices: l.prices, sample: l.sample, pictures: l.pictures, files: l.files, clip: l.clip });
/** One spelling of a copy, whatever order the database keeps its parts in. */
const sorted = (v: Record<string, unknown>) => JSON.stringify(Object.keys(v).sort().map((k) => [k, v[k]]));
const spelled = (v: Live) => sorted({ ...v, prices: sorted(v.prices) });
const sameButPrice = (a: Live, b: Live) => spelled({ ...a, prices: {} }) === spelled({ ...b, prices: {} });

export async function listingOf(db: Db, id: string, ownerId?: string): Promise<Listing | null> {
  const row = (await db.query<Listing>(`SELECT * FROM market_listings WHERE id = $1 AND state <> 'removed' ${ownerId ? 'AND owner_id = $2' : ''}`, ownerId ? [id, ownerId] : [id]))[0];
  return row ?? null;
}
/** Whether someone has an item now: free or bought for good, or a monthly pack still running. */
export async function hasItem(db: Db, userId: string, listingId: string, now: Date): Promise<boolean> {
  return (await db.query('SELECT 1 FROM market_owned WHERE user_id = $1 AND listing_id = $2 AND ended_at IS NULL AND (until IS NULL OR until > $3)', [userId, listingId, now.toISOString()])).length > 0;
}

/** Someone who has a monthly pack may always go on with it, however many orders its new seller has open. */
const hasPack = async (db: Db, userId: string, listingId: string) => (await db.query("SELECT 1 FROM market_owned WHERE user_id = $1 AND listing_id = $2 AND way = 'monthly' AND ended_at IS NULL", [userId, listingId])).length > 0;
/** The price and what is sold, worked out here and never taken from the app; null when it can't be bought. For the one checkout (`priceFor('listing', id)`). */
export async function salePrice(db: Db, listingId: string, way: SaleWay, buyerId: string): Promise<{ amount: number; currency: string; title: string; sellerId: string } | null> {
  const l = (await db.query<Listing>(`SELECT l.* FROM market_listings l WHERE l.id = $1 AND ${SHOWN}`, [listingId]))[0];
  const buyer = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0];
  const amount = l?.live ? pricesIn(l.live.prices, bandOf(buyer?.country))[way] : undefined;
  return l && amount !== undefined && !l.live!.prices.free && (!(await sellerFull(db, l.owner_id)) || (way === 'monthly' && (await hasPack(db, buyerId, listingId)))) ? { amount, currency: L.price.currency, title: l.live!.title, sellerId: l.owner_id } : null;
}

/**
 * A paid sale (`onPaid('listing', …)`): makes the order and gives the item, once per payment. A monthly pack runs to
 * `until`, and each renewal moves that date on.
 */
export async function fulfilSale(ctx: AppContext, s: { userId: string; listingId: string; way: SaleWay; amount: number; currency: string; paymentRef: string; sellerGets?: number; until?: Date | null }): Promise<Order> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const l = await listingOf(tx, s.listingId);
    if (!l?.live) throw new Error('This item is not on sale');
    const terms = M.licenceTypes.find((t) => t.id === s.way)?.allows ?? null;
    const { order } = await placePaidOrder(tx, now, { kind: orderKindOf(s.way), subjectId: l.id, buyerId: s.userId, sellerId: l.owner_id, title: l.live.title, way: s.way, terms, amount: s.amount, currency: s.currency, sellerGets: s.sellerGets ?? keptOf(s.amount, s.way), paymentRef: s.paymentRef });
    await tx.query(
      `INSERT INTO market_owned (user_id, listing_id, way, order_id, at, until) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, listing_id, way) DO UPDATE SET order_id = EXCLUDED.order_id, until = EXCLUDED.until, ended_at = NULL`,
      [s.userId, l.id, s.way, order.id, now.toISOString(), s.until?.toISOString() ?? null],
    );
    if (orderKindOf(s.way) === 'licence') await makeLicence(tx, now, { listingId: l.id, holderId: s.userId, kind: s.way as 'personal' | 'commercial' | 'extended', way: s.way, order });
    return order;
  });
}

/** What a seller check found, from the licensed partner's own answer (identity, payout account): only that it passed. */
export async function sellerCheckPassed(db: Db, userId: string, check: 'identity' | 'payout', now: Date): Promise<void> {
  await db.query(`INSERT INTO market_sellers (user_id, ${check}_at) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET ${check}_at = $2`, [userId, now.toISOString()]);
}

/** Removes files and previews no version uses any more. Files people already have stay with them. */
async function clearUnused(ctx: AppContext, l: Listing): Promise<void> {
  const live = l.live;
  const keepFiles = new Set([...l.files, l.clip, ...(live?.files ?? []), live?.clip]);
  const keepPreviews = new Set([...l.pictures, ...(live?.pictures ?? [])]);
  for (const f of await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE listing_id = $1', [l.id])) {
    if (keepFiles.has(f.id)) continue;
    for (const c of await ctx.db.query<Preview>('SELECT * FROM market_previews WHERE id = $1', [`clip_${f.id}`])) await dropPreview(ctx, c);
    await ctx.files.remove(f.storage_key);
    await ctx.db.query('DELETE FROM market_files WHERE id = $1', [f.id]);
  }
  for (const p of await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE listing_id = $1 AND kind = 'picture'", [l.id])) if (!keepPreviews.has(p.id)) await dropPreview(ctx, p);
}
const sizesOf = (p: Pick<Preview, 'sizes'>) => (p.sizes ? p.sizes.split(',').map(Number) : []);
async function dropPreview(ctx: AppContext, p: Preview): Promise<void> {
  if (p.status === 'escalated') return;
  if (p.storage_key) {
    if (p.kind === 'picture') for (const w of sizesOf(p)) for (const v of ['c', 'm']) await ctx.files.remove(`${p.storage_key}${v}${w}.webp`);
    else for (const v of ['c', 'm']) await ctx.files.remove(`${p.storage_key}${v}`);
    await ctx.files.remove(`${p.storage_key}in`);
  }
  await ctx.db.query('DELETE FROM market_previews WHERE id = $1', [p.id]);
}

/**
 * YuhShi's own image scan on a preview (rule 29, L26). Refused files go at once; anything about a child stops the
 * account and is kept only as the law requires; a scan that doesn't answer leaves it Checking for the next sweep.
 */
async function scanPreview(ctx: AppContext, scanner: ImageScanner, p: Preview, ownerId: string, original: Uint8Array, frames: { data: Uint8Array; width: number; height: number }[]): Promise<string> {
  const labels: ImageLabel[] = [];
  try {
    for (const pixels of frames) labels.push(...(await scanner.scan({ original, pixels, ...(p.kind === 'picture' ? { about: { use: 'listing' as const, place: 'market_previews' as const, id: p.id, ownerId } } : { frame: true }) })));
  } catch {
    return 'checking';
  }
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    const key = `evidence/${ownerId}/${p.id}`;
    await ctx.files.put(key, original, 'application/octet-stream');
    await dropPreview(ctx, p);
    // The urgent queue and the pause on the account read the photo table.
    await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, $3, 'escalated', $4, $5, $6, $7, $7)", [newId('photo'), ownerId, KIND, key, original.length, d.rule, ctx.now().toISOString()]);
    return 'escalated';
  }
  if (d.status === 'refused') await dropPreview(ctx, p);
  else {
    await ctx.db.query('UPDATE market_previews SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.status === 'held' ? d.rule : null]);
    if (p.storage_key) await ctx.files.remove(`${p.storage_key}in`);
  }
  return d.status;
}

const framesOf = async (clip: { clean: Uint8Array; type: string; width?: number; height?: number }) =>
  clip.width && clip.height ? await sampleFrames(clip.clean, clip.type as 'video/mp4' | 'video/webm', { width: clip.width, height: clip.height }) : [];

/** Every minute: previews still Checking are scanned again; pieces of uploads never finished go after a day. */
export async function sweepMarket(ctx: AppContext): Promise<{ scanned: number; removed: number }> {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  let scanned = 0;
  for (const p of await ctx.db.query<Preview & { owner_id: string }>("SELECT p.*, l.owner_id FROM market_previews p JOIN market_listings l ON l.id = p.listing_id WHERE p.status = 'checking' ORDER BY p.created_at LIMIT 20")) {
    if (p.kind === 'picture') {
      const file = await ctx.files.get(`${p.storage_key}in`);
      const seen = file && inspect(file.bytes);
      if (!file || !seen || !seen.ok) continue;
      if ((await scanPreview(ctx, scanner, p, p.owner_id, file.bytes, [await decode(file.bytes, seen.type)])) !== 'checking') scanned += 1;
    } else {
      const file = await ctx.files.get(`${p.storage_key}c`);
      if (!file) continue;
      if ((await scanPreview(ctx, scanner, p, p.owner_id, file.bytes, await framesOf({ clean: file.bytes, type: p.type, ...(p.width && p.height ? { width: p.width, height: p.height } : {}) }))) !== 'checking') scanned += 1;
    }
  }
  const old = await ctx.db.query<{ owner_id: string; set_id: string; n: number; storage_key: string }>('SELECT owner_id, set_id, n, storage_key FROM market_pieces WHERE created_at < $1 LIMIT 500', [new Date(ctx.now().getTime() - F.keepPiecesHours * 3_600_000).toISOString()]);
  for (const x of old) {
    await ctx.files.remove(x.storage_key);
    await ctx.db.query('DELETE FROM market_pieces WHERE owner_id = $1 AND set_id = $2 AND n = $3', [x.owner_id, x.set_id, x.n]);
  }
  return { scanned, removed: old.length };
}

export function marketModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    app.addContentTypeParser('application/x-yuhshi-piece', { parseAs: 'buffer', bodyLimit: F.pieceBytes + 1024 }, (_req, body, done) => done(null, body));

    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at, country FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    const answer = (reply: FastifyReply, m: Moved) => (m.ok ? reply.send({ ok: true }) : fail(reply, m.code, m.message, m.field ? { field: m.field } : {}));

    // ---- Looking ----
    type Card = { id: string; code: string; category: string; title: string; from: number | null; currency: string; licence: boolean; monthly: boolean; preview: string; picture: { id: string; width: number; height: number } | null; seller: { userId: string; username: string | null; displayName: string | null; country: string | null } };
    async function cards(rows: Listing[], m: Member): Promise<Card[]> {
      const band = bandOf(m.country);
      const sellers = await people(ctx.db, [...new Set(rows.map((l) => l.owner_id))], ctx.now());
      const firsts = rows.map((l) => l.live!.pictures[0]).filter((x): x is string => !!x);
      const pics = new Map((firsts.length ? await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = ANY($1) AND status = 'shown'", [firsts]) : []).map((p) => [p.id, p]));
      return rows.map((l) => {
        const v = l.live!;
        const s = sellers.get(l.owner_id);
        const p = pics.get(v.pictures[0] ?? '');
        const ways = SALE_WAYS.filter((w) => v.prices[w] !== undefined);
        return { id: l.id, code: l.code, category: v.category, title: v.title, from: fromPrice(l.owner_id === m.id ? v.prices : pricesIn(v.prices, band)), currency: L.price.currency, licence: ways.some((w) => orderKindOf(w) === 'licence'), monthly: ways.includes('monthly'), preview: previewOf(v.category), picture: p ? { id: p.id, width: p.width!, height: p.height! } : null, seller: { userId: l.owner_id, username: s?.username ?? null, displayName: s?.displayName ?? null, country: s?.country ?? null } };
      });
    }
    async function shownTo(userId: string): Promise<Listing[]> {
      const blocked = await blockedWith(ctx.db, userId);
      return (await ctx.db.query<Listing>(`SELECT l.* FROM market_listings l WHERE ${SHOWN} ORDER BY l.listed_at DESC, l.id DESC LIMIT 2000`)).filter((l) => !blocked.has(l.owner_id));
    }

    // Newest first; a group or a category, and a search by the start of words (rule 27) in the title, category and
    // seller. A search for something sold elsewhere says where it lives.
    app.get<{ Querystring: { group?: string; category?: string; q?: string; before?: string; seller?: string } }>('/v1/market', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const q = String(req.query.q ?? '').trim().slice(0, 80);
      const inGroup = req.query.group && req.query.group !== 'all' ? new Set<string>(M.groups.find((g) => g.id === req.query.group)?.categories.map((c) => c.id) ?? []) : null;
      let rows = (await shownTo(m.id)).filter((l) => (!inGroup || inGroup.has(l.live!.category)) && (!req.query.category || l.live!.category === req.query.category) && (!req.query.seller || l.owner_id === req.query.seller));
      if (q) {
        const names = await people(ctx.db, [...new Set(rows.map((l) => l.owner_id))], ctx.now());
        rows = findMatches(rows, q.replace(/^@/, ''), { name: (l) => l.live!.title, also: (l) => [marketCategory(l.live!.category).category.label.en, names.get(l.owner_id)?.username, names.get(l.owner_id)?.displayName] });
      }
      const from = req.query.before ? rows.findIndex((l) => l.id === req.query.before) + 1 : 0;
      const page = rows.slice(from, from + 24);
      return reply.send({ ok: true, items: await cards(page, m), more: rows.length > from + 24, elsewhere: q ? elsewhereFor(q) : null });
    });

    // YuhHome's one row (registers/market.v1.json home): newest first and one from each seller, so no shop can fill it.
    app.get<{ Querystring: { chip?: string } }>('/v1/market/home', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!(await featureOnFor(ctx, 'yuhmarket', m.country))) return reply.send({ ok: true, items: [] });
      const chip = String(req.query.chip ?? 'for-you');
      const topic = chip === 'for-you' || chip === 'country' ? null : new Set<string>((M.home.topics as Record<string, string[]>)[chip] ?? []);
      let rows = topic && !topic.size ? [] : (await shownTo(m.id)).filter((l) => l.owner_id !== m.id && (!topic || topic.has(l.live!.category)));
      if (chip === 'country') {
        const near = new Set(m.country ? (await ctx.db.query<{ id: string }>('SELECT id FROM users WHERE country = $1 AND id = ANY($2)', [m.country, [...new Set(rows.map((l) => l.owner_id))]])).map((u) => u.id) : []);
        rows = rows.filter((l) => near.has(l.owner_id));
      }
      const theirs = new Set((await ctx.db.query<{ listing_id: string }>('SELECT listing_id FROM market_owned WHERE user_id = $1 AND ended_at IS NULL', [m.id])).map((x) => x.listing_id));
      const sellers = new Set<string>();
      rows = rows.filter((l) => !theirs.has(l.id) && !sellers.has(l.owner_id) && sellers.add(l.owner_id)).slice(0, M.home.sent);
      return reply.send({ ok: true, items: await cards(rows, m) });
    });

    async function open(idOrCode: string, m: Member): Promise<Listing | null> {
      const l = (await ctx.db.query<Listing>(`SELECT * FROM market_listings WHERE ${isId(idOrCode, 'listing') ? 'id' : 'code'} = $1 AND state <> 'removed'`, [isCode(idOrCode) ? idOrCode.toLowerCase() : idOrCode]))[0];
      if (!l?.live) return null;
      if (l.owner_id === m.id) return l;
      if ((await blockedWith(ctx.db, m.id)).has(l.owner_id)) return null;
      // People who have it keep opening it even when it is no longer on sale.
      if ((await ctx.db.query(`SELECT 1 FROM market_listings l WHERE l.id = $1 AND ${SHOWN}`, [l.id])).length || (await hasItem(ctx.db, m.id, l.id, ctx.now()))) return l;
      return null;
    }
    const clipOf = async (v: Live) => {
      const file = v.clip ?? v.files[0];
      return file ? ((await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = $1 AND status = 'shown'", [`clip_${file}`]))[0] ?? null) : null;
    };

    // Its description in the reader's language; its title stays as its maker wrote it.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/market/items/:id/translate', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const l = await open(req.params.id, m);
      if (!l) return fail(reply, 'notFound', 'This item isn’t available.');
      return reply.send({ ok: true, said: await sayIn(ctx, m.id, to, [{ id: l.id, kind: 'market-listings', owner: l.owner_id, texts: { about: l.live!.about }, keep: [l.live!.title] }]) });
    });
    app.get<{ Params: { id: string } }>('/v1/market/items/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await open(req.params.id, m);
      if (!l) return fail(reply, 'notFound', 'This item isn’t available.');
      const v = l.live!;
      const files = await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE id = ANY($1)', [v.files]);
      const pics = await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = ANY($1) AND status = 'shown'", [v.pictures]);
      const clip = await clipOf(v);
      // Their own item shows the price they set; everyone else sees the price where they live.
      const prices = l.owner_id === m.id ? v.prices : pricesIn(v.prices, bandOf(m.country));
      const has = await hasItem(ctx.db, m.id, l.id, ctx.now());
      const held = (await ctx.db.query<{ way: string }>('SELECT way FROM market_owned WHERE user_id = $1 AND listing_id = $2 AND ended_at IS NULL AND (until IS NULL OR until > $3)', [m.id, l.id, ctx.now().toISOString()])).map((r) => (r.way.startsWith('own:') ? 'own' : r.way));
      const takesAsks = l.owner_id !== m.id && l.takes_asks && canLicense(v.category);
      const changes = await ctx.db.query<{ version: number; note: string | null; at: string | Date }>('SELECT version, note, at FROM market_changes WHERE listing_id = $1 AND note IS NOT NULL ORDER BY version DESC LIMIT 5', [l.id]);
      const lists = await ctx.db.query<{ id: string; kind: string }>('SELECT s.id, s.kind FROM market_list_items i JOIN saved_lists s ON s.id = i.list_id WHERE s.owner_id = $1 AND s.deleted_at IS NULL AND i.listing_id = $2', [m.id, l.id]);
      const onSale = Boolean((await ctx.db.query(`SELECT 1 FROM market_listings l WHERE l.id = $1 AND ${SHOWN}`, [l.id])).length);
      return reply.send({
        ok: true,
        item: {
          ...(await cards([l], m))[0]!,
          about: v.about, languages: v.languages, offline: v.offline, sample: v.sample, free: Boolean(v.prices.free), onSale, sellerFull: !v.prices.free && (await sellerFull(ctx.db, l.owner_id)),
          priceCountry: v.prices.free || l.owner_id === m.id ? null : m.country,
          ways: SALE_WAYS.filter((w) => prices[w] !== undefined).map((w) => ({ way: w, amount: prices[w]!, saleId: saleId(l.id, w) })),
          pictures: v.pictures.map((id) => pics.find((p) => p.id === id)).filter((p): p is Preview => !!p).map((p) => ({ id: p.id, width: p.width!, height: p.height! })),
          clip: clip ? { kind: clip.kind, seconds: clip.seconds, width: clip.width, height: clip.height } : null,
          files: { count: files.length, bytes: files.reduce((n, f) => n + Number(f.bytes), 0), types: [...new Set(files.map((f) => f.ext))].sort() },
          updates: changes.map((c) => ({ version: c.version, note: c.note, at: iso(c.at) })),
          // The ways they already have, so a wider licence can still be bought; and whether its maker takes requests.
          held, asks: takesAsks,
          mine: l.owner_id === m.id, has, clean: has || l.owner_id === m.id || Boolean(v.prices.free), saved: lists.map((x) => (x.kind === 'own' ? x.id : x.kind)),
        },
      });
    });

    // Previews. Clean at normal size; zoom and download, and every play of a sound, carry the mark or the spoken tag
    // unless the item is free or theirs. Decided here, so a changed address never gets a clean copy.
    const cleanFor = async (l: Listing, m: Member) => l.owner_id === m.id || Boolean(l.live!.prices.free) || (await hasItem(ctx.db, m.id, l.id, ctx.now()));
    const download = (reply: FastifyReply, on: boolean, name: string) => on && reply.header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string; use?: string } }>('/v1/market/items/:id/pictures/:pid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await open(req.params.id, m);
      const p = l?.live!.pictures.includes(req.params.pid) ? (await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = $1 AND status = 'shown'", [req.params.pid]))[0] : undefined;
      if (!l || !p) return fail(reply, 'notFound', 'There is nothing here.');
      const big = req.query.use === 'zoom' || req.query.use === 'download';
      const clean = await cleanFor(l, m);
      const stored = sizesOf(p);
      // Normal size is at most 640 wide; only the marked copy, or the clean one of an item that is theirs, is larger.
      const wanted = Math.max(1, Number(req.query.w) || 640);
      const width = sizeFor(stored, big ? undefined : clean ? wanted : Math.min(640, wanted));
      const marked = !clean && (big || width > 640);
      const file = await ctx.files.get(`${p.storage_key}${marked ? 'm' : 'c'}${width}.webp`);
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      download(reply, req.query.use === 'download', `yuhshi-preview-${l.code}.webp`);
      return reply.header('content-type', 'image/webp').header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex, noimageindex').send(Buffer.from(file.bytes));
    });
    app.get<{ Params: { id: string }; Querystring: { use?: string } }>('/v1/market/items/:id/clip', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await open(req.params.id, m);
      const c = l ? await clipOf(l.live!) : null;
      if (!l || !c) return fail(reply, 'notFound', 'There is nothing here.');
      const marked = !(await cleanFor(l, m)) && (c.kind === 'audio' || req.query.use === 'zoom' || req.query.use === 'download');
      download(reply, req.query.use === 'download', `yuhshi-preview-${l.code}.${c.type === 'audio/mp4' ? 'm4a' : c.type === 'video/mp4' ? 'mp4' : 'webm'}`);
      return (await serveStored(req, reply, ctx.files, `${c.storage_key}${marked ? 'm' : 'c'}`, c.type)) ?? fail(reply, 'notFound', 'There is nothing here.');
    });

    // A free item: it goes in the person's library. Never anything with a price.
    app.post<{ Params: { id: string } }>('/v1/market/items/:id/get', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhMarket is for adults.');
      const l = await open(req.params.id, m);
      if (!l) return fail(reply, 'notFound', 'This item isn’t available.');
      if (!l.live!.prices.free) return fail(reply, 'forbidden', 'This item has a price.');
      await ctx.db.query("INSERT INTO market_owned (user_id, listing_id, way, at) VALUES ($1, $2, 'free', $3) ON CONFLICT (user_id, listing_id, way) DO UPDATE SET ended_at = NULL", [m.id, l.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    app.post<{ Params: { id: string }; Body: { reason?: unknown; note?: unknown } }>('/v1/market/items/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await open(req.params.id, m);
      if (!l) return fail(reply, 'notFound', 'This item isn’t available.');
      if (l.owner_id === m.id) return fail(reply, 'invalid', 'You can’t report your own item.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, safety.noteMaxChars) : null;
      const reportId = newId('report');
      await ctx.db.query("INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, 'market-item', $4, $5, $6, $7, $8)", [reportId, m.id, l.owner_id, l.id, reason.id, note || null, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // Saved in the same lists as videos (rule 34). Saving never tells the seller.
    app.post<{ Params: { id: string }; Body: { list?: unknown; on?: unknown } }>('/v1/market/items/:id/save', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await open(req.params.id, m);
      if (!l) return fail(reply, 'notFound', 'This item isn’t available.');
      const ref = typeof req.body?.list === 'string' ? req.body.list : 'later';
      const builtIn = ref === 'later' || ref === 'favourites';
      const now = ctx.now().toISOString();
      const find = async () => (await ctx.db.query<{ id: string }>(`SELECT id FROM saved_lists WHERE owner_id = $1 AND deleted_at IS NULL AND ${builtIn ? 'kind' : 'id'} = $2`, [m.id, ref]))[0]?.id;
      let list = await find();
      if (!list && builtIn && req.body?.on !== false) {
        await ctx.db.query("INSERT INTO saved_lists (id, owner_id, kind, visibility, created_at, updated_at) VALUES ($1, $2, $3, 'private', $4, $4)", [newId('savedList'), m.id, ref, now]);
        list = await find();
      }
      if (!list) return req.body?.on === false ? reply.send({ ok: true }) : fail(reply, 'notFound', 'This list isn’t there any more.');
      if (req.body?.on === false) await ctx.db.query('DELETE FROM market_list_items WHERE list_id = $1 AND listing_id = $2', [list, l.id]);
      else await ctx.db.query('INSERT INTO market_list_items (list_id, listing_id, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [list, l.id, now]);
      return reply.send({ ok: true });
    });
    app.get<{ Querystring: { list?: string } }>('/v1/market/saved', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await ctx.db.query<{ listing_id: string }>("SELECT i.listing_id, max(i.at) AS at FROM market_list_items i JOIN saved_lists s ON s.id = i.list_id WHERE s.owner_id = $1 AND s.deleted_at IS NULL AND ($2::text IS NULL OR s.id = $2 OR s.kind = $2) GROUP BY i.listing_id ORDER BY at DESC LIMIT 200", [m.id, req.query.list ?? null]);
      const shown = new Map((await shownTo(m.id)).map((l) => [l.id, l]));
      return reply.send({ ok: true, items: await cards(rows.map((r) => shown.get(r.listing_id)).filter((l): l is Listing => !!l), m) });
    });

    // ---- What a person has, and their orders ----
    app.get('/v1/market/library', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await ctx.db.query<Listing & { way: string; got: string | Date; until: string | Date | null; order_id: string | null }>(
        'SELECT DISTINCT ON (l.id) l.*, o.way, o.at AS got, o.until, o.order_id FROM market_owned o JOIN market_listings l ON l.id = o.listing_id WHERE o.user_id = $1 AND o.ended_at IS NULL AND (o.until IS NULL OR o.until > $2) AND l.live IS NOT NULL ORDER BY l.id, o.at DESC', [m.id, ctx.now().toISOString()]);
      rows.sort((a, b) => new Date(b.got).getTime() - new Date(a.got).getTime());
      const list = await cards(rows, m);
      const files = rows.length ? await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE listing_id = ANY($1)', [rows.map((r) => r.id)]) : [];
      const notes = rows.length ? await ctx.db.query<{ listing_id: string; note: string; at: string | Date }>('SELECT DISTINCT ON (listing_id) listing_id, note, at FROM market_changes WHERE listing_id = ANY($1) AND note IS NOT NULL ORDER BY listing_id, version DESC', [rows.map((r) => r.id)]) : [];
      const checkOf = await checksOf(ctx, files.map((f) => f.storage_key));
      return reply.send({
        ok: true,
        items: rows.map((r, i) => {
          const n = notes.find((x) => x.listing_id === r.id);
          return { ...list[i]!, way: r.way.startsWith('own:') ? 'own' : r.way, gotAt: iso(r.got), until: iso(r.until), orderId: r.order_id, version: r.version, files: r.live!.files.map((id) => files.find((f) => f.id === id)).filter((f): f is FileRow => !!f).map((f) => ({ id: f.id, name: f.name, bytes: Number(f.bytes), ext: f.ext, check: checkOf(f.storage_key) })), whatsNew: n && new Date(n.at) > new Date(r.got) ? { note: n.note, at: iso(n.at) } : null };
        }),
      });
    });
    app.get<{ Params: { id: string; fid: string } }>('/v1/market/library/:id/files/:fid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const l = await listingOf(ctx.db, req.params.id);
      const mayHave = l && (l.owner_id === m.id ? l.files.includes(req.params.fid) || l.live?.files.includes(req.params.fid) : l.live?.files.includes(req.params.fid) && (await hasItem(ctx.db, m.id, l.id, ctx.now())));
      const f = mayHave ? (await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE id = $1', [req.params.fid]))[0] : undefined;
      if (!f) return fail(reply, 'notFound', 'There is nothing here.');
      if (await anyHarmful(ctx.db, [f.storage_key])) return fail(reply, 'forbidden', HARMFUL_WORDS);
      download(reply, true, f.name);
      reply.header('x-content-type-options', 'nosniff');
      return (await serveStored(req, reply, ctx.files, f.storage_key, mimeOf(f.ext))) ?? fail(reply, 'notFound', 'There is nothing here.');
    });
    app.get<{ Querystring: { as?: string } }>('/v1/market/orders', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await ctx.db.query<Order>(`SELECT * FROM market_orders WHERE ${req.query.as === 'seller' ? 'seller_id' : 'buyer_id'} = $1 ORDER BY created_at DESC, id DESC LIMIT 200`, [m.id]);
      return reply.send({ ok: true, orders: await Promise.all(rows.map((o) => orderView(ctx.db, o, m.id))) });
    });
    app.get<{ Params: { id: string } }>('/v1/market/orders/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const o = await orderById(ctx.db, req.params.id);
      if (!o || (o.buyer_id !== m.id && o.seller_id !== m.id)) return fail(reply, 'notFound', 'This order isn’t here.');
      return reply.send({ ok: true, order: await orderView(ctx.db, o, m.id) });
    });
    type OrderBody = { Params: { id: string }; Body: { kind?: unknown; note?: unknown; refund?: unknown } };
    app.post<OrderBody>('/v1/market/orders/:id/received', async (req, reply) => {
      const m = await who(req, reply);
      return m ? answer(reply, await receive(ctx, req.params.id, m.id)) : reply;
    });
    app.post<OrderBody>('/v1/market/orders/:id/problem', async (req, reply) => {
      const m = await who(req, reply);
      return m ? answer(reply, await reportProblem(ctx, req.params.id, m.id, req.body?.kind, req.body?.note)) : reply;
    });
    app.post<OrderBody>('/v1/market/orders/:id/answer', async (req, reply) => {
      const m = await who(req, reply);
      return m ? answer(reply, await answerProblem(ctx, req.params.id, m.id, req.body ?? {})) : reply;
    });
    app.post<OrderBody>('/v1/market/orders/:id/appeal', async (req, reply) => {
      const m = await who(req, reply);
      return m ? answer(reply, await appealProblem(ctx, req.params.id, m.id, req.body?.note)) : reply;
    });

    // ---- Selling ----
    type Seller = { rules_at: string | Date | null; asked_at: string | Date | null; identity_at: string | Date | null; payout_at: string | Date | null; approved_at: string | Date | null; paused_at: string | Date | null; paused_reason: string | null; first_by: string | null };
    const sellerOf = async (id: string) => (await ctx.db.query<Seller>('SELECT * FROM market_sellers WHERE user_id = $1', [id]))[0] ?? null;
    /** A person who may make listings, or a plain reason why not (already sent). */
    async function seller(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const m = await who(req, reply);
      if (!m) return null;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Selling on YuhMarket is for adults.'), null;
      const s = await sellerOf(m.id);
      if (!s?.rules_at) return fail(reply, 'forbidden', 'Read the seller rules first.', { field: 'rules' }), null;
      if (s.paused_at) return fail(reply, 'forbidden', `Selling is paused: ${s.paused_reason ?? 'a person is looking at your account.'}`), null;
      if (await pausedForReview(ctx.db, m.id)) return fail(reply, 'forbidden', 'Selling is paused while a person reviews your account.'), null;
      return m;
    }
    async function own(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; l: Listing } | null> {
      const m = await seller(req, reply);
      if (!m) return null;
      const l = await listingOf(ctx.db, req.params.id, m.id);
      if (!l) return fail(reply, 'notFound', 'This item isn’t here.'), null;
      return { m, l };
    }
    /** Where the files of its working copy are kept, its clip's too. */
    const keysOf = async (l: Listing) => (await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE listing_id = $1 AND (id = ANY($2) OR id = $3)', [l.id, l.files, l.clip])).map((f) => f.storage_key);
    /** What is still missing before it can be sent for its check. */
    async function missing(l: Listing): Promise<string[]> {
      const out: string[] = [];
      if (l.title.length < L.titleMin) out.push('title');
      if (l.about.length < 10) out.push('about');
      if (priceProblem(l.category, l.prices)) out.push('price');
      if (!l.files.length) out.push('files');
      const kind = previewOf(l.category);
      if (kind === 'audio' || kind === 'video') {
        const from = l.clip ?? l.files[0];
        if (!from || !(await ctx.db.query("SELECT 1 FROM market_previews WHERE id = $1 AND status IN ('shown', 'held', 'checking')", [`clip_${from}`])).length) out.push('clip');
      } else if (!l.pictures.length && !(kind === 'sample' && l.sample)) out.push('preview');
      if ((marketCategory(l.category).group as { cultureRules?: boolean }).cultureRules && !l.culture) out.push('culture');
      return out;
    }
    async function mineView(l: Listing) {
      const files = await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE listing_id = $1', [l.id]);
      const pics = await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE listing_id = $1 AND status <> 'escalated'", [l.id]);
      const checkOf = await checksOf(ctx, files.map((f) => f.storage_key));
      const name = (f: FileRow) => {
        const clip = pics.find((p) => p.id === `clip_${f.id}`);
        return { id: f.id, name: f.name, bytes: Number(f.bytes), ext: f.ext, check: checkOf(f.storage_key), clip: clip ? { kind: clip.kind, status: clip.status, seconds: clip.seconds } : null };
      };
      return {
        id: l.id, code: l.code, category: l.category, title: l.title, about: l.about, languages: l.languages, offline: l.offline, prices: l.prices, sample: l.sample, culture: l.culture, whatsNew: l.whats_new,
        state: l.state, reason: l.decline_reason, onSale: Boolean(l.live) && !l.paused_at && !l.taken_down_at, takenDown: Boolean(l.taken_down_at), paused: Boolean(l.paused_at), hasLive: Boolean(l.live), changed: l.live ? spelled(workingCopy(l)) !== spelled(l.live) : true,
        files: l.files.map((id) => files.find((f) => f.id === id)).filter((f): f is FileRow => !!f).map(name),
        clip: l.clip ? name(files.find((f) => f.id === l.clip)!) : null,
        pictures: l.pictures.map((id) => pics.find((p) => p.id === id)).filter((p): p is Preview => !!p).map((p) => ({ id: p.id, status: p.status, width: p.width, height: p.height })),
        keeps: Object.fromEntries(SALE_WAYS.filter((w) => l.prices[w] !== undefined).map((w) => [w, keptOf(l.prices[w]!, w)])),
        missing: await missing(l),
      };
    }
    const changed = (l: Listing) => ctx.db.query("UPDATE market_listings SET updated_at = $2, state = CASE WHEN state IN ('waiting', 'declined') THEN 'draft' ELSE state END, sent_at = NULL WHERE id = $1", [l.id, ctx.now().toISOString()]);
    const sendMine = async (reply: FastifyReply, id: string) => reply.send({ ok: true, listing: await mineView((await listingOf(ctx.db, id))!) });

    app.get('/v1/market/selling', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const s = await sellerOf(m.id);
      const rows = await ctx.db.query<Listing>("SELECT * FROM market_listings WHERE owner_id = $1 AND state <> 'removed' ORDER BY created_at DESC, id DESC", [m.id]);
      return reply.send({
        ok: true,
        seller: { ageChecked: Boolean(m.age_checked_at), rulesRead: Boolean(s?.rules_at), asked: Boolean(s?.asked_at), identity: Boolean(s?.identity_at), payout: Boolean(s?.payout_at), approved: Boolean(s?.approved_at), paused: s?.paused_at ? (s.paused_reason ?? '') : null },
        listings: await Promise.all(rows.map(mineView)),
      });
    });
    app.post('/v1/market/selling/rules', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Selling on YuhMarket is for adults.');
      await ctx.db.query('INSERT INTO market_sellers (user_id, rules_at) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET rules_at = coalesce(market_sellers.rules_at, $2)', [m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    app.post('/v1/market/selling/checks', async (req, reply) => {
      const m = await seller(req, reply);
      if (!m) return reply;
      await ctx.db.query('UPDATE market_sellers SET asked_at = coalesce(asked_at, $2) WHERE user_id = $1', [m.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    type Body = { category?: unknown; title?: unknown; about?: unknown; languages?: unknown; offline?: unknown; prices?: unknown; sample?: unknown; culture?: unknown; whatsNew?: unknown; pictures?: unknown };
    /** Reads what was sent into columns; the first problem is said in plain words with its field. */
    function read(b: Body, l: Listing | null): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      const text = (v: unknown, max: number, field: string, name: string): string | { field: string; message: string } => {
        const t = cleanText(v, max);
        if (t.length > max) return { field, message: `Keep the ${name} under ${max} characters.` };
        if (offPlatform(t)) return { field, message: `The ${name} can’t share phone numbers, addresses, other apps, links or payment details.` };
        return t;
      };
      if (b.category !== undefined || !l) {
        if (!marketCategories().some((c) => c.id === b.category)) return { field: 'category', message: 'Choose a category.' };
        const g = marketCategory(String(b.category)).group;
        if ((g as { opensIn?: string }).opensIn) return { field: 'category', message: `${g.label.en} are made in ${(g as { opensIn?: string }).opensIn}.` };
        set.category = b.category;
      }
      for (const [key, max, name] of [['title', L.titleMax, 'title'], ['about', L.aboutMax, 'description'], ['sample', L.sampleMax, 'sample'], ['whatsNew', L.whatsNewMax, 'note']] as const) {
        if (b[key] === undefined) continue;
        const t = text(b[key], max, key, name);
        if (typeof t !== 'string') return t;
        set[key === 'whatsNew' ? 'whats_new' : key] = key === 'title' ? t.replace(/\s+/g, ' ') : key === 'about' ? t : t || null;
      }
      if (b.languages !== undefined) {
        if (!Array.isArray(b.languages) || b.languages.length > 20 || !b.languages.every((x) => typeof x === 'string' && languageByCode(x))) return { field: 'languages', message: 'Choose languages from the list.' };
        set.languages = [...new Set(b.languages)];
      }
      if (b.offline !== undefined) set.offline = b.offline === true;
      if (b.culture !== undefined) {
        if (b.culture !== null && b.culture !== 'mine' && b.culture !== 'advisor') return { field: 'culture', message: 'Say whether it is from your own culture.' };
        set.culture = b.culture;
      }
      if (b.prices !== undefined) {
        const given = (b.prices ?? {}) as Record<string, unknown>;
        const prices: Prices = given.free === true ? { free: true } : {};
        for (const w of SALE_WAYS) if (typeof given[w] === 'number') prices[w] = given[w] as number;
        const p = priceProblem(String(set.category ?? l?.category), prices);
        const [min, max] = [(L.price.minCents / 100).toFixed(2), (L.price.maxCents / 100).toFixed(0)];
        // An unfinished draft may wait for its price; anything else must be right.
        if (p && p !== 'none') return { field: 'prices', message: { low: `The lowest price is $${min}.`, high: `The highest price is $${max}.`, way: 'This category isn’t sold that way.', order: 'A wider licence can’t cost less than a smaller one.', both: 'Choose free or a price, not both.' }[p] };
        set.prices = JSON.stringify(prices);
      }
      if (b.pictures !== undefined && l) {
        // Only the order of the pictures it already has, or fewer of them.
        if (!Array.isArray(b.pictures) || !b.pictures.every((x) => l.pictures.includes(x as string)) || new Set(b.pictures).size !== b.pictures.length) return { field: 'pictures', message: 'Add pictures first.' };
        set.pictures = b.pictures;
      }
      return { set };
    }

    app.post<{ Body: Body }>('/v1/market/listings', async (req, reply) => {
      const m = await seller(req, reply);
      if (!m) return reply;
      const n = Number((await ctx.db.query<{ n: number }>("SELECT count(*)::int AS n FROM market_listings WHERE owner_id = $1 AND state <> 'removed'", [m.id]))[0]!.n);
      if (n >= L.maxListings) return fail(reply, 'rateLimited', `You can have up to ${L.maxListings} items.`);
      const r = read({ title: '', ...req.body }, null);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const total = Number((await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM market_listings'))[0]!.n);
      let code = '';
      do code = newCode((k) => new Uint8Array(randomBytes(k)), codeLength(total));
      while ((await ctx.db.query('SELECT 1 FROM market_listings WHERE code = $1', [code])).length);
      const id = newId('listing', ctx.now().getTime());
      const cols = Object.keys(r.set);
      await ctx.db.query(`INSERT INTO market_listings (id, owner_id, code, created_at, updated_at, ${cols.join(', ')}) VALUES ($1, $2, $3, $4, $4, ${cols.map((_, i) => `$${i + 5}`).join(', ')})`, [id, m.id, code, ctx.now().toISOString(), ...Object.values(r.set)]);
      reply.status(201);
      return sendMine(reply, id);
    });
    app.put<{ Params: { id: string }; Body: Body }>('/v1/market/listings/:id', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const r = read(req.body ?? {}, x.l);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      // A new category may not allow the prices or the kind of files it had: those are chosen again.
      if (r.set.category && r.set.category !== x.l.category && r.set.prices === undefined && priceProblem(String(r.set.category), x.l.prices)) r.set.prices = '{}';
      const cols = Object.keys(r.set);
      if (cols.length) await ctx.db.query(`UPDATE market_listings SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`, [x.l.id, ...Object.values(r.set)]);
      await changed(x.l);
      await clearUnused(ctx, (await listingOf(ctx.db, x.l.id))!);
      return sendMine(reply, x.l.id);
    });

    app.post<{ Params: { id: string }; Body: { data?: unknown } }>('/v1/market/listings/:id/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const most = previewOf(x.l.category) === 'pages' ? M.previews.byKind.pages.maxPages : L.maxPictures;
      if (x.l.pictures.length >= most) return fail(reply, 'invalid', `You can add up to ${most} pictures here.`, { field: 'pictures' });
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const raw = Uint8Array.from(Buffer.from(req.body.data, 'base64'));
      const seen = inspect(raw);
      if (!seen.ok) return fail(reply, 'invalid', seen.reason === 'moving' ? 'Moving pictures can’t be used. Choose a still picture.' : 'This file is not a picture we can use. Choose a PNG, JPEG or WebP picture.', { field: 'data' });
      const size = sizeProblem(KIND, seen.width, seen.height, raw.length);
      if (size) return fail(reply, 'invalid', size.reason === 'too-small' ? `This picture is too small. Choose one at least ${size.limit} pixels wide.` : size.reason === 'wrong-shape' ? 'This picture is too long and thin. Choose one up to 4 times as long as it is wide.' : 'This picture is too large. The app makes it smaller for you; try again from the app.', { field: 'data' });
      let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
      try {
        rebuilt = await cleanRebuild(raw, seen.type, KIND);
      } catch {
        return fail(reply, 'invalid', 'This picture couldn’t be read. Try another one.', { field: 'data' });
      }
      const username = (await people(ctx.db, [x.m.id], ctx.now())).get(x.m.id)?.username ?? 'yuhshi';
      const id = newId('photo', ctx.now().getTime());
      const prefix = `market/${x.l.id}/${id}/`;
      for (const s of rebuilt.sizes) {
        await ctx.files.put(`${prefix}c${s.width}.webp`, s.bytes, 'image/webp');
        await ctx.files.put(`${prefix}m${s.width}.webp`, await encodeWebp(markPicture(await decode(s.bytes, 'image/webp'), username)), 'image/webp');
      }
      await ctx.files.put(`${prefix}in`, raw, seen.type);
      const p: Preview = { id, listing_id: x.l.id, kind: 'picture', status: 'checking', reason: null, storage_key: prefix, sizes: rebuilt.sizes.map((s) => s.width).join(','), type: 'image/webp', width: rebuilt.upright.width, height: rebuilt.upright.height, seconds: null };
      await ctx.db.query("INSERT INTO market_previews (id, listing_id, kind, status, storage_key, sizes, type, width, height, created_at) VALUES ($1, $2, 'picture', 'checking', $3, $4, $5, $6, $7, $8)", [id, x.l.id, prefix, p.sizes, p.type, p.width, p.height, ctx.now().toISOString()]);
      const status = await scanPreview(ctx, scanner, p, x.m.id, raw, [rebuilt.upright]);
      if (status === 'refused' || status === 'escalated') return fail(reply, 'invalid', 'This picture can’t be used on YuhMarket. Choose another one.', { field: 'data' });
      await ctx.db.query('UPDATE market_listings SET pictures = array_append(pictures, $2) WHERE id = $1', [x.l.id, id]);
      await changed(x.l);
      return sendMine(reply, x.l.id);
    });
    // The seller's own pictures while they work on it, always clean.
    app.get<{ Params: { id: string; pid: string } }>('/v1/market/listings/:id/pictures/:pid', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const p = (await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = $1 AND listing_id = $2 AND kind = 'picture' AND status <> 'escalated'", [req.params.pid, x.l.id]))[0];
      const file = p && (await ctx.files.get(`${p.storage_key}c${sizeFor(sizesOf(p), 320)}.webp`));
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('cache-control', 'private, no-store').send(Buffer.from(file.bytes));
    });

    // The item's files, in pieces: each is tried again on its own, and a break costs one piece (as for long videos).
    const SET = /^[a-z0-9-]{8,64}$/;
    app.post<{ Params: { id: string }; Querystring: { set?: string; n?: string }; Body: Buffer }>('/v1/market/listings/:id/pieces', { bodyLimit: F.pieceBytes + 1024 }, async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const set = String(req.query.set ?? '');
      const n = Number(req.query.n);
      if (!SET.test(set) || !Number.isInteger(n) || n < 0) return fail(reply, 'invalid', 'Send the file again from the app.', { field: 'data' });
      if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length > F.pieceBytes) return fail(reply, 'invalid', 'Send the file again from the app.', { field: 'data' });
      const sent = Number((await ctx.db.query<{ total: string | number }>('SELECT coalesce(sum(bytes), 0) AS total FROM market_pieces WHERE owner_id = $1 AND set_id = $2 AND n <> $3', [x.m.id, set, n]))[0]!.total);
      if (n >= Math.ceil(F.maxBytes / F.pieceBytes) || sent + req.body.length > F.maxBytes) return fail(reply, 'invalid', `This file is too large. A file can be up to ${F.maxBytes / MB} MB.`, { field: 'data' });
      // The files of an item count as the seller's storage (registers/kept-files.v1.json).
      const full = await noRoomFor(ctx, x.m.id, sent + req.body.length);
      if (full) return fail(reply, 'conflict', full, { field: 'storage' });
      const key = `market-pieces/${x.m.id}/${set}/${n}`;
      await ctx.files.put(key, new Uint8Array(req.body), 'application/octet-stream');
      await ctx.db.query('INSERT INTO market_pieces (owner_id, set_id, n, storage_key, bytes, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (owner_id, set_id, n) DO UPDATE SET bytes = EXCLUDED.bytes, created_at = EXCLUDED.created_at', [x.m.id, set, n, key, req.body.length, ctx.now().toISOString()]);
      return reply.send({ ok: true, n });
    });
    app.post<{ Params: { id: string }; Body: { set?: unknown; count?: unknown; name?: unknown; role?: unknown; start?: unknown } }>('/v1/market/listings/:id/files', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const role = req.body?.role === 'clip' ? 'clip' : 'item';
      if (role === 'item' && x.l.files.length >= F.maxFiles) return fail(reply, 'invalid', `An item can have up to ${F.maxFiles} files. Put more in one zip.`, { field: 'files' });
      const set = String(req.body?.set ?? '');
      const rows = await ctx.db.query<{ n: number; storage_key: string }>('SELECT n, storage_key FROM market_pieces WHERE owner_id = $1 AND set_id = $2 ORDER BY n', [x.m.id, set]);
      if (!rows.length || rows.length !== Number(req.body?.count) || rows.some((r, i) => r.n !== i)) return reply.status(422).send({ ok: false, code: 'invalid', field: 'pieces', message: 'Some parts of the file did not arrive. Sending them again.', have: rows.map((r) => r.n) });
      const id = newId('file', ctx.now().getTime());
      const dir = await mkdtemp(join(tmpdir(), 'yuhshi-market-'));
      const clear = async () => {
        for (const r of rows) await ctx.files.remove(r.storage_key);
        await ctx.db.query('DELETE FROM market_pieces WHERE owner_id = $1 AND set_id = $2', [x.m.id, set]);
      };
      try {
        const path = join(dir, 'in');
        await writeFile(path, new Uint8Array(0), { mode: 0o600 });
        for (const r of rows) {
          const part = await ctx.files.get(r.storage_key);
          if (!part) return fail(reply, 'invalid', 'Some parts of the file did not arrive. Send it again.', { field: 'data' });
          await appendFile(path, part.bytes);
        }
        const name = typeof req.body?.name === 'string' ? req.body.name : 'file';
        const kind = await readItemFile(path, name);
        const allowed = fileTypesFor(x.l.category);
        const preview = previewOf(x.l.category);
        if (!kind.ok || !allowed.includes(kind.ext)) {
          await clear();
          const why = kind.ok || kind.reason === 'unknown' ? `This kind of file can’t be sold here. Use ${allowed.join(', ')}.` : { program: 'Programs can’t be sold on YuhMarket, also inside a zip. Apps belong in YuhStore.', locked: 'This zip is locked with a password. Send it unlocked, so it can be checked.', broken: 'This file couldn’t be read. Try saving it again.' }[kind.reason];
          return fail(reply, 'invalid', why, { field: 'data' });
        }
        // Sound and video items get their clip now, from this file or from one chosen for it (a zip can't be played).
        let clip: Clip | null = null;
        if ((preview === 'audio' || preview === 'video') && kind.ext !== 'zip') {
          const username = (await people(ctx.db, [x.m.id], ctx.now())).get(x.m.id)?.username ?? 'yuhshi';
          const start = Math.max(0, Number(req.body?.start) || 0);
          clip = preview === 'audio' ? await audioClip(path, start) : await videoClip(path, username, start);
          if (!clip) {
            await clear();
            return fail(reply, 'invalid', 'This file couldn’t be played. Try saving it again.', { field: 'data' });
          }
          // The copyright check (rule 44): the whole sound where it is short enough to print, else its clip.
          const whole = preview === 'audio' && (await stat(path)).size <= media.kinds.audioFile.pickedMaxBytes ? new Uint8Array(await readFile(path)) : null;
          const type = whole && audioFileType(whole);
          let sound = whole && type ? await takeAudioFile(whole, type) : null;
          if (!sound?.ok && preview === 'audio') sound = await takeAudioFile(clip.clean, 'audio/mp4');
          const print = sound?.ok ? sound.print : preview === 'video' ? await intake(clip.clean, clip.type as VideoType).then((v) => (v.ok ? v.print : null)) : null;
          // Kept for each file, so a licence for the item clears the song in its (../market/licences.ts).
          const match = matchWords(await checkSound(ctx.db, ctx.now(), soundKey(x.l.id, id), x.m.id, print), 'sound');
          if (match) {
            await clear();
            return fail(reply, 'invalid', match, { field: 'data' });
          }
        } else if (role === 'clip') {
          await clear();
          return fail(reply, 'invalid', 'Choose a sound or a video for the clip.', { field: 'data' });
        }
        const key = `market/${x.l.id}/files/${id}`;
        await putPath(ctx.files, key, path, mimeOf(kind.ext));
        await clear();
        await ctx.db.query('INSERT INTO market_files (id, listing_id, name, ext, bytes, storage_key, role, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, x.l.id, safeName(name, kind.ext), kind.ext, (await stat(path)).size, key, role, ctx.now().toISOString()]);
        if (clip) {
          const prefix = `market/${x.l.id}/clips/${id}/`;
          await ctx.files.put(`${prefix}c`, clip.clean, clip.type);
          await ctx.files.put(`${prefix}m`, clip.marked, clip.type);
          const p: Preview = { id: `clip_${id}`, listing_id: x.l.id, kind: preview as 'audio' | 'video', status: 'checking', reason: null, storage_key: prefix, sizes: null, type: clip.type, width: clip.width ?? null, height: clip.height ?? null, seconds: clip.seconds };
          await ctx.db.query("INSERT INTO market_previews (id, listing_id, kind, status, storage_key, type, width, height, seconds, created_at) VALUES ($1, $2, $3, 'checking', $4, $5, $6, $7, $8, $9)", [p.id, x.l.id, p.kind, prefix, p.type, p.width, p.height, p.seconds, ctx.now().toISOString()]);
          const status = await scanPreview(ctx, scanner, p, x.m.id, clip.clean, await framesOf(clip));
          if (status === 'refused' || status === 'escalated') {
            await ctx.files.remove(key);
            await ctx.db.query('DELETE FROM market_files WHERE id = $1', [id]);
            return fail(reply, 'invalid', 'This video can’t be sold on YuhMarket.', { field: 'data' });
          }
        }
        await ctx.db.query(role === 'clip' ? 'UPDATE market_listings SET clip = $2 WHERE id = $1' : 'UPDATE market_listings SET files = array_append(files, $2) WHERE id = $1', [x.l.id, id]);
        await changed(x.l);
        await clearUnused(ctx, (await listingOf(ctx.db, x.l.id))!);
        return sendMine(reply, x.l.id);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
    app.delete<{ Params: { id: string; fid: string } }>('/v1/market/listings/:id/files/:fid', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      await ctx.db.query('UPDATE market_listings SET files = array_remove(files, $2), clip = nullif(clip, $2) WHERE id = $1', [x.l.id, req.params.fid]);
      await changed(x.l);
      await clearUnused(ctx, (await listingOf(ctx.db, x.l.id))!);
      return sendMine(reply, x.l.id);
    });

    app.post<{ Params: { id: string } }>('/v1/market/listings/:id/send', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const need = await missing(x.l);
      if (need.length) return fail(reply, 'invalid', 'Finish the parts marked below first.', { field: need[0]! });
      if (!x.l.prices.free && !(await sellerOf(x.m.id))?.approved_at) return fail(reply, 'forbidden', 'Finish the seller checks before selling something with a price. You can offer it free until then.', { field: 'checks' });
      if (await anyHarmful(ctx.db, await keysOf(x.l))) return fail(reply, 'invalid', 'YuhCheck found something harmful in a file. Take that file out and add a clean one.', { field: 'files' });
      if (x.l.state === 'waiting') return sendMine(reply, x.l.id);
      // Only the price changed: new buyers pay it from now on, with nothing new to check (registers/edits.v1.json).
      if (x.l.live && !x.l.taken_down_at && sameButPrice(workingCopy(x.l), x.l.live)) await ctx.db.query("UPDATE market_listings SET live = $2, state = 'listed', updated_at = $3 WHERE id = $1", [x.l.id, JSON.stringify(workingCopy(x.l)), ctx.now().toISOString()]);
      else await ctx.db.query("UPDATE market_listings SET state = 'waiting', decline_reason = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [x.l.id, ctx.now().toISOString()]);
      return sendMine(reply, x.l.id);
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/market/listings/:id/pause', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      // Someone is the only one who may have it, for as long as their licence runs.
      if (req.body?.on === false && (await onlyRuns(ctx.db, x.l.id, ctx.now()))) return fail(reply, 'conflict', 'Someone has the only licence for this item. You can put it back on sale when it ends.', { field: 'only' });
      await ctx.db.query('UPDATE market_listings SET paused_at = $2 WHERE id = $1', [x.l.id, req.body?.on === false ? null : ctx.now().toISOString()]);
      return sendMine(reply, x.l.id);
    });
    // Taking an item off YuhMarket for good. People who have it keep it.
    app.delete<{ Params: { id: string } }>('/v1/market/listings/:id', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const kept = (await ctx.db.query('SELECT 1 FROM market_owned WHERE listing_id = $1 AND ended_at IS NULL LIMIT 1', [x.l.id])).length > 0;
      if (kept) {
        await ctx.db.query("UPDATE market_listings SET paused_at = coalesce(paused_at, $2), state = 'listed' WHERE id = $1", [x.l.id, ctx.now().toISOString()]);
        return reply.send({ ok: true, kept: true });
      }
      await ctx.db.query("UPDATE market_listings SET state = 'removed', live = NULL, files = '{}', pictures = '{}', clip = NULL WHERE id = $1", [x.l.id]);
      await ctx.db.query('DELETE FROM market_list_items WHERE listing_id = $1', [x.l.id]);
      await clearUnused(ctx, (await ctx.db.query<Listing>('SELECT * FROM market_listings WHERE id = $1', [x.l.id]))[0]!);
      return reply.send({ ok: true, kept: false });
    });

    // ---- Staff (content role): every listing is checked by a person before it shows ----
    app.get('/internal/v1/market/listings', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Listing>("SELECT * FROM market_listings WHERE state = 'waiting' ORDER BY sent_at LIMIT 100");
      const by = await people(ctx.db, [...new Set(rows.map((l) => l.owner_id))], ctx.now());
      return reply.send({ ok: true, items: await Promise.all(rows.map(async (l) => ({ ...(await mineView(l)), by: by.get(l.owner_id)?.username ?? null, country: by.get(l.owner_id)?.country ?? null, own: l.owner_id === staffId, cultureRules: Boolean((marketCategory(l.category).group as { cultureRules?: boolean }).cultureRules), isUpdate: Boolean(l.live) }))) });
    });
    app.get<{ Params: { id: string; what: string; fid: string } }>('/internal/v1/market/listings/:id/:what/:fid', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const none = () => fail(reply, 'notFound', 'There is nothing here.');
      if (req.params.what === 'file') {
        const f = (await ctx.db.query<FileRow>('SELECT * FROM market_files WHERE id = $1 AND listing_id = $2', [req.params.fid, req.params.id]))[0];
        if (!f) return none();
        if (await anyHarmful(ctx.db, [f.storage_key])) return fail(reply, 'forbidden', HARMFUL_WORDS);
        download(reply, true, f.name);
        reply.header('x-content-type-options', 'nosniff');
        return (await serveStored(req, reply, ctx.files, f.storage_key, mimeOf(f.ext))) ?? none();
      }
      const p = (await ctx.db.query<Preview>("SELECT * FROM market_previews WHERE id = $1 AND listing_id = $2 AND status <> 'escalated'", [req.params.fid, req.params.id]))[0];
      if (!p) return none();
      return (await serveStored(req, reply, ctx.files, p.kind === 'picture' ? `${p.storage_key}c${sizeFor(sizesOf(p), 1280)}.webp` : `${p.storage_key}c`, p.type)) ?? none();
    });
    app.post<{ Params: { id: string }; Body: { approve?: unknown; reason?: unknown; cultureChecked?: unknown } }>('/internal/v1/market/listings/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const l = await listingOf(ctx.db, req.params.id);
      if (!l || l.state !== 'waiting') return fail(reply, 'conflict', 'This item is already answered, or its seller is changing it.');
      if (l.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must check your own item.');
      const now = ctx.now();
      if (req.body?.approve !== true) {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
        if (!reason) return fail(reply, 'invalid', 'Say why, so the seller can put it right.', { field: 'reason' });
        await ctx.db.query("UPDATE market_listings SET state = 'declined', decline_reason = $2, updated_at = $3 WHERE id = $1", [l.id, reason, now.toISOString()]);
        await notify(ctx.db, { userId: l.owner_id, kind: 'market-answered', subject: l.id, now });
        return reply.send({ ok: true });
      }
      const cultural = Boolean((marketCategory(l.category).group as { cultureRules?: boolean }).cultureRules);
      if (cultural && l.culture === 'advisor' && req.body?.cultureChecked !== true) return fail(reply, 'invalid', 'A cultural advisor must check this item first.', { field: 'cultureChecked' });
      const held = await ctx.db.query("SELECT 1 FROM market_previews WHERE listing_id = $1 AND status = 'checking' AND (id = ANY($2) OR id = $3)", [l.id, l.pictures, `clip_${l.clip ?? l.files[0] ?? ''}`]);
      if (held.length) return fail(reply, 'conflict', 'A preview is still being checked. Try again in a minute.');
      const stop = await approvalStop(ctx, await keysOf(l));
      if (stop) return fail(reply, 'conflict', stop);
      const version = l.version + 1;
      await ctx.db.transaction(async (tx) => {
        // A person has now looked at anything the scan held for them.
        await tx.query("UPDATE market_previews SET status = 'shown' WHERE listing_id = $1 AND status = 'held' AND (id = ANY($2) OR id LIKE 'clip_%')", [l.id, l.pictures]);
        await tx.query("UPDATE market_listings SET live = $2, state = 'listed', version = $3, listed_at = coalesce(listed_at, $4), updated_at = $4, whats_new = NULL, taken_down_at = NULL, culture_checked_by = $5 WHERE id = $1", [l.id, JSON.stringify(workingCopy(l)), version, now.toISOString(), cultural ? staffId : null]);
        await tx.query('INSERT INTO market_changes (listing_id, version, note, at) VALUES ($1, $2, $3, $4)', [l.id, version, l.live ? l.whats_new : null, now.toISOString()]);
        await notify(tx, { userId: l.owner_id, kind: 'market-answered', subject: l.id, now });
        // New files are free for everyone who has it, with what changed.
        if (l.live && l.live.files.join() !== l.files.join()) for (const { user_id } of await tx.query<{ user_id: string }>('SELECT DISTINCT user_id FROM market_owned WHERE listing_id = $1 AND ended_at IS NULL AND (until IS NULL OR until > $2)', [l.id, now.toISOString()])) await notify(tx, { userId: user_id, kind: 'market-update', subject: l.id, actorId: l.owner_id, now });
      });
      await clearUnused(ctx, (await listingOf(ctx.db, l.id))!);
      return reply.send({ ok: true });
    });
    // A reported item comes off YuhMarket at once; the seller reads why and people who have it keep it.
    app.post<{ Params: { id: string }; Body: { reason?: unknown; rule?: unknown } }>('/internal/v1/market/listings/:id/take-down', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
      if (!reason) return fail(reply, 'invalid', 'Say why: the seller reads this.', { field: 'reason' });
      const l = await listingOf(ctx.db, req.params.id);
      if (!l) return fail(reply, 'notFound', 'There is no such item.');
      // Counted when the reviewer names the rule it breaks (registers/violations.v1.json tracks.selling).
      if (l.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must decide on your own item.');
      const rule = ruleIn(req.body?.rule);
      if (rule) await ctx.db.transaction((tx) => violate(tx as unknown as Db, { userId: l.owner_id, rule, what: 'market-item', subjectId: l.id, by: staffId }, ctx.now()));
      await ctx.db.query("UPDATE market_listings SET state = 'declined', decline_reason = $2, taken_down_at = $3, updated_at = $3 WHERE id = $1", [l.id, reason, ctx.now().toISOString()]);
      if (!rule) await notify(ctx.db, { userId: l.owner_id, kind: 'market-answered', subject: l.id, now: ctx.now() });
      return reply.send({ ok: true });
    });

    // Safety's list: items people reported, newest first, or the ones found by code, id or the seller's @username.
    app.get<{ Querystring: { q?: string } }>('/internal/v1/market/items', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const q = (req.query.q ?? '').trim().replace(/^@/, '').slice(0, 80);
      const rows = q
        ? await ctx.db.query<Listing>("SELECT l.* FROM market_listings l WHERE l.state <> 'removed' AND (l.id = $1 OR l.code = lower($1) OR l.owner_id = (SELECT owner_id FROM usernames WHERE name = lower($1))) ORDER BY l.created_at DESC LIMIT 100", [q])
        : await ctx.db.query<Listing>("SELECT l.* FROM market_listings l JOIN (SELECT subject_id, max(created_at) AS at FROM reports WHERE subject_kind = 'market-item' AND status = 'open' GROUP BY subject_id) r ON r.subject_id = l.id ORDER BY r.at DESC LIMIT 100");
      const by = await people(ctx.db, [...new Set(rows.map((l) => l.owner_id))], ctx.now());
      const told = await ctx.db.query<{ subject_id: string; reason: string }>("SELECT DISTINCT subject_id, reason FROM reports WHERE subject_kind = 'market-item' AND status = 'open' AND subject_id = ANY($1)", [rows.map((l) => l.id)]);
      const paused = await ctx.db.query<{ user_id: string }>('SELECT user_id FROM market_sellers WHERE paused_at IS NOT NULL AND user_id = ANY($1)', [rows.map((l) => l.owner_id)]);
      return reply.send({ ok: true, items: rows.map((l) => ({ id: l.id, code: l.code, title: l.title, category: l.category, sellerId: l.owner_id, by: by.get(l.owner_id)?.username ?? null, onSale: Boolean(l.live) && !l.paused_at && !l.taken_down_at, takenDown: Boolean(l.taken_down_at), sellerPaused: paused.some((x) => x.user_id === l.owner_id), reasons: told.filter((t) => t.subject_id === l.id).map((t) => t.reason) })) });
    });

    // Sellers waiting: the partner's results, then two different staff members (L18). Never YuhAssist alone.
    app.get('/internal/v1/market/sellers', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Seller & { user_id: string }>('SELECT * FROM market_sellers WHERE asked_at IS NOT NULL AND approved_at IS NULL ORDER BY asked_at LIMIT 100');
      const by = await people(ctx.db, rows.map((r) => r.user_id), ctx.now());
      return reply.send({ ok: true, items: rows.map((r) => ({ userId: r.user_id, username: by.get(r.user_id)?.username ?? null, country: by.get(r.user_id)?.country ?? null, askedAt: iso(r.asked_at), identity: Boolean(r.identity_at), payout: Boolean(r.payout_at), firstDone: Boolean(r.first_by), firstByYou: r.first_by === staffId, own: r.user_id === staffId })) });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/market/sellers/:id/approve', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const s = await sellerOf(req.params.id);
      if (!s?.asked_at || s.approved_at) return fail(reply, 'conflict', 'This seller isn’t waiting.');
      if (req.params.id === staffId) return fail(reply, 'forbidden', 'Someone else must approve you.');
      if (!s.identity_at || !s.payout_at) return fail(reply, 'conflict', 'The partner’s identity and payout checks must pass first.');
      if (s.first_by === staffId) return fail(reply, 'forbidden', 'A second staff member must approve.');
      if (!s.first_by) await ctx.db.query('UPDATE market_sellers SET first_by = $2 WHERE user_id = $1', [req.params.id, staffId]);
      else {
        await ctx.db.query('UPDATE market_sellers SET approved_by = $2, approved_at = $3 WHERE user_id = $1', [req.params.id, staffId, ctx.now().toISOString()]);
        await notify(ctx.db, { userId: req.params.id, kind: 'market-answered', subject: req.params.id, now: ctx.now() });
      }
      return reply.send({ ok: true, approved: Boolean(s.first_by) });
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; on?: unknown } }>('/internal/v1/market/sellers/:id/pause', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      const on = req.body?.on !== false;
      if (on && !reason) return fail(reply, 'invalid', 'Say why: the seller reads this.', { field: 'reason' });
      const done = await ctx.db.query('UPDATE market_sellers SET paused_at = $2, paused_reason = $3 WHERE user_id = $1 RETURNING user_id', [req.params.id, on ? ctx.now().toISOString() : null, on ? reason : null]);
      if (!done.length) return fail(reply, 'notFound', 'This person isn’t a seller.');
      await notify(ctx.db, { userId: req.params.id, kind: 'market-answered', subject: req.params.id, now: ctx.now() });
      return reply.send({ ok: true });
    });

    // Order problems for a reviewer: the seller had their time, or answered, or someone appealed.
    app.get('/internal/v1/market/problems', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const rows = await ctx.db.query<Order>("SELECT * FROM market_orders WHERE step = 'in-dispute' AND ((decision IS NULL AND (fix_by <= $1 OR seller_answer IS NOT NULL)) OR appealed_at IS NOT NULL) ORDER BY problem_at LIMIT 100", [ctx.now().toISOString()]);
      return reply.send({ ok: true, items: await Promise.all(rows.map(async (o) => ({ ...(await orderView(ctx.db, o, o.buyer_id)), appealNote: o.appeal_note, decidedByYou: o.decided_by === staffId }))) });
    });
    app.post<{ Params: { id: string }; Body: { side?: unknown; note?: unknown } }>('/internal/v1/market/problems/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      return staffId ? answer(reply, await decideProblem(ctx, req.params.id, staffId, req.body?.side, req.body?.note)) : reply;
    });
  };
}
