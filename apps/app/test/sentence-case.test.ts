/**
 * Rule "title-case", the other half (owner, 2026-12-08, 2026-12-10 and 2026-12-17: "The correct format was already
 * established across the entire YuhShi ecosystem"): buttons, pills, tiles and choices are actions and keep sentence
 * case: only the first word and names start with a capital ("Suggest or tell us", "Rate this", "Keep up"). A word
 * after the first that the app's own words also use in lower case is a common word, so it may not be capitalised here.
 * Names (YuhShi, YuhFeedback, Data Saver, Security …) never appear in lower case, so they pass.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '@yuhshi/i18n';

const SRC = join(__dirname, '..', 'src');
const UI = join(__dirname, '..', '..', '..', 'packages', 'ui', 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.tsx') ? [join(dir, f)] : []));
const words = en as Record<string, string>;
// Screens and features named on buttons ("Set up in Security", "Turn on data saver", "Go to home").
const NAMES = new Set(['Security', 'Data', 'Saver', 'Home', 'Check', 'Avatar', 'Connections']);
// Words that are also a screen's or section's title keep Title Case there (rule "title-case").
const ALSO_TITLES = new Set(['events.hands', 'cover.photo']);
const lower = new Set(Object.values(words).flatMap((s) => s.match(/\b[a-z][a-z’']+\b/g) ?? []));

/** The capitalised common words after the first word of each sentence. */
export function capitalisedWords(s: string): string[] {
  const out: string[] = [];
  // YuhShi Day, YuhShi Lite, YuhShi Course and YuhShi Tutor are one name each (rule 16), so their second word keeps its capital.
  for (const part of s.replace(/\{[^}]+\}/g, ' ').replace(/\bYuhShi (?:Day|Lite|Courses?|Tutors?)\b/g, 'YuhShi').split(/(?<=[.!?:·])\s+/)) {
    for (const w of part.split(/\s+/).filter(Boolean).slice(1)) {
      const m = w.match(/^[(“"]?([A-Z][a-z’']+)[)”",.?!]*$/);
      if (m && !NAMES.has(m[1]!) && lower.has(m[1]!.toLowerCase())) out.push(m[1]!);
    }
  }
  return out;
}

function actionKeys(): Set<string> {
  const keys = new Set<string>();
  for (const f of [...files(SRC), ...files(UI)]) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/<(?:Button|PassThroughTile|PassThroughPill)\b(?:[^<>]|=>)*?\blabel=\{w\.t\('([^']+)'/g)) keys.add(m[1]!);
    for (const m of s.matchAll(/\{ value: [^{}]*?label: w\.t\('([^']+)'/g)) keys.add(m[1]!);
  }
  return keys;
}

describe('rule "title-case": actions keep sentence case', () => {
  it('finds Title Case on a button', () => {
    expect(capitalisedWords('Suggest or Tell Us')).toEqual(['Tell', 'Us']);
    expect(capitalisedWords('Suggest or tell us')).toEqual([]);
    expect(capitalisedWords('Set up in Security')).toEqual([]);
    expect(capitalisedWords('Open YuhFeedback')).toEqual([]);
  });
  it('every button, pill, tile and choice is written in sentence case', () => {
    const wrong = [...actionKeys()].filter((k) => !ALSO_TITLES.has(k) && words[k] && capitalisedWords(words[k]!).length).map((k) => `${k}: ${words[k]}`);
    expect(wrong).toEqual([]);
  });
});
