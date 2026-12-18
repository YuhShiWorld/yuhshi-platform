/**
 * Rule "menu-order" (owner, 2026-12-18, LOCKED): menus are A–Z in the reader's language unless fixed with a recorded
 * reason. The shared parts (Choice, MenuGroup) sort themselves; these checks stop drift.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXED_REASONS, MENU } from '@yuhshi/registers/menu-order';

const SRC = join(__dirname, '..', 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.tsx') ? [join(dir, f)] : []));
const all = files(SRC).map((p) => ({ p, rel: p.slice(SRC.length + 1), s: readFileSync(p, 'utf8') }));
const fixed = MENU.fixed as Array<{ id: string; where: string; reason: string; drawn?: string }>;

describe('rule "menu-order"', () => {
  it('every fixed order in the app is recorded in registers/menus.v1.json with one of the reasons', () => {
    for (const { rel, s } of all) {
      const found = [...s.matchAll(/order=\{\{ fixed: '([a-z-]+)' \}\}/g)].map((m) => m[1]!);
      for (const r of found) expect(FIXED_REASONS, `${rel}: ${r}`).toContain(r);
      const recorded = fixed.filter((f) => f.where === `app: ${rel}` && f.reason !== 'own-first' && !f.drawn).map((f) => f.reason);
      expect(recorded.sort(), rel).toEqual([...found].sort());
    }
  });
  it('the menus of the app use the shared MenuGroup, with leaving rows marked', () => {
    for (const f of ['screens/Settings.tsx', 'screens/Profile.tsx', 'screens/World.tsx', 'screens/Safety.tsx', 'screens/WorldSections.tsx', 'screens/Spaces.tsx', 'screens/Discover.tsx']) {
      expect(all.find((x) => x.rel === f)!.s, f).toMatch(/<MenuGroup\b/);
    }
    expect(all.find((x) => x.rel === 'screens/Settings.tsx')!.s).toMatch(/<Row icon="leave" leaving/);
  });
  it('every hand-drawn chooser sorts with the rule or is recorded with its reason', () => {
    const recorded = (rel: string) => fixed.some((f) => f.where.startsWith(`app: ${rel}`)) || (MENU.notMenus as string[]).some((n) => n.includes(`app: ${rel}`));
    const own = all.filter(({ rel, s }) => /accessibilityRole="radiogroup"/.test(s) && !/useMenuSort|menuSort\(/.test(s) && !recorded(rel) && !/components\/(Translation|Picker)\.tsx/.test(rel));
    expect(own.map((x) => x.rel)).toEqual([]);
  });
});
