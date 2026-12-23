// YuhSupport, the Help centre and live help (registers/support.v1.json; build session M1).
import register from '../../../registers/support.v1.json';
import { assist, assistFind, type AssistFact, type AssistWords } from './assist';
import { findMatches } from './find';

export const support = register;
export type SupportTopic = string;
export const isTopic = (x: unknown): x is SupportTopic => typeof x === 'string' && support.topics.includes(x);
export type CaseState = 'open' | 'answered' | 'closed';

const facts = new Map(assist.facts.map((f) => [f.id, f]));
/** The Help centre's answers, in their groups. */
export const helpGroups: Array<{ id: string; facts: AssistFact[] }> = support.helpCentre.groups.map((g) => ({ id: g.id, facts: g.facts.map((id) => facts.get(id)!) }));

/** What the Help centre finds: titles by the one search rule, then answers that fit a question. */
export function helpFind(query: string, w: AssistWords): AssistFact[] {
  const here = helpGroups.flatMap((g) => g.facts);
  const titles = findMatches(here, query, { name: (f) => w(`assist.q.${f.id}`) });
  return [...new Set([...titles, ...assistFind(query, w).filter((f) => here.includes(f))])];
}
