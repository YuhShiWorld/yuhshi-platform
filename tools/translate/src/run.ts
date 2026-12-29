/**
 * Makes languages (language system L5).
 *
 *     export GOOGLE_CLOUD_PROJECT=…            the project that holds YuhShi's Google keys
 *     gcloud auth login                        once; the tool asks for short sign-ins itself and keeps none
 *     node --import tsx tools/translate/src/run.ts --writer <gemini model> ar fr sw
 *     node --import tsx tools/translate/src/run.ts --writer <gemini model> --wave A
 *     node --import tsx tools/translate/src/run.ts --count           how much there is to translate, without asking anyone
 *     node --import tsx tools/translate/src/run.ts --writer <model> --try    whether the comparison of meanings can be trusted
 *
 * Run it again after English words change: only those are made again. Then `pnpm --filter @yuhshi/i18n test`.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { languageByCode, languages } from '@yuhshi/registers';
import { draftFor, engines, glossaryFor, jobsFor, keep, kept, makeLanguage, meaning, source, type Cloud } from './index';

const args = process.argv.slice(2);
const after = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const wave = after('--wave');
const writer = after('--writer');
const named = args.filter((a, n) => !a.startsWith('--') && !['--wave', '--writer'].includes(args[n - 1] ?? ''));
const langs = (wave ? languages.filter((l) => l.wave === wave && l.code !== 'en').map((l) => l.code) : named).map((c) => {
  const l = languageByCode(c);
  if (!l || l.code === 'en') throw new Error(`${c} is not one of YuhShi’s languages to make`);
  return l.code;
});

if (args.includes('--count')) {
  const letters = Object.values(source).reduce((n, t) => n + [...t].length, 0);
  console.log(`${Object.keys(source).length} texts, ${letters.toLocaleString('en')} letters in English.`);
  // Two passes out and two back; crucial texts three. Second tries come on top.
  for (const l of langs) console.log(`${l}: ${jobsFor(l, source).length} texts, about ${Math.round((letters * 4.3) / 1000).toLocaleString('en')} thousand letters asked for.`);
  process.exit(0);
}

const project = process.env.GOOGLE_CLOUD_PROJECT;
if (!project) throw new Error('Set GOOGLE_CLOUD_PROJECT first');
let signed = { token: '', until: 0 };
const cloud: Cloud = {
  project,
  ...(writer ? { writer } : {}),
  token: async () => {
    if (signed.until < Date.now()) signed = { token: (await promisify(execFile)('gcloud', ['auth', 'print-access-token'])).stdout.trim(), until: Date.now() + 40 * 60_000 };
    return signed.token;
  },
};

if (args.includes('--try')) {
  // The same meaning in other words has to come out above the bars, another meaning below them.
  const pairs: [string, string, boolean][] = [
    ['You must be 18 or over.', 'You need to be at least 18 years old.', true], ['Nobody else sees this.', 'No one else can see this.', true], ['Your money goes back to your card.', 'The money is returned to your card.', true],
    ['Delete my account', 'Remove my account', true], ['Try again in a minute.', 'Please try once more in a minute.', true],
    ['You must be 18 or over.', 'You must be 16 or over.', false], ['Nobody else sees this.', 'Everybody sees this.', false], ['Your money goes back to your card.', 'Your card is charged.', false],
    ['Delete my account', 'Open my account', false], ['Report this person', 'Keep up with this person', false],
  ];
  const s = await meaning(cloud).alike(pairs.map(([a, b]) => [a, b] as const));
  pairs.forEach(([a, b, same], n) => console.log(`${s[n]!.toFixed(3)}  ${same ? 'same' : 'other'}  ${a} | ${b}`));
  const [low, high] = [Math.min(...s.filter((_, n) => pairs[n]![2])), Math.max(...s.filter((_, n) => !pairs[n]![2]))];
  console.log(low > high ? `They part: the same from ${low}, another up to ${high}.` : 'They do NOT part. Don’t make a language with this comparison.');
  process.exit(low > high ? 0 : 1);
}
if (!langs.length) throw new Error('Say which languages, or --wave A');
for (const lang of langs) {
  const before = kept(lang);
  const draft = draftFor(lang);
  let said = -1;
  try {
    const made = await makeLanguage({
      lang, source, engines: engines(cloud, (c) => languageByCode(c)?.name ?? c), meaning: meaning(cloud), glossary: glossaryFor(lang), ...(before ? { before } : {}), ...(draft ? { draft } : {}),
      progress: (done, all) => {
        const p = Math.floor((done / all) * 20) * 5;
        if (p > said) console.log(`${lang}: ${(said = p)}%`);
      },
    });
    const r = keep(lang, made);
    console.log(r.passed ? `${lang}: all ${r.words} texts pass the 11 checks. People can choose it.` : `${lang}: ${r.failures.length} things still fail, so nobody can choose it yet. ${r.failures.slice(0, 5).map((f) => `${f.check} ${f.key}: ${f.detail}`).join(' | ')}`);
  } catch (e) {
    console.error(`${lang}: not made. ${(e as Error).message}`);
    process.exitCode = 1;
  }
}
