/**
 * White words on colour (owner, 2026-12-09: "text stays white on coloured background ... let it not happen anywhere
 * across the entire YuhShi ecosystem"; then "medium shades, plain white"). This test fails when the app, the staff
 * console, the public site or @yuhshi/ui put dark words on a colour, or words on a bright brand colour that only dots,
 * rings, icons and graphics may use.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { darkTheme, lightTheme } from '@yuhshi/tokens';

const root = join(process.cwd(), '..', '..');
function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === 'dist' || name === '.next' || name === 'test' || name === 'checks') continue;
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) files(p, ext, out);
    else if (ext.test(name)) out.push(p);
  }
  return out;
}
const sources = [...files('apps/app/src', /\.tsx?$/), ...files('apps/console', /\.(tsx?|css)$/), ...files('apps/site', /\.(tsx?|css)$/), ...files('packages/ui/src', /\.tsx?$/)];
const lines = sources.flatMap((f) => {
  const all = readFileSync(join(root, f), 'utf8').split('\n');
  return all.map((text, i) => ({ at: `${f}:${i + 1}`, text, next: all[i + 1] ?? '' }));
});

describe('white words on colour', () => {
  it('every theme puts white words on every colour', () => {
    for (const t of [lightTheme, darkTheme]) {
      for (const r of [t.brand, t.connection, t.pulse, t.horizon, t.orbit, ...Object.values(t.state)]) expect(r.onFill).toBe('#FFFFFF');
    }
  });

  it('no screen picks dark ink for words on a colour', () => {
    const bad = lines.filter((l) => /bestTextOn\(|color[=:] ?\{?(stage\.night|neutral\.deepUniverse|text\.light\.primary)\b|color: ?var\(--yh-stage-night\)/.test(l.text));
    expect(bad.map((l) => l.at)).toEqual([]);
  });

  it('the bright brand colours sit only under dots, rings, bars and icons (an element with nothing inside)', () => {
    // Words on teal, coral, amber or blue use the role's fill or cardFill instead.
    const bad = lines.filter((l) => /backgroundColor: ?(brand\.(human|pulse|horizon|orbit)|brandTeal|colors\.\w+\.bright)\b/.test(l.text) && !/\/>/.test(l.text) && !/^\s*\/>/.test(l.next));
    expect(bad.map((l) => l.at)).toEqual([]);
  });
});
