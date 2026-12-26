/**
 * What happened that an email tells about. Each finder reads what is already written down, since the last time it looked,
 * so no other part of YuhShi has to remember to send anything (registers/emails.v1.json `by: finder`).
 */
import type { Db } from '@yuhshi/db';
import { choiceOn, emailPrefs, emails as E, isPaused, type EmailId } from '@yuhshi/registers/emails';
import { yuhshiDay as D, dayDate, worldTimes } from '@yuhshi/registers/yuhshi-day';
import type { AppContext } from '../server';
import { businessFinders } from '../business-mail';
import { people } from '../modules/posts';
import { line } from '../modules/push';
import { localDay, post, type Said } from './send';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type Found = { key: string; user: string; said: Said };
type Find = (db: Db, from: string, to: string) => Promise<Found[]>;
const iso = (d: string | Date) => new Date(d).toISOString();
const rows = <T>(db: Db, sql: string, p: unknown[]) => db.query<T>(sql, p);
type Titled = { id: string; user_id: string; title: string; at: string | Date };

const finders: Partial<Record<EmailId, Find>> = {
  // YuhAds, YuhCampaign, YuhSurvey and payments a bank asks back (session M5).
  ...businessFinders,
  // Not the first way in, and not a device this account has used before.
  'new-device': async (db, a, b) =>
    (await rows<{ id: string; user_id: string; device_name: string | null; created_at: string | Date }>(db, `SELECT s.id, s.user_id, s.device_name, s.created_at FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.id IS NOT NULL AND s.created_at > $1 AND s.created_at <= $2 AND u.signup_completed_at < s.created_at
          AND NOT EXISTS (SELECT 1 FROM sessions o WHERE o.user_id = s.user_id AND o.created_at < s.created_at AND o.device_name IS NOT DISTINCT FROM s.device_name)`, [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { facts: [...(r.device_name ? [['post.fact.device', r.device_name] as [string, string]] : []), ['post.fact.when', `dt:${iso(r.created_at)}`]] } })),
  'username-changed': async (db, a, b) =>
    (await rows<{ id: string; name: string; at: string | Date }>(db, "SELECT u.id, n.name, u.username_undo_until AS at FROM users u JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.username_undo_until > $1::timestamptz + interval '1 day' AND u.username_undo_until <= $2::timestamptz + interval '1 day'", [a, b])).map((r) => ({ key: `${r.id}:${iso(r.at)}`, user: r.id, said: { vars: { name: `@${r.name}` } } })),
  refund: async (db, a, b) =>
    (await rows<Titled & { minor: string | number; currency: string }>(db, "SELECT id, user_id, title, back_since AS at, COALESCE(back_minor, charge_minor, amount_minor) AS minor, COALESCE(back_currency, charge_currency, currency) AS currency FROM pay_orders WHERE status = 'refunded' AND back_since > $1::timestamptz - interval '14 days' AND back_since <= $2", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { title: r.title }, facts: [['post.fact.amount', `p:${r.currency}:${r.minor}`], ['post.fact.order', r.id]] } })),
  // Each step, to the side that didn't make it; both when YuhShi or the partner did. The first: to the two of them. A
  // paid campaign has its own emails (business-mail.ts); only how its money ended by itself is told here.
  order: async (db, a, b) =>
    (await rows<{ id: string; number: string; title: string; buyer_id: string; seller_id: string; step: string; by_who: string }>(db, "SELECT o.id, o.number, o.title, o.buyer_id, o.seller_id, s.step, s.by_who FROM market_order_steps s JOIN market_orders o ON o.id = s.order_id WHERE s.at > $1 AND s.at <= $2 AND s.step NOT IN ('paid', 'paid-out') AND (o.way <> 'campaign' OR s.step = 'refunded' OR (s.step = 'received' AND s.by_who = 'yuhshi'))", [a, b])).flatMap((o) =>
      (o.step === 'placed' || !['buyer', 'seller'].includes(o.by_who) ? [o.buyer_id, o.seller_id] : [o.by_who === 'buyer' ? o.seller_id : o.buyer_id]).map((user) => ({ key: `${o.id}:${o.step}:${user}`, user, said: { vars: { title: o.title }, facts: [['post.fact.order', o.number], ['post.fact.now', `t:market.step.${o.step}`]] } as Said }))),
  booked: async (db, a, b) =>
    (await rows<Titled & { starts_at: string | Date; path: string }>(db, `SELECT e.id, p.user_id, e.title, p.going_at AS at, e.starts_at, '/world/events' AS path FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id WHERE p.going_at > $1 AND p.going_at <= $2 AND e.host_id <> p.user_id AND e.cancelled_at IS NULL AND e.starts_at > $2
        UNION ALL SELECT s.id, p.user_id, x.title, p.booked_at, s.starts_at, '/world/explore' FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id JOIN explore_experiences x ON x.id = s.experience_id WHERE p.booked_at > $1 AND p.booked_at <= $2 AND s.cancelled_at IS NULL AND s.starts_at > $2
        UNION ALL SELECT l.id, l.learner_id, o.title, l.booked_at, l.starts_at, '/home/lessons/tutoring' FROM tutor_lessons l JOIN tutor_offers o ON o.id = l.offer_id WHERE l.booked_at > $1 AND l.booked_at <= $2 AND l.cancelled_at IS NULL AND l.starts_at > $2`, [a, b])).map((r) => ({ key: `${r.id}:${r.user_id}:${iso(r.at)}`, user: r.user_id, said: { vars: { title: r.title }, facts: [['post.fact.starts', `dt:${iso(r.starts_at)}`]], path: r.path } })),
  reminder: async (db, a, b) =>
    (await rows<Titled & { path: string }>(db, `SELECT e.id, p.user_id, e.title, e.starts_at AS at, '/world/events' AS path FROM yuh_event_people p JOIN yuh_events e ON e.id = p.event_id WHERE e.starts_at > $1::timestamptz + interval '24 hours' AND e.starts_at <= $2::timestamptz + interval '24 hours' AND p.going_at IS NOT NULL AND p.removed_at IS NULL AND e.cancelled_at IS NULL
        UNION ALL SELECT s.id, p.user_id, x.title, s.starts_at, '/world/explore' FROM explore_people p JOIN explore_sessions s ON s.id = p.session_id JOIN explore_experiences x ON x.id = s.experience_id WHERE s.starts_at > $1::timestamptz + interval '24 hours' AND s.starts_at <= $2::timestamptz + interval '24 hours' AND p.booked_at IS NOT NULL AND p.removed_at IS NULL AND s.cancelled_at IS NULL
        UNION ALL SELECT l.id, w.user_id, o.title, l.starts_at, '/home/lessons/tutoring' FROM tutor_lessons l JOIN tutor_offers o ON o.id = l.offer_id CROSS JOIN LATERAL (VALUES (l.learner_id), (l.tutor_id)) AS w (user_id) WHERE l.starts_at > $1::timestamptz + interval '24 hours' AND l.starts_at <= $2::timestamptz + interval '24 hours' AND l.booked_at IS NOT NULL AND l.cancelled_at IS NULL`, [a, b])).map((r) => ({ key: `${r.id}:${r.user_id}:${iso(r.at)}`, user: r.user_id, said: { vars: { title: r.title }, facts: [['post.fact.starts', `dt:${iso(r.at)}`]], path: r.path } })),
  enrolled: async (db, a, b) => (await rows<Titled>(db, 'SELECT c.id, e.user_id, c.title, e.at FROM learn_enrolments e JOIN learn_courses c ON c.id = e.course_id WHERE e.at > $1 AND e.at <= $2 AND c.teacher_id <> e.user_id', [a, b])).map((r) => ({ key: `${r.id}:${r.user_id}`, user: r.user_id, said: { vars: { title: r.title } } })),
  certificate: async (db, a, b) => (await rows<Titled>(db, 'SELECT c.id, e.user_id, c.title, e.finished_at AS at FROM learn_enrolments e JOIN learn_courses c ON c.id = e.course_id WHERE e.finished_at > $1 AND e.finished_at <= $2', [a, b])).map((r) => ({ key: `${r.id}:${r.user_id}`, user: r.user_id, said: { vars: { title: r.title } } })),
  offer: async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, "SELECT DISTINCT ON (user_id, subject) id, user_id FROM notifications WHERE kind IN ('work-answered', 'work-moved', 'market-answered') AND read_at IS NULL AND at > $1::timestamptz - interval '10 minutes' AND at <= $2::timestamptz - interval '10 minutes' ORDER BY user_id, subject, at DESC", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'case-received': async (db, a, b) => (await rows<{ id: string; user_id: string; number: string }>(db, 'SELECT id, user_id, number FROM support_cases WHERE user_id IS NOT NULL AND created_at > $1 AND created_at <= $2', [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { number: r.number }, facts: [['post.fact.case', r.number]] } })),
  'case-closed': async (db, a, b) => (await rows<{ id: string; user_id: string; number: string; closed_at: string | Date }>(db, "SELECT id, user_id, number, closed_at FROM support_cases WHERE user_id IS NOT NULL AND state = 'closed' AND closed_at > $1 AND closed_at <= $2", [a, b])).map((r) => ({ key: `${r.id}:${iso(r.closed_at)}`, user: r.user_id, said: { vars: { number: r.number }, facts: [['post.fact.case', r.number]] } })),
  decision: async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, "SELECT id, target_id AS user_id FROM decisions WHERE target_id IS NOT NULL AND outcome <> 'no-breach' AND decided_at > $1 AND decided_at <= $2", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'report-outcome': async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, 'SELECT r.id, r.reporter_id AS user_id FROM decisions d JOIN reports r ON r.decision_id = d.id WHERE d.decided_at > $1 AND d.decided_at <= $2', [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'appeal-received': async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, 'SELECT id, appellant_id AS user_id FROM appeals WHERE created_at > $1 AND created_at <= $2', [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'appeal-decided': async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, 'SELECT id, appellant_id AS user_id FROM appeals WHERE decided_at > $1 AND decided_at <= $2', [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'family-invite': async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, "SELECT id, user_id FROM notifications WHERE kind = 'family-invite' AND at > $1 AND at <= $2", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'gift-pass': async (db, a, b) => (await rows<{ id: string; user_id: string }>(db, "SELECT id, user_id FROM notifications WHERE kind = 'gift-pass' AND at > $1 AND at <= $2", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: {} })),
  'app-moved': async (db, a, b) => (await rows<{ id: string; user_id: string; name: string }>(db, "SELECT n.id, n.user_id, s.name FROM notifications n JOIN store_apps s ON s.id = n.subject AND s.owner_id = n.user_id WHERE n.kind = 'app-answered' AND n.at > $1 AND n.at <= $2", [a, b])).map((r) => ({ key: r.id, user: r.user_id, said: { vars: { name: r.name } } })),
};

/** Every minute: what happened since the last look. A kind starts from the moment it is first switched on. */
export async function findPost(ctx: AppContext): Promise<{ found: number }> {
  let found = 0;
  const to = ctx.now().toISOString();
  for (const [kind, find] of Object.entries(finders) as Array<[EmailId, Find]>) {
    const from = (await ctx.db.query<{ at: string | Date }>('SELECT at FROM post_since WHERE kind = $1', [kind]))[0]?.at;
    if (from) for (const f of await find(ctx.db, iso(from), to)) if ((await post(ctx, { kind, key: f.key, userId: f.user, said: f.said })) !== 'already') found += 1;
    // Moved on only when everything found is written down.
    await ctx.db.query('INSERT INTO post_since (kind, at) VALUES ($1, $2) ON CONFLICT (kind) DO UPDATE SET at = $2', [kind, to]);
  }
  return { found };
}

type Reader = { id: string; email_prefs: unknown; push_zone: string | null; email_lang: string | null; email_summary_at: string | Date | null; push_seen_at: string | Date | null };
/** Every quarter of an hour: the summary, at nine on the person's own clock, only for someone who has been away. */
export async function sendSummaries(ctx: AppContext): Promise<{ sent: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const S = E.summary;
  let sent = 0;
  for (const u of await db.query<Reader>(
    `SELECT id, email_prefs, push_zone, email_lang, email_summary_at, push_seen_at FROM users u WHERE email_confirmed_at IS NOT NULL AND frozen_at IS NULL AND (push_seen_at IS NULL OR push_seen_at < $1) AND (email_summary_at IS NULL OR email_summary_at < $2)
       AND EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.read_at IS NULL AND n.at > $3 AND n.at > COALESCE(u.email_summary_at, '-infinity')) ORDER BY email_summary_at NULLS FIRST LIMIT 2000`,
    [new Date(now.getTime() - S.awayHours * HOUR).toISOString(), new Date(now.getTime() - 20 * HOUR).toISOString(), new Date(now.getTime() - 7 * DAY).toISOString()],
  )) {
    const prefs = emailPrefs(u.email_prefs);
    const local = localDay(u.push_zone, now);
    if (prefs.summaries === 'never' || !choiceOn(prefs, 'keep-ups') || isPaused(prefs, now) || local.hour !== S.hour || (prefs.summaries === 'weekly' && local.weekday !== S.weeklyDay)) continue;
    const since = Math.max(u.email_summary_at ? +new Date(u.email_summary_at) : 0, now.getTime() - 7 * DAY);
    // What already reached a device as an alert is left out: no double message. Never across a block.
    const list = await db.query<{ id: string; kind: string; subject: string; actor_id: string | null; link: Record<string, string> }>(
      `SELECT DISTINCT ON (kind, subject, actor_id) id, kind, subject, actor_id, link FROM notifications n WHERE user_id = $1 AND read_at IS NULL AND at > $2
         AND NOT (push = 'sent' AND EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = $1 AND d.at < n.at))
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE n.actor_id IS NOT NULL AND ((b.blocker_id = $1 AND b.blocked_id = n.actor_id) OR (b.blocker_id = n.actor_id AND b.blocked_id = $1)))
       ORDER BY kind, subject, actor_id, at DESC LIMIT 50`, [u.id, new Date(since).toISOString()]);
    await db.query('UPDATE users SET email_summary_at = $2 WHERE id = $1', [u.id, now.toISOString()]);
    if (!list.length) continue;
    const lang = u.email_lang ?? 'en';
    const who = await people(db, [...new Set(list.flatMap((n) => (n.actor_id ? [n.actor_id] : [])))], now);
    const names = (id: string | null) => (id ? (who.get(id)?.displayName ?? (who.get(id)?.username ? `@${who.get(id)!.username}` : null)) : null);
    const lines = [...new Set(list.map((n) => line(lang, n as never, names(n.actor_id), true)))].slice(0, S.lines);
    if ((await post(ctx, { kind: 'summary', key: `${u.id}:${local.date}`, userId: u.id, lang, said: { lines } })) === 'sent') sent += 1;
  }
  return { sent };
}

/** The first of a month on the person's clock isn't needed here: a month is told about from the 2nd, in UTC, once. */
export async function sendMonthly(ctx: AppContext): Promise<{ found: number }> {
  const { db } = ctx;
  const now = ctx.now();
  if (now.getUTCDate() < 2 || now.getUTCDate() > 8) return { found: 0 };
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString();
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const month = from.slice(0, 7);
  let found = 0;
  const tell = async (kind: EmailId, user: string, said: Said) => void (found += (await post(ctx, { kind, key: `${month}:${user}`, userId: user, said })) === 'already' ? 0 : 1);
  const done = (kind: string) => `NOT EXISTS (SELECT 1 FROM post_log l WHERE l.kind = '${kind}' AND l.key = $3 || ':' || t.user_id)`;
  // Only when money moved: what was paid, what came back, what was sold and what was sent, in US dollars.
  for (const r of await db.query<{ user_id: string; paid: string; back: string; sold: string; sent: string }>(
    `SELECT * FROM (SELECT user_id, sum(paid) AS paid, sum(back) AS back, sum(sold) AS sold, sum(sent) AS sent FROM (
         SELECT user_id, amount_minor AS paid, 0 AS back, 0 AS sold, 0 AS sent FROM pay_orders WHERE paid_at >= $1 AND paid_at < $2 AND amount_minor > 0
         UNION ALL SELECT user_id, 0, COALESCE(back_usd_minor, amount_minor), 0, 0 FROM pay_orders WHERE status = 'refunded' AND back_since >= $1 AND back_since < $2
         UNION ALL SELECT user_id, 0, 0, amount_minor, 0 FROM pay_seller_credits WHERE at >= $1 AND at < $2
         UNION ALL SELECT user_id, 0, 0, 0, usd_minor FROM pay_payouts WHERE status = 'sent' AND done_at >= $1 AND done_at < $2) x GROUP BY user_id) t WHERE ${done('statement')} LIMIT 1000`, [from, to, month])) {
    const facts = ([['paid', r.paid], ['back', r.back], ['sold', r.sold], ['sent', r.sent]] as const).flatMap(([k, n]) => (Number(n) ? [[`post.fact.${k}`, `p:USD:${n}`] as [string, string]] : []));
    await tell('statement', r.user_id, { vars: { month: `m:${month}` }, facts });
  }
  for (const r of await db.query<{ user_id: string; posted: string; comments: string }>(
    `SELECT * FROM (SELECT v.owner_id AS user_id, count(*) FILTER (WHERE v.posted_at >= $1 AND v.posted_at < $2) AS posted,
        (SELECT count(*) FROM video_comments c JOIN video_posts p ON p.id = c.video_id WHERE p.owner_id = v.owner_id AND c.user_id <> v.owner_id AND c.status = 'shown' AND c.at >= $1 AND c.at < $2) AS comments
        FROM video_posts v JOIN users u ON u.id = v.owner_id WHERE v.status = 'posted' AND (u.email_prefs->'choices'->>'creators')::boolean IS TRUE GROUP BY v.owner_id) t WHERE (posted > 0 OR comments > 0) AND ${done('creator-report')} LIMIT 1000`, [from, to, month]))
    await tell('creator-report', r.user_id, { vars: { month: `m:${month}` }, facts: [['post.fact.posted', `n:${r.posted}`], ['post.fact.comments', `n:${r.comments}`]] });
  return { found };
}

/** Once an hour: new YuhLessons of the week, YuhShi Day, and changes to the Terms or the Privacy Policy. */
export async function sendDated(ctx: AppContext): Promise<{ found: number }> {
  const { db } = ctx;
  const now = ctx.now();
  let found = 0;
  const tell = async (kind: EmailId, key: string, user: string, said: Said) => void (found += (await post(ctx, { kind, key: `${key}:${user}`, userId: user, said })) === 'already' ? 0 : 1);
  // Everyone with a confirmed email who has not been told yet, some at a time.
  const all = (kind: string, key: string) => db.query<{ id: string }>("SELECT id FROM users u WHERE email_confirmed_at IS NOT NULL AND frozen_at IS NULL AND NOT EXISTS (SELECT 1 FROM post_log l WHERE l.kind = $1 AND l.key = $2 || ':' || u.id) ORDER BY id LIMIT 2000", [kind, key]);
  if (now.getUTCDay() === 1) {
    const week = now.toISOString().slice(0, 10);
    for (const r of await db.query<{ user_id: string; titles: string[] }>("SELECT e.user_id, array_agg(DISTINCT v.title) AS titles FROM learn_enrolments e JOIN learn_courses c ON c.id = e.course_id JOIN learn_course_lessons l ON l.course_id = c.id JOIN video_posts v ON v.id = l.lesson_id WHERE c.status = 'open' AND v.status = 'posted' AND v.title IS NOT NULL AND v.posted_at > $1 AND v.posted_at > e.at AND e.user_id <> c.teacher_id GROUP BY e.user_id", [new Date(now.getTime() - 7 * DAY).toISOString()]))
      await tell('new-lessons', week, r.user_id, { lines: r.titles.slice(0, E.summary.lines) });
  }
  const year = now.getUTCFullYear();
  if (year >= D.when.firstYear) {
    const start = Date.parse(`${dayDate(year)}T00:00:00.000Z`);
    const days = (start - now.getTime()) / DAY;
    for (const [when, from, to] of [['month', 28, 30], ['tomorrow', 0.2, 1]] as const) if (days > from && days <= to) for (const u of await all('day-soon', `${year}:${when}`)) await tell('day-soon', `${year}:${when}`, u.id, { vars: { date: `d:${dayDate(year)}` } });
    const recap = worldTimes(year).to.getTime() + D.after.worldRecapDays * DAY;
    if (now.getTime() > recap && now.getTime() < recap + 3 * DAY) for (const u of await db.query<{ id: string }>("SELECT user_id AS id FROM day_stamps s WHERE year = $1 AND NOT EXISTS (SELECT 1 FROM post_log l WHERE l.kind = 'day-recap' AND l.key = $1::text || ':' || s.user_id) LIMIT 2000", [year])) await tell('day-recap', String(year), u.id, {});
  }
  for (const l of E.legal) if (Date.parse(`${l.from}T00:00:00Z`) > now.getTime()) for (const u of await all('legal-change', l.id)) await tell('legal-change', l.id, u.id, { vars: { what: `t:post.legal.${l.what}`, date: `d:${l.from}` }, path: `${ctx.siteOrigin}${l.path}` });
  return { found };
}
