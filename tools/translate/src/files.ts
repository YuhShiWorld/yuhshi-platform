import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { ar, en, testTranslations, type Glossary, type Records, type TranslationReport } from '@yuhshi/i18n';
import { emojiSourceWords } from '@yuhshi/registers/emoji';
import type { Made } from './make';

/** Where a made language is kept (packages/i18n): its words, its emoji search words, its records and its line in the list. */
export const HOME = join(dirname(fileURLToPath(import.meta.url)), '../../../packages/i18n');
export const emojiSource = emojiSourceWords();
export const source: Record<string, string> = { ...(en as Record<string, string>), ...emojiSource };
const json = <T>(file: string): T | null => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null);

export function kept(lang: string, home = HOME): { pack: Record<string, string>; records: Records } | undefined {
  const pack = json<Record<string, string>>(join(home, `made/${lang}.json`));
  const records = join(home, `records/${lang}.json.gz`);
  if (!pack || !existsSync(records)) return undefined;
  return { pack: { ...pack, ...json<Record<string, string>>(join(home, `emoji/${lang}.json`)) }, records: JSON.parse(gunzipSync(readFileSync(records)).toString('utf8')) as Records };
}
/** Words written into the code before the tool: tried as one of the passes. */
export const draftFor = (lang: string): Record<string, string> | undefined => (lang === 'ar' ? (ar as Record<string, string>) : undefined);
export const glossaryFor = (lang: string, home = HOME): Glossary => json<Glossary>(join(home, `glossary/${lang}.json`)) ?? {};

/** Keeps a language, and says whether people can choose it: only when every one of the 11 checks passes. */
export function keep(lang: string, made: Made, home = HOME, src: Record<string, string> = source): TranslationReport {
  for (const d of ['made', 'records', 'emoji']) mkdirSync(join(home, d), { recursive: true });
  const [words, emoji]: [Record<string, string>, Record<string, string>] = [{}, {}];
  for (const [k, v] of Object.entries(made.pack)) (k in emojiSource ? emoji : words)[k] = v;
  writeFileSync(join(home, `made/${lang}.json`), `${JSON.stringify(words, null, 1)}\n`);
  if (Object.keys(emoji).length) writeFileSync(join(home, `emoji/${lang}.json`), `${JSON.stringify(emoji, null, 1)}\n`);
  writeFileSync(join(home, `records/${lang}.json.gz`), gzipSync(JSON.stringify(made.records), { level: 9 }));
  const report = testTranslations(lang, made.pack, src, made.records, glossaryFor(lang, home));
  const list = json<Record<string, { tested: boolean; emoji: boolean }>>(join(home, 'made/list.json')) ?? {};
  list[lang] = { tested: report.passed, emoji: Object.keys(emoji).length > 0 };
  const all = Object.entries(list).sort(([a], [b]) => (a < b ? -1 : 1));
  writeFileSync(join(home, 'made/list.json'), `${JSON.stringify(Object.fromEntries(all), null, 1)}\n`);
  writeFileSync(join(home, 'src/made-list.ts'), listFile(all));
  return report;
}
export function listFile(all: [string, { tested: boolean; emoji: boolean }][]): string {
  const one = (dir: string, code: string) => `() => import('../${dir}/${code}.json').then((m) => ((m as { default?: unknown }).default ?? m) as Record<string, string>)`;
  return [
    '// Written by tools/translate; never by hand. One line for each language the tool has made.',
    "import type { MadeLanguage } from './made';", '',
    all.length ? 'export const MADE: readonly MadeLanguage[] = [' : 'export const MADE: readonly MadeLanguage[] = [];',
    ...all.map(([c, l]) => `  { code: '${c}', tested: ${l.tested}, load: ${one('made', c)} },`), ...(all.length ? ['];'] : []), '',
    '/** Emoji search words, fetched when the emoji picker first opens. */',
    `export const MADE_EMOJI: Readonly<Record<string, () => Promise<Record<string, string>>>> = {${all.some(([, l]) => l.emoji) ? '' : '};'}`,
    ...all.filter(([, l]) => l.emoji).map(([c]) => `  '${c}': ${one('emoji', c)},`), ...(all.some(([, l]) => l.emoji) ? ['};'] : []), '',
  ].join('\n');
}
