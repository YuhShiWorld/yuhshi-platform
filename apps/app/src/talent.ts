/** Finding talent in the app (registers/talent.v1.json): what the server sends, what is open, and its words. */
import { idPrefixes, isId } from '@yuhshi/contracts';
import type { WordKey, Words } from '@yuhshi/i18n';
import { usd } from './ads';
import type { SurveyState } from './insights';
import { languageLabel } from './lists';
import type { Navigate } from './screens/Shell';
import { isolate } from './text-breaks';
import { keepsThing, oneThing, severalThings } from './thing-address';
import { kindWords, type WorkPerson } from './work';

export type Project = { id: string; business: string; title: string; brief: string; lang: string; category: string; languages: string[]; people: number; budget: number; wantedDays: number | null; closesAt: string | null };
export type AnswerState = 'sent' | 'asked' | 'no' | 'closed' | 'withdrawn';
export type MyAnswer = { id: string; projectId: string; title: string; business: string; category: string; state: AnswerState; jobId: string | null; words: string; at: string };
export type ProjectPage = Project & { answer: MyAnswer | null; cannot: 'closed' | 'own' | 'age' | 'service' | 'full' | null; services: Array<{ id: string; title: string; category: string }> };
export type TeamProject = Project & { orgId: string; openDays: number; state: 'draft' | 'team' | 'declined' | 'open' | 'closed'; reason: string | null; note: string | null; missing: string[]; isNew: boolean };
export type GivenAnswer = { id: string; state: AnswerState; person: WorkPerson | null; words: string; isNew: boolean; serviceId: string | null; service: string | null; from: number | null; jobId: string | null };
export type TalentHome = { orgId: string; name: string; projects: TeamProject[]; tests: Array<{ id: string; title: string; state: SurveyState; closesAt: string | null }> };

let org: string | null = null;
let project: string | null = null;
const orgPart = [idPrefixes.org, () => org, (id: string) => (org = id)] as const;
keepsThing('business.talent', severalThings({ org: orgPart }));
keepsThing('business.project', severalThings({ id: [idPrefixes.talentProject, () => project, (id) => (project = id)], org: orgPart }));
keepsThing(['business.answers', 'discover.project'], oneThing(idPrefixes.talentProject, () => project, (id) => (project = id)));
export const talentOrg = () => org;
export const chosenProject = () => project;
export const keepProject = (id: string | null): void => void (project = id);
/** A business's projects and user tests. Null: the one this person looks after. */
export function openTalent(nav: Navigate, orgId: string | null): void {
  org = orgId;
  nav.open('business.talent');
}
export function editProject(nav: Navigate, orgId: string, id: string | null): void {
  org = orgId;
  project = id;
  nav.open('business.project');
}
export function openAnswers(nav: Navigate, id: string): void {
  project = id;
  nav.open('business.answers');
}
/** One project, for someone who may answer it. */
export function openProject(nav: Navigate, id: string): void {
  project = id;
  nav.open('discover.project');
}
/** From a notice: a business's project opens with its answers, someone's own answer among the projects. */
export function openProjectNews(nav: Navigate, subject: string): void {
  const id = subject.split(':')[0]!;
  if (isId(id, 'talentProject')) openAnswers(nav, id);
  else nav.open('discover.projects');
}

export const talentProblem = (w: Words, r: { ok: boolean; kind?: string; message?: string | null }) => (r.ok ? null : r.kind === 'offline' ? w.t('talent.offline') : (r.message ?? w.t('common.somethingWrong')));
/** "$120 for one person · Design · 2 people". */
export const projectFacts = (w: Words, p: Project) => [w.t('talent.budgetFor', { price: usd(w, p.budget) }), kindWords(w, p.category), w.tn('ins.peopleN', p.people, { count: w.number(p.people) })].join(' · ');
export const projectState = (w: Words, p: Pick<TeamProject, 'state'>) => w.t(`ins.state.${p.state}`);
export const answerState = (w: Words, s: AnswerState) => w.t(`talent.is.${s}` as WordKey);
export const languageWords = (w: Words, codes: string[]) => (codes.length ? codes.map((l) => isolate(languageLabel(l, w.lang))).join(', ') : w.t('camp.anyLanguage'));
