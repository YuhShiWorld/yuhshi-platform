/**
 * Full translation testing (owner, 2026-12-10, LOCKED; rule "translation-testing"; Master Blueprint L6).
 * No native-speaker review: every language must pass all 11 checks at 100% before people can choose it.
 * Every wave of the shared CruxOmni language list runs through this test, and every result is kept.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { emojiSourceWords } from '@yuhshi/registers/emoji';
import { ar, CHECKS, en, LANGUAGES, testTranslations, type Glossary, type Records } from '../src/index';
import { EMOJI_WORDS } from '../src/emoji-words';

const here = dirname(fileURLToPath(import.meta.url));
const PACKS = { en, ar } as Record<string, Record<string, string>>;
const read = <T>(file: string, fallback: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback);
/** A language's words as they are kept: the tool's file, or the pack written before it. */
const packFor = (code: string) => read<Record<string, string> | null>(join(here, `../made/${code}.json`), null) ?? PACKS[code]!;
const recordsFor = (code: string): Records => {
  const file = join(here, `../records/${code}.json.gz`);
  return existsSync(file) ? (JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Records) : {};
};
const source = en as Record<string, string>;
/** Emoji search words are part of every language's words (owner, 2026-12-11: "It should work for 122 languages"). */
const emojiSource = emojiSourceWords();
const emojiDir = join(here, '../emoji');

describe('full translation testing (11 checks)', () => {
  it('has the 11 checks', () => {
    expect(CHECKS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('runs on every language, keeps every result, and lets people choose only languages that pass 100%', () => {
    mkdirSync(join(here, '../results'), { recursive: true });
    for (const l of LANGUAGES) {
      const records = recordsFor(l.code);
      const glossary = read<Glossary>(join(here, `../glossary/${l.code}.json`), {});
      const emojiWords = read<Record<string, string>>(join(emojiDir, `${l.code}.json`), {});
      const report = testTranslations(l.code, { ...packFor(l.code), ...emojiWords }, { ...source, ...emojiSource }, records, glossary);
      const { failures, ...summary } = report;
      writeFileSync(join(here, `../results/${l.code}.json`), `${JSON.stringify({ ...summary, failures: failures.map((f) => `${f.check} ${f.key}: ${f.detail}`) }, null, 1)}\n`);
      if (l.tested) expect(report.failures.slice(0, 5), `${l.code} is marked tested but fails`).toEqual([]);
      else expect(report.passed, `${l.code} passes: mark it tested`).toBe(false);
    }
  });

  it("every language's emoji search words come with it: a file per language, loaded by the app, for every emoji", () => {
    const files = existsSync(emojiDir) ? readdirSync(emojiDir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')) : [];
    expect(files.sort(), 'each emoji words file has its line in src/made-list.ts').toEqual(Object.keys(EMOJI_WORDS).sort());
    for (const code of files) expect(LANGUAGES.map((l) => l.code), `${code} emoji words for a language YuhShi has`).toContain(code);
    expect(files, 'English search words live in registers/emoji.v1.json').not.toContain('en');
    for (const l of LANGUAGES) if (l.tested && l.code !== 'en') expect(files, `${l.code} is tested, so its emoji search words exist`).toContain(l.code);
    expect(Object.keys(emojiSource).length).toBeGreaterThan(1800);
  });

  it('Arabic passes every check that needs no records (the draft was fixed on 2026-12-10)', () => {
    const r = testTranslations('ar', ar as Record<string, string>, source);
    const needRecords = new Set([6, 7, 11]);
    expect(r.failures.filter((f) => !needRecords.has(f.check))).toEqual([]);
  });
});

describe('each check catches what it should', () => {
  const src = { 'a.title': 'Your YuhShis', 'a.count.one': '{count} change', 'a.count.other': '{count} changes', 'legal.note': 'You must be 18 or over.', 'b.hint': 'Up to 1,000 characters.' };
  const good = { text: '', back: '', backScore: 0.97, passA: '', passB: '', agree: 0.97, passes: 3 };
  const recs = (pack: Record<string, string>): Records => Object.fromEntries(Object.entries(pack).map(([k, v]) => [k, { ...good, text: v, passA: v, passB: v }]));
  const fr = { 'a.title': 'Vos YuhShi', 'a.count.one': '{count} modification', 'a.count.many': '{count} de modifications', 'a.count.other': '{count} modifications', 'legal.note': 'Vous devez avoir 18 ans ou plus.', 'b.hint': "Jusqu'à 1 000 caractères." };
  const failsOn = (pack: Record<string, string>, records: Records = recs(pack), glossary: Glossary = {}, lang = 'fr') =>
    [...new Set(testTranslations(lang, pack, src, records, glossary).failures.map((f) => f.check))].sort((a, b) => a - b);

  it('passes a good translation', () => expect(failsOn(fr)).toEqual([]));
  it('1: a product name translated or a placeholder lost', () => {
    expect(failsOn({ ...fr, 'a.title': 'Vos échanges' })).toContain(1);
    expect(failsOn({ ...fr, 'a.count.other': 'modifications' })).toContain(1);
    expect(failsOn({ ...fr, 'legal.note': 'Vous devez avoir 21 ans ou plus.' })).toContain(1);
  });
  it('2: English left behind', () => expect(failsOn({ ...fr, 'legal.note': 'You must be 18 or over.' })).toContain(2));
  it('3: a sentence added or words repeated', () => {
    expect(failsOn({ ...fr, 'b.hint': "Jusqu'à 1 000 caractères. Merci !" })).toContain(3);
    expect(failsOn({ ...fr, 'b.hint': "Jusqu'à jusqu'à jusqu'à 1 000 caractères." })).toContain(3);
  });
  it('4: too long for its space', () => expect(failsOn({ ...fr, 'a.title': `Vos YuhShi ${'très '.repeat(12)}` })).toContain(4));
  it('5: a glossary term not used', () => expect(failsOn(fr, recs(fr), { terms: { changes: 'changements' } })).toContain(5));
  it('6 and 7: no back-translation or passes that disagree', () => {
    expect(failsOn(fr, {})).toEqual(expect.arrayContaining([6, 7]));
    expect(failsOn(fr, { ...recs(fr), 'b.hint': { ...good, text: fr['b.hint'], passA: fr['b.hint'], passB: 'x', backScore: 0.5, agree: 0.4 } })).toEqual(expect.arrayContaining([6, 7]));
  });
  it('8: a plural form the language needs is missing', () => {
    const { 'a.count.one': _gone, ...rest } = fr;
    expect(failsOn(rest)).toContain(8);
  });
  it('9: letters from the wrong script, or an apostrophe for the ʻokina', () => {
    expect(failsOn({ ...fr, 'a.title': 'Vos YuhShi Ваши' })).toContain(9);
    expect(failsOn({ 'a.title': "Au YuhShi a'u", 'a.count.one': '{count} suiga', 'a.count.other': '{count} suiga', 'legal.note': 'E tatau ona 18 ou tausaga.', 'b.hint': 'E oʻo i le 1,000 mataitusi.' }, undefined, {}, 'sm')).toContain(9);
  });
  it('10: a different voice', () => expect(failsOn({ ...fr, 'a.title': 'Vos YuhShi !' })).toContain(10));
  it('11: crucial texts held to the stricter bar', () => {
    expect(failsOn(fr, { ...recs(fr), 'legal.note': { ...good, text: fr['legal.note'], passA: fr['legal.note'], passB: fr['legal.note'], backScore: 0.9, passes: 2 } })).toContain(11);
  });
});
