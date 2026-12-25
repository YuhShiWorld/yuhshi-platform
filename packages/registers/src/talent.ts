import register from '../../../registers/talent.v1.json';
import { briefFlags } from './campaign';
import { work } from './work';

/** Finding talent (registers/talent.v1.json): what a project may say and the words a person at YuhShi should look at. */
export const talent = register;
/** What a business may set aside for one person: the least and the most a YuhWork quote can be. */
export const projectBudget = { min: work.quote.minCents, max: work.quote.maxCents * work.quote.maxStages };

const PERSONAL = /\b(aged?|years? old|under \d\d|over \d\d|males?|females?|men|women|girls?|boys?|gender|married|single|nationality|passport|id card|birth(day|date)?|cv|r[eé]sum[eé]|curriculum vitae|photos? of (you|yourself)|your photo|headshot|good[- ]looking|native[- ]born)\b/i;
const EMPLOYMENT = /\b(full[- ]time|part[- ]time|permanent|salary|employee|employment|internship|probation|office hours|per month|a month)\b/i;
const UNPAID = /\b(unpaid|volunteers?|for free|free (trial|sample|test)|no pay|without pay|for exposure|trial (work|task|day))\b/i;
export type ProjectFlag = 'scams' | 'notAllowed' | 'likes' | 'personal' | 'employment' | 'unpaid';
/** English only, and they never decide by themselves: a person reads every project anyway. */
export const projectFlags = (text: string): ProjectFlag[] => [...briefFlags(text), ...(PERSONAL.test(text) ? (['personal'] as const) : []), ...(EMPLOYMENT.test(text) ? (['employment'] as const) : []), ...(UNPAID.test(text) ? (['unpaid'] as const) : [])];
