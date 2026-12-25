/** YuhOpportunity in the app (registers/opportunity.v1.json): each service's own list turned into one kind of line, and what each line says. */
import type { WordKey, Words } from '@yuhshi/i18n';
import { meet } from '@yuhshi/registers/meet';
import { learn } from '@yuhshi/registers/learn';
import { opportunity as R, type Chance, type ChanceSource, type Why } from '@yuhshi/registers/opportunity';
import { dayWords, usd } from './ads';
import type { Api } from './api';
import { openBrief, postWords, type BriefCard } from './campaign';
import { eventWhen, openEvent, type EventView } from './event-bus';
import { openSurvey, type SurveyCard } from './insights';
import { openCourse, type CourseView } from './learn-bus';
import { languageLabel } from './lists';
import type { Navigate } from './screens/Shell';
import { openProject, projectFacts, type Project } from './talent';
import type { Platform, PrefName } from './platform';
import { requestCreate } from './viewer-bus';
import { kindWords } from './work';

export type Line = Chance & { /** What it is worth or costs, and when. */ facts: string; open: (nav: Navigate) => void };
export type AskedSource = Exclude<ChanceSource, 'missions'>;
type Priced = (cents: number) => string;
type Of<T> = { key: string; line: (w: Words, x: T, price: Priced) => Omit<Line, 'source'>; mine?: (x: T) => boolean };
const says = (...x: Array<string | null | false | undefined>) => x.filter(Boolean).join(' · ');

const READ: { projects: Of<Project>; briefs: Of<BriefCard>; surveys: Of<SurveyCard>; courses: Of<CourseView>; events: Of<EventView> } = {
  projects: { key: 'items', line: (w, p) => ({ id: p.id, title: p.title, lang: p.lang, by: p.business, work: p.category, subject: null, languages: p.languages, facts: says(projectFacts(w, p), p.closesAt && w.t('ins.closes', { day: dayWords(w, p.closesAt.slice(0, 10)) })), open: (nav) => openProject(nav, p.id) }) },
  briefs: { key: 'items', mine: (b) => b.place !== null, line: (w, b) => ({ id: b.id, title: b.title, lang: b.lang, by: b.brand, work: null, subject: null, languages: b.languages, facts: says(w.t('work.youGet', { price: usd(w, b.youGetCents) }), postWords(w, b.post), w.t('camp.by', { day: dayWords(w, b.applyBy) })), open: (nav) => openBrief(nav, b.id) }) },
  surveys: { key: 'items', line: (w, s) => ({ id: s.id, title: s.title, lang: s.lang, by: s.business, work: null, subject: null, languages: [s.lang], facts: says(w.t('sur.youGet', { price: usd(w, s.payCents) }), w.tn('ins.minutesN', s.minutes, { count: w.number(s.minutes) }), w.t('ins.closes', { day: dayWords(w, s.closesAt.slice(0, 10)) })), open: (nav) => openSurvey(nav, s.id) }) },
  courses: { key: 'courses', mine: (c) => c.joined || c.youTeach || c.bought === true, line: (w, c, price) => ({ id: c.id, title: c.title, lang: c.language, by: c.teacher?.displayName ?? c.teacher?.username ?? null, work: null, subject: c.subject, languages: c.language ? [c.language] : [], facts: says(c.priceCents ? price(c.priceCents) : w.t('learn.free'), w.t(`learn.subject.${c.subject}` as WordKey), w.tn('learn.lessons', c.lessonCount)), open: (nav) => openCourse(nav, c.id) }) },
  events: { key: 'events', mine: (e) => e.youAreHost || e.youAreGoing || e.full || e.cancelled, line: (w, e, price) => ({ id: e.id, title: e.title, lang: e.language, by: e.host?.displayName ?? e.host?.username ?? null, work: null, subject: null, languages: e.language ? [e.language] : [], facts: says(e.priceCents ? w.t('tickets.card', { price: price(e.priceCents) }) : w.t('learn.free'), e.live ? w.t('events.liveNow') : eventWhen(w, e.startsAt)), open: (nav) => openEvent(nav, e.id) }) },
};
export const askedSources = Object.keys(READ) as AskedSource[];

/** One service's list. Null: it couldn't be asked right now. */
export async function linesFrom(api: Api, w: Words, price: Priced, s: AskedSource): Promise<Line[] | null> {
  const r = await api.get<Record<string, unknown>>(R.sources[s].from);
  if (!r.ok) return null;
  const { key, line, mine } = READ[s] as Of<unknown>;
  // What they already do, host or bought isn't new to them.
  return ((r.data[key] ?? []) as unknown[]).filter((x) => !mine?.(x)).slice(0, R.each).map((x) => ({ ...line(w, x, price), source: s }));
}
/** YuhMissions are in the app already, so they show without a connection too. */
export const missionLines = (w: Words): Line[] =>
  meet.missions.list.map((m) => ({ id: `mission:${m.id}`, source: 'missions' as const, title: w.t(`mission.${m.id}` as WordKey), lang: null, by: null, work: null, subject: null, languages: [], facts: w.t(`mission.${m.id}.what` as WordKey), open: () => requestCreate('glints', m.topic) }));

/** "Because you chose Cooking." Null: there is nothing special to say. */
export function whyWords(w: Words, l: Chance & { why: Why }, languages: readonly string[]): string | null {
  if (l.why === 'work') return w.t('opp.why.chosen', { what: kindWords(w, l.work!) });
  if (l.why === 'service') return w.t('opp.why.service', { what: kindWords(w, l.work!) });
  if (l.why === 'subject') return w.t('opp.why.chosen', { what: w.t(`learn.subject.${l.subject}` as WordKey) });
  if (l.why === 'language') return w.t('opp.why.language', { language: languageLabel(l.languages.find((x) => languages.includes(x))!, w.lang) });
  return null;
}
export const subjects: readonly string[] = learn.subjects;

/** What someone looks for, on this device only (storage item yuh_opportunity), and only for the person it belongs to. */
export type Mine = { work?: string[]; subjects?: string[]; fits?: boolean; no?: string[] };
const KEY = 'yuh_opportunity' as PrefName;
export function readMine(prefs: Platform['prefs'], me: string | undefined): Mine {
  try {
    const k = JSON.parse(prefs.get(KEY) ?? 'null') as (Mine & { me: string }) | null;
    if (k && me && k.me === me) return { work: k.work ?? [], subjects: k.subjects ?? [], fits: k.fits !== false, no: k.no ?? [] };
  } catch {
    // A damaged value starts again.
  }
  return {};
}
export function keepMine(prefs: Platform['prefs'], me: string | undefined, mine: Mine): void {
  if (me) prefs.set(KEY, JSON.stringify({ me, ...mine }));
}
