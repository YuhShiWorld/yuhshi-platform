/** First meetings (registers/meeting.v1.json): the Welcome Window, video by mutual yes, the review of new people's first YuhShis, and comfort choices. */
import register from '../../../registers/meeting.v1.json';

export const meeting = register;
export const isNewHere = (finished: number): boolean => finished < register.newUntil.finished;

/** `open`: a video can be sent. `new`: not yet, one of the two is in the Welcome Window. The rest: who has said yes so far. */
export type VideoStep = 'open' | 'new' | 'ask' | 'waiting' | 'asked';
export function videoStep(p: { connected: boolean; finished: readonly [number, number]; mine: boolean; theirs: boolean }): VideoStep {
  if (p.connected) return 'open';
  if (p.finished.some(isNewHere)) return 'new';
  return p.mine && p.theirs ? 'open' : p.mine ? 'waiting' : p.theirs ? 'asked' : 'ask';
}

export type Comfort = { cover: boolean; modest: boolean; sameGender: boolean; skip: string[] };
export const NO_COMFORT: Comfort = { cover: false, modest: false, sameGender: false, skip: [] };
export const comfortOf = (v: unknown): Comfort => {
  const c = (typeof v === 'string' ? JSON.parse(v) : (v ?? {})) as Partial<Comfort>;
  return { cover: c.cover === true, modest: c.modest === true, sameGender: c.sameGender === true, skip: Array.isArray(c.skip) ? c.skip.filter((x) => typeof x === 'string') : [] };
};
const GENDERS = new Set(register.comfort.sameGender.choices);
/** Whether two people may be matched, by each one's private choices. `on`: same gender is open where that person lives. */
export function comfortFits(a: { comfort: Comfort; gender: string | null; on: boolean; prompt: string | null }, b: typeof a): boolean {
  const same = a.gender !== null && GENDERS.has(a.gender) && a.gender === b.gender;
  if (((a.comfort.sameGender && a.on) || (b.comfort.sameGender && b.on)) && !same) return false;
  return !(b.prompt && a.comfort.skip.includes(b.prompt)) && !(a.prompt && b.comfort.skip.includes(a.prompt));
}
