// Spin the World and the world quiz (registers/world-games.v1.json; Master Blueprint L23): made on the device, nothing kept.
import register from '../../../registers/world-games.v1.json';
import placesRegister from '../../../registers/places.v1.json';
import notes from '../../../registers/culture-notes.v1.json';

export const worldGames = register;
type Place = { code: string; kind: string; languages: string[]; phoneCode: string | null; timeZones: string[]; sensitive: boolean };
const PLACES = placesRegister.places as unknown as Place[];
const GREETINGS = notes.greetings.byLanguage as Record<string, readonly string[]>;
type Random = () => number;

function shuffled<T>(list: readonly T[], random: Random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** A pile of every place in a random order; when it is empty a new one is shuffled, never starting with the last place. */
export function spinner(random: Random): () => string {
  let pile: string[] = [];
  let last = '';
  return () => {
    if (!pile.length) {
      pile = shuffled(PLACES.map((p) => p.code), random);
      if (pile[pile.length - 1] === last) pile.unshift(pile.pop()!);
    }
    last = pile.pop()!;
    return last;
  };
}

/** A place's own greeting for the morning, in one of its languages YuhShi has greetings for; null where there is none. */
export function greetingOf(code: string): { lang: string; words: string } | null {
  const lang = PLACES.find((p) => p.code === code)?.languages.find((l) => l !== 'en' && GREETINGS[l]);
  return lang ? { lang, words: GREETINGS[lang]![0]! } : null;
}

/** `ask`: the flag's place, the phone code, the greeting's words or the time zone. `choices` are place codes, or languages for a greeting. */
export type QuizQuestion = { kind: 'flag' | 'phone' | 'greeting' | 'time'; ask: string; answer: string; choices: string[] };

const clocks = new Map<string, Intl.DateTimeFormat>();
/** How far a zone is from UTC at a moment, in minutes. */
export function offsetOf(zone: string, at: Date): number {
  // Making a formatter is slow on small phones: each zone's is made once.
  let clock = clocks.get(zone);
  if (!clock) clocks.set(zone, (clock = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })));
  const p = Object.fromEntries(clock.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000);
}

/** Places the quiz asks about: countries, without the few whose status people disagree on; Spin the World has them all. */
const ASKED = PLACES.filter((p) => p.kind === 'country' && !p.sensitive);
/** A phone code only one place has (+1 and +7 are shared). */
const ownCode = (p: Place) => !!p.phoneCode && PLACES.filter((o) => o.phoneCode === p.phoneCode).length === 1;
const alike = (a: string, b: string) => register.quiz.lookAlikeFlags.some((g) => g.includes(a) && g.includes(b));

function question(kind: QuizQuestion['kind'], now: Date, random: Random, used: Set<string>, reads: string): QuizQuestion | null {
  const n = register.quiz.choices - 1;
  const countries = shuffled(ASKED, random);
  const answer = countries.find((p) => !used.has(p.code) && (kind === 'phone' ? ownCode(p) : kind === 'time' ? p.timeZones.length === 1 : true));
  if (kind === 'greeting') {
    const lang = shuffled(Object.keys(GREETINGS).filter((l) => l !== 'en' && l !== reads && !used.has(l)), random)[0];
    if (!lang) return null;
    const words = GREETINGS[lang]![0]!;
    const others = shuffled(Object.keys(GREETINGS).filter((l) => l !== lang && l !== 'en' && GREETINGS[l]![0] !== words), random).slice(0, n);
    return { kind, ask: words, answer: lang, choices: shuffled([lang, ...others], random) };
  }
  if (!answer) return null;
  const at = kind === 'time' ? offsetOf(answer.timeZones[0]!, now) : 0;
  const fits = (p: Place) => {
    if (p.code === answer.code) return false;
    if (kind === 'flag') return !alike(p.code, answer.code);
    if (kind === 'phone') return !!p.phoneCode && p.phoneCode !== answer.phoneCode;
    // At least two hours apart in every zone the other country has, so only one answer can be right.
    return p.timeZones.length > 0 && p.timeZones.every((z) => Math.abs(offsetOf(z, now) - at) >= 120);
  };
  const others: Place[] = [];
  for (const p of countries) if (others.length < n && fits(p)) others.push(p);
  if (others.length < n) return null;
  return { kind, ask: kind === 'flag' ? answer.code : kind === 'phone' ? answer.phoneCode! : answer.timeZones[0]!, answer: answer.code, choices: shuffled([answer.code, ...others.map((p) => p.code)], random) };
}

/** One question of a kind, for a room (registers/live-moments.v1.json games): never about a place or language already asked. */
export const oneQuestion = (kind: QuizQuestion['kind'], now: Date, random: Random, used: ReadonlySet<string>): QuizQuestion | null => question(kind, now, random, new Set(used), 'en');

/** A place to guess from clues, with others that differ from it in every clue: the time, the phone code and the flag. */
export function placeToGuess(now: Date, random: Random, used: ReadonlySet<string>, count: number): { answer: Place; choices: string[] } | null {
  const all = shuffled(ASKED.filter((p) => p.timeZones.length === 1 && ownCode(p)), random);
  const answer = all.find((p) => !used.has(p.code));
  if (!answer) return null;
  const at = offsetOf(answer.timeZones[0]!, now);
  const others = all.filter((p) => p !== answer && !alike(p.code, answer.code) && Math.abs(offsetOf(p.timeZones[0]!, now) - at) >= 120).slice(0, count - 1);
  return others.length < count - 1 ? null : { answer, choices: shuffled([answer.code, ...others.map((p) => p.code)], random) };
}

/** One round: every kind of question once before any comes again, no place or language asked twice, and never the reader's own language. */
export function quizRound(now: Date, random: Random, reads = 'en'): QuizQuestion[] {
  const out: QuizQuestion[] = [];
  const used = new Set<string>();
  let kinds: QuizQuestion['kind'][] = [];
  for (let tries = 0; out.length < register.quiz.questions && tries < 60; tries++) {
    if (!kinds.length) kinds = shuffled(register.quiz.kinds as QuizQuestion['kind'][], random);
    const q = question(kinds.pop()!, now, random, used, reads);
    if (!q) continue;
    used.add(q.answer);
    out.push(q);
  }
  return out;
}
