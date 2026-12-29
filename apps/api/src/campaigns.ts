/**
 * YuhCampaign on the server (registers/campaign.v1.json): a business's briefs and the creators in them. A creator who is
 * chosen is paid for through the one checkout, and that payment is an ordinary order (market/orders.ts), so held money,
 * the review days, problems, appeals and payouts work as everywhere else. What the clock does is here too.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { orderKind } from '@yuhshi/registers';
import { campaign as R, campaignCost, campaignKept, type CampaignPost } from '@yuhshi/registers/campaign';
import { workShare } from '@yuhshi/registers/work';
import { CantGive, onPaid, onPrice } from './entitlements';
import { orderById, placePaidOrder, recordStep, sellerFull, type Order } from './market/orders';
import { notify } from './modules/notifications';
import { activeLimit } from './modules/safety';
import type { AppContext } from './server';

const DAY = 86_400_000;
export type CampaignState = 'draft' | 'team' | 'declined' | 'open' | 'closed' | 'gone';
export type Campaign = {
  id: string; org_id: string | null; maker_id: string | null; brand: string; title: string; brief: string; lang: string; category: string; post_kind: CampaignPost; post_count: number; post_days: number; changes: number;
  countries: string[]; languages: string[]; pay_cents: number; places: number; apply_by: string; state: CampaignState; reason: string | null; note: string | null; sent_at: string | Date | null; decided_at: string | Date | null; opened_at: string | Date | null; created_at: string | Date;
};
export type PlaceState = 'applied' | 'no' | 'withdrawn' | 'chosen' | 'shown' | 'ok' | 'posting' | 'posted' | 'done' | 'stopped';
export type Place = {
  id: string; campaign_id: string; user_id: string; words: string; samples: string[]; state: PlaceState; order_id: string | null; changes_used: number; due_at: string | Date | null; late_at: string | Date | null; shown_at: string | Date | null;
  brand_new: boolean; creator_new: boolean; moved_at: string | Date; created_at: string | Date;
};
/** Being made now: chosen and paid for, not finished. */
export const WORKING: readonly PlaceState[] = ['chosen', 'shown', 'ok', 'posting', 'posted'];
/** Takes one of the brief's places. */
export const TAKES: readonly PlaceState[] = [...WORKING, 'done'];
const FINISHED = ['received', 'paid-out'];
const list = (s: readonly string[]) => s.map((x) => `'${x}'`).join(', ');

export const CAMPAIGN = "id, org_id, maker_id, brand, title, brief, lang, category, post_kind, post_count, post_days, changes, countries, languages, pay_cents, places, to_char(apply_by, 'YYYY-MM-DD') AS apply_by, state, reason, note, sent_at, decided_at, opened_at, created_at";
export const campaignById = async (db: Db, id: string): Promise<Campaign | null> => (await db.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE id = $1 AND state <> 'gone'`, [id]))[0] ?? null;
export const placeById = async (db: Db, id: string): Promise<Place | null> => (await db.query<Place>('SELECT * FROM campaign_places WHERE id = $1', [id]))[0] ?? null;
export const taken = async (db: Db, id: string): Promise<number> => Number((await db.query<{ n: string | number }>(`SELECT count(*) AS n FROM campaign_places WHERE campaign_id = $1 AND state IN (${list(TAKES)})`, [id]))[0]!.n);
/** The end of the last day to apply, UTC. */
export const applyEnds = (c: Pick<Campaign, 'apply_by'>): Date => new Date(`${c.apply_by}T23:59:59.999Z`);
/** Who looks after a business: its owner and admins. */
export const looksAfter = async (db: Db, orgId: string, userId: string): Promise<boolean> => (await db.query("SELECT 1 FROM org_people WHERE org_id = $1 AND user_id = $2 AND state = 'in' AND role IN ('owner', 'admin')", [orgId, userId])).length > 0;
/** On the business's side: its owner and admins. Once the business is closed, whoever paid for this creator, or wrote the brief. */
export async function onBrandSide(db: Db, c: Campaign, userId: string, p?: Place | null): Promise<boolean> {
  if (c.org_id) return looksAfter(db, c.org_id, userId);
  return p?.order_id ? (await orderById(db, p.order_id))?.buyer_id === userId : c.maker_id === userId;
}

/** One line of a creator's story in a campaign, and one notice to the other side until they have looked. */
export async function movedPlace(db: Db, now: Date, p: Pick<Place, 'id'>, by: { userId: string | null; side: 'brand' | 'creator' | null }, o: { event?: string; words?: string }): Promise<void> {
  await db.query('INSERT INTO campaign_notes (id, place_id, user_id, by_brand, event, words, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('campaignNote', now.getTime()), p.id, by.userId, by.side === 'brand', o.event ?? null, o.words ?? '', now.toISOString()]);
  const f = (await db.query<Place & { maker_id: string | null; payer: string | null }>('SELECT p.*, c.maker_id, o.buyer_id AS payer FROM campaign_places p JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN market_orders o ON o.id = p.order_id WHERE p.id = $1', [p.id]))[0]!;
  const tell = (userId: string | null, isNew: boolean) => (userId && userId !== by.userId && (o.event || !isNew) ? notify(db, { userId, kind: 'campaign-moved', subject: `${p.id}:${now.getTime()}`, actorId: by.side === 'brand' ? null : by.userId, now }) : null);
  if (by.side !== 'creator') await tell(f.user_id, f.creator_new);
  // The person who paid is told; before that, whoever wrote the brief.
  if (by.side !== 'brand') await tell(f.payer ?? f.maker_id, f.brand_new);
  await db.query('UPDATE campaign_places SET moved_at = $2, brand_new = brand_new OR $3, creator_new = creator_new OR $4 WHERE id = $1', [p.id, now.toISOString(), by.side !== 'brand', by.side !== 'creator']);
}

// ---- The one checkout ----

type Choice = { c: Campaign; p: Place; plan: string };
/** This creator can be chosen and paid for by this person now, or why not. */
async function canChoose(db: Db, placeId: string, buyerId: string, now: Date): Promise<Choice | string> {
  const p = await placeById(db, placeId);
  const c = p && (await campaignById(db, p.campaign_id));
  if (!p || !c || !c.org_id || !(await onBrandSide(db, c, buyerId))) return 'This creator can’t be chosen right now.';
  if (p.state !== 'applied') return p.state === 'withdrawn' ? 'They took their application back.' : 'This creator is already answered.';
  if (c.state !== 'open') return 'This brief isn’t open any more.';
  if ((await taken(db, c.id)) >= c.places) return 'Every place in this brief is taken.';
  if (!(await db.query('SELECT 1 FROM market_sellers WHERE user_id = $1 AND approved_at IS NOT NULL AND paused_at IS NULL', [p.user_id])).length || (await activeLimit(db, p.user_id, now, 'selling')) || (await sellerFull(db, p.user_id))) return 'They can’t take new work right now.';
  const plan = (await db.query<{ plan: string }>('SELECT pass_plan AS plan FROM users WHERE id = $1', [p.user_id]))[0]?.plan ?? 'free';
  return { c, p, plan };
}
onPrice('campaign', async (ctx, id, buyerId) => {
  const x = await canChoose(ctx.db, id, buyerId, ctx.now());
  if (typeof x === 'string') return { refuse: x };
  return { title: x.c.title, option: `One creator, YuhShi’s fee included`, amountMinor: campaignCost(x.c.pay_cents), sellerId: x.p.user_id, sellerShare: workShare(x.plan), sellerGets: campaignKept(x.c.pay_cents, x.plan) };
});
onPaid('campaign', async ({ ctx, tx, order }) => {
  const now = ctx.now();
  // Two people at the business can pay for the last place at the same moment: one of them gets the money back.
  await tx.query('SELECT 1 FROM campaigns WHERE id = (SELECT campaign_id FROM campaign_places WHERE id = $1) FOR UPDATE', [order.id]);
  const x = await canChoose(tx, order.id, order.userId, now);
  if (typeof x === 'string') throw new CantGive(x, 'gone');
  const { order: o } = await placePaidOrder(tx, now, { kind: 'service', subjectId: x.p.id, buyerId: order.userId, sellerId: x.p.user_id, title: x.c.title, way: 'campaign', terms: null, amount: order.amountMinor, currency: order.currency, sellerGets: order.sellerMinor, paymentRef: order.orderId });
  // Applying was the creator's yes.
  await recordStep(tx, now, o.id, 'accepted', 'seller', x.p.user_id);
  await tx.query("UPDATE campaign_places SET state = 'chosen', order_id = $2, due_at = $3 WHERE id = $1", [x.p.id, o.id, new Date(now.getTime() + x.c.post_days * DAY).toISOString()]);
  await movedPlace(tx, now, x.p, { userId: order.userId, side: 'brand' }, { event: 'chosen' });
});

// ---- The videos ----

export type Made = { id: string; title: string; format: string; seconds: number; up: boolean; status: string; visibility: string; aspect: number };
export const videosOf = (db: Db, placeId: string) => db.query<Made>("SELECT v.id, coalesce(v.title, v.description, '') AS title, v.format, v.seconds, (v.status = 'posted' AND v.visibility = 'everyone') AS up, v.status, v.visibility, (v.width::real / v.height)::real AS aspect FROM campaign_videos x JOIN video_posts v ON v.id = x.video_id WHERE x.place_id = $1 AND v.status <> 'deleted' ORDER BY x.at, v.id", [placeId]);
/** The label goes on with the video and comes off with it: the row, and the brand's name on the video itself. */
export async function addVideo(tx: Db, now: Date, placeId: string, videoId: string, brand: string): Promise<void> {
  if ((await tx.query('INSERT INTO campaign_videos (video_id, place_id, brand, at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING video_id', [videoId, placeId, brand, now.toISOString()])).length) await tx.query('UPDATE video_posts SET paid_by = $2 WHERE id = $1', [videoId, brand]);
}
export async function takeVideos(tx: Db, placeId: string, videoIds: readonly string[]): Promise<void> {
  const gone = await tx.query<{ video_id: string }>('DELETE FROM campaign_videos WHERE place_id = $1 AND video_id = ANY($2) RETURNING video_id', [placeId, videoIds]);
  await tx.query('UPDATE video_posts SET paid_by = NULL WHERE id = ANY($1)', [gone.map((r) => r.video_id)]);
}

/** When every video can be watched by everyone the work is delivered and the business's review days start. */
export async function settlePosting(tx: Db, now: Date, placeId: string): Promise<boolean> {
  const p = (await tx.query<Place>("SELECT * FROM campaign_places WHERE id = $1 AND state = 'posting' FOR UPDATE", [placeId]))[0];
  const c = p && (await tx.query<Campaign>(`SELECT ${CAMPAIGN} FROM campaigns WHERE id = $1`, [p.campaign_id]))[0];
  const o = p?.order_id ? await orderById(tx, p.order_id) : null;
  if (!p || !c || !o) return false;
  const videos = await videosOf(tx, p.id);
  if (videos.some((v) => v.status === 'removed')) {
    await tx.query("UPDATE campaign_places SET state = 'chosen', shown_at = NULL WHERE id = $1", [p.id]);
    await movedPlace(tx, now, p, { userId: null, side: null }, { event: 'video-removed' });
    return false;
  }
  if (videos.length < c.post_count || !videos.every((v) => v.up)) return false;
  await recordStep(tx, now, o.id, 'in-progress', 'seller', p.user_id);
  await recordStep(tx, now, o.id, 'delivered', 'seller', p.user_id);
  await tx.query("UPDATE market_orders SET step = 'delivered', review_until = $2, updated_at = $3 WHERE id = $1", [o.id, new Date(now.getTime() + orderKind('service').reviewWindowDays * DAY).toISOString(), now.toISOString()]);
  await tx.query("UPDATE campaign_places SET state = 'posted' WHERE id = $1", [p.id]);
  await movedPlace(tx, now, p, { userId: p.user_id, side: 'creator' }, { event: 'posted' });
  return true;
}

// ---- Ending ----

/** Everyone who applied and wasn't chosen is told once, kindly and without a reason. */
async function answerRest(tx: Db, now: Date, campaignId: string): Promise<void> {
  for (const p of await tx.query<{ id: string }>("UPDATE campaign_places SET state = 'no' WHERE campaign_id = $1 AND state = 'applied' RETURNING id", [campaignId])) await movedPlace(tx, now, p, { userId: null, side: 'brand' }, { event: 'not-chosen' });
}
/** No new creators; those already chosen go on to the end. */
export async function closeCampaign(tx: Db, now: Date, id: string): Promise<void> {
  await tx.query("UPDATE campaigns SET state = 'closed', updated_at = $2 WHERE id = $1 AND state = 'open'", [id, now.toISOString()]);
  await answerRest(tx, now, id);
}

// ---- A creator's video as an ad (registers/ads.v1.json creators) ----

export type LentState = 'asked' | 'yes' | 'no' | 'ended';
export type Lent = { video_id: string; place_id: string; org_id: string; creator_id: string; state: LentState; until: string };
export const lentOf = async (db: Db, videoId: string): Promise<Lent | null> => (await db.query<Lent>("SELECT video_id, place_id, org_id, creator_id, state, to_char(until, 'YYYY-MM-DD') AS until FROM campaign_video_ads WHERE video_id = $1", [videoId]))[0] ?? null;

/** The business closes: open briefs close, drafts go. */
export async function closeCampaigns(tx: Db, orgId: string, now: Date): Promise<void> {
  await tx.query("UPDATE campaigns SET state = 'gone', title = '', brief = '', updated_at = $2 WHERE org_id = $1 AND state IN ('draft', 'team', 'declined')", [orgId, now.toISOString()]);
  for (const c of await tx.query<{ id: string }>("SELECT id FROM campaigns WHERE org_id = $1 AND state = 'open'", [orgId])) await closeCampaign(tx, now, c.id);
}
/** For Delete account. Orders are settled before an account can go, so nothing here still holds money. */
export async function leaveCampaigns(tx: Db, userId: string, now: Date): Promise<void> {
  await tx.query("UPDATE campaign_places SET state = CASE WHEN state = 'applied' THEN 'withdrawn' ELSE 'stopped' END, moved_at = $2 WHERE user_id = $1 AND state NOT IN ('done', 'no', 'withdrawn', 'stopped')", [userId, now.toISOString()]);
  await tx.query("UPDATE campaign_places SET words = '', samples = '{}' WHERE user_id = $1", [userId]);
  // The business goes on without them: its owner looks after the brief. (A business that closed has let go of it already.)
  await tx.query('UPDATE campaigns SET maker_id = (SELECT o.owner_id FROM orgs o WHERE o.id = campaigns.org_id) WHERE maker_id = $1 AND org_id IS NOT NULL', [userId]);
}

/** Every few minutes: videos that have gone public, days that passed, videos taken down, work that ended, briefs whose time is over. */
export async function sweepCampaigns(ctx: AppContext): Promise<{ posted: number; late: number; down: number; done: number; closed: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const at = now.toISOString();
  const out = { posted: 0, late: 0, down: 0, done: 0, closed: 0 };
  for (const p of await db.query<{ id: string }>("SELECT id FROM campaign_places WHERE state = 'posting' LIMIT 500")) if (await db.transaction((tx) => settlePosting(tx, now, p.id))) out.posted += 1;
  for (const p of await db.query<{ id: string }>("UPDATE campaign_places SET late_at = $1 WHERE late_at IS NULL AND due_at <= $1 AND state IN ('chosen', 'shown', 'ok') RETURNING id", [at])) {
    await movedPlace(db, now, p, { userId: null, side: null }, { event: 'late' });
    out.late += 1;
  }
  for (const { id } of await db.query<{ id: string }>("SELECT id FROM campaign_places WHERE state = 'posted' ORDER BY moved_at LIMIT 500"))
    await db.transaction(async (tx) => {
      const p = (await tx.query<Place>("SELECT * FROM campaign_places WHERE id = $1 AND state = 'posted' FOR UPDATE", [id]))[0];
      const o: Order | null = p?.order_id ? await orderById(tx, p.order_id) : null;
      if (!p || !o) return;
      if (FINISHED.includes(o.step)) {
        await tx.query("UPDATE campaign_places SET state = 'done' WHERE id = $1", [id]);
        out.done += 1;
      } else if (o.money === 'refund' || o.money === 'refunded') {
        await tx.query("UPDATE campaign_places SET state = 'stopped' WHERE id = $1", [id]);
        out.done += 1;
      } else if (o.step === 'delivered') {
        const c = (await tx.query<{ n: number }>('SELECT post_count AS n FROM campaigns WHERE id = $1', [p.campaign_id]))[0]!;
        const up = (await videosOf(tx, id)).filter((v) => v.up).length;
        if (up >= c.n) return;
        // Taken down while the business is still looking: it counts as not posted yet, so the money stays held.
        await tx.query("UPDATE market_orders SET step = 'in-progress', review_until = NULL, updated_at = $2 WHERE id = $1", [o.id, at]);
        await tx.query("UPDATE campaign_places SET state = 'ok', late_at = NULL, due_at = $2 WHERE id = $1", [id, new Date(now.getTime() + R.answerDays * DAY).toISOString()]);
        await movedPlace(tx, now, p, { userId: null, side: null }, { event: 'taken-down' });
        out.down += 1;
      }
    });
  // The business had its days to choose after the last day to apply.
  for (const c of await db.query<{ id: string }>("SELECT id FROM campaigns WHERE state = 'open' AND apply_by < ($1::timestamptz - $2 * interval '1 day')::date LIMIT 200", [at, R.chooseDays])) {
    await db.transaction((tx) => closeCampaign(tx, now, c.id));
    out.closed += 1;
  }
  return out;
}
