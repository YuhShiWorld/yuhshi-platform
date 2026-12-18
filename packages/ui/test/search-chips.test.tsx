// The creator's search chips (owner, 2026-12-17: Facebook's row at the top of a Reel's comments, "That is for the
// creator"): one row, the search glass on the first, each chip a link that opens the creator's videos.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SearchChips, ThemeProvider } from '../src';

afterEach(cleanup);

describe('SearchChips', () => {
  it('draws one link per chip, spoken in full, and nothing when there are none', () => {
    const open = vi.fn();
    const chips = [
      { id: 'topic', label: 'Chioma Mercy Jollof', spoken: 'Watch Chioma Mercy Jollof', onPress: open },
      { id: 'glints', label: 'Chioma Mercy YuhGlints', spoken: 'Watch Chioma Mercy YuhGlints', onPress: () => undefined },
    ];
    render(<ThemeProvider><SearchChips chips={chips} label="More from this creator" testID="s" /></ThemeProvider>);
    expect(screen.getByTestId('s-topic').getAttribute('aria-label')).toBe('Watch Chioma Mercy Jollof');
    fireEvent.click(screen.getByTestId('s-topic'));
    expect(open).toHaveBeenCalledTimes(1);
    cleanup();
    const { container } = render(<ThemeProvider><SearchChips chips={[]} label="x" /></ThemeProvider>);
    expect(container.textContent).toBe('');
  });
});
