/**
 * The build sessions' own files (owner, 2026-12-23: "devide everything so there should be no conflict";
 * claude/build-split-m1-m5.md, scripts/lanes.json): each session's words, database changes, screens and server
 * modules live in its own files and never clash with the shared ones or another session's.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCREENS } from '../src/nav';
import { laneScreens } from '../src/lanes/index';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const LANES = ['m1', 'm2', 'm3', 'm4', 'm5'];
const keys = (src: string) => [...src.matchAll(/^\s*['"]([\w.-]+)['"]:/gm)].map((m) => m[1]!);

describe('build sessions', () => {
  it('no word is written in two places', () => {
    for (const lang of ['en', 'ar']) {
      const all = [...keys(read(`packages/i18n/src/packs/${lang}.ts`)), ...LANES.flatMap((l) => keys(read(`packages/i18n/src/packs/lanes/${l}.${lang}.ts`)))];
      const seen = new Set<string>();
      expect(all.filter((k) => (seen.has(k) ? true : (seen.add(k), false))), lang).toEqual([]);
    }
  });

  it('database changes carry the session name, in order', () => {
    for (const l of LANES) {
      const ids = [...read(`packages/db/src/lanes/${l}.ts`).matchAll(/id: '([^']+)'/g)].map((m) => m[1]!);
      ids.forEach((id, n) => expect(id, `${l}'s change ${n + 1}`).toMatch(new RegExp(`^${l}_${String(n + 1).padStart(3, '0')}_[a-z0-9_]+$`)));
    }
  });

  it('every session screen is in the navigation register', () => {
    for (const id of Object.keys(laneScreens)) expect(SCREENS.has(id), id).toBe(true);
  });

  it('CI refuses a session that changes files that are not its own', () => {
    expect(read('.github/workflows/ci.yml')).toContain('python3 scripts/check-lane.py');
  });
});
