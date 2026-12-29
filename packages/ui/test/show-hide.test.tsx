/** Show and hide (rule "show-hide"; owner, 2026-12-25): the one eye and its dots. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { icons } from '@yuhshi/icons';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HIDDEN_DOTS, HiddenDetails, hideShown, TextField, ThemeProvider } from '../src';

afterEach(cleanup);
const box = (id: string) => screen.getByTestId(id) as HTMLInputElement;

describe('the eye', () => {
  it('every password box has it: dots first, letters after a tap, dots again when hidden for them', () => {
    render(<ThemeProvider><TextField label="Password" secureTextEntry value="kettle river" onChangeText={() => undefined} testID="p" /></ThemeProvider>);
    expect(box('p').type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show: Password' }));
    expect(box('p').type).not.toBe('password');
    expect(box('p').value).toBe('kettle river');
    act(() => hideShown());
    expect(box('p').type).toBe('password');
  });
  it('an account number is dotted but never a password box, so no browser offers to keep it', () => {
    render(<ThemeProvider><TextField label="Account number" secret="typed" value="0123456789" onChangeText={() => undefined} testID="a" /></ThemeProvider>);
    expect(box('a').type).not.toBe('password');
    expect(screen.getByRole('button', { name: 'Show: Account number' })).toBeTruthy();
  });
  it('what YuhShi already has is not in the page until it is shown, and its length is not given away', () => {
    render(<ThemeProvider><TextField label="Your real name" secret="kept" value="Ama Serwaa Mensah" onChangeText={() => undefined} testID="n" /></ThemeProvider>);
    expect(box('n').value).toBe(HIDDEN_DOTS);
    expect(document.body.innerHTML).not.toContain('Serwaa');
    expect(box('n').readOnly || box('n').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('n-eye'));
    expect(box('n').value).toBe('Ama Serwaa Mensah');
  });
  it('an empty box can be typed in at once, and a mistake is shown so it can be put right', () => {
    const typed = vi.fn();
    const { rerender } = render(<ThemeProvider><TextField label="Your real name" secret="kept" value="" onChangeText={typed} testID="n" /></ThemeProvider>);
    fireEvent.change(box('n'), { target: { value: 'A' } });
    expect(typed).toHaveBeenCalledWith('A');
    rerender(<ThemeProvider><TextField label="Your real name" secret="kept" value="A" onChangeText={typed} testID="n" /></ThemeProvider>);
    expect(box('n').value).toBe('A');
    act(() => hideShown());
    expect(box('n').value).toBe(HIDDEN_DOTS);
    rerender(<ThemeProvider><TextField label="Your real name" secret="kept" error="Too short" value="A" onChangeText={typed} testID="n" /></ThemeProvider>);
    expect(box('n').value).toBe('A');
  });
  it('the eye is the YuhViews eye, and copying is its own icon beside it that copies without showing', async () => {
    const run = vi.fn(async () => true);
    render(<ThemeProvider><HiddenDetails what="Codes" copy={{ label: 'Copy: Codes', run, copied: 'Copied', cant: 'Copy it by hand', testID: 'cp' }} groups={[{ values: ['AB12'] }]} testID="c" /></ThemeProvider>);
    const paths = (n: 'show' | 'yuh-views') => icons[n].svg.replace(/^.*?<\/title>/, '');
    expect(paths('show')).toBe(paths('yuh-views'));
    const copy = screen.getByRole('button', { name: 'Copy: Codes' });
    expect(copy.textContent).toBe('');
    fireEvent.click(copy);
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('AB12');
  });
  it('codes show together with one eye and say Hidden to a screen reader', () => {
    render(<ThemeProvider><HiddenDetails what="Codes" groups={[{ label: 'Recovery code', values: ['AB12'] }, { label: 'Backup codes', values: ['C3', 'D4'] }]} testID="c" /></ThemeProvider>);
    expect(screen.getAllByLabelText('Hidden')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('AB12');
    fireEvent.click(screen.getByTestId('c-eye'));
    for (const v of ['AB12', 'C3', 'D4']) expect(screen.getByText(v)).toBeTruthy();
  });
  it('a code with dashes keeps each group whole, and is the same code when copied by hand', () => {
    render(<ThemeProvider><HiddenDetails what="Codes" groups={[{ values: ['KQ7MP-4XN2R-3CVJD'], testID: 'v' }]} testID="c" /></ThemeProvider>);
    fireEvent.click(screen.getByTestId('c-eye'));
    expect(screen.getByTestId('v').textContent).toBe('KQ7MP-4XN2R-3CVJD');
    expect([...screen.getByTestId('v').children].map((e) => e.textContent)).toEqual(['KQ7MP-', '4XN2R-', '3CVJD']);
    // In Arabic each group is still read left to right, so its dash stays at its end.
    expect([...screen.getByTestId('v').children].every((e) => e.getAttribute('dir') === 'ltr')).toBe(true);
  });
});
