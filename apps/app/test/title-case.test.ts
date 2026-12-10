/**
 * Rule "title-case" for the app's own words (owner, 2026-12-08: Title Case for menus, tabs, navigation, section titles,
 * screen titles and settings names; sentences, hints, messages and button actions keep sentence case; owner,
 * 2026-12-10: "Use the proper format laid out in the YuhShi ecosystem"). Every word shown as a title — headings,
 * section, sheet, panel, empty-state and top-bar titles, and every key named as a title — passes `titleCaseProblems`.
 * Rows and buttons are actions and keep sentence case.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '@yuhshi/i18n';
import { titleCaseProblems } from '@yuhshi/registers';

const SRC = join(__dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.tsx') ? [join(dir, f)] : []));
// Labels, not titles: shown in a field or as a placeholder for a missing title.
const LABELS = new Set(['edits.noTitle', 'edits.translatedTitle']);
const TITLED = ['Section', 'AppSheet', 'EmptyState', 'TopBar', 'BottomSheet', 'Panel', 'Sheet'];

function titleKeys(): Set<string> {
  const keys = new Set<string>();
  for (const f of files(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/variant="heading\.[a-z]+"[^>]*>\s*\{w\.t\('([^']+)'/g)) keys.add(m[1]!);
    for (const m of s.matchAll(/<([A-Z][A-Za-z]+)\b(?:[^<>]|=>)*?\btitle=\{w\.t\('([^']+)'/g)) if (TITLED.includes(m[1]!)) keys.add(m[2]!);
  }
  for (const k of Object.keys(en)) if (/(Title|\.title|Heading|\.heading)$/.test(k)) keys.add(k);
  return keys;
}

describe('rule "title-case" for the app (owner, 2026-12-08 and 2026-12-10)', () => {
  it('writes every title in Title Case; sentences (ending . ? !) and texts with blanks stay as written', () => {
    const words = en as Record<string, string>;
    const wrong = [...titleKeys()]
      .filter((k) => words[k] !== undefined && !LABELS.has(k))
      .filter((k) => !/[.?!:]$/.test(words[k]!) && !words[k]!.includes('{') && words[k]!.split(/\s+/).length <= 9)
      .flatMap((k) => (titleCaseProblems(words[k]!).length ? [`${k}: "${words[k]}"`] : []));
    expect(wrong).toEqual([]);
  });
});
