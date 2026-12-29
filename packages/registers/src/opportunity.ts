import register from '../../../registers/opportunity.v1.json';

/** YuhOpportunity (registers/opportunity.v1.json): what fits someone, worked out on their own device from what they gave themselves. */
export const opportunity = register;
export type ChanceSource = keyof typeof register.sources;
export type ChanceLabel = keyof typeof register.labels;
export const chanceSources = Object.keys(register.sources) as ChanceSource[];
export const chanceLabels = Object.keys(register.labels) as ChanceLabel[];
export const labelOf = (s: ChanceSource): ChanceLabel => register.sources[s].label as ChanceLabel;

export type Chance = {
  id: string; source: ChanceSource; title: string; /** The language its words are written in. */ lang: string | null; by: string | null;
  /** The kind of YuhWork, or the subject of a YuhShi Course. */
  work: string | null; subject: string | null;
  /** The languages it needs or is in; empty: any. */
  languages: string[];
};
export type Wanted = { work: readonly string[]; subjects: readonly string[]; /** Kinds of work they offer on YuhWork already. */ offers: readonly string[]; languages: readonly string[] };
export type Why = 'work' | 'service' | 'subject' | 'language' | null;

/** The best reason it fits, and how well. Being in a language someone speaks alone is the smallest one. */
export function fitOf(c: Chance, m: Wanted): { points: number; why: Why } {
  const P = register.points;
  const language = c.languages.some((l) => m.languages.includes(l)) ? P.language : 0;
  const why: Why = c.work && m.work.includes(c.work) ? 'work' : c.work && m.offers.includes(c.work) ? 'service' : c.subject && m.subjects.includes(c.subject) ? 'subject' : language ? 'language' : null;
  return { why, points: language + (why && why !== 'language' ? P[why] : 0) };
}

/** What shows, in order. The kinds take turns, each giving its best first; `fits` off: nothing about the person is used. */
export function arrange<T extends Chance>(all: readonly T[], m: Wanted, o: { fits: boolean; label: ChanceLabel | null; hidden: readonly string[] }): Array<T & { why: Why }> {
  const kept = all.filter((c) => !o.hidden.includes(c.id) && (!o.label || labelOf(c.source) === o.label));
  const rows = new Map<ChanceSource, Array<{ c: T; points: number; why: Why }>>();
  for (const c of kept) {
    const f = o.fits ? fitOf(c, m) : { points: 0, why: null };
    rows.set(c.source, [...(rows.get(c.source) ?? []), { c, ...f }]);
  }
  // Sorting keeps the service's own order between equals.
  const turns = chanceSources.filter((s) => rows.has(s)).map((s) => rows.get(s)!.sort((a, b) => b.points - a.points));
  if (o.fits) turns.sort((a, b) => b[0]!.points - a[0]!.points);
  const out: Array<T & { why: Why }> = [];
  for (let i = 0; turns.some((t) => t.length > i); i++) for (const t of turns) if (t[i]) out.push({ ...t[i]!.c, why: t[i]!.why });
  return out;
}
