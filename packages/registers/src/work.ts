// YuhWork (registers/work.v1.json): its categories, what a quote may say, and what a seller keeps. Its own entry point,
// so the app's first download stays small.
import { creatorShares } from '@yuhshi/contracts';
import workRegister from '../../../registers/work.v1.json';
import { market } from './market';

export const work = workRegister;
export const workCategories = workRegister.categories.map((c) => c.id);
export const isWorkCategory = (id: unknown): id is string => typeof id === 'string' && workCategories.includes(id);
export const workFileTypes: string[] = [...new Set(workRegister.delivery.fileKinds.flatMap((k) => market.files.types[k as keyof typeof market.files.types]))];

export type QuoteStage = { title: string; what: string; amount: number; days: number; revisions: number };
export type QuoteProblem = { stage: number; field: 'stages' | 'title' | 'amount' | 'days' | 'revisions' | 'what'; why: 'none' | 'many' | 'missing' | 'long' | 'low' | 'high' | 'number' };
/** What is wrong with a quote, or null. The app and the server ask the same question. */
export function quoteProblem(stages: readonly QuoteStage[]): QuoteProblem | null {
  const Q = workRegister.quote;
  if (!stages.length) return { stage: 0, field: 'stages', why: 'none' };
  if (stages.length > Q.maxStages) return { stage: 0, field: 'stages', why: 'many' };
  for (const [i, s] of stages.entries()) {
    const no = (field: QuoteProblem['field'], why: QuoteProblem['why']) => ({ stage: i, field, why });
    // One stage needs no name of its own; several do, so each says what it is.
    if (stages.length > 1 && s.title.trim().length < 2) return no('title', 'missing');
    if (s.title.length > Q.stageTitleMax) return no('title', 'long');
    if (s.what.length > Q.stageWhatMax) return no('what', 'long');
    if (!Number.isInteger(s.amount) || s.amount < Q.minCents) return no('amount', 'low');
    if (s.amount > Q.maxCents) return no('amount', 'high');
    if (!Number.isInteger(s.days) || s.days < Q.daysMin || s.days > Q.daysMax) return no('days', 'number');
    if (!Number.isInteger(s.revisions) || s.revisions < 0 || s.revisions > Q.revisionsMax) return no('revisions', 'number');
  }
  return null;
}
/** The seller's part, in whole cents, by their YuhPass (87 to 90%; YuhOrg seats count as Free until they have a plan of their own). */
export const workShare = (plan: string): number => creatorShares.work[plan as keyof typeof creatorShares.work] ?? creatorShares.work.free;
export function workKept(cents: number, plan: string): number {
  return Math.floor((cents * Math.round(workShare(plan) * 100)) / 100);
}
/** Days for one round of changes: half of the stage's own, between 2 and 7. */
export const changeDays = (days: number): number => Math.min(workRegister.delivery.changeDays.max, Math.max(workRegister.delivery.changeDays.min, Math.ceil(days * workRegister.delivery.changeDays.share)));
