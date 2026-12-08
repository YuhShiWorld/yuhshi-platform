/**
 * Rule "spelling" (owner, 2026-12-08: "Yuhshi is written as YuhShi across the entire YuhShi ecosystem ... within texts
 * and tier plan names"). Every word people read, and every plan name, writes the platform as YuhShi (capital S):
 * "a YuhShi", "YuhShis", "YuhShi Lite", "YuhShi Day". The old spelling "Yuhshi" fails the build.
 *
 * Not text: code names (YuhshiHome, onYuhshi, insideYuhshi), packages and paths (@yuhshi/ui, ./Yuhshi), the domain
 * (yuhshi.com), the GitHub organisation (YuhshiWorld), the Yuhshi-Request header, usernames and file names, which are
 * lower case or part of a longer code name. Comments are not shown to people either.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(process.cwd(), '..', '..');

/** The old spelling as a word of its own (also "Yuhshis", "Yuhshi's"), never inside a longer code name. */
const OLD = /(?<![\w./@-])Yuhshi(?:'?s)?(?![\w/-])/g;
/** Exceptions written into the rule: the request header and the GitHub organisation. */
const ALLOWED = /Yuhshi-Request|YuhshiWorld/g;

function wrong(text: string): string[] {
  return (text.replace(ALLOWED, '').match(OLD) ?? []).map((m) => m);
}

function files(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  let list: string[] = [];
  try {
    list = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of list) {
    if (name === 'node_modules' || name === 'dist' || name === '.next' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, ext));
    else if (ext.test(name)) out.push(p);
  }
  return out;
}

/** Every string value in a register, with where it sits. Keys are code names, not text. */
function jsonStrings(value: unknown, at: string, out: Array<[string, string]>): void {
  if (typeof value === 'string') out.push([at, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => jsonStrings(v, `${at}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) jsonStrings(v, `${at}.${k}`, out);
}

/** Source code without comments, import lines and module paths: what is left is the text a screen can show. */
function visibleCode(src: string): string {
  // Removed parts keep their line breaks, so a problem is reported on its real line.
  const blank = (m: string) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*import\s[\s\S]*?from\s+['"][^'"]+['"];?/gm, blank)
    .replace(/(?<![:'"])\/\/.*$/gm, blank);
}

function scan(dirs: string[][], ext: RegExp, skipTests = false): string[] {
  const problems: string[] = [];
  for (const d of dirs) {
    for (const file of files(join(root, ...d), ext)) {
      if (skipTests && /\/(test|checks)\//.test(file)) continue;
      visibleCode(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, i) => wrong(line).forEach((w) => problems.push(`${relative(root, file)}:${i + 1}: "${w}"`)));
    }
  }
  return problems;
}

describe('rule "spelling": the platform is written YuhShi in every text and plan name', () => {
  it('registers: every string people can read', () => {
    const problems: string[] = [];
    for (const file of files(join(root, 'registers'), /\.json$/)) {
      const strings: Array<[string, string]> = [];
      jsonStrings(JSON.parse(readFileSync(file, 'utf8')), '', strings);
      for (const [at, s] of strings) for (const w of wrong(s)) problems.push(`${relative(root, file)}${at}: "${w}"`);
    }
    expect(problems).toEqual([]);
  });

  it('words: every language pack', () => {
    expect(scan([['packages', 'i18n', 'src']], /\.(ts|json)$/)).toEqual([]);
  });

  it('plan names and contract texts (prices, receipts, errors, the tagline and company words)', () => {
    expect(scan([['packages', 'contracts', 'src']], /\.(ts|json)$/)).toEqual([]);
  });

  it('screens: the app, the staff console, the public site and API messages', () => {
    const dirs = [
      ['apps', 'app', 'src'],
      ['apps', 'console'],
      ['apps', 'site', 'app'],
      ['apps', 'site', 'components'],
      ['apps', 'site', 'lib'],
      ['apps', 'site', 'public'],
      ['apps', 'api', 'src'],
    ];
    expect(scan(dirs, /\.(tsx?|html|txt|json|webmanifest|xml)$/, true)).toEqual([]);
  });

  it('the rule itself: catches the old spelling, leaves code names alone', () => {
    expect(wrong('Start a Yuhshi')).toEqual(['Yuhshi']);
    expect(wrong('Your Yuhshis')).toEqual(['Yuhshis']);
    expect(wrong('Yuhshi Lite')).toEqual(['Yuhshi']);
    expect(wrong("Yuhshi's own")).toEqual(["Yuhshi's"]);
    expect(wrong('Start a YuhShi · YuhShi Lite · YuhShis')).toEqual([]);
    expect(wrong('YuhshiHome onYuhshi insideYuhshi ./Yuhshi @yuhshi/ui yuhshi.com YuhshiWorld Yuhshi-Request: 1')).toEqual([]);
  });
});
