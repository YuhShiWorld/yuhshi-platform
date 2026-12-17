/**
 * Rule "speed" (owner, 2026-12-17: "Should be fast like YouTube and speed in this regard should be that of YouTube as a
 * standard across the entire YuhShi ecosystem plus determine where applicable and apply it according"). Everything
 * that moves, opens, closes or changes size takes its time from `motion` in @yuhshi/tokens (through `move` and
 * `moveCss` in @yuhshi/ui, or the `--yh-motion-*` variables on the web), never longer than `motion.maxShift`, and no
 * screen sets its own duration or a slow spring. Ambient loops that never answer a person (the site's slow glow, a
 * loading shimmer) are not moves and keep their own pace.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { motion, parts } from '@yuhshi/tokens';
import { move, moveCss } from '../src/motion';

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

describe('rule "speed": YouTube pace everywhere', () => {
  it('keeps every shift at YouTube pace', () => {
    for (const k of ['fast', 'standard', 'emphasized', 'panel', 'panelOut', 'screen', 'press'] as const) {
      expect(motion[k], k).toBeLessThanOrEqual(motion.maxShift);
    }
    expect(motion.maxShift).toBeLessThanOrEqual(250);
    expect(motion.panel).toBeLessThanOrEqual(200);
    expect(motion.panelOut).toBeLessThan(motion.panel);
    expect(motion.press).toBeLessThanOrEqual(100);
    expect(parts.mood.duration).toBeLessThanOrEqual(motion.maxShift);
    expect(parts.press.duration).toBeLessThanOrEqual(motion.maxShift);
  });

  it('gives each kind of move its token and curve', () => {
    expect(move('in').duration).toBe(motion.panel);
    expect(move('out').duration).toBe(motion.panelOut);
    expect(move('small').duration).toBe(motion.fast);
    expect(moveCss('in')).toMatch(new RegExp(`^${motion.panel}ms cubic-bezier`));
  });

  it('refuses a duration, a spring or a transition time set by a screen', () => {
    const bad: string[] = [];
    const src = [...files('packages/ui/src', /\.tsx?$/), ...files('apps/app/src', /\.tsx?$/), ...files('apps/console/app', /\.tsx?$/), ...files('apps/site/app', /\.tsx?$/)];
    for (const f of src) {
      const text = readFileSync(join(root, f), 'utf8');
      text.split('\n').forEach((line, i) => {
        if (/Animated\.spring\(/.test(line)) bad.push(`${f}:${i + 1} spring`);
        if (/Animated\.timing\([^)]*duration:\s*\d/.test(line)) bad.push(`${f}:${i + 1} duration`);
        if (/transition(Duration)?['"]?\s*:\s*['"`][^'"`]*\b\d{2,}m?s/.test(line)) bad.push(`${f}:${i + 1} transition`);
      });
    }
    for (const f of [...files('apps/console/app', /\.css$/), ...files('apps/site/app', /\.css$/)]) {
      readFileSync(join(root, f), 'utf8').split('\n').forEach((line, i) => {
        if (/(transition|animation)[^;]*\b\d{2,}m?s\b/.test(line) && !/var\(--yh-/.test(line) && !/\binfinite\b/.test(line)) bad.push(`${f}:${i + 1} css`);
      });
    }
    expect(bad).toEqual([]);
  });
});
