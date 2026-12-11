import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { contrastRatio, darkTheme, lightTheme } from '@yuhshi/tokens';
import { EngagementWord, Mineral, ThemeProvider, engagementTint, wordStyle, withAlpha } from '../src';

afterEach(cleanup);

describe('Public engagement levels (owner, 2026-12-11)', () => {
  it('draws a mineral only for the 11 in the register, hidden from screen readers', () => {
    render(<ThemeProvider preference="light"><Mineral id="gold" testID="m" /><Mineral id="emerald" testID="none" /></ThemeProvider>);
    expect(screen.getByTestId('m').getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByTestId('none')).toBeNull();
  });

  it('writes the word out and grows stronger with each level', () => {
    render(<ThemeProvider preference="light"><EngagementWord word="Treasured" level={5} tint={engagementTint(lightTheme, 'pulse')} testID="w" /></ThemeProvider>);
    expect(screen.getByText('Treasured')).toBeTruthy();
    const t = engagementTint(lightTheme, 'pulse');
    expect(wordStyle(1, t, '#555555').pill).toBe(false);
    expect(wordStyle(3, t, '#555555').background).toBe(withAlpha(t.bright, 0.13));
    expect(wordStyle(4, t, '#555555').background).toBe(withAlpha(t.bright, 0.22));
    expect(wordStyle(5, t, '#555555').glow).toBe(t.bright);
  });

  it('keeps every word readable at 4.5:1 in light and dark', () => {
    for (const [theme, colors] of [['light', lightTheme], ['dark', darkTheme]] as const) {
      for (const role of ['pulse', 'human', 'horizon', 'orbit'] as const) {
        const t = engagementTint(colors, role);
        expect(contrastRatio('#FFFFFF', t.solid), `${theme} ${role} solid`).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(t.text, colors.background.main), `${theme} ${role} words`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
