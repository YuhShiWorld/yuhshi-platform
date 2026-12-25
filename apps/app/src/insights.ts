/** YuhInsights and YuhSurvey in the app (registers/insights.v1.json): what the server sends, what is open, and its words. */
import { idPrefixes } from '@yuhshi/contracts';
import { keepsThing, oneThing, severalThings } from './thing-address';
import type { Words } from '@yuhshi/i18n';
import type { OrgKind, OrgRole } from '@yuhshi/registers/business';
import { insights as R, type Question, type SurveyKind, type Total, type TrendKind, type TrendLevel } from '@yuhshi/registers/insights';
import { dayWords } from './ads';
import type { OrgPerson } from './business';
import type { Navigate } from './screens/Shell';

export type Numbers = { visitors: number | null; orders: number; repeat: number | null; countries: number | null; series: Array<{ from: string; to: string; orders: number }>; byCountry: Array<{ country: string; orders: number }>; others: number };
export type SurveyState = 'draft' | 'team' | 'declined' | 'ready' | 'open' | 'closed';
export type Listed = { id: string; kind: 'report' | SurveyKind; name: string; at: string; state: SurveyState | null; sharedWith: string[] | null };
export type Mate = OrgPerson & { role: OrgRole };
export type InsightsHome = {
  orgId: string; name: string; kind: OrgKind; role: OrgRole; days: number | null; from: string; to: string; first: string; today: string; numbers: Numbers | null; list: Listed[]; team: Mate[]; trends: { until: string | null; included: boolean } | null;
};
export type Report = { id: string; orgId: string; business: string; name: string; days: number | null; from: string; to: string; numbers: Numbers; at: string; mine: boolean; sharedWith: string[] | null };
export type TestPicture = { id: string; status?: string; width: number; height: number };
export type SurveyDraft = {
  id: string; kind: SurveyKind; address: string | null; pictures: TestPicture[]; orgId: string; title: string; purpose: string; lang: string; countries: string[]; questions: Question[]; minutes: number; hourCents: number; people: number; openDays: number; registered: string; state: SurveyState; reason: string | null; note: string | null; payCents: number; feeCents: number; totalCents: number; lowFee: boolean; missing: string[]; closesAt: string | null;
};
export type SurveyResults = { survey: { id: string; kind: SurveyKind; orgId: string; title: string; lang: string; state: SurveyState; people: number; questions: Question[]; closesAt: string | null; manage: boolean; sharedWith: string[] | null }; results: { answered: number; shown: number; totals: Total[] | null; countries: Array<{ country: string; answered: number }> } };
export type Trends = { orgId: string; owner: boolean; open: boolean; until: string | null; included: boolean; country: string; day: string | null; kinds: Record<TrendKind, Array<{ name: string; level: TrendLevel }>> };
export type TakeState = 'started' | 'left' | 'sent' | 'look' | 'paid' | 'refused' | 'appealed' | 'final';
export type SurveyTake = { id: string; kind: SurveyKind; surveyId: string; title: string; business: string; state: TakeState; payCents: number; sentAt: string | null; until: string; paysBy: string | null; reason: string | null; appealBy: string | null; kept: boolean };
export type SurveyCard = { id: string; kind: SurveyKind; /** A user test: the site of its page, and how many pictures and tasks. */ site: string | null; pictures: number; tasks: number; business: string; title: string; purpose: string; lang: string; minutes: number; payCents: number; questions: number; closesAt: string };
export type SurveyPage = SurveyCard & { words: boolean; take: SurveyTake | null; cannot: 'closed' | 'full' | 'own' | 'country' | 'language' | 'age' | 'new' | 'busy' | null; ask?: Question[]; try?: { address: string | null; pictures: TestPicture[] } };

export type Period = { days: number } | { from: string; to: string };
let org: string | null = null;
let period: Period = { days: R.rangeStart };
let report: string | null = null;
let survey: string | null = null;
let answering: string | null = null;
const orgPart = [idPrefixes.org, () => org, (id: string) => (org = id)] as const;
keepsThing(['insights.home', 'insights.trends'], severalThings({ org: orgPart }));
keepsThing('insights.report', oneThing(idPrefixes.insightReport, () => report, (id) => (report = id)));
keepsThing('insights.results', oneThing(idPrefixes.survey, () => survey, (id) => (survey = id)));
keepsThing(['insights.edit', 'business.test'], severalThings({ id: [idPrefixes.survey, () => survey, (id) => (survey = id)], org: orgPart }));
keepsThing('survey.one', oneThing(idPrefixes.survey, () => answering, (id) => (answering = id)));
export const insightsOrg = () => org;
export const keptPeriod = () => period;
export const keepPeriod = (p: Period): void => void (period = p);
export const chosenReport = () => report;
export const chosenSurvey = () => survey;
export const keepSurvey = (id: string | null): void => void (survey = id);
export const answeredSurvey = () => answering;
/** A business's insights. Null: the one this person was in last. */
export function openInsights(nav: Navigate, orgId: string | null): void {
  org = orgId;
  nav.open('insights.home');
}
export function openReport(nav: Navigate, id: string): void {
  report = id;
  nav.open('insights.report');
}
export function openResults(nav: Navigate, id: string): void {
  survey = id;
  nav.open('insights.results');
}
export function editSurvey(nav: Navigate, orgId: string, id: string | null): void {
  org = orgId;
  survey = id;
  nav.open('insights.edit');
}
/** A user test is a survey with something to try; it has a page of its own. */
export function editTest(nav: Navigate, orgId: string, id: string | null): void {
  org = orgId;
  survey = id;
  nav.open('business.test');
}
export function openTrends(nav: Navigate, orgId: string): void {
  org = orgId;
  nav.open('insights.trends');
}
/** A survey to answer, or one already answered. */
export function openSurvey(nav: Navigate, id: string): void {
  answering = id;
  nav.open('survey.one');
}
/** From a notice: a shared report or results, a business's own survey, or the surveys someone answered. */
export function openInsightNews(nav: Navigate, kind: string, subject: string): void {
  const id = subject.split(':')[0]!;
  if (kind === 'survey-moved') nav.open('survey.home');
  else if (kind === 'survey-answered') openInsights(nav, null);
  else if (id.startsWith('irp_')) openReport(nav, id);
  else openResults(nav, id);
}

export const periodQuery = (p: Period) => ('days' in p ? `days=${p.days}` : `from=${p.from}&to=${p.to}`);
export const insightsProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('ins.offline') : (r.message ?? w.t('common.somethingWrong')));
/** "Last 30 days", or "3 Nov to 12 Nov". */
export const periodWords = (w: Words, x: { days: number | null; from: string; to: string }) => (x.days ? w.tn('ins.lastDays', x.days, { count: w.number(x.days) }) : w.t('ads.fromTo', { from: dayWords(w, x.from), to: dayWords(w, x.to) }));
/** "Your business, last 30 days", under each number. */
export const underWords = (w: Words, x: { days: number | null; from: string; to: string }) => (x.days ? w.tn('ins.underLast', x.days, { count: w.number(x.days) }) : w.t('ins.under', { days: periodWords(w, x) }));
export const fewOr = (w: Words, n: number | null) => (n === null ? w.t('ads.few', { n: w.number(R.few) }) : w.number(n));
/** Which page a line of "Reports and surveys" opens. */
export function openListed(nav: Navigate, orgId: string, x: Listed): void {
  if (x.kind === 'report') openReport(nav, x.id);
  else if (x.state === 'open' || x.state === 'closed') openResults(nav, x.id);
  else if (x.kind === 'test') editTest(nav, orgId, x.id);
  else editSurvey(nav, orgId, x.id);
}
