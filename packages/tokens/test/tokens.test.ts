import { describe, expect, it } from 'vitest';
import {
  AA, bestTextOn, brand, cinemaDark, contrastRatio, dark, darkTheme, easing, lightTheme, neutral, parts, stage, textSafe, typography, typeScale,
  type ColorTheme,
} from '../src/index';

const surfaces = (t: ColorTheme) => [t.background.main, t.background.secondary, t.background.card];

describe('locked blueprint values', () => {
  it('keeps the official brand palette', () => {
    expect(brand).toEqual({
      spirit: '#5141D7', human: '#20C6B2', pulse: '#FF705E',
      horizon: '#F5B942', orbit: '#4389F5', universe: '#25283A',
    });
  });
  it('keeps the official text colors (§15.8)', () => {
    expect(lightTheme.text).toEqual({ primary: '#17192A', secondary: '#555B6E', muted: '#70778A', link: '#5141D7' });
    expect(darkTheme.text).toEqual({ primary: '#F7F8FC', secondary: '#B6BCD0', muted: '#929AB2', link: '#A69AFF' });
  });
  it('keeps the locked type scale (§15.2)', () => {
    expect(Object.values(typeScale).map((s) => [s.fontSize, s.fontWeight])).toEqual([
      [44, 700], [32, 700], [24, 600], [20, 600], [18, 600], [16, 400], [14, 400], [13, 500], [12, 400], [11, 500],
    ]);
  });
  it('uses tabular numerals for data tokens and never oversizes currency', () => {
    expect(typography['data.value'].tabularNums).toBe(true);
    expect(typography['data.currency'].tabularNums).toBe(true);
    expect(typography['data.currency'].fontSize).toBeLessThanOrEqual(typography['body.primary'].fontSize);
  });
  it('reading mode is 16–18 at line height 1.65 (§15.6)', () => {
    const r = typography['body.reading'];
    expect(r.fontSize).toBeGreaterThanOrEqual(16);
    expect(r.fontSize).toBeLessThanOrEqual(18);
    expect(r.lineHeight).toBe(1.65);
  });
});

describe.each([lightTheme, darkTheme])('$name theme accessibility (WCAG AA)', (t) => {
  it('primary, secondary and link text pass 4.5:1 on every surface', () => {
    for (const bg of surfaces(t)) {
      for (const fg of [t.text.primary, t.text.secondary, t.text.link]) {
        expect(contrastRatio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(AA.normalText);
      }
    }
  });
  it('muted text passes at least 3:1 (large or nonessential text only)', () => {
    for (const bg of surfaces(t)) expect(contrastRatio(t.text.muted, bg)).toBeGreaterThanOrEqual(AA.largeText);
  });
  it('every colored text role passes 4.5:1 on every surface', () => {
    const roles = [t.brand, t.connection, t.pulse, t.horizon, t.orbit, ...Object.values(t.state)];
    for (const bg of surfaces(t)) for (const r of roles) {
      expect(contrastRatio(r.text, bg), `${r.text} on ${bg}`).toBeGreaterThanOrEqual(AA.normalText);
    }
  });
  it('words on colour are white: 4.5:1 on every fill, 3:1 (large bold words) on every card fill (owner, 2026-12-09)', () => {
    const roles = [t.brand, t.connection, t.pulse, t.horizon, t.orbit, t.state.success, t.state.warning, t.state.info, t.state.error];
    for (const r of roles) {
      expect(r.onFill, `words on ${r.fill}`).toBe('#FFFFFF');
      expect(contrastRatio(r.onFill, r.cardFill), `white on card ${r.cardFill}`).toBeGreaterThanOrEqual(AA.largeText);
      if (!('largeWordsOnly' in r)) expect(contrastRatio(r.onFill, r.fill), `white on ${r.fill}`).toBeGreaterThanOrEqual(AA.normalText);
    }
    expect(contrastRatio(t.state.error.onFill, t.state.error.solidFill)).toBeGreaterThanOrEqual(AA.normalText);
  });
  it('keeps the official bright colours for graphics', () => {
    expect([t.connection.bright, t.pulse.bright, t.horizon.bright, t.orbit.bright]).toEqual([brand.human, brand.pulse, brand.horizon, brand.orbit]);
  });
  it('control borders pass 3:1 for meaningful UI boundaries', () => {
    for (const bg of surfaces(t)) expect(contrastRatio(t.border.control, bg)).toBeGreaterThanOrEqual(AA.uiGraphics);
  });
});

describe('text-safe shades (§16.10)', () => {
  it('light shades pass 4.5:1 on white and soft canvas', () => {
    for (const c of Object.values(textSafe.light)) {
      expect(contrastRatio(c, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c, '#F6F7FB')).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('dark shades pass 4.5:1 on every dark surface', () => {
    for (const c of Object.values(textSafe.dark)) for (const bg of ['#171923', '#222534', '#272A3B']) {
      expect(contrastRatio(c, bg), `${c} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('personal hue support (E2)', () => {
  it('bestTextOn picks a readable text color for any hue', () => {
    for (const hue of ['#5141D7', '#20C6B2', '#F5B942', '#FF705E', '#4389F5', '#7860E8']) {
      expect(contrastRatio(bestTextOn(hue), hue)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('layout tokens', () => {
  it('spacing is on the 4-point grid (except the 2 px hairline step)', async () => {
    const { space } = await import('../src/index');
    for (const [k, v] of Object.entries(space)) if (k !== 'xxs') expect(v % 4, k).toBe(0);
  });
  it('touch targets are at least 44', async () => {
    const { touchTarget } = await import('../src/index');
    expect(touchTarget.min).toBeGreaterThanOrEqual(44);
  });
  it('reduced motion means no movement', async () => {
    const { motion } = await import('../src/index');
    expect(motion.reduced).toBe(0);
  });
});

describe('Hybrid Premium Layout V1 (owner, 2026-12-08)', () => {
  it('puts cards on a soft canvas in light and on the main dark background in dark', () => {
    expect(lightTheme.background.canvas).toBe(neutral.softCanvas);
    expect(lightTheme.background.card).toBe(neutral.white);
    expect(darkTheme.background.canvas).toBe(dark.background);
    expect(darkTheme.elevation.card).toBe('none');
    for (const t of [lightTheme, darkTheme]) {
      expect(contrastRatio(t.text.primary, t.background.canvas)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.text.secondary, t.background.canvas)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the immersive stage a deeper shade of the official navy, with readable ink', () => {
    expect(stage.night).toBe('#0E0F17');
    expect(cinemaDark.background).toBe(stage.night);
    expect(contrastRatio('#FFFFFF', stage.night)).toBeGreaterThanOrEqual(7);
  });

  it('presses in gently on the micro curve and changes mood at YouTube pace (rule "speed", 2026-12-17)', () => {
    expect(parts.press.scale).toBeGreaterThanOrEqual(0.94);
    expect(parts.press.scale).toBeLessThan(1);
    expect(parts.press.duration).toBe(100);
    expect(parts.mood.duration).toBe(200);
    expect(easing.micro).toBe('cubic-bezier(0.2, 0, 0, 1)');
    expect(easing.mode).toBe('cubic-bezier(0.22, 1, 0.36, 1)');
    expect(parts.hero.radius).toBe(24);
    expect(parts.card.radius).toBe(20);
  });
});

describe('text YuhYarn cards (owner, 2026-12-16)', () => {
  it('use only the brand palette, and every word on every part of a card passes AA', async () => {
    const { textCards, brand, fusion, contrastRatio } = await import('../src');
    const palette = new Set<string>([...Object.values(brand), ...Object.values(fusion)]);
    for (const [id, c] of Object.entries(textCards)) {
      const fills = [c.fill, ...('fillTo' in c ? [c.fillTo] : [])];
      for (const f of fills) {
        expect(palette.has(f), `${id} fill`).toBe(true);
        expect(contrastRatio(c.ink, f), `${id} ink on ${f}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
