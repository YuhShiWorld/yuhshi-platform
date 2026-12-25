/**
 * What happened in YuhAds, YuhCampaign and YuhSurvey, and with a payment a bank asks back, that an email tells about
 * (registers/emails.v1.json; Master Blueprint L39; build session M5). Read from what is already written down, by the same
 * clock as every other email (post/finders.ts). Never how many applied, who answered, or a creator's numbers.
 */
import type { Db } from '@yuhshi/db';
import type { EmailId } from '@yuhshi/registers/emails';
import type { Said } from './post/send';

const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Monday 7 December 2026, 07:00 UTC: the week's results of ads go out from this hour, and wait for morning where it is still night. */
const MONDAY = Date.parse('2026-12-07T07:00:00.000Z');
type Found = { key: string; user: string; said: Said };
type Find = (db: Db, from: string, to: string) => Promise<Found[]>;
type At = string | Date;
const iso = (d: At) => new Date(d).toISOString();
const now = (key: string): [string, string] => ['post.fact.now', `t:${key}`];
const why = (key: string | null): Array<[string, string]> => (key ? [['post.fact.why', `t:${key}`]] : []);
/** Someone who has just sent something is looking at the answer; an email is for what the clock found out later. */
const LATER = "interval '1 minute'";

/** Steps told by email, each to the side that has something to do or was waiting. The rest stay notices in YuhShi. */
const STEPS: Record<string, 'brand' | 'creator' | 'other' | 'both'> = {
  chosen: 'creator', shown: 'brand', 'looks-good': 'creator', changes: 'creator', posted: 'brand', accepted: 'creator', stopped: 'other', late: 'both', 'taken-down': 'both', 'video-removed': 'both',
};

export const businessFinders: Partial<Record<EmailId, Find>> = {
  // A person decided; or a check that took longer, or a page that changed, said something has to change.
  'ad-decided': async (db, a, b) =>
    (await db.query<{ key: string; user_id: string; name: string; did: string; reason: string | null }>(
      `SELECT 'd' || d.id AS key, a.maker_id AS user_id, a.name, d.did, d.reason FROM ad_decisions d JOIN ads a ON a.id = d.ad_id WHERE d.at > $1 AND d.at <= $2 AND a.maker_id IS NOT NULL AND a.state <> 'gone'
       UNION ALL SELECT a.id || ':' || a.link_at, a.maker_id, a.name, CASE a.state WHEN 'fix' THEN 'fix' ELSE 'approve' END, NULL FROM ads a
         WHERE a.link_at > $1 AND a.link_at <= $2 AND a.maker_id IS NOT NULL AND a.link_at > a.sent_at + ${LATER} AND (a.state = 'fix' OR (a.state = 'running' AND a.decided_at = a.link_at))
           AND NOT EXISTS (SELECT 1 FROM ad_decisions d WHERE d.ad_id = a.id AND d.at = a.link_at)`, [a, b])).map((r) => ({ key: r.key, user: r.user_id, said: { vars: { title: r.name }, facts: [now(`post.now.ad.${r.did}`), ...why(r.reason && `ads.reason.${r.reason}`)] } })),
  'ad-money': async (db, a, b) =>
    (await db.query<{ id: string; user_id: string; name: string; left: string | number }>(
      `SELECT m.order_id AS id, m.user_id, o.name, (SELECT sum(x.left_milli) FROM ad_money x WHERE x.org_id = m.org_id) AS left FROM ad_money m JOIN orgs o ON o.id = m.org_id WHERE m.told_at > $1 AND m.told_at <= $2`, [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { name: r.name }, facts: [['post.fact.left', `p:USD:${Math.floor(Number(r.left) / 1000)}`]] } })),
  // Still not answered after ten minutes, and once a day at most, however many asked.
  'ad-question': async (db, a, b) =>
    (await db.query<{ user_id: string; org_id: string; name: string }>(
      `SELECT DISTINCT a.maker_id AS user_id, q.org_id, o.name FROM ad_asks q JOIN ads a ON a.id = q.ad_id JOIN orgs o ON o.id = q.org_id WHERE q.asked_at > $1 AND q.asked_at <= $2 AND q.answer IS NULL AND a.maker_id IS NOT NULL`, [iso(new Date(Date.parse(a) - 10 * MINUTE)), iso(new Date(Date.parse(b) - 10 * MINUTE))])).map((r) => ({ key: `${r.org_id}:${r.user_id}:${b.slice(0, 10)}`, user: r.user_id, said: { vars: { name: r.name } } })),
  // Forms people sent from an ad: once a day at most, never who or how many, since what they gave stays in YuhAds.
  'ad-lead': async (db, a, b) =>
    (await db.query<{ user_id: string; org_id: string; name: string }>(
      `SELECT DISTINCT a.maker_id AS user_id, l.org_id, o.name FROM ad_leads l JOIN ads a ON a.id = l.ad_id JOIN orgs o ON o.id = l.org_id WHERE l.at > $1 AND l.at <= $2 AND a.maker_id IS NOT NULL`, [a, b])).map((r) => ({ key: `${r.org_id}:${r.user_id}:${b.slice(0, 10)}`, user: r.user_id, said: { vars: { name: r.name } } })),
  // The week from Monday to Sunday, only when an ad was seen, to whoever made the ads and is still in the business.
  'ad-week': async (db, a, b) => {
    const monday = MONDAY + Math.floor((Date.parse(b) - MONDAY) / WEEK) * WEEK;
    if (monday <= Date.parse(a)) return [];
    const day = (ms: number) => iso(new Date(ms)).slice(0, 10);
    return (await db.query<{ org_id: string; user_id: string; name: string; views: string | number; clicks: string | number; milli: string | number; left: string | number }>(
      `SELECT a.org_id, a.maker_id AS user_id, o.name, sum(d.views) AS views, sum(d.clicks) AS clicks, sum(d.milli) AS milli, (SELECT coalesce(sum(m.left_milli), 0) FROM ad_money m WHERE m.org_id = a.org_id) AS left
         FROM ad_days d JOIN ads a ON a.id = d.ad_id JOIN orgs o ON o.id = a.org_id JOIN org_people p ON p.org_id = a.org_id AND p.user_id = a.maker_id AND p.state = 'in'
        WHERE d.day >= $1::date AND d.day < $2::date GROUP BY a.org_id, a.maker_id, o.name HAVING sum(d.views) > 0`, [day(monday - WEEK), day(monday)])).map((r) => ({
      key: `${r.org_id}:${r.user_id}:${day(monday)}`, user: r.user_id,
      said: { vars: { name: r.name }, facts: [['ads.viewsWord', `n:${r.views}`], ['ads.clicks', `n:${r.clicks}`], ['ads.spent', `p:USD:${Math.round(Number(r.milli) / 1000)}`], ['post.fact.left', `p:USD:${Math.floor(Number(r.left) / 1000)}`]] },
    }));
  },

  'campaign-decided': async (db, a, b) =>
    (await db.query<{ id: string | number; user_id: string; title: string; did: string; reason: string | null }>(
      "SELECT d.id, c.maker_id AS user_id, c.title, d.did, d.reason FROM campaign_decisions d JOIN campaigns c ON c.id = d.campaign_id WHERE d.at > $1 AND d.at <= $2 AND c.maker_id IS NOT NULL AND c.state <> 'gone'", [a, b])).map((r) => ({ key: String(r.id), user: r.user_id, said: { vars: { title: r.title }, facts: [now(`post.now.brief.${r.did}`), ...why(r.reason && `camp.reason.${r.reason}`)] } })),
  // Once a day for a brief, and never how many.
  'campaign-applied': async (db, a, b) =>
    (await db.query<{ id: string; user_id: string; title: string }>(
      "SELECT DISTINCT c.id, c.maker_id AS user_id, c.title FROM campaign_notes n JOIN campaign_places p ON p.id = n.place_id JOIN campaigns c ON c.id = p.campaign_id WHERE n.event = 'applied' AND n.at > $1 AND n.at <= $2 AND p.state = 'applied' AND p.brand_new AND c.maker_id IS NOT NULL AND c.state = 'open'", [iso(new Date(Date.parse(a) - 10 * MINUTE)), iso(new Date(Date.parse(b) - 10 * MINUTE))])).map((r) => ({ key: `${r.id}:${b.slice(0, 10)}`, user: r.user_id, said: { vars: { title: r.title } } })),
  'campaign-step': async (db, a, b) =>
    (await db.query<{ id: string; event: string; by_brand: boolean; creator: string; brand: string | null; title: string }>(
      `SELECT n.id, n.event, n.by_brand, p.user_id AS creator, COALESCE(o.buyer_id, c.maker_id) AS brand, c.title FROM campaign_notes n JOIN campaign_places p ON p.id = n.place_id JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN market_orders o ON o.id = p.order_id
        WHERE n.at > $1 AND n.at <= $2 AND n.event = ANY($3) ORDER BY n.at`, [a, b, Object.keys(STEPS)])).flatMap((r) => {
      const to = STEPS[r.event]! === 'other' ? (r.by_brand ? 'creator' : 'brand') : STEPS[r.event]!;
      const one = (user: string | null, path: string): Found[] => (user ? [{ key: `${r.id}:${user}`, user, said: { vars: { title: r.title }, facts: [now(`post.now.work.${r.event}`)], path } }] : []);
      return [...(to === 'brand' ? [] : one(r.creator, '/profile/campaigns')), ...(to === 'creator' ? [] : one(r.brand, '/profile/business/briefs'))];
    }),

  'survey-decided': async (db, a, b) =>
    (await db.query<{ id: string | number; user_id: string; title: string; did: string; reason: string | null }>(
      "SELECT d.id, s.maker_id AS user_id, s.title, d.did, d.reason FROM survey_decisions d JOIN surveys s ON s.id = d.survey_id WHERE d.take_id IS NULL AND d.at > $1 AND d.at <= $2 AND s.maker_id IS NOT NULL AND s.state <> 'gone'", [a, b])).map((r) => ({ key: String(r.id), user: r.user_id, said: { vars: { title: r.title }, facts: [now(`post.now.survey.${r.did}`), ...why(r.reason && `ins.reason.${r.reason}`)] } })),
  'survey-results': async (db, a, b) =>
    (await db.query<{ id: string; user_id: string; title: string }>(
      "SELECT s.id, s.maker_id AS user_id, s.title FROM surveys s WHERE s.state = 'closed' AND s.closed_at > $1 AND s.closed_at <= $2 AND s.maker_id IS NOT NULL AND s.org_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM survey_decisions d WHERE d.survey_id = s.id AND d.did = 'stop')", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { title: r.title } } })),
  // Paid without a look needs no email: it is in the month's statement. A person's answer about somebody's pay does.
  'survey-answers': async (db, a, b) =>
    (await db.query<{ id: string | number; user_id: string; title: string; did: string; state: string; reason: string | null }>(
      "SELECT d.id, t.user_id, s.title, d.did, t.state, d.reason FROM survey_decisions d JOIN survey_takes t ON t.id = d.take_id JOIN surveys s ON s.id = t.survey_id WHERE d.at > $1 AND d.at <= $2", [a, b])).map((r) => ({ key: String(r.id), user: r.user_id, said: { vars: { title: r.title }, facts: [now(`post.now.answers.${r.did === 'pay' ? 'paid' : r.state === 'final' ? 'final' : 'refused'}`), ...why(r.reason && `sur.refuse.${r.reason}`)] } })),

  // Whoever pays hears of every live key, their own too: if it wasn't them, someone else is in the account.
  'dev-key': async (db, a, b) =>
    (await db.query<{ id: string; user_id: string; name: string; last4: string; created_at: At }>(
      `SELECT k.id, COALESCE(o.owner_id, d.user_id) AS user_id, k.name, k.last4, k.created_at FROM dev_keys k JOIN dev_accounts d ON d.id = k.account_id LEFT JOIN orgs o ON o.id = d.org_id
        WHERE NOT k.test AND k.created_at > $1 AND k.created_at <= $2`, [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { name: r.name }, facts: [['post.fact.keyEnds', r.last4], ['post.fact.when', `dt:${iso(r.created_at)}`]] } })),

  'bank-asked': async (db, a, b) =>
    (await claims(db, a, b)).filter((c) => c.user_id).map((c) => ({ key: c.key, user: c.user_id!, said: { vars: { title: c.orders[0]!.title }, facts: [...(c.minor !== null && c.currency ? [['post.fact.amount', `p:${c.currency}:${c.minor}`] as [string, string]] : []), ['post.fact.order', c.orders[0]!.id], now(`post.now.bank.${c.what === 'lost' && c.part ? 'part' : c.what}`)] } })),
  'sale-asked': async (db, a, b) =>
    (await claims(db, a, b)).flatMap((c) => c.orders.filter((o) => o.seller_id).map((o) => ({ key: `${c.key}:${o.id}`, user: o.seller_id!, said: { vars: { title: o.title }, facts: [now(`post.now.sale.${c.what === 'lost' && c.part ? 'won' : c.what}`)] } }))),
};

type Told = { key: string; what: 'open' | 'won' | 'lost'; user_id: string | null; minor: string | null; currency: string | null; part: boolean; orders: Array<{ id: string; title: string; seller_id: string | null }> };
/** Claims that opened (again) or ended, each with the orders its payment was for. */
async function claims(db: Db, a: string, b: string): Promise<Told[]> {
  const out = new Map<string, Told>();
  for (const r of await db.query<{ id: string; user_id: string | null; minor: string | number | null; currency: string | null; part: boolean; ended: 'won' | 'lost' | null; at: At; order_id: string; title: string; seller_id: string | null }>(
    `SELECT c.id, c.user_id, c.amount_minor AS minor, c.currency, c.part, c.ended, COALESCE(c.ended_at, o.bank_asked_at) AS at, o.id AS order_id, o.title, o.seller_id
       FROM pay_claims c JOIN pay_orders o ON o.partner_ref = c.payment_ref OR o.bundle_id IN (SELECT id FROM pay_bundles WHERE partner_ref = c.payment_ref)
      WHERE (c.ended IS NOT NULL AND c.ended_at > $1 AND c.ended_at <= $2) OR (c.ended IS NULL AND o.bank_asked_at > $1 AND o.bank_asked_at <= $2) ORDER BY o.id`, [a, b])) {
    const key = `${r.id}:${r.ended ?? 'open'}:${iso(r.at)}`;
    const t = out.get(key) ?? { key, what: r.ended ?? 'open', user_id: r.user_id, minor: r.minor === null ? null : String(r.minor), currency: r.currency, part: r.part, orders: [] };
    t.orders.push({ id: r.order_id, title: r.title, seller_id: r.seller_id });
    out.set(key, t);
  }
  return [...out.values()];
}
