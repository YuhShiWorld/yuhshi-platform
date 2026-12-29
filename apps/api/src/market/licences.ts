/**
 * YuhMarket's licences (registers/market.v1.json licensing; owner, 2026-12-29). Every licence bought gets a number. Whether
 * it still runs is what `market_owned` says, so money that went back, a bank's decision and an ended time all end it the
 * same way. A licence of its own is asked for, priced by the item's maker and paid in the one checkout; nothing is agreed
 * before that. Being the only one pauses the item in YuhMarket, which every list, ad and search already follows.
 */
import { randomBytes } from 'node:crypto';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { orders as O } from '@yuhshi/registers';
import { licensing as R, market as M, type LicenceKind, type LicencePlace, type LicenceTime } from '@yuhshi/registers/market';
import { media } from '@yuhshi/registers/media';
import { SHOWN } from '../modules/market';
import { notify } from '../modules/notifications';
import { checkSound } from '../modules/rights';
import type { AppContext } from '../server';
import { audioFileType, takeAudioFile } from '../video';
import { placePaidOrder, sellerFull, type Order } from './orders';

const DAY = 86_400_000;
export type Licence = {
  id: string; number: string; listing_id: string; holder_id: string; kind: LicenceKind; way: string; order_id: string; terms: string | null; what: string | null; place: LicencePlace | null; length: LicenceTime | null;
  only_one: boolean; videos: boolean; shown: boolean; named: boolean; at: string | Date; until: string | Date | null;
};
export type Ask = {
  id: string; listing_id: string; asker_id: string; maker_id: string; what: string; place: LicencePlace; length: LicenceTime; only_one: boolean; videos: boolean; state: 'asked' | 'priced' | 'paid' | 'closed'; closed_why: string | null;
  price: number | null; good_until: string | Date | null; licence_id: string | null; created_at: string | Date; moved_at: string | Date;
};

/** Where the copyright check of one file of an item is kept (sound_checks). */
export const soundKey = (listingId: string, fileId: string): string => `market:${listingId}:${fileId}`;
/** A licence `c` still runs at $n: what was bought has not ended, and its time has not passed. */
export const RUNS = (n: string) => `EXISTS (SELECT 1 FROM market_owned o WHERE o.user_id = c.holder_id AND o.listing_id = c.listing_id AND o.way = c.way AND o.ended_at IS NULL AND (o.until IS NULL OR o.until > ${n}))`;

/** Whether someone is the only one who may have this item now. */
export async function onlyRuns(db: Db, listingId: string, now: Date): Promise<Licence | null> {
  return (await db.query<Licence>(`SELECT c.* FROM market_licences c JOIN market_listings l ON l.only_licence = c.id WHERE l.id = $1 AND ${RUNS('$2')}`, [listingId, now.toISOString()]))[0] ?? null;
}

const newNumber = () => {
  const a = O.number.alphabet;
  const t = [...randomBytes(R.number.letters)].map((b) => a[b % a.length]).join('');
  return `${R.number.prefix}-${t.slice(0, 4)}-${t.slice(4)}`;
};
type Made = { listingId: string; holderId: string; kind: LicenceKind; way: string; order: Order; own?: Ask; until?: Date | null };
/** The licence of a paid order, made once however often the payment is told. */
export async function makeLicence(tx: Db, now: Date, m: Made): Promise<Licence> {
  const before = (await tx.query<Licence>('SELECT * FROM market_licences WHERE order_id = $1', [m.order.id]))[0];
  if (before) return before;
  let number = newNumber();
  while ((await tx.query('SELECT 1 FROM market_licences WHERE number = $1', [number])).length) number = newNumber();
  const terms = M.licenceTypes.find((t) => t.id === m.kind)?.allows ?? null;
  return (
    await tx.query<Licence>(
      `INSERT INTO market_licences (id, number, listing_id, holder_id, kind, way, order_id, terms, what, place, length, only_one, videos, at, until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *`,
      [newId('licence', now.getTime()), number, m.listingId, m.holderId, m.kind, m.way, m.order.id, terms, m.own?.what ?? null, m.own?.place ?? null, m.own?.length ?? null, m.own?.only_one ?? false, m.own?.videos ?? false, now.toISOString(), m.until?.toISOString() ?? null],
    )
  )[0]!;
}

export const askById = async (db: Db, id: string): Promise<Ask | null> => (await db.query<Ask>('SELECT * FROM market_licence_asks WHERE id = $1', [id]))[0] ?? null;

/** What a licence of its own costs its asker now, or null: only theirs, only while the price stands and the item is on sale. */
export async function askPrice(db: Db, askId: string, askerId: string, now: Date, lock = false): Promise<{ amount: number; title: string; sellerId: string } | null> {
  const a = (await db.query<Ask>(`SELECT * FROM market_licence_asks WHERE id = $1 AND asker_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [askId, askerId]))[0];
  if (!a || a.state !== 'priced' || !a.price || !a.good_until || new Date(a.good_until) <= now) return null;
  // Two people paying to be the only one in the same moment: the row of the item decides who was first.
  if (lock) await db.query('SELECT 1 FROM market_listings WHERE id = $1 FOR UPDATE', [a.listing_id]);
  const l = (await db.query<{ live: { title: string }; owner_id: string }>(`SELECT l.live, l.owner_id FROM market_listings l WHERE l.id = $1 AND ${SHOWN}`, [a.listing_id]))[0];
  if (!l || (await db.query('SELECT 1 FROM blocks WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [askerId, l.owner_id])).length) return null;
  if (await sellerFull(db, l.owner_id)) return null;
  return { amount: a.price, title: l.live.title, sellerId: l.owner_id };
}

const endOf = (length: LicenceTime, now: Date): Date | null => {
  const years = R.own.times[length];
  if (years === null) return null;
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
};
/** A paid licence of its own: the order, the item in the buyer's library for that time, the licence, and the item off sale where they are the only one. */
export async function fulfilAsk(tx: Db, now: Date, p: { askId: string; holderId: string; amount: number; currency: string; paymentRef: string; sellerGets: number }): Promise<Licence> {
  const a = (await askById(tx, p.askId))!;
  const l = (await tx.query<{ live: { title: string } }>('SELECT live FROM market_listings WHERE id = $1', [a.listing_id]))[0]!;
  const { order } = await placePaidOrder(tx, now, { kind: 'licence', subjectId: a.listing_id, buyerId: p.holderId, sellerId: a.maker_id, title: l.live.title, way: 'own', terms: a.what, amount: p.amount, currency: p.currency, sellerGets: p.sellerGets, paymentRef: p.paymentRef });
  const until = endOf(a.length, now);
  const way = `own:${a.id}`;
  await tx.query('INSERT INTO market_owned (user_id, listing_id, way, order_id, at, until) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (user_id, listing_id, way) DO NOTHING', [p.holderId, a.listing_id, way, order.id, now.toISOString(), until?.toISOString() ?? null]);
  const c = await makeLicence(tx, now, { listingId: a.listing_id, holderId: p.holderId, kind: 'own', way, order, own: a, until });
  await tx.query("UPDATE market_licence_asks SET state = 'paid', licence_id = $2, moved_at = $3 WHERE id = $1", [a.id, c.id, now.toISOString()]);
  if (a.only_one) {
    await tx.query('UPDATE market_listings SET only_licence = $2, paused_at = coalesce(paused_at, $3) WHERE id = $1', [a.listing_id, c.id, now.toISOString()]);
    for (const other of await tx.query<Ask>("SELECT * FROM market_licence_asks WHERE listing_id = $1 AND state IN ('asked', 'priced')", [a.listing_id])) await closeAsk(tx, now, other, 'gone', null);
  }
  return c;
}

/** Closes an open request; the other side is told, both where YuhShi closed it. */
export async function closeAsk(db: Db, now: Date, a: Ask, why: 'maker-no' | 'asker-no' | 'no-answer' | 'price-ended' | 'gone', by: string | null): Promise<boolean> {
  const done = await db.query("UPDATE market_licence_asks SET state = 'closed', closed_why = $2, moved_at = $3 WHERE id = $1 AND state IN ('asked', 'priced') RETURNING id", [a.id, why, now.toISOString()]);
  if (!done.length) return false;
  for (const userId of [a.asker_id, a.maker_id]) if (userId !== by) await notify(db, { userId, kind: 'licence-moved', subject: a.id, now });
  return true;
}

/** Every few minutes: requests and prices whose time is over close, and an item whose only licence ended may go back on sale. */
export async function sweepLicences(ctx: AppContext): Promise<{ closed: number; free: number }> {
  const now = ctx.now();
  let closed = 0;
  for (const a of await ctx.db.query<Ask>("SELECT * FROM market_licence_asks WHERE (state = 'asked' AND created_at <= $1) OR (state = 'priced' AND good_until <= $2) LIMIT 200", [new Date(now.getTime() - R.own.answerDays * DAY).toISOString(), now.toISOString()]))
    if (await ctx.db.transaction((tx) => closeAsk(tx, now, a, a.state === 'asked' ? 'no-answer' : 'price-ended', null))) closed += 1;
  const free = await ctx.db.query(`UPDATE market_listings l SET only_licence = NULL WHERE l.only_licence IS NOT NULL AND NOT EXISTS (SELECT 1 FROM market_licences c WHERE c.id = l.only_licence AND ${RUNS('$1')}) RETURNING l.id`, [now.toISOString()]);
  return { closed, free: free.length };
}

/** After someone's song is approved for the rights registry: the sound files they already sell are heard again, so each is known to hold it. */
export async function hearItems(ctx: AppContext, ownerId: string): Promise<number> {
  const files = await ctx.db.query<{ id: string; listing_id: string; storage_key: string }>(
    "SELECT f.id, f.listing_id, f.storage_key FROM market_files f JOIN market_listings l ON l.id = f.listing_id WHERE l.owner_id = $1 AND l.state <> 'removed' AND f.ext = ANY($2) AND f.bytes <= $3 ORDER BY f.created_at DESC LIMIT 50",
    [ownerId, M.files.types.audio, media.kinds.audioFile.pickedMaxBytes],
  );
  let heard = 0;
  for (const f of files) {
    const bytes = (await ctx.files.get(f.storage_key))?.bytes;
    const raw = bytes && new Uint8Array(bytes);
    const type = raw && audioFileType(raw);
    const sound = raw && type ? await takeAudioFile(raw, type) : null;
    if (!sound?.ok || !sound.print) continue;
    await checkSound(ctx.db, ctx.now(), soundKey(f.listing_id, f.id), ownerId, sound.print);
    heard += 1;
  }
  return heard;
}
