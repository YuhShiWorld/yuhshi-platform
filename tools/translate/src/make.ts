import { CRUCIAL, testTranslations, type Failure, type Glossary, type Records, type TranslationRecord } from '@yuhshi/i18n';
import tool from '../../../registers/translate-tool.v1.json';
import type { Ask, Engine, Meaning } from './engines';

/**
 * Writes one language (language system L5). Every text gets two independent passes, crucial ones three; each pass goes
 * back to English through another engine, and only the English is compared. A text is kept only when it passes every
 * check by itself; otherwise the writer hears what was wrong and tries again. What still fails is said, never hidden.
 */
export interface Made {
  pack: Record<string, string>;
  records: Record<string, TranslationRecord>;
  /** Texts no engine could write well enough, with what is wrong. */
  open: Failure[];
}
export interface MakeOptions {
  lang: string;
  source: Readonly<Record<string, string>>;
  engines: readonly Engine[];
  meaning: Meaning;
  /** What was made before: a text whose English hasn't changed and that passes stays as it is. */
  before?: { pack: Record<string, string>; records: Records };
  /** Words already written another way: they are tried first, as one of the passes. */
  draft?: Readonly<Record<string, string>>;
  glossary?: Glossary;
  progress?: (done: number, all: number) => void;
}

const PLURAL = /^(.*)\.(zero|one|two|few|many|other)$/;
/** A number this language counts with `form`, or null when it never does with whole numbers. */
function sample(rules: Intl.PluralRules, form: string): number | null {
  for (const n of [1, 2, 3, 5, 0, 6, 11, 21, 100, 1_000_000]) if (rules.select(n) === form) return n;
  for (let n = 0; n <= 1000; n++) if (rules.select(n) === form) return n;
  return null;
}

interface Job {
  key: string;
  en: string;
  /** What the engines get: for a plural form, the English with a number of that form in it. */
  ask: string;
  count: string | null;
}
/** Every text this language needs: its own plural forms in place of English's two. */
export function jobsFor(lang: string, source: Readonly<Record<string, string>>): Job[] {
  const rules = new Intl.PluralRules(lang);
  const forms = rules.resolvedOptions().pluralCategories;
  const jobs: Job[] = [];
  for (const [key, en] of Object.entries(source)) {
    const m = PLURAL.exec(key);
    if (!m || !(`${m[1]}.one` in source && `${m[1]}.other` in source)) {
      jobs.push({ key, en, ask: en, count: null });
      continue;
    }
    if (m[2] !== 'other') continue;
    for (const form of forms) {
      const from = form === 'one' ? source[`${m[1]}.one`]! : en;
      const n = sample(rules, form);
      const holder = from.includes('{count}') ? '{count}' : from.includes('{n}') ? '{n}' : null;
      jobs.push({ key: `${m[1]}.${form}`, en: from, ask: holder && n !== null ? from.replace(holder, String(n)) : from, count: holder && n !== null ? `${n}|${holder}` : null });
    }
  }
  return jobs;
}
/** The number in a translated plural form becomes the placeholder again; written as a word, it stays a word. */
export function countBack(text: string, count: string | null): string {
  if (!count) return text;
  const [n, holder] = count.split('|') as [string, string];
  const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966)).replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
  const plain = digits(text);
  const spaced = Number(n) >= 1000 ? n.replace(/\B(?=(\d{3})+$)/g, '[ .,\\u00a0\\u202f]?') : n;
  const m = new RegExp(`(?<!\\d)${spaced}(?!\\d)`).exec(plain);
  return m ? text.slice(0, m.index) + holder + text.slice(m.index + m[0].length) : text;
}

const noteFor = (key: string): string | undefined =>
  Object.entries(tool.context.notes).filter(([start]) => key.startsWith(start)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
const roomFor = (key: string, en: string) => (key.endsWith('.plain') ? 40 : Math.floor(Math.max([...en].length * 2.2, [...en].length + 25)));

function* batches<T extends { ask: string }>(jobs: readonly T[]): Generator<T[]> {
  let now: T[] = [];
  let letters = 0;
  for (const j of jobs) {
    if (now.length && (now.length >= tool.batch.texts || letters + j.ask.length > tool.batch.characters)) {
      yield now;
      now = [];
      letters = 0;
    }
    now.push(j);
    letters += j.ask.length;
  }
  if (now.length) yield now;
}

/** What is wrong with one text, by the same checks the whole language has to pass. */
function wrongWith(lang: string, job: Job, record: TranslationRecord, glossary: Glossary | undefined): Failure[] {
  return testTranslations(lang, { [job.key]: record.text }, { [job.key]: job.en }, { [job.key]: record }, glossary).failures;
}

export async function makeLanguage(o: MakeOptions): Promise<Made> {
  const { lang, meaning } = o;
  const able = o.engines.filter((e) => e.covers(lang));
  if (able.length < 2) throw new Error(`${lang} needs two engines that know it; ${able.length ? `only ${able[0]!.id} does` : 'none does'}`);
  const jobs = jobsFor(lang, o.source);
  const out: Made = { pack: {}, records: {}, open: [] };
  const todo: Job[] = [];
  for (const j of jobs) {
    const r = o.before?.records[j.key];
    if (r && r.en === j.en && r.text === o.before!.pack[j.key] && !wrongWith(lang, j, r, o.glossary).length) {
      out.pack[j.key] = r.text;
      out.records[j.key] = r;
    } else todo.push(j);
  }
  let done = jobs.length - todo.length;
  o.progress?.(done, jobs.length);
  for (const batch of batches(todo)) {
    let left = batch.map((job) => ({ job, wrong: undefined as string | undefined, best: null as { r: TranslationRecord; bad: Failure[] } | null }));
    for (let round = 0; round < tool.tries && left.length; round++) {
      const crucial = left.some((x) => CRUCIAL.test(x.job.key));
      // The first pass is the writer's or the best there is; the second always another engine's; crucial texts get a third.
      const asks: Ask[] = left.map(({ job, wrong }) => ({ key: job.key, text: job.ask, room: roomFor(job.key, job.en), ...(noteFor(job.key) ? { note: noteFor(job.key)! } : {}), ...(wrong ? { wrong } : {}) }));
      const passes: { by: string; texts: string[] }[] = [];
      if (round === 0 && o.draft && left.every((x) => o.draft![x.job.key] !== undefined)) passes.push({ by: 'draft', texts: left.map((x) => fillCount(o.draft![x.job.key]!, x.job.count)) });
      for (const e of able) {
        if (passes.length >= (crucial ? 3 : 2)) break;
        passes.push({ by: e.id, texts: await e.translate(asks, 'en', lang) });
      }
      const third = able.length === 2 && crucial && passes.length < 3;
      // With two engines only, the writer's second go at a crucial text is the third pass.
      if (third) passes.push({ by: `${able[0]!.id}-again`, texts: await able[0]!.translate(asks.map((a) => ({ ...a, note: `${a.note ?? ''} Written once more, on its own.`.trim() })), 'en', lang) });
      // Back to English by an engine that didn't write it.
      const back: string[][] = [];
      for (const p of passes) {
        const e = able.find((x) => !p.by.startsWith(x.id)) ?? able[0]!;
        back.push(await e.translate(p.texts.map((text, n) => ({ key: left[n]!.job.key, text })), lang, 'en'));
      }
      const next: typeof left = [];
      for (const [n, x] of left.entries()) {
        const mine = CRUCIAL.test(x.job.key) ? passes.length : 2;
        const scores = await meaning.alike(back.slice(0, mine).map((b) => [x.job.ask, b[n]!] as const));
        const between: [number, number][] = [];
        for (let a = 0; a < mine; a++) for (let b = a + 1; b < mine; b++) between.push([a, b]);
        const agree = await meaning.alike(between.map(([a, b]) => [back[a]![n]!, back[b]![n]!] as const));
        for (let a = 0; a < mine; a++) {
          const text = countBack(passes[a]!.texts[n]!, x.job.count);
          const near = between.map((p, i) => ({ p, s: agree[i]! })).filter(({ p }) => p.includes(a));
          const top = [...near].sort((p, q) => q.s - p.s)[0]!;
          const other = top.p[0] === a ? top.p[1] : top.p[0];
          const r: TranslationRecord = {
            en: x.job.en, text, back: back[a]![n]!, backScore: scores[a]!, passA: text, passB: countBack(passes[other]!.texts[n]!, x.job.count),
            // All of a crucial text's passes have to agree, so its weakest counts.
            agree: CRUCIAL.test(x.job.key) ? Math.min(...near.map((v) => v.s)) : top.s, ...(CRUCIAL.test(x.job.key) ? { passes: mine } : {}),
          };
          const bad = wrongWith(lang, x.job, r, o.glossary);
          if (!x.best || bad.length < x.best.bad.length || (bad.length === x.best.bad.length && r.backScore + r.agree > x.best.r.backScore + x.best.r.agree)) x.best = { r, bad };
        }
        if (x.best!.bad.length && round + 1 < tool.tries) next.push({ ...x, wrong: `"${x.best!.r.text}": ${[...new Set(x.best!.bad.map((b) => b.detail))].join('; ')}. In English it came back as "${x.best!.r.back}".` });
        else {
          out.pack[x.job.key] = x.best!.r.text;
          out.records[x.job.key] = x.best!.r;
          out.open.push(...x.best!.bad);
        }
      }
      left = next;
    }
    done += batch.length;
    o.progress?.(done, jobs.length);
  }
  const order = new Map(jobs.map((j, n) => [j.key, n]));
  const sorted = <T>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).sort((a, b) => order.get(a[0])! - order.get(b[0])!)) as Record<string, T>;
  return { pack: sorted(out.pack), records: sorted(out.records), open: out.open };
}
/** A draft's placeholder filled with the sample number, so it is read like the others. */
const fillCount = (text: string, count: string | null) => (count ? text.replace(count.split('|')[1]!, count.split('|')[0]!) : text);
