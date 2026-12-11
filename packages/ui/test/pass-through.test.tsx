// Pass-through screens (owner, 2026-12-11: "This clean pass through design should be the standard for YuhHop, YuhPub,
// YuhGo and G-YuhGo etc."): one set of parts for every full-screen picture, and no screen drawing its own.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { cinemaDark, parts, radius, touchTarget } from '@yuhshi/tokens';
import { OnVideo, PassThroughBar, PassThroughPill, PassThroughTile, PassThroughTools, ThemeProvider } from '../src';

afterEach(cleanup);

const root = join(process.cwd(), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) files(p, out);
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}
const onLight = (ui: React.ReactNode) => render(<ThemeProvider preference="light"><OnVideo>{ui}</OnVideo></ThemeProvider>);
const white = 'rgb(255, 255, 255)';

describe('pass-through parts', () => {
  it('takes its values from parts.passThrough', () => {
    expect(parts.passThrough.pillRadius).toBe(radius.full);
    expect(parts.passThrough.barMinHeight).toBe(touchTarget.min);
    expect(parts.passThrough.tile).toBeGreaterThanOrEqual(touchTarget.min);
    expect(cinemaDark.ink).toBe('#FFFFFF');
  });

  it('a pill is white on dark glass over the picture, even in the light theme, and is a button only with onPress', () => {
    // A phone wide enough for the country beside the name (react-native-web reads the page width).
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 390 });
    window.dispatchEvent(new Event('resize'));
    let pressed = 0;
    const r = onLight(
      <PassThroughBar end={<PassThroughPill icon="add" label="Keep up" onPress={() => pressed++} testID="keep" />}>
        <PassThroughPill label="João Silva" detail="Brazil" testID="who" />
      </PassThroughBar>,
    );
    const keep = r.getByTestId('keep');
    expect(keep.getAttribute('role')).toBe('button');
    expect(keep.textContent).toBe('Keep up');
    fireEvent.click(keep);
    expect(pressed).toBe(1);
    const who = r.getByTestId('who');
    expect(who.getAttribute('role')).not.toBe('button');
    expect(who.getAttribute('aria-label')).toBe('João Silva, Brazil');
    expect(who.textContent).toContain('Brazil');
    const words = [...who.querySelectorAll('div,span')].find((n) => n.textContent === 'João Silva  Brazil' && (n as HTMLElement).style.color);
    expect((words as HTMLElement).style.color).toBe(white);
  });

  it('a tile shows its word under it, and the main action is the brand fill', () => {
    const r = onLight(
      <PassThroughTools testID="tools">
        <PassThroughTile icon="report" label="Report" onPress={() => undefined} testID="report" />
        <PassThroughTile icon="skip-forward" label="Next" strong onPress={() => undefined} testID="next" />
      </PassThroughTools>,
    );
    expect(r.getByTestId('report').textContent).toBe('Report');
    expect(r.getByTestId('next').getAttribute('aria-label')).toBe('Next');
    expect(r.getByTestId('tools').children).toHaveLength(2);
  });
});

describe('every full-screen picture follows the standard', () => {
  // The ＋ camera (YuhGlint) and the YuhHop call; YuhPub, YuhGo and G-YuhGo join this list when they are built.
  const stages = {
    'apps/app/src/create/camera/Create.tsx': ['<OnVideo>', '<PassThroughScrims />', '<PassThroughBar', '<PassThroughPill', '<PassThroughTile'],
    'apps/app/src/screens/Now.tsx': ['<OnVideo>', '<PassThroughScrims />', '<PassThroughBar', '<PassThroughPill', '<PassThroughTools', '<PassThroughTile'],
  };

  it('uses the shared pass-through parts', () => {
    for (const [file, needs] of Object.entries(stages)) for (const n of needs) expect(read(file), `${file} ${n}`).toContain(n);
    expect(read('apps/app/src/components/KeepUp.tsx')).toContain('<PassThroughPill');
  });

  it('draws no pills, tiles or scrims of its own, and no light circles with words on chips', () => {
    for (const f of files('apps/app/src')) {
      const src = read(f);
      expect(src, f).not.toMatch(/function (Glass|SideButton|Scrims)\(/);
      expect(src, f).not.toMatch(/<GlassButton[^>]*\slabel=/s);
    }
  });
});
