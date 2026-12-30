/**
 * The rules a business writes for its ads (registers/ads.v1.json rules): the clock looks at totals of each ad and does
 * what the rule says, at most once an ad a day; and the amount of busy days, taken away when they are over.
 */
import type { Db } from '@yuhshi/db';
import { ads as R, learning, leastDaily, MILLI, mostCents, resultOf, ruleDaily, ruleHolds, type AdGoal, type RuleDo, type RuleWhen } from '@yuhshi/registers/ads';
import { raised } from './ad-limits';
import { AD, dayOf, type Ad } from './ads';
import { logChange } from './ads-results';
import { howItGoes, managersOf } from './ads-running';
import { bandOf } from './billing-plans';
import { notify } from './modules/notifications';
import type { AppContext } from './server';

const DAY = 86_400_000;
export type Rule = { id: string; org_id: string; campaign_id: string | null; whens: RuleWhen; cents: number | null; days: number; dos: RuleDo; most_cents: number | null; is_on: boolean; by_id: string | null; at: string | Date };

/** What an ad used and brought in the last whole days and today, and what it used in all. */
async function factsOf(db: Db, a: Ad, goal: AdGoal, days: number, now: Date) {
  const got = resultOf(goal);
  const from = dayOf(new Date(now.getTime() - (days - 1) * DAY));
  const r = (await db.query<{ milli: string | number; results: string | number; used: string | number; views: string | number }>(
    `SELECT coalesce(sum(milli) FILTER (WHERE day >= $2::date), 0) AS milli, coalesce(sum(${got}) FILTER (WHERE day >= $2::date), 0) AS results, coalesce(sum(milli), 0) AS used, coalesce(sum(views), 0) AS views FROM ad_days WHERE ad_id = $1`, [a.id, from]))[0]!;
  return { spentCents: Number(r.milli) / MILLI, results: Number(r.results) / (got === 'views' ? 1000 : 1), usedCents: Number(r.used) / MILLI, views: Number(r.views) };
}

/** Every rule that is on, for every ad it looks after. Says how often something was done. */
export async function runRules(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const now = ctx.now();
  const today = dayOf(now);
  let did = 0;
  // What stops an ad first: one that is paused is never raised in the same round.
  const rules = await db.query<Rule>("SELECT r.id, r.org_id, r.campaign_id, r.whens, r.cents, r.days, r.dos, r.most_cents, r.is_on, r.by_id, r.at FROM ad_rules r WHERE r.is_on AND NOT EXISTS (SELECT 1 FROM ad_holds h WHERE h.org_id = r.org_id) ORDER BY r.org_id, array_position(ARRAY['pause', 'less', 'more', 'tell'], r.dos), r.at, r.id");
  const told = new Map<string, string>();
  for (const r of rules) {
    const ads = await db.query<Ad & { goal: AdGoal | null; country: string | null }>(
      `SELECT ${AD}, c.goal, u.country FROM ads a LEFT JOIN ad_campaigns c ON c.id = a.campaign_id LEFT JOIN orgs o ON o.id = a.org_id LEFT JOIN users u ON u.id = o.owner_id
        WHERE a.org_id = $1 AND ($2::text IS NULL OR a.campaign_id = $2) AND a.state = 'running' AND NOT a.paused AND NOT a.practice AND NOT coalesce(c.paused, false) AND a.starts_on <= $3::date
          AND NOT EXISTS (SELECT 1 FROM ad_rule_done d WHERE d.ad_id = a.id AND (($4 <> 'tell' AND d.did <> 'tell' AND d.day = $3::date) OR ($4 = 'tell' AND d.rule_id = $5 AND d.day > $3::date - $6::int)))
        ORDER BY a.created_at, a.id`, [r.org_id, r.campaign_id, today, r.dos, r.id, R.rules.tellAgainDays]);
    for (const a of ads) {
      // One amount shared by many: a rule never touches it through one of its ads.
      const amount = r.dos === 'less' || r.dos === 'more';
      if (amount && a.bring_id) continue;
      const f = await factsOf(db, a, a.goal ?? 'traffic', r.days, now);
      const from = a.learn_at ?? a.decided_at;
      if (learning(from ? new Date(from) : null, Math.max(0, f.views - Number(a.learn_views)), now) && r.whens !== 'used') continue;
      if (!ruleHolds({ when: r.whens, cents: r.cents }, { ...f, tired: r.whens === 'tired' && (await howItGoes(db, a, now)).tired !== null })) continue;
      const least = leastDaily(bandOf(a.country));
      const next = amount ? ruleDaily(r.dos as 'less' | 'more', a.daily_cents, least, r.most_cents) : null;
      if (amount && next === a.daily_cents) continue;
      const done = await db.transaction(async (tx) => {
        if (!(await tx.query('INSERT INTO ad_rule_done (rule_id, ad_id, day, did, was, now) VALUES ($1, $2, $3::date, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING rule_id', [r.id, a.id, today, r.dos, amount ? a.daily_cents : null, next])).length) return false;
        if (r.dos === 'pause') await tx.query('UPDATE ads SET paused = true WHERE id = $1', [a.id]);
        // Written by hand and still waiting for tomorrow: the newest word is the rule's.
        if (amount) await tx.query('UPDATE ads SET daily_cents = $2, bid_cents = $5, later = NULLIF(later - $3::text, $4::jsonb), later_on = CASE WHEN NULLIF(later - $3::text, $4::jsonb) IS NULL THEN NULL ELSE later_on END WHERE id = $1', [a.id, next, 'dailyCents', '{}', a.bid_way === 'most' ? mostCents(a.pay_by, next!) : a.bid_cents]);
        await logChange(tx, a.id, r.dos === 'pause' ? ['pause'] : amount ? ['amount'] : [], now);
        return true;
      });
      if (!done) continue;
      did += 1;
      // Whoever wrote the rule raised the amount: they can't be the second person who agrees to it.
      if (r.dos === 'more' && r.by_id) await raised(db, r.org_id, r.by_id);
      told.set(r.org_id, a.id);
    }
  }
  // One notice a business in a round, however much was done.
  for (const [org, ad] of told) for (const userId of await managersOf(db, org)) await notify(db, { userId, kind: 'ad-rule', subject: `ads-rule:${org}:${ad}:${now.getTime()}`, now });
  await db.query('DELETE FROM ad_rule_done WHERE day < $1::date', [dayOf(new Date(now.getTime() - R.rules.keepDays * DAY))]);
  return did;
}

/** Busy days that are over: the usual amount alone is left. */
export const endBusy = async (ctx: AppContext): Promise<number> => (await ctx.db.query("UPDATE ads SET busy = NULL WHERE busy->>'to' < $1 RETURNING id", [dayOf(ctx.now())])).length;
