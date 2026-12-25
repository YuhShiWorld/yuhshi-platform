/**
 * How much YuhShi keeps for someone, and YuhAddon Storage (registers/kept-files.v1.json). Whoever takes a big file asks
 * first, through the one door:
 *
 *   const full = await noRoomFor(ctx, userId, bytes);   // null, or why not, in plain words
 *   if (full) return fail(reply, 'conflict', full, { field: 'storage' });
 *
 * Nothing is ever deleted because of it: only new big files wait.
 */
import { planNames, planPrices } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { billing as B, listPriceCents } from '@yuhshi/registers/billing';
import { keptFiles as K, planStorageGb, storageItem, type KeptKind } from '@yuhshi/registers/kept-files';
import { bandOf, familyOf, familyOwner } from './billing-plans';
import { onPrice } from './entitlements';
import type { AppContext } from './server';

const DAY = 86_400_000;
const GB = K.gigabyte;
const VIDEOS = "deleted_at IS NULL AND removed_at IS NULL AND format <> 'yarns' AND copies ? 'main'";

/** What these people's big files take, by kind, in bytes. */
export async function keptBy(db: Db, ids: readonly string[]): Promise<Record<KeptKind, number>> {
  const r = (await db.query<Record<KeptKind, number | string>>(
    `SELECT (SELECT coalesce(sum((copies->'main'->>'bytes')::bigint), 0) FROM video_posts WHERE owner_id = ANY($1) AND ${VIDEOS}) AS videos,
            (SELECT coalesce(sum(f.bytes), 0) FROM market_files f JOIN market_listings l ON l.id = f.listing_id WHERE l.owner_id = ANY($1)) AS market,
            (SELECT coalesce(sum(replay_bytes), 0) FROM pub_streams WHERE host_id = ANY($1) AND replay_status = 'ready' AND replay_until IS NULL)
          + (SELECT coalesce(sum(recording_bytes), 0) FROM yuh_events WHERE host_id = ANY($1) AND recording_status = 'ready' AND recording_until IS NULL) AS recordings`,
    [ids],
  ))[0]!;
  return { videos: Number(r.videos), market: Number(r.market), recordings: Number(r.recordings) };
}
const sum = (k: Record<KeptKind, number>) => k.videos + k.market + k.recordings;

export type Kept = {
  /** Their own files, by kind. */
  mine: Record<KeptKind, number>;
  /** Everything that counts against `limit`: their own, and in a YuhPass Fam everyone's together. */
  used: number;
  planGb: number;
  addedGb: number;
  limit: number;
  shared: boolean;
};
export async function keptOf(db: Db, userId: string, now: Date): Promise<Kept> {
  const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [userId]))[0]?.plan ?? 'free';
  const owner = plan === 'fam' ? ((await familyOwner(db, userId)) ?? userId) : null;
  // One storage for the whole family, with what any of them added.
  const all = owner ? [...new Set([owner, ...(await familyOf(db, owner)).filter((m) => m.state === 'in').map((m) => m.memberId)])] : [userId];
  const added = await db.query<{ item_id: string }>("SELECT DISTINCT user_id, item_id FROM pay_owned WHERE user_id = ANY($1) AND kind = 'storage' AND removed_at IS NULL AND until > $2", [all, now.toISOString()]);
  const addedGb = added.reduce((n, a) => n + (storageItem(a.item_id) ?? 0), 0);
  const mine = await keptBy(db, [userId]);
  const planGb = planStorageGb(plan);
  return { mine, used: all.length > 1 ? sum(await keptBy(db, all)) : sum(mine), planGb, addedGb, limit: (planGb + addedGb) * GB, shared: all.length > 1 };
}

/** Why a new big file of this size can't be kept now, or null when there is room. */
export async function noRoomFor(ctx: Pick<AppContext, 'db' | 'now'>, userId: string, bytes: number): Promise<string | null> {
  const k = await keptOf(ctx.db, userId, ctx.now());
  return k.used + bytes <= k.limit ? null : k.shared ? 'Your family’s storage is full. Make room or add more in YuhWallet, Your storage. Everything you have stays.' : 'Your storage is full. Make room or add more in YuhWallet, Your storage. Everything you have stays.';
}

/** Their biggest files, so making room starts where it helps most. */
export async function largestOf(db: Db, userId: string): Promise<Array<{ kind: KeptKind; id: string; title: string | null; bytes: number }>> {
  return (await db.query<{ kind: KeptKind; id: string; title: string | null; bytes: number | string }>(
    `SELECT * FROM (
       SELECT 'videos' AS kind, id, coalesce(nullif(title, ''), nullif(description, '')) AS title, (copies->'main'->>'bytes')::bigint AS bytes FROM video_posts WHERE owner_id = $1 AND ${VIDEOS}
       UNION ALL SELECT 'market', l.id, f.name, f.bytes FROM market_files f JOIN market_listings l ON l.id = f.listing_id WHERE l.owner_id = $1
       UNION ALL SELECT 'recordings', id, title, replay_bytes FROM pub_streams WHERE host_id = $1 AND replay_status = 'ready' AND replay_until IS NULL AND replay_bytes IS NOT NULL
       UNION ALL SELECT 'recordings', id, title, recording_bytes FROM yuh_events WHERE host_id = $1 AND recording_status = 'ready' AND recording_until IS NULL AND recording_bytes IS NOT NULL
     ) x ORDER BY bytes DESC, id LIMIT $2`, [userId, K.largest])).map((r) => ({ ...r, bytes: Number(r.bytes) }));
}

export const storagePrice = (gb: number, country: string | null) => listPriceCents(planPrices.addon.storage.monthly * (gb / planPrices.addon.storage.gb), bandOf(country));

onPrice('storage', async (ctx, id, buyerId) => {
  const gb = storageItem(id);
  if (!gb) return { refuse: 'This isn’t available.', code: 'notFound' };
  const now = ctx.now();
  const until = (await ctx.db.query<{ until: string | Date | null }>("SELECT max(until) AS until FROM pay_owned WHERE user_id = $1 AND kind = 'storage' AND item_id = $2 AND removed_at IS NULL", [buyerId, id]))[0]?.until;
  if (until && new Date(until).getTime() - now.getTime() > B.plans.aheadDays * DAY) return { refuse: 'This is already paid well ahead. You can add more time later.', code: 'conflict' };
  const u = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]!;
  return { title: `${planNames.addon.storage}, ${gb} GB`, amountMinor: storagePrice(gb, u.country), renews: true, period: 'monthly', details: { gb } };
});
