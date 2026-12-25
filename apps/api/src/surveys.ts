/**
 * YuhSurvey on the server (registers/insights.v1.json survey, taking, results): a business pays for everyone before a
 * survey opens, each person who answers receives all of their pay, and money for places nobody filled goes back. The
 * business never learns who answered: only totals leave this file.
 */
import { accountName, money, newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { insights as R, surveyFee, surveyFeePercent, surveyPay, totalsOf, type Answer, type Question, type SurveyKind, type Total } from '@yuhshi/registers/insights';
import { looksAfter } from './campaigns';
import { CantGive, onPaid, onPrice, post } from './entitlements';
import { notify } from './modules/notifications';
import { chargeOf, giveBack } from './refunds';
import type { AppContext } from './server';

const DAY = 86_400_000;
export type SurveyState = 'draft' | 'team' | 'declined' | 'ready' | 'open' | 'closed' | 'gone';
export type Survey = {
  id: string; kind: SurveyKind; /** What a user test tries: a page, or pictures (survey_pictures). */ address: string | null; pictures: string[]; org_id: string | null; maker_id: string | null; brand: string; title: string; purpose: string; lang: string; countries: string[]; questions: Question[]; minutes: number; hour_cents: number; people: number; open_days: number; registered: string; state: SurveyState;
  reason: string | null; note: string | null; pay_cents: number | null; fee_cents: number | null; order_id: string | null; sent_at: string | Date | null; decided_at: string | Date | null; opened_at: string | Date | null; closes_at: string | Date | null; closed_at: string | Date | null; settled_at: string | Date | null; totals: Total[] | null; created_at: string | Date; updated_at: string | Date;
};
export type TakeState = 'started' | 'left' | 'sent' | 'look' | 'paid' | 'refused' | 'appealed' | 'final';
export type Take = { id: string; survey_id: string; user_id: string; country: string | null; state: TakeState; answers: Answer[] | null; signs: string[]; started_at: string | Date; until: string | Date; sent_at: string | Date | null; decided_at: string | Date | null; reason: string | null; appeal: string | null; by_id: string | null };
/** Still to be decided: the survey's money stays where it is. */
const WAITS = "('started', 'sent', 'look', 'refused', 'appealed')";
/** Fills one of the survey's places. */
const FILLS = "('started', 'sent', 'look', 'refused', 'appealed', 'paid')";

export const surveyById = async (db: Db, id: string): Promise<Survey | null> => (await db.query<Survey>("SELECT * FROM surveys WHERE id = $1 AND state <> 'gone'", [id]))[0] ?? null;
export const takeById = async (db: Db, id: string): Promise<Take | null> => (await db.query<Take>('SELECT * FROM survey_takes WHERE id = $1', [id]))[0] ?? null;
export const placesLeft = async (db: Db, s: Pick<Survey, 'id' | 'people'>): Promise<number> => Math.max(0, s.people - Number((await db.query<{ n: string | number }>(`SELECT count(*) AS n FROM survey_takes WHERE survey_id = $1 AND state IN ${FILLS}`, [s.id]))[0]!.n));
/** What one person is paid and the fee on it, as the survey stands now. */
export function costOf(s: Pick<Survey, 'hour_cents' | 'minutes' | 'pay_cents' | 'fee_cents'>, nonProfit: boolean): { pay: number; fee: number } {
  if (s.pay_cents !== null && s.fee_cents !== null) return { pay: s.pay_cents, fee: s.fee_cents };
  const pay = surveyPay(s.hour_cents, s.minutes);
  return { pay, fee: surveyFee(pay, surveyFeePercent(nonProfit)) };
}

// ---- Paying for it ----

onPrice('survey', async (ctx, id, buyerId) => {
  const s = await surveyById(ctx.db, id);
  if (!s?.org_id || !(await looksAfter(ctx.db, s.org_id, buyerId))) return { refuse: 'This isn’t available.', code: 'notFound' };
  if (s.state !== 'ready') return { refuse: s.state === 'open' ? 'This survey is already open.' : 'This survey isn’t ready to open.', code: 'conflict' };
  return { title: s.title, option: `${s.people} people, YuhShi’s fee included`, amountMinor: (s.pay_cents! + s.fee_cents!) * s.people, details: { at: new Date(s.updated_at).toISOString() } };
});
onPaid('survey', async ({ tx, order }) => {
  const s = (await tx.query<Survey>('SELECT * FROM surveys WHERE id = $1 FOR UPDATE', [order.id]))[0];
  // Changed, or paid for by a colleague at the same moment: this money goes back.
  if (s?.state !== 'ready' || !s.org_id || new Date(s.updated_at).toISOString() !== (order.details as { at: string }).at) throw new CantGive('The survey changed while this was being paid.', 'gone');
  await tx.query("UPDATE surveys SET state = 'open', order_id = $2, opened_at = $3, closes_at = $4 WHERE id = $1", [s.id, order.orderId, order.paidAt.toISOString(), new Date(order.paidAt.getTime() + s.open_days * DAY).toISOString()]);
  // Kept for the people who answer: not YuhShi's income.
  await post(tx, `${order.orderId}:survey-kept`, order.orderId, [
    { account: accountName('yuhshi', 'sales-survey'), amount: money(order.amountMinor, order.currency) },
    { account: accountName('yuhshi', 'surveys-unused'), amount: money(-order.amountMinor, order.currency) },
  ], order.paidAt);
});

/** Someone's answers are paid: all of their pay, ready to be sent in Getting paid. Once, however often it is asked. */
export async function payTake(tx: Db, s: Survey, t: Pick<Take, 'id' | 'user_id'>, now: Date): Promise<void> {
  const done = await tx.query("INSERT INTO pay_seller_credits (order_id, user_id, amount_minor, currency, at) VALUES ($1, $2, $3, 'USD', $4) ON CONFLICT (order_id, user_id, part) DO NOTHING RETURNING order_id", [s.order_id, t.user_id, s.pay_cents, now.toISOString()]);
  if (!done.length) return;
  await post(tx, `${t.id}:answered`, s.order_id, [
    { account: accountName('yuhshi', 'surveys-unused'), amount: money(s.pay_cents! + s.fee_cents!, 'USD') },
    { account: accountName('user', 'ready', t.user_id), amount: money(-s.pay_cents!, 'USD') },
    ...(s.fee_cents ? [{ account: accountName('yuhshi', 'surveys'), amount: money(-s.fee_cents, 'USD') }] : []),
  ], now);
}

/** Everything is decided: what nobody earned goes back the way it came. Returns the payment to ask the partner about. */
async function settle(tx: Db, s: Survey, now: Date): Promise<string | null> {
  const paid = Number((await tx.query<{ n: string | number }>("SELECT count(*) AS n FROM survey_takes WHERE survey_id = $1 AND state = 'paid'", [s.id]))[0]!.n);
  const [pay, fee] = [s.pay_cents!, s.fee_cents!];
  // Too few answered to show anything: the people keep their pay, and YuhShi gives its fee back too.
  const feeBack = paid > 0 && paid < R.few ? paid * fee : 0;
  if (feeBack) await post(tx, `${s.id}:fee-back`, s.order_id, [{ account: accountName('yuhshi', 'surveys'), amount: money(feeBack, 'USD') }, { account: accountName('yuhshi', 'surveys-unused'), amount: money(-feeBack, 'USD') }], now);
  const back = (s.people - paid) * (pay + fee) + feeBack;
  await tx.query('UPDATE surveys SET settled_at = $2 WHERE id = $1', [s.id, now.toISOString()]);
  if (back <= 0) return null;
  const o = (await tx.query<{ id: string; status: string; amount_minor: number; currency: string; charge_minor: number | string | null; charge_currency: string | null }>('SELECT id, status, amount_minor, currency, charge_minor, charge_currency FROM pay_orders WHERE id = $1 FOR UPDATE', [s.order_id]))[0]!;
  if (o.status !== 'paid') return null;
  const was = chargeOf(o);
  await tx.query("UPDATE pay_orders SET status = 'refunding', back_minor = $2, back_currency = $3, back_usd_minor = $4 WHERE id = $1", [o.id, back === o.amount_minor ? was.minor : Math.floor((was.minor * back) / o.amount_minor), was.currency, back]);
  await post(tx, `${o.id}:survey-back`, o.id, [
    { account: accountName('yuhshi', 'surveys-unused'), amount: money(back, 'USD') },
    { account: accountName('yuhshi', 'to-give-back'), amount: money(-back, 'USD') },
  ], now);
  return o.id;
}

// ---- What the business sees ----

const COUNTS = "answers IS NOT NULL AND state IN ('sent', 'paid')";
export type Results = { answered: number; shown: number; totals: Total[] | null; countries: Array<{ country: string; answered: number }> };
/** How many answered, and the totals: from `few` people on, in steps while the survey is open. */
export async function resultsOf(db: Db, s: Survey, country?: string): Promise<Results> {
  const answered = Number((await db.query<{ n: string | number }>("SELECT count(*) AS n FROM survey_takes WHERE survey_id = $1 AND state IN ('sent', 'look', 'paid', 'refused', 'appealed')", [s.id]))[0]!.n);
  if (s.totals) return { answered, shown: s.totals.length ? answered : 0, totals: s.totals.length ? s.totals : null, countries: [] };
  const all = await db.query<{ country: string | null; answers: Answer[] }>(`SELECT country, answers FROM survey_takes WHERE survey_id = $1 AND ${COUNTS} ORDER BY sent_at, id`, [s.id]);
  const n = s.state === 'closed' ? all.length : Math.floor(all.length / R.results.steps) * R.results.steps;
  const rows = all.slice(0, n);
  if (n < R.few) return { answered, shown: 0, totals: null, countries: [] };
  const per = new Map<string, number>();
  for (const r of rows) if (r.country) per.set(r.country, (per.get(r.country) ?? 0) + 1);
  const big = [...per].filter(([, x]) => x >= R.few).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  // What is left over could be worked out by taking the shown countries away, so it has to be a group too, or nobody.
  let rest = n - big.reduce((x, [, y]) => x + y, 0);
  while (rest > 0 && rest < R.few && big.length) rest += big.pop()![1];
  const countries = big.length === 1 && !rest ? [] : big.map(([c, x]) => ({ country: c, answered: x }));
  const of = country && countries.some((c) => c.country === country) ? rows.filter((r) => r.country === country) : rows;
  return { answered, shown: of.length, totals: totalsOf(s.questions, of.map((r) => r.answers)), countries };
}

// ---- Ending ----

/** No new people. Whoever has started can finish. */
export async function closeSurvey(tx: Db, id: string, now: Date): Promise<boolean> {
  return (await tx.query("UPDATE surveys SET state = 'closed', closed_at = $2 WHERE id = $1 AND state = 'open' RETURNING id", [id, now.toISOString()])).length > 0;
}
/** A business closes: drafts go, open surveys close, everyone who answered is still paid. */
export async function closeSurveys(tx: Db, orgId: string, now: Date): Promise<void> {
  await tx.query("UPDATE surveys SET state = 'gone', title = '', purpose = '', questions = '[]', registered = '', address = NULL WHERE org_id = $1 AND state IN ('draft', 'team', 'declined', 'ready')", [orgId]);
  for (const s of await tx.query<{ id: string }>("SELECT id FROM surveys WHERE org_id = $1 AND state = 'open'", [orgId])) await closeSurvey(tx, s.id, now);
}
/** For Delete account: their answers go; what they earned was settled before an account can go. Their surveys go on with the owner. */
export async function leaveSurveys(tx: Db, userId: string): Promise<void> {
  await tx.query("UPDATE survey_takes SET answers = NULL, appeal = NULL, country = NULL, state = CASE WHEN state = 'paid' THEN 'paid' ELSE 'left' END WHERE user_id = $1", [userId]);
  await tx.query('UPDATE surveys SET maker_id = (SELECT o.owner_id FROM orgs o WHERE o.id = surveys.org_id) WHERE maker_id = $1', [userId]);
}

export const tellTaker = (db: Db, t: Pick<Take, 'id' | 'user_id'>, now: Date) => notify(db, { userId: t.user_id, kind: 'survey-moved', subject: `${t.id}:${now.getTime()}`, now });
export const tellMaker = (db: Db, s: Pick<Survey, 'id' | 'maker_id'>, now: Date) => (s.maker_id ? notify(db, { userId: s.maker_id, kind: 'survey-answered', subject: `${s.id}:${now.getTime()}`, now }) : null);

/** Every few minutes: unfinished ones that ran out, answers paid after their days, surveys that are full or over, money back, old answers. */
export async function sweepSurveys(ctx: AppContext): Promise<{ left: number; paid: number; closed: number; back: number; forgotten: number }> {
  const { db } = ctx;
  const now = ctx.now();
  const at = now.toISOString();
  const ago = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  const out = { left: 0, paid: 0, closed: 0, back: 0, forgotten: 0 };
  out.left = (await db.query("UPDATE survey_takes SET state = 'left', answers = NULL WHERE state = 'started' AND until <= $1 RETURNING id", [at])).length;
  await db.query("UPDATE survey_takes SET state = 'final', answers = NULL WHERE state = 'refused' AND decided_at <= $1", [ago(R.taking.appealDays)]);
  for (const { id } of await db.query<{ id: string }>("SELECT id FROM survey_takes WHERE state = 'sent' AND sent_at <= $1 ORDER BY sent_at LIMIT 500", [ago(R.taking.looksDays)]))
    await db.transaction(async (tx) => {
      const t = (await tx.query<Take>("UPDATE survey_takes SET state = 'paid', decided_at = $2 WHERE id = $1 AND state = 'sent' RETURNING *", [id, at]))[0];
      if (!t) return;
      await payTake(tx, (await surveyById(tx, t.survey_id))!, t, now);
      await tellTaker(tx, t, now);
      out.paid += 1;
    });
  for (const s of await db.query<Survey>("SELECT * FROM surveys s WHERE s.state = 'open' AND (s.closes_at <= $1 OR s.people <= (SELECT count(*) FROM survey_takes t WHERE t.survey_id = s.id AND t.state IN ('sent', 'look', 'refused', 'appealed', 'paid'))) LIMIT 200", [at]))
    await db.transaction(async (tx) => {
      const n = (await resultsOf(tx, s)).answered;
      const longest = new Date(s.opened_at!).getTime() + 2 * s.open_days * DAY;
      // Some answered, but too few to show: it stays open once more as long, and nothing is lost if more come.
      if (n > 0 && n < R.few && new Date(s.closes_at!) <= now && now.getTime() < longest) return void (await tx.query('UPDATE surveys SET closes_at = $2 WHERE id = $1', [s.id, new Date(longest).toISOString()]));
      if (!(await closeSurvey(tx, s.id, now))) return;
      await tellMaker(tx, s, now);
      out.closed += 1;
    });
  for (const { id } of await db.query<{ id: string }>(`SELECT id FROM surveys s WHERE s.state = 'closed' AND s.settled_at IS NULL AND NOT EXISTS (SELECT 1 FROM survey_takes t WHERE t.survey_id = s.id AND t.state IN ${WAITS}) LIMIT 200`)) {
    const going = await db.transaction(async (tx) => {
      const s = (await tx.query<Survey>("SELECT * FROM surveys WHERE id = $1 AND settled_at IS NULL FOR UPDATE", [id]))[0];
      return s ? settle(tx, s, now) : null;
    });
    if (!going) continue;
    out.back += 1;
    // A partner that doesn't answer now is asked again by the clock.
    await giveBack(ctx, going).catch(() => undefined);
  }
  // Kept long enough: the totals stay, every answer goes.
  for (const s of await db.query<Survey>("SELECT * FROM surveys WHERE state = 'closed' AND totals IS NULL AND settled_at IS NOT NULL AND closed_at <= $1 LIMIT 50", [ago(R.results.keptDays)])) {
    const r = await resultsOf(db, s);
    await db.transaction(async (tx) => {
      await tx.query('UPDATE surveys SET totals = $2 WHERE id = $1', [s.id, JSON.stringify(r.totals ?? [])]);
      await tx.query('UPDATE survey_takes SET answers = NULL, country = NULL, appeal = NULL WHERE survey_id = $1', [s.id]);
    });
    out.forgotten += 1;
  }
  // Pictures of a user test go with its answers, and when it was deleted before it opened.
  for (const p of await db.query<{ id: string; storage_key: string; sizes: string }>("SELECT p.id, p.storage_key, p.sizes FROM survey_pictures p JOIN surveys s ON s.id = p.survey_id WHERE p.status <> 'escalated' AND (s.state = 'gone' OR s.totals IS NOT NULL) LIMIT 100")) await dropSurveyPicture(ctx, p);
  return out;
}
/** One picture and all its sizes. */
export async function dropSurveyPicture(ctx: AppContext, p: { id: string; storage_key: string; sizes: string }): Promise<void> {
  for (const s of [...p.sizes.split(',').map((x) => `${x}.webp`), 'in']) await ctx.files.remove(`${p.storage_key}${s}`);
  await ctx.db.query('DELETE FROM survey_pictures WHERE id = $1', [p.id]);
}
export const newTakeId = (now: Date) => newId('surveyTake', now.getTime());
