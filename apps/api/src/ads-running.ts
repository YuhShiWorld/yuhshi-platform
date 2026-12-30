/**
 * Looking after running ads (registers/ads.v1.json running; YA-29 to YA-36): who may do what, a word or product taken out
 * of every ad at once, spending that a strange sign-in raised, and what is odd or tired.
 */
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { ads as R, adFormat, hasWords, MILLI, oddTaps, suddenCents, tiredBy, type AdRole, type AdThing } from '@yuhshi/registers/ads';
import { dayTotal } from './ad-limits';
import { AD, dayOf, settleAd, thingOf, adById, type Ad, type Card, type Said } from './ads';
import { notify } from './modules/notifications';
import { orgPeople, roleIn } from './orgs';
import type { AppContext } from './server';

const DAY = 86_400_000;
const T = R.running;

/** What this person may do with a business's ads; null when nothing. */
export async function adRoleOf(db: Db, orgId: string, userId: string): Promise<AdRole | null> {
  const role = await roleIn(db, orgId, userId);
  if (!role || role !== 'member') return role;
  return (await db.query<{ role: AdRole }>('SELECT role FROM ad_people WHERE org_id = $1 AND user_id = $2', [orgId, userId]))[0]?.role ?? null;
}
/** The owner and the managers, who are told what needs them. */
export const managersOf = async (db: Db, orgId: string): Promise<string[]> => (await orgPeople(db, orgId)).filter((p) => p.state === 'in' && p.role !== 'member').map((p) => p.user_id);

// ---- A word or a product taken out of every ad ----

export type Stop = { id: string; org_id: string | null; word: string | null; thing_kind: AdThing | null; thing_id: string | null; by_id: string | null; at: string | Date };
export const stopsFor = (db: Db, orgId: string | null): Promise<Stop[]> => db.query<Stop>('SELECT id, org_id, word, thing_kind, thing_id, by_id, at FROM ad_stops WHERE ended_at IS NULL AND (org_id IS NULL OR org_id = $1) ORDER BY at DESC, id', [orgId]);
/** Every word of an ad people can read or that decides where it shows, with the names of what it opens. */
export const wordsIn = (a: Ad, cards: readonly Pick<Card, 'headline'>[], titles: readonly (string | null | undefined)[] = []): string => {
  const f = adFormat(a.format);
  return [f.headline ? a.headline : '', f.text ? a.words : '', ...(f.headline ? [...a.headlines, ...a.texts, ...a.versions.flatMap((v) => [v.headline, v.words])] : []), ...(a.extra && a.extra.kind !== 'countdown' ? [a.extra.question, ...(a.extra.kind === 'poll' ? a.extra.options : [])] : []), a.tag, a.reward, a.offer, ...a.search_words, ...cards.map((c) => c.headline), ...a.questions.flatMap((q) => [q.q, ...(q.options ?? [])]), a.form_intro, a.form_thanks, ...a.ready.flatMap((x) => [x.q, x.a]), ...titles].filter(Boolean).join('\n');
};
/** The first thing taken out that this ad still has; null when it has none. */
export function stoppedBy(stops: readonly Stop[], a: Ad, cards: readonly Card[], text: string): Stop | null {
  return stops.find((s) => (s.word !== null ? hasWords(text, s.word) : (a.thing_kind === s.thing_kind && a.thing_id === s.thing_id) || cards.some((c) => c.thing_kind === s.thing_kind && c.thing_id === s.thing_id))) ?? null;
}
const LIVE = "('running', 'team', 'checking')";
/** The ads a stop would stop: every one that runs or waits, of one business or of all. */
export async function touchedBy(ctx: AppContext, s: Pick<Stop, 'org_id' | 'word' | 'thing_kind' | 'thing_id'>): Promise<Ad[]> {
  const { db } = ctx;
  const all = await db.query<Ad>(`SELECT ${AD} FROM ads a WHERE a.state IN ${LIVE} AND ($1::text IS NULL OR a.org_id = $1) ORDER BY a.created_at DESC, a.id`, [s.org_id]);
  const cards = new Map<string, Card[]>();
  for (const c of await db.query<Card>(`SELECT c.id, c.ad_id, c.n, c.headline, c.thing_kind, c.thing_id, c.link FROM ad_cards c JOIN ads a ON a.id = c.ad_id WHERE a.state IN ${LIVE} AND ($1::text IS NULL OR a.org_id = $1)`, [s.org_id])) cards.set(c.ad_id, [...(cards.get(c.ad_id) ?? []), c]);
  // The names of what ads open, each looked up once.
  const names = new Map<string, string | null>();
  if (s.word !== null)
    for (const x of [...all, ...[...cards.values()].flat()]) {
      if (!x.thing_kind || !x.thing_id || ['link', 'form', 'talk', 'shop'].includes(x.thing_kind) || names.has(x.thing_id)) continue;
      names.set(x.thing_id, (await thingOf(db, x.thing_kind, x.thing_id, ctx.now()))?.title ?? null);
    }
  const one = { ...s, id: '', by_id: null, at: '' } as Stop;
  return all.filter((a) => {
    const mine = cards.get(a.id) ?? [];
    return stoppedBy([one], a, mine, wordsIn(a, mine, [a, ...mine].map((x) => (x.thing_id ? names.get(x.thing_id) : null)))) !== null;
  });
}
/** Taken out: every ad that has it stops in one step, and each business is told once, with the reason on each of its ads. */
export async function takeOut(ctx: AppContext, s: Pick<Stop, 'org_id' | 'word' | 'thing_kind' | 'thing_id'>, by: string): Promise<{ id: string; stopped: number }> {
  const now = ctx.now();
  const id = newId('adStop', now.getTime());
  // Written first: an ad sent in the same moment already meets it.
  await ctx.db.query('INSERT INTO ad_stops (id, org_id, word, thing_kind, thing_id, by_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [id, s.org_id, s.word, s.thing_kind, s.thing_id, by, now.toISOString()]);
  const hit = await touchedBy(ctx, s);
  const said: Said = { id: 'claims', state: 'fix', why: s.org_id ? 'takenOut' : 'takenOutByUs', ...(s.word !== null ? { said: s.word } : {}) };
  const done = hit.length ? await ctx.db.query<{ id: string; org_id: string; maker_id: string | null }>(
    `UPDATE ads SET state = 'fix', updated_at = $2, checks = coalesce((SELECT jsonb_agg(c) FROM jsonb_array_elements(checks) c WHERE c->>'id' <> 'claims'), '[]'::jsonb) || $3::jsonb WHERE id = ANY($1) AND state IN ${LIVE} RETURNING id, org_id, maker_id`, [hit.map((a) => a.id), now.toISOString(), JSON.stringify([said])]) : [];
  const told = new Set<string>();
  for (const a of done) {
    if (!a.maker_id || a.maker_id === by || told.has(`${a.org_id}|${a.maker_id}`)) continue;
    told.add(`${a.org_id}|${a.maker_id}`);
    await notify(ctx.db, { userId: a.maker_id, kind: 'ad-answered', subject: `ad:${a.id}:${now.getTime()}`, now });
  }
  return { id, stopped: done.length };
}
/** Allowed again: the ads that stopped for this alone go through every check again and run on by themselves. */
export async function allowAgain(ctx: AppContext, stop: Stop, by: string): Promise<number> {
  const now = ctx.now();
  if (!(await ctx.db.query('UPDATE ad_stops SET ended_at = $2, ended_by = $3 WHERE id = $1 AND ended_at IS NULL RETURNING id', [stop.id, now.toISOString(), by])).length) return 0;
  const why = stop.org_id ? 'takenOut' : 'takenOutByUs';
  const back = await ctx.db.query<{ id: string }>(
    `UPDATE ads a SET state = 'checking', sent_at = $1, updated_at = $1 WHERE a.state = 'fix' AND ($2::text IS NULL OR a.org_id = $2) AND a.sent_at IS NOT NULL
        AND a.checks @> $3::jsonb AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(a.checks) c WHERE c->>'state' = 'fix' AND c->>'why' <> $4) RETURNING a.id`,
    [now.toISOString(), stop.org_id, JSON.stringify([{ id: 'claims', why, ...(stop.word !== null ? { said: stop.word } : {}) }]), why]);
  // The first ones at once; the clock takes the rest.
  for (const a of back.slice(0, 50)) await settleAd(ctx, (await adById(ctx.db, a.id))!);
  return back.length;
}

// ---- A strange sign-in with a sudden big amount ----

/** After someone raised what the ads may use: a sign-in that is new to them, and far more than usual, stops the spending until they confirm it is them. */
export async function watchRaise(ctx: AppContext, orgId: string, who: { userId: string; sessionId: string }): Promise<boolean> {
  const { db } = ctx;
  const now = ctx.now();
  const fresh = new Date(now.getTime() - T.watch.newDeviceHours * 3_600_000).toISOString();
  // New here, while they have signed in somewhere else before; someone who has just confirmed is known.
  const strange = (await db.query("SELECT 1 FROM sessions s WHERE s.id = $1 AND s.created_at > $3 AND (s.confirmed_until IS NULL OR s.confirmed_until <= $4) AND EXISTS (SELECT 1 FROM sessions o WHERE o.user_id = $2 AND o.id <> s.id AND o.created_at <= $3)", [who.sessionId, who.userId, fresh, now.toISOString()])).length > 0;
  if (!strange) return false;
  const later = Number((await db.query<{ n: string | number }>("SELECT coalesce(sum((later->>'dailyCents')::int - daily_cents), 0) AS n FROM ads WHERE org_id = $1 AND state = 'running' AND NOT paused AND later->>'dailyCents' IS NOT NULL", [orgId]))[0]?.n ?? 0);
  const total = (await dayTotal(db, orgId)) + Math.max(0, later);
  const usual = Number((await db.query<{ n: string | number | null }>('SELECT max(x.n) AS n FROM (SELECT sum(d.milli) AS n FROM ad_days d JOIN ads a ON a.id = d.ad_id WHERE a.org_id = $1 AND d.day < $2::date AND d.day >= $3::date GROUP BY d.day) x', [orgId, dayOf(now), dayOf(new Date(now.getTime() - T.watch.usualDays * DAY))]))[0]?.n ?? 0) / MILLI;
  if (total < suddenCents(usual)) return false;
  if ((await db.query('INSERT INTO ad_holds (org_id, cents, at) VALUES ($1, $2, $3) ON CONFLICT (org_id) DO NOTHING RETURNING org_id', [orgId, total, now.toISOString()])).length)
    for (const userId of await managersOf(db, orgId)) await notify(db, { userId, kind: 'ad-held', subject: `ads-held:${orgId}:${now.getTime()}`, now });
  return true;
}
export const holdOf = async (db: Db, orgId: string): Promise<{ cents: number; at: string } | null> => {
  const h = (await db.query<{ cents: number; at: string | Date }>('SELECT cents, at FROM ad_holds WHERE org_id = $1', [orgId]))[0];
  return h ? { cents: h.cents, at: new Date(h.at).toISOString() } : null;
};

// ---- What is tired or odd ----

type Sum = { views: number; clicks: number };
/** Its first days against its last ones, and today against before; null for what is as usual. */
export async function howItGoes(db: Db, a: Ad, now: Date): Promise<{ tired: number | null; odd: boolean }> {
  if (a.state !== 'running') return { tired: null, odd: false };
  const today = dayOf(now);
  const days = (await db.query<{ day: string; views: string | number; clicks: string | number }>('SELECT day::text AS day, views, clicks FROM ad_days WHERE ad_id = $1 ORDER BY day', [a.id])).map((d) => ({ day: d.day, views: Number(d.views), clicks: Number(d.clicks) }));
  const sum = (l: Sum[]): Sum => l.reduce((x, d) => ({ views: x.views + d.views, clicks: x.clicks + d.clicks }), { views: 0, clicks: 0 });
  const from = dayOf(new Date(now.getTime() - T.tired.days * DAY));
  const before = days.filter((d) => d.day < today);
  const first = before.filter((d) => before[0] && Date.parse(d.day) < Date.parse(before[0].day) + T.tired.days * DAY);
  // The two spans never share a day.
  const last = before.filter((d) => d.day >= from && !first.includes(d));
  return { tired: tiredBy(sum(first), sum(last)), odd: oddTaps(sum(before), sum(days.filter((d) => d.day === today))) };
}
