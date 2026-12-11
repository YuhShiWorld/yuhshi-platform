// Flags show at once (owner, 2026-12-11): every Flag draws from the one flag file, in the same frame once it is loaded.
import { describe, expect, it, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { loadFlags } from '@yuhshi/icons/src/flags/index';
import { Flag, ThemeProvider } from '../src';

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<ThemeProvider preference="light">{ui}</ThemeProvider>);

describe('Flag', () => {
  it('keeps a quiet same-size circle before the flag file arrives, starts the one load itself, then draws', async () => {
    const r = wrap(<Flag code="NG" size={24} testID="f" />);
    const circle = r.getByTestId('f');
    expect(circle.querySelector('[data-testid="svg"]')).toBeNull();
    expect(circle.getAttribute('aria-hidden')).toBe('true');
    await act(async () => {
      await loadFlags();
    });
    expect(circle.querySelector('[data-testid="svg"]')?.innerHTML).toContain('#008753');
  });
  it('draws a flag in its very first frame once the file is loaded (no filling in late)', () => {
    let firstFrame: string | undefined;
    function Probe() {
      return (
        <div
          ref={(el) => {
            if (el && firstFrame === undefined) firstFrame = el.innerHTML;
          }}
        >
          <Flag code="br" />
        </div>
      );
    }
    wrap(<Probe />);
    expect(firstFrame).toContain('<svg');
  });
  it('leaves the circle empty for a code outside the 247, never guessing', () => {
    const r = wrap(<Flag code="XX" testID="x" />);
    expect(r.getByTestId('x').querySelector('[data-testid="svg"]')).toBeNull();
  });
});
