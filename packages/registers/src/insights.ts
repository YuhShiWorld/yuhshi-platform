import { ecosystemPrices } from '@yuhshi/contracts';
import register from '../../../registers/insights.v1.json';

/** YuhInsights and YuhSurvey (registers/insights.v1.json): what may be shown, what a survey costs, and whether its questions and answers are right. */
export const insights = register;
export type QuestionKind = 'one' | 'several' | 'scale' | 'words' | 'task';
/** A survey, or a user test: a survey with something to try and tasks (registers/insights.v1.json test). */
export type SurveyKind = 'survey' | 'test';
/** How a task went, in the order the answers are kept. */
export const taskAnswers = register.test.answers as Array<'easy' | 'hard' | 'no'>;
export type Question = { ask: string; kind: QuestionKind; options: string[]; skip: boolean };
/** What someone answered: the option's place, several places, 1 to 5, or words. Null: skipped. */
export type Answer = number | number[] | string | null;
export type TrendKind = 'topics' | 'market' | 'events';
export type TrendLevel = keyof typeof register.trends.levels;
export const questionKinds = register.survey.kinds as QuestionKind[];
export const isQuestionKind = (k: unknown, of: SurveyKind = 'survey'): k is QuestionKind => typeof k === 'string' && ((questionKinds as string[]).includes(k) || (of === 'test' && k === 'task'));

/** The fewest whole minutes these questions take. */
export function minutesFor(questions: readonly Pick<Question, 'kind'>[]): number {
  const s = { ...register.survey.seconds, task: register.test.taskSeconds };
  return Math.max(1, Math.ceil(questions.reduce((n, q) => n + s[q.kind], s.start) / 60));
}
/** What one person is paid, in US cents, and YuhShi's fee on top of it. */
export const surveyPay = (perHourCents: number, minutes: number): number => Math.ceil((perHourCents * minutes) / 60);
export const surveyFeePercent = (nonProfit: boolean): number => ecosystemPrices.insights.feePercent[nonProfit ? 'nonProfit' : 'company'];
export const surveyFee = (payCents: number, percent: number): number => Math.ceil((payCents * percent) / 100);
export const surveyCost = (payCents: number, percent: number): number => payCents + surveyFee(payCents, percent);
export const payPerHour = ecosystemPrices.insights.participantPerHour;
export const trendsMonthlyCents = ecosystemPrices.insights.trendsMonthly;

/** The answer as it is kept, or undefined when it doesn't fit its question. */
export function answerFor(q: Question, a: unknown): Answer | undefined {
  if (a === null || a === undefined || a === '' || (Array.isArray(a) && !a.length)) return q.skip ? null : undefined;
  const at = (x: unknown, max: number, min = 0): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) < max;
  if (q.kind === 'task') return at(a, taskAnswers.length) ? a : undefined;
  if (q.kind === 'one') return at(a, q.options.length) ? a : undefined;
  if (q.kind === 'scale') return at(a, register.survey.scale + 1, 1) ? a : undefined;
  if (q.kind === 'several') return Array.isArray(a) && a.every((x) => at(x, q.options.length)) ? [...new Set(a as number[])].sort((x, y) => x - y) : undefined;
  const words = typeof a === 'string' ? a.trim() : '';
  return words && [...words].length <= register.survey.wordsMax ? words : undefined;
}

/** Signs that nobody read the questions. They only ask a person to look; they never refuse by themselves. */
export function answerSigns(questions: readonly Question[], answers: readonly Answer[], seconds: number, minutes: number): Array<'fast' | 'same'> {
  const picks = answers.filter((a, i): a is number => typeof a === 'number' && (questions[i]!.kind === 'one' || questions[i]!.kind === 'scale'));
  return [
    ...(seconds < minutes * 60 * register.taking.fastShare ? (['fast'] as const) : []),
    ...(picks.length >= register.taking.sameFrom && new Set(picks).size === 1 ? (['same'] as const) : []),
  ];
}

export type Total = { kind: QuestionKind; answered: number; /** How many chose each option, or each point of the scale. */ counts: number[]; words: string[] };
/** The totals of each question. Words come sorted by their own letters, so their order says nothing about who or when. */
export function totalsOf(questions: readonly Question[], all: ReadonlyArray<readonly Answer[]>): Total[] {
  return questions.map((q, i) => {
    const given = all.map((a) => a[i] ?? null).filter((a): a is Exclude<Answer, null> => a !== null);
    const counts = Array.from({ length: q.kind === 'scale' ? register.survey.scale : q.kind === 'words' ? 0 : q.kind === 'task' ? taskAnswers.length : q.options.length }, () => 0);
    for (const a of given) for (const x of Array.isArray(a) ? a : typeof a === 'number' ? [a] : []) counts[q.kind === 'scale' ? x - 1 : x]! += 1;
    return { kind: q.kind, answered: given.length, counts, words: given.filter((a): a is string => typeof a === 'string').sort() };
  });
}

/** Where something is going: people now against people before. Null when too few are behind it. */
export function trendLevel(now: number, before: number): TrendLevel | null {
  if (now < register.few) return null;
  if (before < register.few) return 'new';
  const L = register.trends.levels;
  const r = now / before;
  return r >= L.fast ? 'fast' : r >= L.growing ? 'growing' : r >= L.steady ? 'steady' : 'slowing';
}

const IDENTITY = /\b(your|ur) (full |real |last |home |phone |whatsapp |email |e-mail |street |exact )*(name|address|phone|number|whatsapp|email|e-mail|password|pin|passport|id card|date of birth|birthday|employer)\b|where (exactly )?do you (live|work)/i;
const SENSITIVE = /\b(vote[ds]?|voting|elections?|political|politics|president|religio\w*|church|mosque|pray(er|s)?|god|allah|sexual\w*|sex|gay|lesbian|pregnan\w*|hiv|aids|cancer|diabet\w*|depress\w*|mental health|medication|medicines?|disease|illness|disabilit\w*|abortion|drugs?)\b/i;
const UNSAFE = /\b(sign (in|up)|log ?in|register|create an account|your account|password|install|download|pay(ment)?|buy|card details|allow (the )?(camera|microphone|location))\b/i;
/** Words a person at YuhShi should look at with care. English only; the person reads every survey anyway. */
export const surveyFlags = (text: string, kind: SurveyKind = 'survey'): Array<'identity' | 'sensitive' | 'unsafe'> => [...(kind === 'test' && UNSAFE.test(text) ? (['unsafe'] as const) : []), ...(IDENTITY.test(text) ? (['identity'] as const) : []), ...(SENSITIVE.test(text) ? (['sensitive'] as const) : [])];

/** What the checkout is asked for: YuhInsights Trends for one business ("org_…"). */
export const TRENDS = 'trends';
