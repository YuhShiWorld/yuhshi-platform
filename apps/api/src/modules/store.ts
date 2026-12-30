/**
 * YuhStore (Apps) on the server (registers/store.v1.json; yuhstoreRules; safety assessment S1 in ../../README.md). A
 * person at YuhShi checks every app and every new version. A mini app is one file served into a sealed frame with no
 * network; a connected app links with Sign in with YuhShi (../store/connect.ts). Either way an app gets only what the
 * member switched on, through `useFor` and nothing else: what is never reachable has no name here to ask by.
 */
import { ruleIn, violate } from '../violations';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId, yuhstoreRules as R } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { TestImageScanner, type ImageLabel, type ImageScanner } from '@yuhshi/providers';
import { languageByCode, reportReason } from '@yuhshi/registers';
import { findMatches } from '@yuhshi/registers/find';
import { codeLength, isCode, newCode } from '@yuhshi/registers/links';
import { bandOf } from '@yuhshi/registers/market';
import { appKept, appPriceIn, appPriceProblem, appScore, openKinds, readUses, safeAddress, starsOf, store as S, usesFor, type AppPrice, type AppUse } from '@yuhshi/registers/store';
import { isTogetherWay, type TogetherWay } from '@yuhshi/registers/together';
import { cleanRebuild, decode, sizeFor } from '@yuhshi/scan';
import { requireSession } from '../auth';
import { anyHarmful, approvalStop, checksOf, HARMFUL_WORDS } from '../market/file-check';
import { askRefund, orderById, placePaidOrder, stillPaid, type Order } from '../market/orders';
import { readLang, sayIn } from '../market/words';
import { inspect, sizeProblem } from '../pictures';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { framePage, holdsFrame } from '../store/frame';
import { teamOffers, teamsFor } from '../store/team';
import { mayOpenShown, sweepShown } from '../store/together';
import { pausedForReview } from './exchanges';
import { notify } from './notifications';
import { decidePhoto } from './photos';
import { offPlatform, people } from './posts';
import { blockedWith, cleanText } from './spaces';

const DAY = 86_400_000;
const L = S.listing;
const KIND = 'listing-preview' as const;
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
export const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
export const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type Live = { kind: string; category: string; name: string; line: string; about: string; uses: AppUse[]; keeps: string; languages: string[]; lite: boolean; offline: string; price: AppPrice; family: boolean; /** Showing it to everyone in a G-YuhGo; not on versions from before 2026-12-25. */ together?: TogetherWay; address: string | null; returns: string[]; code_key: string | null; code_bytes: number | null; icon: string | null; pictures: string[] };
export type App = Live & {
  id: string; owner_id: string; code: string; whats_new: string | null; state: 'draft' | 'waiting' | 'listed' | 'declined' | 'removed'; decline_reason: string | null; live: Live | null; version: number;
  secret_hash: string | null; picked_at: string | Date | null; paused_at: string | Date | null; off_at: string | Date | null; off_reason: string | null; listed_at: string | Date | null;
};
export type Install = { user_id: string; app_id: string; allowed: AppUse[]; asked: AppUse[]; added_at: string | Date; first_opened: string | Date | null; opened_at: string | Date; warned_at: string | Date | null; ended_at: string | Date | null; trial_until: string | Date | null; order_id: string | null; paid_until: string | Date | null; removed_at: string | Date | null; shared_at: string | Date | null; family_until: string | Date | null; org_id: string | null; org_name: string | null; team_holds: boolean };
type Picture = { id: string; app_id: string; status: string; storage_key: string; sizes: string; width: number; height: number };
type Member = { id: string; age_checked_at: string | Date | null; country: string | null; languages: string[] };

const LIVE: ReadonlyArray<keyof Live> = ['kind', 'category', 'name', 'line', 'about', 'uses', 'keeps', 'languages', 'lite', 'offline', 'price', 'family', 'together', 'address', 'returns', 'code_key', 'code_bytes', 'icon', 'pictures'];
const workingCopy = (a: App): Live => Object.fromEntries(LIVE.map((k) => [k, a[k]])) as unknown as Live;
/** People see an app while it is approved, not paused or switched off, and its developer is not paused. */
export const SHOWN = "a.live IS NOT NULL AND a.paused_at IS NULL AND a.off_at IS NULL AND a.state <> 'removed' AND NOT EXISTS (SELECT 1 FROM store_developers d WHERE d.user_id = a.owner_id AND d.paused_at IS NOT NULL)";

export const appOf = async (db: Db, idOrCode: string): Promise<App | null> => (await db.query<App>(`SELECT * FROM store_apps WHERE ${isCode(idOrCode) ? 'code = lower($1)' : 'id = $1'} AND state <> 'removed'`, [idOrCode]))[0] ?? null;
const root = (who: string) => `coalesce((SELECT f.owner_id FROM pay_family f WHERE f.member_id = ${who} AND f.state = 'in'), ${who})`;
/**
 * Until when someone in the same YuhPass Fam shares an app they paid for (registers/store.v1.json family); null when
 * nobody does. Worked out each time, so it ends by itself with the family, the payment, a refund or a block.
 */
const familyUntil = (who: string, appId: string) => `(SELECT max(coalesce(s.paid_until, '9999-01-01'::timestamptz)) FROM store_installs s
  WHERE s.app_id = ${appId} AND s.shared_at IS NOT NULL AND s.order_id IS NOT NULL AND s.removed_at IS NULL AND s.user_id <> ${who} AND ${root('s.user_id')} = ${root(who)}
    AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = s.user_id AND b.blocked_id = ${who}) OR (b.blocker_id = ${who} AND b.blocked_id = s.user_id)))`;
/** Places a business has for an app now (registers/store.v1.json team). `$${now}` is the time. */
const placesNow = (org: string, app: string, now: number) => `(SELECT coalesce(sum(s.places), 0) FROM org_app_places s WHERE s.org_id = ${org} AND s.app_id = ${app} AND (s.until IS NULL OR s.until > $${now}))`;
/** The people who took one: in the team now, in the order they took them. */
const PLACED = "FROM store_installs x JOIN org_people m ON m.org_id = x.org_id AND m.user_id = x.user_id AND m.state = 'in' WHERE x.removed_at IS NULL";
/** One person has their place while they are in the team, the app is allowed and there are places for everyone who came before them. */
const teamHolds = (now: number) => `(i.org_id IS NOT NULL AND EXISTS (SELECT 1 FROM org_people me WHERE me.org_id = i.org_id AND me.user_id = i.user_id AND me.state = 'in')
  AND EXISTS (SELECT 1 FROM org_apps o WHERE o.org_id = i.org_id AND o.app_id = i.app_id AND o.state = 'allowed')
  AND (SELECT count(*) ${PLACED} AND x.org_id = i.org_id AND x.app_id = i.app_id AND (x.place_at, x.user_id) <= (i.place_at, i.user_id)) <= ${placesNow('i.org_id', 'i.app_id', now)})`;
export const teamPlaces = async (db: Db, orgId: string, appId: string, now: Date): Promise<{ places: number; used: number }> => {
  const r = (await db.query<{ places: string | number; used: string | number }>(`SELECT ${placesNow('$1', '$2', 3)} AS places, (SELECT count(*) ${PLACED} AND x.org_id = $1 AND x.app_id = $2) AS used`, [orgId, appId, now.toISOString()]))[0]!;
  return { places: Number(r.places), used: Number(r.used) };
};
const INSTALL = (now: number) => `i.*, ${familyUntil('i.user_id', 'i.app_id')} AS family_until, (SELECT name FROM orgs WHERE id = i.org_id) AS org_name, ${teamHolds(now)} AS team_holds`;
export const installOf = async (db: Db, userId: string, appId: string, now: Date): Promise<Install | null> => (await db.query<Install>(`SELECT ${INSTALL(3)} FROM store_installs i WHERE i.user_id = $1 AND i.app_id = $2 AND i.removed_at IS NULL`, [userId, appId, now.toISOString()]))[0] ?? null;
/** Whether someone in this person's family shares the app with them now. */
export async function familyShares(db: Db, userId: string, appId: string, now: Date): Promise<boolean> {
  const r = (await db.query<{ until: string | Date | null }>(`SELECT ${familyUntil('u.id', '$2')} AS until FROM users u WHERE u.id = $1`, [userId, appId]))[0];
  return Boolean(r?.until && new Date(r.until) > now);
}
export const isRunning = async (db: Db, appId: string) => (await db.query(`SELECT 1 FROM store_apps a WHERE a.id = $1 AND ${SHOWN}`, [appId])).length > 0;

/** Whether they may use it now: free, paid, shared by their family, through their business, or in its trial. */
export function mayUse(a: App, i: Install, now: Date): boolean {
  if (a.owner_id === i.user_id) return true;
  if ((a.live?.price.free || i.order_id) && (!i.paid_until || new Date(i.paid_until) > now)) return true;
  if (i.team_holds || (i.family_until && new Date(i.family_until) > now)) return true;
  return !i.order_id && i.trial_until !== null && new Date(i.trial_until) > now;
}

/** What the checkout is told (`onPrice('app', …)`, M5): the price where the buyer lives. Null: can't be bought now. */
export async function appSalePrice(db: Db, appId: string, buyerId: string): Promise<{ amount: number; currency: string; title: string; sellerId: string; renews: boolean } | null> {
  const a = (await db.query<App>(`SELECT a.* FROM store_apps a WHERE a.id = $1 AND ${SHOWN}`, [appId]))[0];
  const country = (await db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [buyerId]))[0]?.country;
  const amount = a?.live ? appPriceIn(a.live.price, bandOf(country)) : null;
  return a?.live && amount !== null ? { amount, currency: S.price.currency, title: a.live.name, sellerId: a.owner_id, renews: a.live.price.way === 'monthly' } : null;
}
/** A paid app (`onPaid('app', …)`, M5): makes the order and adds the app, once for each payment. It can use nothing until asked. */
export async function fulfilApp(ctx: AppContext, s: { userId: string; appId: string; amount: number; currency: string; paymentRef: string; sellerGets?: number; until?: Date | null }): Promise<Order> {
  const now = ctx.now();
  return ctx.db.transaction(async (tx) => {
    const a = await appOf(tx, s.appId);
    if (!a?.live) throw new Error('This app is not in YuhStore');
    const { order } = await placePaidOrder(tx, now, { kind: 'app', subjectId: a.id, buyerId: s.userId, sellerId: a.owner_id, title: a.live.name, way: a.live.price.way ?? 'once', terms: null, amount: s.amount, currency: s.currency, sellerGets: s.sellerGets ?? appKept(s.amount), paymentRef: s.paymentRef });
    await addInstall(tx, now, s.userId, a.id);
    await tx.query('UPDATE store_installs SET order_id = $3, paid_until = $4, trial_until = NULL, org_id = NULL, place_at = NULL WHERE user_id = $1 AND app_id = $2', [s.userId, a.id, order.id, s.until?.toISOString() ?? null]);
    return order;
  });
}
export async function addInstall(db: Db, now: Date, userId: string, appId: string): Promise<void> {
  await db.query(
    `INSERT INTO store_installs (user_id, app_id, added_at, opened_at) VALUES ($1, $2, $3, $3)
     ON CONFLICT (user_id, app_id) DO UPDATE SET added_at = CASE WHEN store_installs.removed_at IS NULL THEN store_installs.added_at ELSE EXCLUDED.added_at END, opened_at = EXCLUDED.opened_at, removed_at = NULL, ended_at = NULL, warned_at = NULL`,
    [userId, appId, now.toISOString()],
  );
}
/** Ends everything an app can do for one person, at once. */
async function endAccess(db: Db, userId: string, appId: string): Promise<void> {
  await db.query('DELETE FROM store_keys WHERE app_id = $1 AND user_id = $2', [appId, userId]);
}
/** The person opened it themselves: only this counts as using it, never the app's own calls. */
export async function opened(db: Db, now: Date, userId: string, appId: string): Promise<void> {
  await db.query('UPDATE store_installs SET opened_at = $3, first_opened = coalesce(first_opened, $3), warned_at = NULL, ended_at = NULL WHERE user_id = $1 AND app_id = $2', [userId, appId, now.toISOString()]);
}

export type UseAnswer = { ok: true; value: unknown } | { ok: false; why: 'not-allowed' | 'not-now' | 'too-many' | 'too-big' | 'unknown' };
/**
 * The one door through which any app learns or keeps anything. It answers only for uses the member switched on, while
 * the app is in YuhStore and theirs to use, and at most so often.
 */
export async function useFor(ctx: Pick<AppContext, 'db' | 'now'>, o: { appId: string; userId: string; use: string; write?: unknown; per: 'minute' | 'day' }): Promise<UseAnswer> {
  const now = ctx.now();
  const a = await appOf(ctx.db, o.appId);
  const i = a && (await installOf(ctx.db, o.userId, a.id, ctx.now()));
  if (!a?.live || !i || i.ended_at || !(await isRunning(ctx.db, a.id)) || !mayUse(a, i, now)) return { ok: false, why: 'not-now' };
  if (!usesFor(a.live.kind).includes(o.use as AppUse)) return { ok: false, why: 'unknown' };
  if (!a.live.uses.includes(o.use as AppUse) || !i.allowed.includes(o.use as AppUse)) return { ok: false, why: 'not-allowed' };
  const slot = now.toISOString().slice(0, o.per === 'minute' ? 16 : 10);
  const n = (await ctx.db.query<{ n: number }>('INSERT INTO store_calls (app_id, user_id, slot, n) VALUES ($1, $2, $3, 1) ON CONFLICT (app_id, user_id, slot) DO UPDATE SET n = store_calls.n + 1 RETURNING n', [a.id, o.userId, slot]))[0]!.n;
  if (n > (o.per === 'minute' ? S.miniApp.asksPerMinute : S.connectedApp.callsPerDay)) return { ok: false, why: 'too-many' };
  switch (o.use as AppUse) {
    case 'name': {
      const p = (await people(ctx.db, [o.userId], now)).get(o.userId);
      return { ok: true, value: { name: p?.displayName ?? null, username: p?.username ?? null } };
    }
    case 'languages':
      return { ok: true, value: (await ctx.db.query<{ languages: string[] }>('SELECT languages FROM users WHERE id = $1', [o.userId]))[0]?.languages ?? [] };
    case 'phrases':
      return { ok: true, value: (await ctx.db.query<{ original: string; from_lang: string; meaning: string; to_lang: string }>('SELECT original, from_lang, meaning, to_lang FROM saved_phrases WHERE user_id = $1 ORDER BY at DESC LIMIT 500', [o.userId])).map((x) => ({ words: x.original, language: x.from_lang, meaning: x.meaning, meaningLanguage: x.to_lang })) };
    case 'market-sales':
      return { ok: true, value: (await ctx.db.query<{ title: string; amount: number; currency: string; seller_gets: number; step: string; created_at: string | Date }>("SELECT title, amount, currency, seller_gets, step, created_at FROM market_orders WHERE seller_id = $1 AND kind <> 'app' ORDER BY created_at DESC LIMIT 1000", [o.userId])).map((s) => ({ item: s.title, amount: s.amount, currency: s.currency, youGet: s.seller_gets, step: s.step, day: iso(s.created_at)!.slice(0, 10) })) };
    case 'save': {
      if (o.write === undefined) return { ok: true, value: (await ctx.db.query<{ data: unknown }>('SELECT data FROM store_saves WHERE user_id = $1 AND app_id = $2', [o.userId, a.id]))[0]?.data ?? null };
      const text = JSON.stringify(o.write);
      if (text.length > S.miniApp.saveMaxBytes) return { ok: false, why: 'too-big' };
      await ctx.db.query('INSERT INTO store_saves (user_id, app_id, data, at) VALUES ($1, $2, $3::jsonb, $4) ON CONFLICT (user_id, app_id) DO UPDATE SET data = EXCLUDED.data, at = EXCLUDED.at', [o.userId, a.id, text, now.toISOString()]);
      return { ok: true, value: true };
    }
  }
}

/** Off for everyone at once: no app can run, every key ends, people who have it are told why, and payments still held go back. How many went back. */
export async function switchAppOff(tx: Db, now: Date, a: { id: string; owner_id: string }, reason: string): Promise<number> {
  await tx.query("UPDATE store_apps SET off_at = $2, off_reason = $3, picked_at = NULL, state = 'declined', decline_reason = $3, updated_at = $2 WHERE id = $1", [a.id, now.toISOString(), reason]);
  await tx.query('DELETE FROM store_keys WHERE app_id = $1', [a.id]);
  let n = 0;
  for (const o of await tx.query<{ id: string }>("SELECT id FROM market_orders WHERE kind = 'app' AND subject_id = $1 AND money = 'held'", [a.id])) if (await askRefund(tx, now, o.id, null)) n += 1;
  for (const i of await tx.query<{ user_id: string }>('SELECT user_id FROM store_installs WHERE app_id = $1 AND removed_at IS NULL', [a.id])) await notify(tx, { userId: i.user_id, kind: 'app-off', subject: a.id, now });
  await notify(tx, { userId: a.owner_id, kind: 'app-answered', subject: a.id, now });
  return n;
}

/** Every hour: apps not opened for 83 days are warned about and at 90 lose their access; trials are told of 3 days before they end. */
export async function sweepStore(ctx: AppContext): Promise<{ warned: number; ended: number; trials: number; scanned: number }> {
  const now = ctx.now();
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  const out = { warned: 0, ended: 0, trials: 0, scanned: 0 };
  // Ended only after its warning has stood for its 7 days, also when this job was late.
  for (const i of await ctx.db.query<Install>('SELECT * FROM store_installs WHERE removed_at IS NULL AND ended_at IS NULL AND warned_at <= $1 AND opened_at <= $2 LIMIT 500', [ago(R.unusedWarningDays), ago(R.unusedAccessDays)])) {
    await ctx.db.transaction(async (tx) => {
      await tx.query("UPDATE store_installs SET ended_at = $3, allowed = '{}', asked = '{}' WHERE user_id = $1 AND app_id = $2", [i.user_id, i.app_id, now.toISOString()]);
      await endAccess(tx, i.user_id, i.app_id);
    });
    out.ended += 1;
  }
  for (const i of await ctx.db.query<Install>("SELECT * FROM store_installs WHERE removed_at IS NULL AND ended_at IS NULL AND warned_at IS NULL AND opened_at <= $1 AND cardinality(allowed) > 0 LIMIT 500", [ago(R.unusedAccessDays - R.unusedWarningDays)])) {
    await ctx.db.query('UPDATE store_installs SET warned_at = $3 WHERE user_id = $1 AND app_id = $2', [i.user_id, i.app_id, now.toISOString()]);
    await notify(ctx.db, { userId: i.user_id, kind: 'app-access', subject: i.app_id, now });
    out.warned += 1;
  }
  for (const i of await ctx.db.query<Install>('SELECT * FROM store_installs WHERE removed_at IS NULL AND order_id IS NULL AND trial_told IS NULL AND trial_until > $1 AND trial_until <= $2 LIMIT 500', [now.toISOString(), new Date(now.getTime() + R.trialReminderDays * DAY).toISOString()])) {
    await ctx.db.query('UPDATE store_installs SET trial_told = $3 WHERE user_id = $1 AND app_id = $2', [i.user_id, i.app_id, now.toISOString()]);
    await notify(ctx.db, { userId: i.user_id, kind: 'app-access', subject: i.app_id, now });
    out.trials += 1;
  }
  const scanner = ctx.providers.imageScan ?? new TestImageScanner();
  for (const p of await ctx.db.query<Picture & { owner_id: string }>("SELECT p.*, a.owner_id FROM store_pictures p JOIN store_apps a ON a.id = p.app_id WHERE p.status = 'checking' ORDER BY p.created_at LIMIT 20")) {
    const file = await ctx.files.get(`${p.storage_key}in`);
    if (file && (await scanPicture(ctx, scanner, p, p.owner_id, file.bytes)) !== 'checking') out.scanned += 1;
  }
  await sweepShown(ctx.db);
  // Businesses that closed.
  for (const t of ['org_apps', 'org_app_places']) await ctx.db.query(`DELETE FROM ${t} t WHERE NOT EXISTS (SELECT 1 FROM orgs o WHERE o.id = t.org_id)`);
  await ctx.db.query("DELETE FROM store_calls WHERE slot < $1", [ago(2).slice(0, 10)]);
  await ctx.db.query('DELETE FROM store_keys WHERE ends_at < $1', [ago(1)]);
  return out;
}

async function scanPicture(ctx: AppContext, scanner: ImageScanner, p: Picture, ownerId: string, raw: Uint8Array): Promise<string> {
  let labels: ImageLabel[];
  const seen = inspect(raw);
  if (!seen.ok) return 'refused';
  try {
    labels = await scanner.scan({ original: raw, pixels: await decode(raw, seen.type), about: { use: 'listing', place: 'store_pictures', id: p.id, ownerId } });
  } catch {
    return 'checking';
  }
  const d = decidePhoto(labels);
  if (d.status === 'escalated') {
    // The urgent queue and the pause on the account read the photo table; the evidence is kept as the law requires.
    const key = `evidence/${ownerId}/${p.id}`;
    await ctx.files.put(key, raw, 'application/octet-stream');
    await ctx.db.query("INSERT INTO profile_photos (id, user_id, kind, status, file_key, bytes, rule, created_at, checked_at) VALUES ($1, $2, $3, 'escalated', $4, $5, $6, $7, $7)", [newId('photo'), ownerId, KIND, key, raw.length, d.rule, ctx.now().toISOString()]);
  }
  if (d.status === 'escalated' || d.status === 'refused') for (const s of p.sizes.split(',')) await ctx.files.remove(`${p.storage_key}${s}.webp`);
  await ctx.files.remove(`${p.storage_key}in`);
  await ctx.db.query('UPDATE store_pictures SET status = $2, reason = $3 WHERE id = $1', [p.id, d.status, d.status === 'held' ? d.rule : null]);
  return d.status;
}

export function storeModule(ctx: AppContext) {
  const scanner: ImageScanner = ctx.providers.imageScan ?? new TestImageScanner();
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const s = await requireSession(ctx.db, ctx.now(), req, reply);
      if (!s) return null;
      return (await ctx.db.query<Member>('SELECT id, age_checked_at, country, languages FROM users WHERE id = $1', [s.userId]))[0] ?? null;
    }
    const devOf = async (id: string) => (await ctx.db.query<{ name: string; paused_at: string | Date | null; paused_reason: string | null }>('SELECT name, paused_at, paused_reason FROM store_developers WHERE user_id = $1', [id]))[0] ?? null;
    const starsFor = async (ids: string[]) => new Map((await ctx.db.query<{ app_id: string; sum: string | number; n: string | number }>('SELECT app_id, sum(stars) AS sum, count(*) AS n FROM store_reviews WHERE app_id = ANY($1) AND removed_at IS NULL GROUP BY app_id', [ids])).map((r) => [r.app_id, { stars: starsOf(Number(r.sum), Number(r.n)), count: Number(r.n) }]));

    async function cards(rows: App[], m: Member) {
      const ids = rows.map((a) => a.id);
      const owners = [...new Set(rows.map((a) => a.owner_id))];
      const devs = new Map((await ctx.db.query<{ user_id: string; name: string; verified: boolean }>('SELECT d.user_id, d.name, (s.identity_at IS NOT NULL) AS verified FROM store_developers d LEFT JOIN market_sellers s ON s.user_id = d.user_id WHERE d.user_id = ANY($1)', [owners])).map((d) => [d.user_id, d]));
      const stars = await starsFor(ids);
      const mine = new Set((await ctx.db.query<{ app_id: string }>('SELECT app_id FROM store_installs WHERE user_id = $1 AND app_id = ANY($2) AND removed_at IS NULL', [m.id, ids])).map((r) => r.app_id));
      const icons = new Set((await ctx.db.query<{ id: string }>("SELECT id FROM store_pictures WHERE id = ANY($1) AND status = 'shown'", [rows.map((a) => a.live!.icon).filter(Boolean)])).map((r) => r.id));
      return rows.map((a) => {
        const v = a.live!;
        const s = stars.get(a.id);
        return {
          id: a.id, code: a.code, name: v.name, line: v.line, kind: v.kind, category: v.category, lite: v.lite, icon: v.icon && icons.has(v.icon) ? v.icon : null,
          // Counts and stars only from 10 reviews ("New" before): apps are products, not people (reviews option A).
          stars: s?.stars ?? null, reviews: s && s.stars !== null ? s.count : null,
          price: a.owner_id === m.id ? (v.price.amount ?? null) : appPriceIn(v.price, bandOf(m.country)), currency: S.price.currency, monthly: v.price.way === 'monthly', trialDays: v.price.trialDays ?? 0,
          dev: { id: a.owner_id, name: devs.get(a.owner_id)?.name ?? '', verified: devs.get(a.owner_id)?.verified === true }, has: mine.has(a.id), mine: a.owner_id === m.id, pick: Boolean(a.picked_at),
        };
      });
    }

    // ---- Looking ----
    app.get<{ Querystring: { category?: string; q?: string; free?: string; lite?: string; after?: string; seller?: string } }>('/v1/store', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const blocked = await blockedWith(ctx.db, m.id);
      const q = String(req.query.q ?? '').trim().slice(0, 80);
      const onLite = req.query.lite === '1';
      let rows = (await ctx.db.query<App>(`SELECT a.* FROM store_apps a WHERE ${SHOWN} ORDER BY a.listed_at DESC, a.id DESC LIMIT 2000`)).filter((a) => !blocked.has(a.owner_id));
      // One maker's own, for their shop.
      if (req.query.seller) rows = rows.filter((a) => a.owner_id === req.query.seller);
      const picks = q || req.query.category || req.query.free || req.query.seller ? [] : rows.filter((a) => a.picked_at).sort((a, b) => +new Date(b.picked_at!) - +new Date(a.picked_at!)).slice(0, S.picksMax);
      if (req.query.category) rows = rows.filter((a) => a.live!.category === req.query.category);
      if (req.query.free === '1') rows = rows.filter((a) => a.live!.price.free);
      if (q) {
        const devs = new Map((await ctx.db.query<{ user_id: string; name: string }>('SELECT user_id, name FROM store_developers')).map((d) => [d.user_id, d.name]));
        rows = findMatches(rows, q, { name: (a) => a.live!.name, also: (a) => [a.live!.line, devs.get(a.owner_id)] });
      } else {
        const stars = await starsFor(rows.map((a) => a.id));
        const score = new Map(rows.map((a) => [a.id, appScore({ languages: a.live!.languages, lite: a.live!.lite, stars: stars.get(a.id)?.stars ?? null }, { languages: m.languages, lite: onLite })]));
        rows = rows.map((a, i) => ({ a, i })).sort((x, y) => score.get(y.a.id)! - score.get(x.a.id)! || x.i - y.i).map((x) => x.a);
      }
      const from = req.query.after ? rows.findIndex((a) => a.id === req.query.after) + 1 : 0;
      return reply.send({ ok: true, picks: await cards(picks, m), items: await cards(rows.slice(from, from + 24), m), more: rows.length > from + 24 });
    });

    /** An app this person may look at: in YuhStore, or one they have or made. */
    async function open(id: string, m: Member): Promise<App | null> {
      const a = await appOf(ctx.db, id);
      if (!a?.live) return null;
      if (a.owner_id === m.id) return a;
      if (await installOf(ctx.db, m.id, a.id, ctx.now())) return a;
      return !(await blockedWith(ctx.db, m.id)).has(a.owner_id) && (await isRunning(ctx.db, a.id)) ? a : null;
    }
    const hasFamily = async (id: string) => (await ctx.db.query("SELECT 1 FROM pay_family WHERE state = 'in' AND (owner_id = $1 OR member_id = $1) LIMIT 1", [id])).length > 0;
    const installView = (a: App, i: Install) => {
      const uses = a.live!.uses;
      const now = ctx.now();
      return {
        allowed: i.allowed.filter((u) => uses.includes(u)), toAsk: uses.filter((u) => !i.asked.includes(u)), openedAt: iso(i.opened_at), ended: Boolean(i.ended_at),
        endsAt: i.warned_at && !i.ended_at ? new Date(Math.max(new Date(i.opened_at).getTime() + R.unusedAccessDays * DAY, new Date(i.warned_at).getTime() + R.unusedWarningDays * DAY)).toISOString() : null,
        // Theirs through someone in their YuhPass Fam: never who, only that the family has it.
        fromFamily: !a.live!.price.free && a.owner_id !== i.user_id && !(i.order_id && (!i.paid_until || new Date(i.paid_until) > now)) && Boolean(i.family_until && new Date(i.family_until) > now),
        shared: Boolean(i.shared_at),
        // Through a business they are in: its name, also when it no longer has a place for them (mayUse says which).
        team: i.order_id ? null : i.org_name,
        trialUntil: i.order_id ? null : iso(i.trial_until), mayUse: mayUse(a, i, now), paidUntil: iso(i.paid_until), orderId: i.order_id,
      };
    };
    // What its developer wrote, in the reader's language; the app's name stays as it is.
    app.post<{ Params: { id: string }; Body: { to?: unknown } }>('/v1/store/apps/:id/translate', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const to = readLang(req.body?.to);
      if (!to) return fail(reply, 'invalid', 'Choose a language.', { field: 'to' });
      const a = await open(req.params.id, m);
      if (!a) return fail(reply, 'notFound', 'This app isn’t available.');
      return reply.send({ ok: true, said: await sayIn(ctx, m.id, to, [{ id: a.id, kind: 'market-listings', owner: a.owner_id, texts: { line: a.live!.line, about: a.live!.about, keeps: a.live!.keeps, whatsNew: a.version > 1 ? a.whats_new : null }, keep: [a.live!.name] }]) });
    });
    app.get<{ Params: { id: string } }>('/v1/store/apps/:id', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await open(req.params.id, m);
      if (!a) return fail(reply, 'notFound', 'This app isn’t available.');
      const v = a.live!;
      const i = await installOf(ctx.db, m.id, a.id, ctx.now());
      const pics = await ctx.db.query<Picture>("SELECT * FROM store_pictures WHERE id = ANY($1) AND status = 'shown'", [v.pictures]);
      const blocked = await blockedWith(ctx.db, m.id);
      const reviews = (await ctx.db.query<{ id: string; user_id: string; stars: number; words: string; used_days: number; at: string | Date; reply: string | null }>('SELECT * FROM store_reviews WHERE app_id = $1 AND removed_at IS NULL ORDER BY (user_id = $2) DESC, at DESC LIMIT 60', [a.id, m.id])).filter((r) => !blocked.has(r.user_id));
      const order = i?.order_id ? (await ctx.db.query<Order>('SELECT * FROM market_orders WHERE id = $1', [i.order_id]))[0] : undefined;
      const mineReview = reviews.find((r) => r.user_id === m.id);
      return reply.send({
        ok: true,
        app: {
          ...(await cards([a], m))[0]!, about: v.about, uses: v.uses, keeps: v.keeps, languages: v.languages, offline: v.offline, bytes: v.code_bytes, family: v.family, together: v.together ?? 'no', age: L.ages[0], version: a.version, whatsNew: a.version > 1 ? a.whats_new : null,
          site: v.kind === 'connected-app' && v.address ? new URL(v.address).hostname : null, priceCountry: v.price.free || a.owner_id === m.id ? null : m.country, running: await isRunning(ctx.db, a.id), offReason: a.off_at ? a.off_reason : null,
          pictures: v.pictures.map((id) => pics.find((p) => p.id === id)).filter((p): p is Picture => !!p).map((p) => ({ id: p.id, width: p.width, height: p.height })),
          install: i ? installView(a, i) : null,
          // Someone in their family shares it, so there is nothing to pay; or it is theirs to share.
          familyHas: !v.price.free && a.owner_id !== m.id && (await familyShares(ctx.db, m.id, a.id, ctx.now())),
          ...(await teamsFor(ctx.db, m.id, a, ctx.now())),
          canShare: Boolean(i?.order_id) && (Boolean(i?.shared_at) || (v.family && (await hasFamily(m.id)))),
          refundUntil: order?.money === 'held' && order.step === 'delivered' ? iso(order.review_until) : null,
          // Nobody's name is on a review: only how long they had used the app.
          reviewList: reviews.map((r) => ({ id: r.id, stars: r.stars, words: r.words, usedDays: r.used_days, at: iso(r.at), reply: r.reply, mine: r.user_id === m.id })),
          canReview: !mineReview && a.owner_id !== m.id && Boolean(i?.first_opened) && ctx.now().getTime() - new Date(i!.first_opened!).getTime() >= R.reviewMinUseDays * DAY,
        },
      });
    });
    app.get<{ Params: { id: string; pid: string }; Querystring: { w?: string } }>('/v1/store/apps/:id/pictures/:pid', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const own = a?.owner_id === m.id;
      const p = a && (await ctx.db.query<Picture>(`SELECT * FROM store_pictures WHERE id = $1 AND app_id = $2 AND ${own ? "status NOT IN ('escalated', 'refused')" : "status = 'shown'"}`, [req.params.pid, a.id]))[0];
      const file = p && (own || a.live?.icon === p.id || a.live?.pictures.includes(p.id)) ? await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), Number(req.query.w) || 640)}.webp`) : null;
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply.header('content-type', 'image/webp').header('cache-control', 'private, max-age=3600').send(Buffer.from(file.bytes));
    });

    // ---- Having an app ----
    app.post<{ Params: { id: string }; Body: { trial?: unknown } }>('/v1/store/apps/:id/add', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhStore is for adults.');
      const a = await open(req.params.id, m);
      if (!a || !(await isRunning(ctx.db, a.id))) return fail(reply, 'notFound', 'This app isn’t available.');
      const before = (await ctx.db.query<Install>('SELECT * FROM store_installs WHERE user_id = $1 AND app_id = $2', [m.id, a.id]))[0];
      const p = a.live!.price;
      const trial = req.body?.trial === true && (p.trialDays ?? 0) > 0;
      if (!p.free && a.owner_id !== m.id && !before?.order_id && (trial || !(await familyShares(ctx.db, m.id, a.id, ctx.now())))) {
        if (!trial) return fail(reply, 'forbidden', 'This app has a price.');
        if (before?.trial_until) return fail(reply, 'conflict', 'You have had this trial already.');
      }
      await addInstall(ctx.db, ctx.now(), m.id, a.id);
      if (trial && !before?.trial_until) await ctx.db.query('UPDATE store_installs SET trial_until = $3 WHERE user_id = $1 AND app_id = $2', [m.id, a.id, new Date(ctx.now().getTime() + p.trialDays! * DAY).toISOString()]);
      return reply.send({ ok: true });
    });
    // What it may use, each one on its own. Everything it wants counts as asked, so it asks again only for something new.
    app.post<{ Params: { id: string }; Body: { allow?: unknown } }>('/v1/store/apps/:id/allow', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const i = a && (await installOf(ctx.db, m.id, a.id, ctx.now()));
      if (!a?.live || !i) return fail(reply, 'notFound', 'You don’t have this app.');
      const allow = readUses(a.live.kind, req.body?.allow);
      if (!allow || allow.some((u) => !a.live!.uses.includes(u))) return fail(reply, 'invalid', 'Choose from what the app asks for.', { field: 'allow' });
      await ctx.db.query('UPDATE store_installs SET allowed = $3, asked = $4 WHERE user_id = $1 AND app_id = $2', [m.id, a.id, allow, a.live.uses]);
      return reply.send({ ok: true, install: installView(a, (await installOf(ctx.db, m.id, a.id, ctx.now()))!) });
    });
    // Sharing an app they paid for with their YuhPass Fam. Theirs to choose for each app, and to stop.
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/store/apps/:id/family', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const i = a && (await installOf(ctx.db, m.id, a.id, ctx.now()));
      if (!a?.live || !i?.order_id) return fail(reply, 'notFound', 'You can share an app you paid for.');
      const on = req.body?.on === true;
      if (on && !i.shared_at && !a.live.family) return fail(reply, 'forbidden', 'This app’s developer doesn’t offer family sharing.');
      if (on && !(await hasFamily(m.id))) return fail(reply, 'conflict', 'There is nobody in your YuhPass Fam yet.');
      await ctx.db.query('UPDATE store_installs SET shared_at = $3 WHERE user_id = $1 AND app_id = $2', [m.id, a.id, on ? (iso(i.shared_at) ?? ctx.now().toISOString()) : null]);
      return reply.send({ ok: true, install: installView(a, (await installOf(ctx.db, m.id, a.id, ctx.now()))!) });
    });
    app.post<{ Params: { id: string } }>('/v1/store/apps/:id/remove', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.transaction(async (tx) => {
        await tx.query("UPDATE store_installs SET removed_at = $3, shared_at = NULL, org_id = NULL, place_at = NULL, allowed = '{}', asked = '{}' WHERE user_id = $1 AND app_id = $2 AND removed_at IS NULL", [m.id, req.params.id, ctx.now().toISOString()]);
        await endAccess(tx, m.id, req.params.id);
        await tx.query('DELETE FROM store_saves WHERE user_id = $1 AND app_id = $2', [m.id, req.params.id]);
      });
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string } }>('/v1/store/apps/:id/refund', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const i = await installOf(ctx.db, m.id, req.params.id, ctx.now());
      const done = i?.order_id && (await ctx.db.transaction(async (tx) => {
        if (!(await askRefund(tx, ctx.now(), i.order_id!, m.id))) return false;
        const before = await stillPaid(tx, ctx.now(), (await orderById(tx, i.order_id!))!);
        if (before) {
          await tx.query('UPDATE store_installs SET order_id = $3, paid_until = $4 WHERE user_id = $1 AND app_id = $2', [m.id, i.app_id, before.orderId, new Date(before.until).toISOString()]);
          return true;
        }
        await tx.query("UPDATE store_installs SET removed_at = $3, order_id = NULL, shared_at = NULL, allowed = '{}', asked = '{}' WHERE user_id = $1 AND app_id = $2", [m.id, i.app_id, ctx.now().toISOString()]);
        await endAccess(tx, m.id, i.app_id);
        return true;
      }));
      return done ? reply.send({ ok: true }) : fail(reply, 'conflict', `Money back is possible for ${R.refundDays} days after buying.`);
    });
    app.get('/v1/store/mine', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const rows = await ctx.db.query<Install>(`SELECT ${INSTALL(2)} FROM store_installs i WHERE i.user_id = $1 AND i.removed_at IS NULL ORDER BY i.opened_at DESC`, [m.id, ctx.now().toISOString()]);
      // What the family shares and this person hasn't added: shown as offers, never added for them.
      const offers = (await ctx.db.query<App & { until: string | Date }>(`SELECT * FROM (SELECT a.*, ${familyUntil('$1::text', 'a.id')} AS until FROM store_apps a WHERE ${SHOWN} AND a.id IN (SELECT app_id FROM store_installs WHERE shared_at IS NOT NULL)) x WHERE until > $2`, [m.id, ctx.now().toISOString()])).filter((a) => a.owner_id !== m.id && !rows.some((r) => r.app_id === a.id));
      const apps = (await ctx.db.query<App>('SELECT * FROM store_apps WHERE id = ANY($1) AND live IS NOT NULL', [rows.map((r) => r.app_id)]));
      const list = await cards(apps, m);
      return reply.send({
        ok: true,
        family: await cards(offers, m),
        teams: await Promise.all((await teamOffers(ctx.db, m.id, ctx.now())).map(async (t) => ({ id: t.id, name: t.name, items: await cards(t.apps.filter((a) => a.owner_id !== m.id && !rows.some((r) => r.app_id === a.id)), m) }))).then((x) => x.filter((t) => t.items.length)),
        items: await Promise.all(rows.map(async (i) => {
          const a = apps.find((x) => x.id === i.app_id);
          return a ? { ...list.find((c) => c.id === a.id)!, uses: a.live!.uses, keeps: a.live!.keeps, together: a.live!.together ?? 'no', install: installView(a, i), running: await isRunning(ctx.db, a.id), offReason: a.off_at ? a.off_reason : null } : null;
        })).then((x) => x.filter(Boolean)),
      });
    });

    // ---- Running a mini app: one sealed page, and one door for what it may use ----
    app.get<{ Params: { id: string } }>('/v1/store/apps/:id/run', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const i = a && (await installOf(ctx.db, m.id, a.id, ctx.now()));
      // Theirs to use, or shown to everyone in the G-YuhGo they are in.
      if (!a?.live?.code_key || !(await isRunning(ctx.db, a.id)) || !((i && mayUse(a, i, ctx.now())) || (await mayOpenShown(ctx.db, ctx.now(), m.id, a.id)))) return fail(reply, 'notFound', 'This app can’t be opened now.');
      return sendPage(reply, a.live.code_key);
    });
    async function sendPage(reply: FastifyReply, key: string) {
      const file = await ctx.files.get(key);
      if (!file) return fail(reply, 'notFound', 'There is nothing here.');
      return reply
        .header('content-type', 'text/html; charset=utf-8')
        // Also when its address is opened by itself: a page of nowhere, with no cookies, no network and no way out.
        .header('content-security-policy', `sandbox allow-scripts; ${S.miniApp.policy}; frame-ancestors 'self'`)
        .header('permissions-policy', 'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-read=(), payment=(), usb=()')
        .header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer').header('cache-control', 'private, no-store').header('x-robots-tag', 'noindex').header('x-dns-prefetch-control', 'off')
        .send(framePage(Buffer.from(file.bytes).toString('utf8'), S.miniApp.policy, S.miniApp.inner));
    }
    app.post<{ Params: { id: string } }>('/v1/store/apps/:id/opened', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const i = a && (await installOf(ctx.db, m.id, a.id, ctx.now()));
      if (!a?.live || !i) return fail(reply, 'notFound', 'You don’t have this app.');
      if (!(await isRunning(ctx.db, a.id))) return fail(reply, 'forbidden', a.off_reason ?? 'This app isn’t in YuhStore now.');
      if (!mayUse(a, i, ctx.now())) return fail(reply, 'forbidden', 'Your time with this app has ended.', { field: 'trial' });
      await opened(ctx.db, ctx.now(), m.id, a.id);
      return reply.send({ ok: true, to: a.live.kind === 'connected-app' ? a.live.address : null, install: installView(a, (await installOf(ctx.db, m.id, a.id, ctx.now()))!) });
    });
    app.post<{ Params: { id: string }; Body: { use?: unknown; write?: unknown } }>('/v1/store/apps/:id/use', { bodyLimit: 96 * 1024 }, async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      return reply.send({ ok: true, answer: await useFor(ctx, { appId: req.params.id, userId: m.id, use: String(req.body?.use ?? ''), ...(req.body && 'write' in req.body ? { write: req.body.write } : {}), per: 'minute' }) });
    });

    // ---- Reviews (option A) and reports ----
    app.post<{ Params: { id: string }; Body: { stars?: unknown; words?: unknown } }>('/v1/store/apps/:id/review', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await appOf(ctx.db, req.params.id);
      const i = a && (await installOf(ctx.db, m.id, a.id, ctx.now()));
      if (!a?.live || a.owner_id === m.id) return fail(reply, 'forbidden', 'You can’t review this app.');
      const used = i?.first_opened ? Math.floor((ctx.now().getTime() - new Date(i.first_opened).getTime()) / DAY) : 0;
      if (used < R.reviewMinUseDays) return fail(reply, 'forbidden', 'Use the app for at least a day before you review it.');
      const stars = Number(req.body?.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) return fail(reply, 'invalid', 'Choose 1 to 5 stars.', { field: 'stars' });
      const words = cleanText(req.body?.words, S.reviews.wordsMax);
      if (words.length > S.reviews.wordsMax) return fail(reply, 'invalid', `Keep it under ${S.reviews.wordsMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', 'A review can’t share phone numbers, addresses, other apps, links or payment details.', { field: 'words' });
      // Changing a review takes the old reply with it: it answered other words.
      await ctx.db.query('INSERT INTO store_reviews (id, app_id, user_id, stars, words, used_days, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (app_id, user_id) DO UPDATE SET stars = EXCLUDED.stars, words = EXCLUDED.words, used_days = EXCLUDED.used_days, at = EXCLUDED.at, reply = NULL, reply_at = NULL WHERE store_reviews.removed_at IS NULL', [newId('appReview'), a.id, m.id, stars, words, used, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    app.delete<{ Params: { id: string } }>('/v1/store/apps/:id/review', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      await ctx.db.query('DELETE FROM store_reviews WHERE app_id = $1 AND user_id = $2 AND removed_at IS NULL', [req.params.id, m.id]);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string; rid: string }; Body: { words?: unknown } }>('/v1/store/apps/:id/reviews/:rid/reply', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const words = cleanText(req.body?.words, S.reviews.replyMax);
      if (words.length < 2 || words.length > S.reviews.replyMax) return fail(reply, 'invalid', `Write up to ${S.reviews.replyMax} characters.`, { field: 'words' });
      if (offPlatform(words)) return fail(reply, 'invalid', 'A reply can’t share phone numbers, addresses, other apps, links or payment details.', { field: 'words' });
      const done = await ctx.db.query('UPDATE store_reviews SET reply = $3, reply_at = $4 WHERE id = $1 AND app_id = $2 AND reply IS NULL AND removed_at IS NULL RETURNING id', [req.params.rid, x.a.id, words, ctx.now().toISOString()]);
      return done.length ? reply.send({ ok: true }) : fail(reply, 'conflict', 'You have already replied to this review.');
    });
    app.post<{ Params: { id: string }; Body: { reason?: unknown; review?: unknown } }>('/v1/store/apps/:id/report', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const a = await open(req.params.id, m);
      if (!a) return fail(reply, 'notFound', 'This app isn’t available.');
      const reason = reportReason(String(req.body?.reason ?? ''));
      if (!reason) return fail(reply, 'invalid', 'Choose why you are reporting this.', { field: 'reason' });
      const review = typeof req.body?.review === 'string' ? (await ctx.db.query<{ id: string; user_id: string }>('SELECT id, user_id FROM store_reviews WHERE id = $1 AND app_id = $2', [req.body.review, a.id]))[0] : undefined;
      if ((review?.user_id ?? a.owner_id) === m.id) return fail(reply, 'invalid', 'You can’t report yourself.');
      const reportId = newId('report');
      await ctx.db.query('INSERT INTO reports (id, reporter_id, target_id, subject_kind, subject_id, reason, note, queue, created_at) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8)', [reportId, m.id, review?.user_id ?? a.owner_id, review ? 'app-review' : 'app', review?.id ?? a.id, reason.id, reason.queue, ctx.now().toISOString()]);
      return reply.send({ ok: true, reportId });
    });

    // ---- Making apps ----
    async function developer(req: FastifyRequest, reply: FastifyReply): Promise<Member | null> {
      const m = await who(req, reply);
      if (!m) return null;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Making apps for YuhStore is for adults.'), null;
      const d = await devOf(m.id);
      if (!d) return fail(reply, 'forbidden', 'Read the developer rules first.', { field: 'rules' }), null;
      if (d.paused_at) return fail(reply, 'forbidden', `Your apps are paused: ${d.paused_reason ?? 'a person is looking at your account.'}`), null;
      if (await pausedForReview(ctx.db, m.id)) return fail(reply, 'forbidden', 'Your apps are paused while a person reviews your account.'), null;
      return m;
    }
    async function own(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply): Promise<{ m: Member; a: App } | null> {
      const m = await developer(req, reply);
      if (!m) return null;
      const a = await appOf(ctx.db, (req.params as { id: string }).id);
      if (!a || a.owner_id !== m.id) return fail(reply, 'notFound', 'This app isn’t here.'), null;
      return { m, a };
    }
    function missing(a: App): string[] {
      const out: string[] = [];
      if (a.name.length < L.nameMin) out.push('name');
      if (a.line.length < L.lineMin) out.push('line');
      if (a.about.length < L.aboutMin) out.push('about');
      if (!a.icon) out.push('icon');
      if (!a.keeps) out.push('keeps');
      if (!a.languages.length) out.push('languages');
      if (appPriceProblem(a.price)) out.push('price');
      if (a.kind === 'mini-app' ? !a.code_key : !a.address) out.push(a.kind === 'mini-app' ? 'code' : 'address');
      if (a.kind === 'connected-app' && a.uses.length && !a.returns.length) out.push('returns');
      return out;
    }
    async function mineView(a: App) {
      const pics = await ctx.db.query<Picture>("SELECT * FROM store_pictures WHERE app_id = $1 AND status <> 'escalated'", [a.id]);
      const see = (id: string) => pics.filter((p) => p.id === id).map((p) => ({ id: p.id, status: p.status, width: p.width, height: p.height }))[0];
      const n = (await ctx.db.query<{ n: string | number }>('SELECT count(*) AS n FROM store_installs WHERE app_id = $1 AND removed_at IS NULL', [a.id]))[0]!.n;
      return {
        id: a.id, code: a.code, kind: a.kind, category: a.category, name: a.name, line: a.line, about: a.about, uses: a.uses, keeps: a.keeps, languages: a.languages, lite: a.lite, offline: a.offline, price: a.price, family: a.family, together: a.together ?? 'no', address: a.address, returns: a.returns,
        codeBytes: a.code_bytes, codeCheck: (await checksOf(ctx, [a.code_key]))(a.code_key), icon: a.icon ? (see(a.icon) ?? null) : null, pictures: a.pictures.map(see).filter(Boolean), whatsNew: a.whats_new, state: a.state, reason: a.off_at ? a.off_reason : a.decline_reason, off: Boolean(a.off_at), paused: Boolean(a.paused_at), hasLive: Boolean(a.live), version: a.version,
        running: await isRunning(ctx.db, a.id), hasSecret: Boolean(a.secret_hash), missing: missing(a), keepsOfPrice: a.price.amount ? appKept(a.price.amount) : null,
        // Private to the developer, and only from 5 people, so a number never points at one of them.
        people: Number(n) >= 5 ? Number(n) : null,
      };
    }
    const sendMine = async (reply: FastifyReply, id: string, more: object = {}) => reply.send({ ok: true, app: await mineView((await appOf(ctx.db, id))!), ...more });
    const changed = (a: App) => ctx.db.query("UPDATE store_apps SET updated_at = $2, state = CASE WHEN state IN ('waiting', 'declined') THEN 'draft' ELSE state END, sent_at = NULL WHERE id = $1", [a.id, ctx.now().toISOString()]);

    app.get('/v1/store/making', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const d = await devOf(m.id);
      const s = (await ctx.db.query<{ identity_at: unknown; approved_at: unknown }>('SELECT identity_at, approved_at FROM market_sellers WHERE user_id = $1', [m.id]))[0];
      const rows = await ctx.db.query<App>("SELECT * FROM store_apps WHERE owner_id = $1 AND state <> 'removed' ORDER BY created_at DESC, id DESC", [m.id]);
      return reply.send({ ok: true, developer: { ageChecked: Boolean(m.age_checked_at), rulesRead: Boolean(d), name: d?.name ?? null, paused: d?.paused_at ? (d.paused_reason ?? '') : null, verified: Boolean(s?.identity_at), maySell: Boolean(s?.approved_at) }, apps: await Promise.all(rows.map(mineView)) });
    });
    app.post<{ Body: { name?: unknown } }>('/v1/store/making/rules', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. Making apps for YuhStore is for adults.');
      const name = cleanText(req.body?.name, 60).replace(/\s+/g, ' ');
      if (name.length < 2 || name.length > 60) return fail(reply, 'invalid', 'Write the name people see on your apps, 2 to 60 characters.', { field: 'name' });
      if (/yuh\s*shi|yuhshi/i.test(name) || offPlatform(name)) return fail(reply, 'invalid', 'This name can’t be used. It may not look like YuhShi or hold contact details.', { field: 'name' });
      await ctx.db.query('INSERT INTO store_developers (user_id, name, rules_at) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET name = EXCLUDED.name', [m.id, name, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    type Body = Record<string, unknown>;
    function read(b: Body, a: App | null): { set: Record<string, unknown> } | { field: string; message: string } {
      const set: Record<string, unknown> = {};
      const kind = String(a?.kind ?? b.kind);
      if (!a) {
        if (!openKinds.includes(kind as never)) return { field: 'kind', message: 'Choose what kind of app it is.' };
        set.kind = kind;
      }
      if (b.category !== undefined || !a) {
        if (!S.categories.includes(String(b.category))) return { field: 'category', message: 'Choose where it belongs.' };
        set.category = b.category;
      }
      for (const [key, max, what] of [['name', L.nameMax, 'name'], ['line', L.lineMax, 'short line'], ['about', L.aboutMax, 'description'], ['keeps', L.keepsMax, 'answer'], ['whatsNew', L.whatsNewMax, 'note']] as const) {
        if (b[key] === undefined) continue;
        const t = cleanText(b[key], max);
        if (t.length > max) return { field: key, message: `Keep the ${what} under ${max} characters.` };
        if (offPlatform(t)) return { field: key, message: `The ${what} can’t share phone numbers, addresses, links or payment details.` };
        if (key === 'name' && /yuh/i.test(t)) return { field: 'name', message: 'Names that start or look like YuhShi’s own can’t be used.' };
        set[key === 'whatsNew' ? 'whats_new' : key] = key === 'about' ? t : t.replace(/\s+/g, ' ');
      }
      if (b.uses !== undefined) {
        const uses = readUses(kind, b.uses);
        if (!uses) return { field: 'uses', message: 'Choose from what this kind of app may ask for.' };
        set.uses = uses;
      }
      if (b.languages !== undefined) {
        if (!Array.isArray(b.languages) || b.languages.length > 122 || !b.languages.every((x) => typeof x === 'string' && languageByCode(x))) return { field: 'languages', message: 'Choose languages from the list.' };
        set.languages = [...new Set(b.languages)];
      }
      if (b.lite !== undefined) set.lite = b.lite === true;
      if (b.family !== undefined) set.family = b.family === true;
      if (b.together !== undefined) {
        if (!isTogetherWay(b.together) || (b.together !== 'no' && kind !== 'mini-app')) return { field: 'together', message: 'Choose who can join when it is shown to everyone.' };
        set.together = b.together;
      }
      if (b.offline !== undefined) {
        if (!L.offline.includes(String(b.offline))) return { field: 'offline', message: 'Say whether it works offline.' };
        set.offline = b.offline;
      }
      if (b.price !== undefined) {
        const g = (b.price ?? {}) as AppPrice;
        const p: AppPrice = g.free === true ? { free: true } : { ...(g.amount !== undefined ? { amount: g.amount, way: g.way, trialDays: g.trialDays ?? 0 } : {}), ...(g.bands && Object.keys(g.bands).length ? { bands: Object.fromEntries((['B', 'C', 'D'] as const).filter((k) => g.bands![k] !== undefined).map((k) => [k, g.bands![k]!])) } : {}) } as AppPrice;
        const why = appPriceProblem(p);
        if (why && why !== 'none') return { field: 'price', message: { low: `The lowest price is $${(S.price.minCents / 100).toFixed(2)}.`, high: `The highest price is $${S.price.maxCents / 100}.`, way: 'Choose once or each month.', both: 'Choose free or a price, not both.', trial: 'Choose how long the trial is.', band: 'A price for a place can be lower than its own band, never higher.' }[why] };
        set.price = JSON.stringify(p);
      }
      if (b.address !== undefined) {
        const to = b.address === '' ? null : safeAddress(b.address);
        if (b.address !== '' && !to) return { field: 'address', message: 'Use the app’s own https address.' };
        set.address = to;
      }
      if (b.returns !== undefined) {
        const list = Array.isArray(b.returns) ? b.returns.map(safeAddress) : [null];
        if (list.length > S.connectedApp.maxReturnAddresses || list.some((x) => !x)) return { field: 'returns', message: `Use up to ${S.connectedApp.maxReturnAddresses} https addresses.` };
        set.returns = [...new Set(list)];
      }
      if (b.pictures !== undefined && a) {
        if (!Array.isArray(b.pictures) || !b.pictures.every((x) => a.pictures.includes(String(x)))) return { field: 'pictures', message: 'Add pictures first.' };
        set.pictures = [...new Set(b.pictures)];
      }
      return { set };
    }
    app.post<{ Body: Body }>('/v1/store/making/apps', async (req, reply) => {
      const m = await developer(req, reply);
      if (!m) return reply;
      const n = Number((await ctx.db.query<{ n: string | number }>("SELECT count(*) AS n FROM store_apps WHERE owner_id = $1 AND state <> 'removed'", [m.id]))[0]!.n);
      if (n >= L.maxApps) return fail(reply, 'rateLimited', `You can have up to ${L.maxApps} apps.`);
      const r = read({ name: '', ...req.body }, null);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const total = Number((await ctx.db.query<{ n: string | number }>('SELECT count(*) AS n FROM store_apps'))[0]!.n);
      let code = '';
      do code = newCode((k) => new Uint8Array(randomBytes(k)), codeLength(total));
      while ((await ctx.db.query('SELECT 1 FROM store_apps WHERE code = $1', [code])).length);
      const id = newId('app', ctx.now().getTime());
      const cols = Object.keys(r.set);
      await ctx.db.query(`INSERT INTO store_apps (id, owner_id, code, created_at, updated_at, ${cols.join(', ')}) VALUES ($1, $2, $3, $4, $4, ${cols.map((_, k) => `$${k + 5}`).join(', ')})`, [id, m.id, code, ctx.now().toISOString(), ...Object.values(r.set)]);
      reply.status(201);
      return sendMine(reply, id);
    });
    app.put<{ Params: { id: string }; Body: Body }>('/v1/store/making/apps/:id', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const r = read(req.body ?? {}, x.a);
      if ('field' in r) return fail(reply, 'invalid', r.message, { field: r.field });
      const cols = Object.keys(r.set);
      if (cols.length) await ctx.db.query(`UPDATE store_apps SET ${cols.map((c, k) => `${c} = $${k + 2}`).join(', ')} WHERE id = $1`, [x.a.id, ...Object.values(r.set)]);
      await changed(x.a);
      return sendMine(reply, x.a.id);
    });
    app.post<{ Params: { id: string }; Body: { page?: unknown } }>('/v1/store/making/apps/:id/code', { bodyLimit: S.miniApp.maxBytes * 2 }, async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      if (x.a.kind !== 'mini-app') return fail(reply, 'invalid', 'Only mini apps have a file.');
      const page = typeof req.body?.page === 'string' ? req.body.page : '';
      const bytes = Buffer.byteLength(page);
      if (bytes > S.miniApp.maxBytes) return fail(reply, 'invalid', `The file can be up to ${S.miniApp.maxBytes / 1_048_576} MB.`, { field: 'code' });
      if (bytes < 20 || !/<(!doctype|html|body|script|div|main)/i.test(page) || page.includes('\u0000')) return fail(reply, 'invalid', 'Choose one HTML file with everything inside it.', { field: 'code' });
      if (holdsFrame(page)) return fail(reply, 'invalid', 'A mini app can’t hold a frame with its own page (srcdoc).', { field: 'code' });
      // A new file never touches the one people are running: that changes only when a person approves it.
      const key = `store/${x.a.id}/${newId('file')}`;
      await ctx.files.put(key, new Uint8Array(Buffer.from(page)), 'text/plain');
      if (x.a.code_key && x.a.code_key !== x.a.live?.code_key) await ctx.files.remove(x.a.code_key);
      await ctx.db.query('UPDATE store_apps SET code_key = $2, code_bytes = $3 WHERE id = $1', [x.a.id, key, bytes]);
      await changed(x.a);
      return sendMine(reply, x.a.id);
    });
    app.post<{ Params: { id: string }; Body: { data?: unknown; as?: unknown } }>('/v1/store/making/apps/:id/pictures', { bodyLimit: 640 * 1024 }, async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const icon = req.body?.as === 'icon';
      if (!icon && x.a.pictures.length >= L.maxPictures) return fail(reply, 'invalid', `You can add up to ${L.maxPictures} pictures.`, { field: 'pictures' });
      if (typeof req.body?.data !== 'string') return fail(reply, 'invalid', 'Choose a picture.', { field: 'data' });
      const raw = Uint8Array.from(Buffer.from(req.body.data, 'base64'));
      const seen = inspect(raw);
      if (!seen.ok) return fail(reply, 'invalid', 'This file is not a picture we can use. Choose a still PNG, JPEG or WebP picture.', { field: 'data' });
      if (icon && Math.abs(seen.width / seen.height - 1) > 0.02) return fail(reply, 'invalid', 'Choose a square picture for the icon.', { field: 'data' });
      const size = sizeProblem(KIND, seen.width, seen.height, raw.length);
      if (size) return fail(reply, 'invalid', size.reason === 'too-small' ? `This picture is too small. Choose one at least ${size.limit} pixels wide.` : 'This picture is too large or too long. Choose another one.', { field: 'data' });
      let rebuilt: Awaited<ReturnType<typeof cleanRebuild>>;
      try {
        rebuilt = await cleanRebuild(raw, seen.type, KIND);
        await decode(rebuilt.sizes[0]!.bytes, 'image/webp');
      } catch {
        return fail(reply, 'invalid', 'This picture couldn’t be read. Try another one.', { field: 'data' });
      }
      const id = newId('photo', ctx.now().getTime());
      const prefix = `store/${x.a.id}/${id}/`;
      for (const s of rebuilt.sizes) await ctx.files.put(`${prefix}${s.width}.webp`, s.bytes, 'image/webp');
      await ctx.files.put(`${prefix}in`, raw, seen.type);
      const p: Picture = { id, app_id: x.a.id, status: 'checking', storage_key: prefix, sizes: rebuilt.sizes.map((s) => s.width).join(','), width: rebuilt.upright.width, height: rebuilt.upright.height };
      await ctx.db.query("INSERT INTO store_pictures (id, app_id, status, storage_key, sizes, width, height, created_at) VALUES ($1, $2, 'checking', $3, $4, $5, $6, $7)", [id, x.a.id, prefix, p.sizes, p.width, p.height, ctx.now().toISOString()]);
      const status = await scanPicture(ctx, scanner, p, x.m.id, raw);
      if (status === 'refused' || status === 'escalated') return fail(reply, 'invalid', 'This picture can’t be used in YuhStore. Choose another one.', { field: 'data' });
      await ctx.db.query(icon ? 'UPDATE store_apps SET icon = $2 WHERE id = $1' : 'UPDATE store_apps SET pictures = array_append(pictures, $2) WHERE id = $1', [x.a.id, id]);
      await changed(x.a);
      return sendMine(reply, x.a.id);
    });
    // The developer tries their own newest file in the same sealed frame before sending it.
    app.get<{ Params: { id: string } }>('/v1/store/making/apps/:id/try', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      if (await anyHarmful(ctx.db, [x.a.code_key])) return fail(reply, 'forbidden', HARMFUL_WORDS);
      return x.a.code_key ? sendPage(reply, x.a.code_key) : fail(reply, 'notFound', 'There is nothing here.');
    });
    // The connected app's own secret: shown once, kept only as a fingerprint. A new one ends the old one at once.
    app.post<{ Params: { id: string } }>('/v1/store/making/apps/:id/secret', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      if (x.a.kind !== 'connected-app') return fail(reply, 'invalid', 'Only connected apps have a secret.');
      const secret = `yas_${randomBytes(32).toString('base64url')}`;
      await ctx.db.query('UPDATE store_apps SET secret_hash = $2 WHERE id = $1', [x.a.id, hashOf(secret)]);
      return sendMine(reply, x.a.id, { secret });
    });
    app.post<{ Params: { id: string } }>('/v1/store/making/apps/:id/send', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      const need = missing(x.a);
      if (need.length) return fail(reply, 'invalid', 'Finish the parts marked below first.', { field: need[0]! });
      if (await anyHarmful(ctx.db, [x.a.code_key])) return fail(reply, 'invalid', 'YuhCheck found something harmful in this file. Add a clean one.', { field: 'code' });
      if (!x.a.price.free && !(await ctx.db.query('SELECT 1 FROM market_sellers WHERE user_id = $1 AND approved_at IS NOT NULL', [x.m.id])).length) return fail(reply, 'forbidden', 'Finish the seller checks before an app can have a price. You can offer it free until then.', { field: 'checks' });
      await ctx.db.query("UPDATE store_apps SET state = 'waiting', decline_reason = NULL, sent_at = $2, updated_at = $2 WHERE id = $1", [x.a.id, ctx.now().toISOString()]);
      return sendMine(reply, x.a.id);
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/store/making/apps/:id/pause', async (req, reply) => {
      const x = await own(req, reply);
      if (!x) return reply;
      await ctx.db.query('UPDATE store_apps SET paused_at = $2 WHERE id = $1', [x.a.id, req.body?.on === false ? null : ctx.now().toISOString()]);
      return sendMine(reply, x.a.id);
    });

    // ---- The staff desk ----
    const waiting = async (a: App, staffId: string) => ({ ...(await mineView(a)), dev: (await devOf(a.owner_id))?.name ?? null, by: (await people(ctx.db, [a.owner_id], ctx.now())).get(a.owner_id)?.username ?? null, own: a.owner_id === staffId, isUpdate: Boolean(a.live), newUses: a.uses.filter((u) => !a.live?.uses.includes(u)) });
    app.get('/internal/v1/store/apps', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const rows = await ctx.db.query<App>("SELECT * FROM store_apps WHERE state = 'waiting' ORDER BY sent_at LIMIT 100");
      return reply.send({ ok: true, items: await Promise.all(rows.map((a) => waiting(a, staffId))) });
    });
    app.get<{ Params: { id: string; what: string }; Querystring: { pid?: string } }>('/internal/v1/store/apps/:id/:what', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const a = await appOf(ctx.db, req.params.id);
      if (a?.code_key && ['try', 'code'].includes(req.params.what) && (await anyHarmful(ctx.db, [a.code_key]))) return fail(reply, 'forbidden', HARMFUL_WORDS);
      if (a?.code_key && req.params.what === 'try') return sendPage(reply, a.code_key);
      if (a?.code_key && req.params.what === 'code') {
        const f = await ctx.files.get(a.code_key);
        if (f) return reply.header('content-type', 'text/plain; charset=utf-8').header('x-content-type-options', 'nosniff').header('content-disposition', `attachment; filename="${a.code}.txt"`).send(Buffer.from(f.bytes));
      }
      const p = a && req.params.what === 'picture' && (await ctx.db.query<Picture>("SELECT * FROM store_pictures WHERE id = $1 AND app_id = $2 AND status NOT IN ('escalated', 'refused')", [req.query.pid ?? '', a.id]))[0];
      const f = p && (await ctx.files.get(`${p.storage_key}${sizeFor(p.sizes.split(',').map(Number), 640)}.webp`));
      return f ? reply.header('content-type', 'image/webp').send(Buffer.from(f.bytes)) : fail(reply, 'notFound', 'There is nothing here.');
    });
    app.post<{ Params: { id: string }; Body: { approve?: unknown; reason?: unknown; checks?: unknown } }>('/internal/v1/store/apps/:id', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const a = await appOf(ctx.db, req.params.id);
      if (!a || a.state !== 'waiting') return fail(reply, 'conflict', 'This app is already answered, or its developer is changing it.');
      if (a.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must check your own app.');
      const now = ctx.now();
      if (req.body?.approve !== true) {
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
        if (!reason) return fail(reply, 'invalid', 'Say why, so the developer can put it right.', { field: 'reason' });
        await ctx.db.query("UPDATE store_apps SET state = 'declined', decline_reason = $2, checked_by = $3, updated_at = $4 WHERE id = $1", [a.id, reason, staffId, now.toISOString()]);
        await notify(ctx.db, { userId: a.owner_id, kind: 'app-answered', subject: a.id, now });
        return reply.send({ ok: true });
      }
      const done = Array.isArray(req.body?.checks) ? req.body.checks : [];
      if (![...S.checks, ...(a.together && a.together !== 'no' ? [S.checkTogether] : [])].every((c) => done.includes(c))) return fail(reply, 'invalid', 'Go through every check first.', { field: 'checks' });
      if ((await ctx.db.query("SELECT 1 FROM store_pictures WHERE app_id = $1 AND status = 'checking' AND (id = $2 OR id = ANY($3))", [a.id, a.icon, a.pictures])).length) return fail(reply, 'conflict', 'A picture is still being checked. Try again in a minute.');
      const stop = await approvalStop(ctx, [a.code_key]);
      if (stop) return fail(reply, 'conflict', stop);
      await ctx.db.transaction(async (tx) => {
        await tx.query("UPDATE store_pictures SET status = 'shown' WHERE app_id = $1 AND status = 'held' AND (id = $2 OR id = ANY($3))", [a.id, a.icon, a.pictures]);
        await tx.query("UPDATE store_apps SET live = $2, state = 'listed', version = version + 1, listed_at = coalesce(listed_at, $3), updated_at = $3, checked_by = $4, off_at = NULL, off_reason = NULL WHERE id = $1", [a.id, JSON.stringify(workingCopy(a)), now.toISOString(), staffId]);
        // What a new version no longer wants is taken from it at once; anything new is asked for when it is next opened.
        if (a.live) await tx.query('UPDATE store_installs SET allowed = ARRAY(SELECT unnest(allowed) INTERSECT SELECT unnest($2::text[])), asked = ARRAY(SELECT unnest(asked) INTERSECT SELECT unnest($2::text[])) WHERE app_id = $1', [a.id, a.uses]);
        await notify(tx, { userId: a.owner_id, kind: 'app-answered', subject: a.id, now });
      });
      if (a.live?.code_key && a.live.code_key !== a.code_key) await ctx.files.remove(a.live.code_key);
      return reply.send({ ok: true });
    });
    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/internal/v1/store/apps/:id/pick', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'content');
      if (!staffId) return reply;
      const a = await appOf(ctx.db, req.params.id);
      if (!a?.live) return fail(reply, 'notFound', 'There is no such app.');
      if (a.owner_id === staffId) return fail(reply, 'forbidden', 'You can’t pick your own app.');
      const on = req.body?.on !== false;
      if (on && Number((await ctx.db.query<{ n: string | number }>('SELECT count(*) AS n FROM store_apps WHERE picked_at IS NOT NULL AND id <> $1', [a.id]))[0]!.n) >= S.picksMax) return fail(reply, 'conflict', `There can be ${S.picksMax} YuhShi picks. Take one off first.`);
      await ctx.db.query('UPDATE store_apps SET picked_at = $2 WHERE id = $1', [a.id, on ? ctx.now().toISOString() : null]);
      return reply.send({ ok: true });
    });
    // Reported apps and reviews, or the apps found by code, name or the developer's @username. Content staff use it for picks.
    app.get<{ Querystring: { q?: string; listed?: string } }>('/internal/v1/store/find', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, req.query.listed === '1' ? 'content' : 'safety');
      if (!staffId) return reply;
      const q = (req.query.q ?? '').trim().replace(/^@/, '').slice(0, 80);
      const all = await ctx.db.query<App>("SELECT * FROM store_apps WHERE live IS NOT NULL AND state <> 'removed' ORDER BY picked_at DESC NULLS LAST, listed_at DESC LIMIT 2000");
      const told = await ctx.db.query<{ subject_id: string; reason: string }>("SELECT DISTINCT subject_id, reason FROM reports WHERE subject_kind = 'app' AND status = 'open'");
      const owner = q ? (await ctx.db.query<{ owner_id: string }>('SELECT owner_id FROM usernames WHERE name = lower($1)', [q]))[0]?.owner_id : undefined;
      const rows = (q ? (owner ? all.filter((a) => a.owner_id === owner) : findMatches(all, q, { name: (a) => a.live!.name, code: (a) => a.code })) : req.query.listed === '1' ? all : all.filter((a) => told.some((t) => t.subject_id === a.id))).slice(0, 100);
      const by = await people(ctx.db, [...new Set(rows.map((a) => a.owner_id))], ctx.now());
      const reviews = q || req.query.listed === '1' ? [] : await ctx.db.query<{ id: string; stars: number; words: string; name: string; reason: string }>("SELECT DISTINCT v.id, v.stars, v.words, a.name, r.reason FROM reports r JOIN store_reviews v ON v.id = r.subject_id JOIN store_apps a ON a.id = v.app_id WHERE r.subject_kind = 'app-review' AND r.status = 'open' AND v.removed_at IS NULL LIMIT 100");
      return reply.send({ ok: true, items: await Promise.all(rows.map(async (a) => ({ id: a.id, code: a.code, name: a.live!.name, line: a.live!.line, kind: a.live!.kind, by: by.get(a.owner_id)?.username ?? null, running: await isRunning(ctx.db, a.id), off: Boolean(a.off_at), pick: Boolean(a.picked_at), own: a.owner_id === staffId, reasons: told.filter((t) => t.subject_id === a.id).map((t) => t.reason) }))), reviews });
    });
    // Off for everyone at once: no app can run, every key ends, people who have it are told why, and payments still held go back.
    app.post<{ Params: { id: string }; Body: { reason?: unknown; rule?: unknown } }>('/internal/v1/store/apps/:id/off', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
      if (!reason) return fail(reply, 'invalid', 'Say why: everyone who has the app reads this.', { field: 'reason' });
      const a = await appOf(ctx.db, req.params.id);
      if (!a?.live) return fail(reply, 'notFound', 'There is no such app.');
      if (a.owner_id === staffId) return fail(reply, 'forbidden', 'Someone else must decide on your own app.');
      const now = ctx.now();
      // Counted when the reviewer names the rule it breaks (registers/violations.v1.json tracks.selling).
      const rule = ruleIn(req.body?.rule);
      const refunds = await ctx.db.transaction(async (tx) => {
        if (rule) await violate(tx as unknown as Db, { userId: a.owner_id, rule, what: 'app', subjectId: a.id, by: staffId, already: true }, now);
        return switchAppOff(tx, now, a, reason);
      });
      return reply.send({ ok: true, refunds });
    });
    app.post<{ Params: { id: string } }>('/internal/v1/store/reviews/:id/remove', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, 'safety');
      if (!staffId) return reply;
      const done = await ctx.db.query('UPDATE store_reviews SET removed_at = $2 WHERE id = $1 AND user_id <> $3 RETURNING id', [req.params.id, ctx.now().toISOString(), staffId]);
      return done.length ? reply.send({ ok: true }) : fail(reply, 'notFound', 'There is no such review.');
    });
  };
}
