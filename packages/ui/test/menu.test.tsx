// Menu order (owner, 2026-12-18, LOCKED "menu-order"): the shared parts sort themselves A–Z in the reader's language.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Choice, MenuGroup, Row, ThemeProvider } from '../src';

afterEach(cleanup);

const labels = (root: HTMLElement) => [...root.querySelectorAll('[role="radio"]')].map((e) => e.getAttribute('aria-label'));

describe('menu-order in the shared parts', () => {
  it('Choice shows options A–Z in the reader language, your own first, and keeps a fixed order', () => {
    const opts = [{ value: 'z', label: 'Zèbre' }, { value: 'e', label: 'Été' }, { value: 'a', label: 'abricot' }, { value: 'b', label: 'Banane' }, { value: 'c', label: 'Cerise' }];
    render(<ThemeProvider lang="fr"><Choice label="Fruit" options={opts} value={null} onChange={() => undefined} layout="full" testID="c" /></ThemeProvider>);
    expect(labels(screen.getByTestId('c'))).toEqual(['abricot', 'Banane', 'Cerise', 'Été', 'Zèbre']);
    cleanup();
    render(<ThemeProvider lang="fr"><Choice label="Fruit" options={opts} value={null} onChange={() => undefined} layout="full" first={['z']} testID="c" /></ThemeProvider>);
    expect(labels(screen.getByTestId('c'))[0]).toBe('Zèbre');
    cleanup();
    render(<ThemeProvider lang="fr"><Choice label="Fruit" options={opts} value={null} onChange={() => undefined} layout="full" order={{ fixed: 'scale' }} testID="c" /></ThemeProvider>);
    expect(labels(screen.getByTestId('c'))).toEqual(['Zèbre', 'Été', 'abricot', 'Banane', 'Cerise']);
  });
  it('long lists get letter headers and a jump row', () => {
    const opts = 'ABCDEFGHIJKLMNOPQ'.split('').map((l) => ({ value: l, label: `${l}land` }));
    render(<ThemeProvider><Choice label="Place" options={opts} value={null} onChange={() => undefined} layout="full" testID="p" jumpLabel="Jump to letter" /></ThemeProvider>);
    expect(screen.getByTestId('p-letter-A')).toBeTruthy();
    // On a small screen or at large text the letters fold into one button.
    const folded = screen.queryByTestId('p-jump-open');
    if (folded) fireEvent.click(folded);
    expect(screen.getByTestId('p-jump-Q')).toBeTruthy();
  });
  it('MenuGroup sorts rows A–Z with risky and leaving rows last, and never reshuffles while open', () => {
    const group = (account: string) => (
      <ThemeProvider>
        <MenuGroup testID="m">
          <Row title="Sign out" leaving testID="r-out" />
          <Row title="Privacy" testID="r-privacy" />
          <Row title="Report" danger testID="r-report" />
          <Row title={account} testID="r-account" />
          <Row title="🎨 Appearance" testID="r-appearance" />
        </MenuGroup>
      </ThemeProvider>
    );
    const order = () => [...screen.getByTestId('m').querySelectorAll('[data-testid^="r-"]')].map((e) => e.getAttribute('data-testid'));
    const { rerender } = render(group('Account'));
    expect(order()).toEqual(['r-account', 'r-appearance', 'r-privacy', 'r-report', 'r-out']);
    rerender(group('Zone'));
    expect(order()).toEqual(['r-account', 'r-appearance', 'r-privacy', 'r-report', 'r-out']);
  });
});
