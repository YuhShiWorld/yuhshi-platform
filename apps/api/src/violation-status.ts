/** How an account stands, for the person alone (registers/violations.v1.json): read by Account status and its window. */
import type { AccountStatus, DecisionAboutMe } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { safety, safetyOutcome } from '@yuhshi/registers';
import { consequence, ruleHow, standing, TRACKS, type Track } from '@yuhshi/registers/violations';
import { adLimit, countedSince, countOf, DAY, iso, limitsOf, limitWords, type Limit } from './violations';

type Row = {
  id: string; outcome: string; rule: string; decided_at: string | Date; until: string | Date | null; reversed_at: string | Date | null; track: Track | null; number: number | null; limits: string[] | null;
  more_limits: string[] | null; more_until: string | Date | null; what: string | null; subject_id: string | null; taken: boolean; taken_words: string | null; org_id: string | null; org: string | null; closing: string | null; seen_at: unknown; learned_at: string | Date | null; case_id: string | null; a_status: string | null; a_outcome: string | null;
};

const TITLES: Record<string, string> = {
  post: "SELECT coalesce(nullif(title, ''), description) AS words FROM video_posts WHERE id = $1 AND status <> 'deleted'",
  'kin-post': 'SELECT body AS words FROM kin_posts WHERE id = $1', 'kin-reply': 'SELECT body AS words FROM kin_replies WHERE id = $1',
  'space-post': 'SELECT body AS words FROM yuh_space_posts WHERE id = $1', 'space-discussion': 'SELECT title AS words FROM yuh_space_discussions WHERE id = $1', 'space-reply': 'SELECT body AS words FROM yuh_space_replies WHERE id = $1', 'space-message': 'SELECT body AS words FROM yuh_space_messages WHERE id = $1',
  'pub-line': 'SELECT words FROM pub_chat WHERE id = $1', pub: 'SELECT words FROM pub_chat WHERE id = $1', 'app-review': 'SELECT words FROM store_reviews WHERE id = $1',
  'market-item': 'SELECT title AS words FROM market_listings WHERE id = $1', 'work-service': 'SELECT title AS words FROM work_services WHERE id = $1', app: 'SELECT name AS words FROM store_apps WHERE id = $1', ad: 'SELECT name AS words FROM ads WHERE id = $1',
};
/** The person's own words or title, so they know at once which thing it is. */
export async function itsWords(db: Db, r: { what: string | null; subject_id: string | null; taken_words: string | null }): Promise<string | undefined> {
  const sql = r.what && r.subject_id ? TITLES[r.what] : undefined;
  const words = r.taken_words || (sql ? (await db.query<{ words: string | null }>(sql, [r.subject_id]))[0]?.words : null);
  return words ? [...words.replace(/\s+/g, ' ').trim()].slice(0, 200).join('') : undefined;
}

/** What counts now on each count that is the person's own. */
export async function countsOf(db: Db, userId: string, now: Date): Promise<Partial<Record<Track, number>>> {
  const out: Partial<Record<Track, number>> = {};
  for (const track of TRACKS) {
    const n = await countOf(db, { userId, track }, now);
    if (n) out[track] = n;
  }
  return out;
}

export async function statusOf(db: Db, userId: string, now: Date): Promise<AccountStatus> {
  const rows = await db.query<Row>(
    `SELECT d.id, d.outcome, d.rule, d.decided_at, d.until, d.reversed_at, d.track, d.number, d.limits, d.more_limits, d.more_until, d.what, d.subject_id, (d.taken IS NOT NULL OR d.outcome = 'content-removed' OR (d.subject_id IS NOT NULL AND d.track IS NOT NULL)) AS taken, d.taken->>'words' AS taken_words,
            d.org_id, o.name AS org, d.closing, d.seen_at, d.learned_at, d.case_id, a.status AS a_status, a.outcome AS a_outcome
       FROM decisions d LEFT JOIN appeals a ON a.decision_id = d.id AND a.appellant_id = d.target_id LEFT JOIN orgs o ON o.id = d.org_id
      WHERE d.target_id = $1 AND d.outcome <> 'no-breach' ORDER BY d.decided_at DESC, d.id DESC LIMIT 100`,
    [userId],
  );
  const since = countedSince(now);
  const counting = (r: Row) => r.number !== null && !r.reversed_at && !r.learned_at && iso(r.decided_at)! > since;
  const counts = await countsOf(db, userId, now);
  const orgCounts = new Map<string, number>();
  for (const id of new Set(rows.map((r) => r.org_id).filter((x): x is string => Boolean(x)))) orgCounts.set(id, await countOf(db, { userId, orgId: id, track: 'ads' }, now));
  // The lesson clears one first warning in 12 months.
  const learnedLately = rows.some((r) => r.learned_at && iso(r.learned_at)! > since);

  const said = new Map<string, string | undefined>();
  for (const r of rows.slice(0, 30)) said.set(r.id, await itsWords(db, r));
  const decisions: DecisionAboutMe[] = rows.map((r) => {
    const on = counting(r);
    const n = r.org_id ? (orgCounts.get(r.org_id) ?? 0) : r.track ? (counts[r.track] ?? 0) : 0;
    const after = r.track && on ? consequence({ track: r.track, number: n + 1, rule: 'no-harassment', what: r.what ?? 'person' }) : null;
    const until = r.reversed_at || r.learned_at ? undefined : (iso(r.until) ?? undefined);
    const first = (r.limits as string[] | null)?.[0];
    return {
      id: r.id,
      outcome: r.outcome,
      words: r.outcome === 'limit' && r.limits && first ? limitWords({ id: r.id, outcome: 'limit', until: iso(r.until), limits: r.limits as Limit['limits'] }, first as never) : (safetyOutcome(r.outcome)?.forPerson?.en ?? ''),
      rule: r.rule,
      decidedAt: iso(r.decided_at)!,
      until,
      appealUntil: new Date(new Date(r.decided_at).getTime() + safety.appeals.days * DAY).toISOString(),
      appeal: r.a_status ? { status: r.a_status as 'open' | 'decided', outcome: r.a_outcome ?? undefined, words: r.a_outcome ? safety.appeals.outcomes.find((o) => o.id === r.a_outcome)?.words.en : undefined } : undefined,
      track: r.track ?? undefined,
      number: r.number ?? undefined,
      counting: on,
      what: r.what ?? undefined,
      its: said.get(r.id),
      taken: r.taken,
      limits: r.limits ?? undefined,
      more: r.more_limits?.length && r.more_until ? { limits: r.more_limits, until: iso(r.more_until)! } : undefined,
      org: r.org ?? undefined,
      closing: r.closing === 'asked' && !r.reversed_at,
      reversed: Boolean(r.reversed_at),
      seen: Boolean(r.seen_at),
      learned: Boolean(r.learned_at),
      lesson: on && !learnedLately && !r.org_id && !r.case_id && r.outcome === 'warning' && n === 1 && ruleHow(r.rule).how === 'counts' && r.a_status !== 'open',
      next: after ? { outcome: after.closing ? 'removal' : after.outcome, days: after.days, limits: after.limits, closing: after.closing } : undefined,
    };
  });

  const limits = await limitsOf(db, userId, now);
  const whole = limits.filter((l) => l.limits === null).sort((a, b) => (a.until === null ? -1 : b.until === null ? 1 : b.until.localeCompare(a.until)))[0] ?? null;
  const off = new Map<string, AccountStatus['off'][number]>();
  for (const l of limits) for (const f of l.limits ?? []) {
    const had = off.get(f);
    if (!had || (had.until !== null && (l.until === null || l.until > had.until))) off.set(f, { feature: f, until: l.until, decisionId: l.id });
  }
  const list = [...off.values()];
  for (const r of rows) {
    if (!r.org_id || list.some((x) => x.org === r.org)) continue;
    const l = await adLimit(db, r.org_id, now);
    if (l && r.org) list.push({ feature: 'ads', until: l.until, org: r.org, decisionId: l.id });
  }
  return {
    standing: standing({ closed: whole?.outcome === 'removal', paused: whole?.outcome === 'suspension' || whole?.outcome === 'limit', limited: list.length > 0, counts }),
    decisions,
    off: list.sort((a, b) => a.feature.localeCompare(b.feature)),
    counts: counts as Record<string, number>,
    limit: whole ? { outcome: whole.outcome, until: whole.until } : null,
  };
}
