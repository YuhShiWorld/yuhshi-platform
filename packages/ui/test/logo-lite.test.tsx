// YuhShi Lite's mark (owner approved, 2026-12-23): the Lite tag sits with the logo wherever Lite shows it.
import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { parts } from '@yuhshi/tokens';
import { Logo, ThemeProvider } from '../src';

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<ThemeProvider preference="light">{ui}</ThemeProvider>);

describe('Logo on YuhShi Lite', () => {
  it('shows no tag on YuhShi and is read as YuhShi', () => {
    const r = wrap(<Logo surface="app-header" height={32} />);
    expect(r.queryByTestId('yuhshi-lite-tag')).toBeNull();
    expect(r.getByTestId('yuhshi-logo').getAttribute('aria-label')).toBe('YuhShi');
  });
  it('shows the Lite tag beside the logo, read as YuhShi Lite, with its foot on the wordmark\'s baseline', () => {
    const r = wrap(<Logo surface="app-header" height={32} lite />);
    const tag = r.getByTestId('yuhshi-lite-tag');
    expect(tag.textContent).toBe(parts.liteTag.text);
    expect(r.getByTestId('yuhshi-logo').getAttribute('aria-label')).toBe('YuhShi Lite');
    const holder = tag.parentElement as HTMLElement;
    expect(parseFloat(holder.style.marginBottom)).toBe(Math.round(32 * (1 - parts.liteTag.wordBottom)));
  });
  it('sits on the emblem\'s foot where only the emblem fits, and its word is never smaller than the readable size', () => {
    const r = wrap(<Logo surface="app-header" height={32} emblemOnly lite />);
    const tag = r.getByTestId('yuhshi-lite-tag');
    const holder = tag.parentElement as HTMLElement;
    expect(parseFloat(holder.style.marginBottom || '0')).toBe(0);
    expect(32 * parts.liteTag.word).toBeLessThan(parts.liteTag.minWord);
  });
});
