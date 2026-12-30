/**
 * What follows after a broken rule (registers/violations.v1.json; owner, 2026-12-29: "same facebook style"): worked out
 * from the count, the same for everyone, by the server, the Console and the app alike.
 */
import register from '../../../registers/violations.v1.json';

export const violations = register;
export type Track = keyof typeof register.tracks;
export type Feature = keyof typeof register.features;
export type ViolationOutcome = 'warning' | 'limit' | 'suspension' | 'removal';
type Step = { from: number; outcome: string; days: number | null; limits: string[] };
type RuleHow = { how: string; limits?: string[]; days?: number };

export const TRACKS = Object.keys(register.tracks) as Track[];
export const FEATURES = (Object.keys(register.features) as Feature[]).sort();
export const isFeature = (v: unknown): v is Feature => typeof v === 'string' && v in register.features;
export const stepsOf = (track: Track): Step[] => register.tracks[track].steps as Step[];
export const ruleHow = (rule: string): RuleHow => (register.rules as Record<string, RuleHow>)[rule] ?? { how: 'counts' };
/** The part of YuhShi a thing belongs to: what is switched off first when it breaks a rule. */
export const featureOf = (what: string): Feature => ((register.featureOf as Record<string, string>)[what] ?? 'messages') as Feature;
/** Which count a violation belongs to: a business's ads and copyright always on their own, selling on its own, everything else together. */
export const trackFor = (what: string, rule: string): Track => 
  what === 'ad' ? 'ads' : rule === 'intellectual-property' ? 'copyright' : (((register.trackOf as Record<string, string>)[what] ?? 'community') as Track);

export type Consequence = {
  outcome: ViolationOutcome;
  /** Null: until an appeal or a person ends it. */
  days: number | null;
  /** What is switched off; empty with a warning, null when it is the whole account. */
  limits: Feature[] | null;
  /** A serious rule switches its own things off from the first time, for its own time. */
  more: { limits: Feature[]; days: number } | null;
  /** Closing the account is asked of a second person; until then it is paused. */
  closing: boolean;
};

const stepFor = (track: Track, number: number): Step => stepsOf(track).filter((s) => s.from <= number).at(-1)!;

/** What the violation with this number brings. `what`: the kind of thing it was. */
export function consequence(o: { track: Track; number: number; rule: string; what: string }): Consequence {
  const how = ruleHow(o.rule);
  const step = stepFor(o.track, o.number);
  if (how.how === 'close' || step.outcome === 'removal') return { outcome: 'suspension', days: register.closingAfterDays, limits: null, more: null, closing: true };
  const limits = [...new Set(step.limits.map((l) => (l === 'here' ? featureOf(o.what) : l)))].filter(isFeature).sort();
  const days = step.days;
  if (how.how !== 'serious') return { outcome: step.outcome as ViolationOutcome, days, limits, more: null, closing: false };
  // A business's ads switch off its ads, never what its owner does as a person.
  const own = (how.limits ?? []).filter(isFeature).filter((f) => o.track !== 'ads' || f === 'ads');
  // A first serious violation is never only a warning: its own things are off at once.
  if (step.outcome === 'warning') return { outcome: 'limit', days: how.days!, limits: own, more: null, closing: false };
  // What the step already switches off for at least as long is not said twice.
  const left = own.filter((f) => !limits.includes(f) || (days !== null && days < how.days!));
  return { outcome: 'limit', days, limits, more: left.length ? { limits: left, days: how.days! } : null, closing: false };
}

/** A count's steps in order for people to read: what comes at which number. Neighbours that bring the same are one line. */
export const ladder = (track: Track): Array<{ from: number; to: number | null; outcome: string; days: number | null; limits: string[] }> =>
  stepsOf(track).map((s, i, all) => ({ ...s, to: all[i + 1] ? all[i + 1]!.from - 1 : null }));

export type Standing = 'good' | 'warned' | 'limited' | 'risk' | 'paused' | 'closed';
/** One word for how an account stands, from what is running now and the counts. */
export function standing(o: { closed: boolean; paused: boolean; limited: boolean; counts: Partial<Record<Track, number>> }): Standing {
  if (o.closed) return 'closed';
  if (o.paused) return 'paused';
  const near = TRACKS.some((t) => {
    const n = o.counts[t] ?? 0;
    const last = stepsOf(t).at(-1)!;
    return n > 0 && n + 1 >= last.from;
  });
  if (near) return 'risk';
  if (o.limited) return 'limited';
  return TRACKS.some((t) => (o.counts[t] ?? 0) > 0) ? 'warned' : 'good';
}

// ---- A whole YuhSpace (spaces in the register): a count of its own, apart from the people in it ----

export type SpaceLimit = keyof typeof register.spaces.limits;
export type SpaceWhy = keyof typeof register.spaces.counts;
export type SpaceConsequence = { outcome: ViolationOutcome; days: number | null; limits: SpaceLimit[]; closing: boolean };
export const SPACE_LIMITS = (Object.keys(register.spaces.limits) as SpaceLimit[]).sort();
export const isSpaceLimit = (v: unknown): v is SpaceLimit => typeof v === 'string' && v in register.spaces.limits;
export const spaceSteps = (): Step[] => register.spaces.steps as Step[];

/** What the violation with this number brings a YuhSpace. A member's words never bring the serious steps. */
export function spaceConsequence(o: { number: number; rule: string; why: SpaceWhy }): SpaceConsequence {
  const S = register.spaces;
  const own = S.serious.only.includes(o.why);
  const how = ruleHow(o.rule).how;
  const step = spaceSteps().filter((s) => s.from <= o.number).at(-1)!;
  if (step.outcome === 'removal' || (own && how === 'close')) return { outcome: 'suspension', days: register.closingAfterDays, limits: S.pausedLimits.filter(isSpaceLimit), closing: true };
  const limits = new Set([...step.limits, ...(own && how === 'serious' ? S.serious.limits : [])].filter(isSpaceLimit));
  const days = own && how === 'serious' ? Math.max(step.days ?? 0, S.serious.days) : (step.days ?? 0);
  return { outcome: limits.size ? 'limit' : 'warning', days, limits: [...limits].sort(), closing: false };
}
/** How a YuhSpace stands, in one word. */
export const spaceStanding = (o: { closed: boolean; paused: boolean; limited: boolean; count: number }): Standing =>
  o.closed ? 'closed' : o.paused ? 'paused' : o.count + 1 >= spaceSteps().at(-1)!.from ? 'risk' : o.limited ? 'limited' : o.count ? 'warned' : 'good';
