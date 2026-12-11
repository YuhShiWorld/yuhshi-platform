import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { Composer, composerLabel, handlesIn, mentionSpans, ThemeProvider, type ComposerHandle } from '../src';

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<ThemeProvider preference="light">{ui}</ThemeProvider>);

describe('Composer: the docked writing bar (owner, 2026-12-11)', () => {
  it('finds @handles the way sending does: start of the words or after a space, never inside an email', () => {
    expect(handlesIn('@ama hi @Kofi. and me@mail.com @x')).toEqual(['ama', 'kofi']);
    const spans = mentionSpans('hi @ama and @nobody', (h) => h === 'ama');
    expect(spans.filter((s) => s.handle).map((s) => s.text)).toEqual(['@ama']);
    expect(spans.map((s) => s.text).join('')).toBe('hi @ama and @nobody');
  });

  it('shows its label inside the empty box, and as a small line above once there are words; no placeholder', () => {
    expect(composerLabel('')).toBe('inside');
    expect(composerLabel('a')).toBe('above');
    wrap(<Composer label="Comment as Ama" value="" onChangeText={() => {}} onSend={() => {}} sendLabel="Send" testID="box" sendTestID="send" />);
    const box = screen.getByTestId('box');
    expect(box.getAttribute('aria-label')).toBe('Comment as Ama');
    expect(box.getAttribute('placeholder')).toBeNull();
  });

  it('sends only with words, says who is being replied to, and Cancel stops the reply', () => {
    const onSend = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = wrap(<Composer label="Reply as Ama" value="" onChangeText={() => {}} onSend={onSend} sendLabel="Send" replying={{ lead: 'Replying to', name: 'Kofi', cancelLabel: 'Cancel', onCancel }} testID="box" replyingTestID="replying" />);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByTestId('replying').textContent).toContain('Replying to');
    expect(screen.getByTestId('replying').textContent).toContain('Kofi');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    rerender(<ThemeProvider preference="light"><Composer label="Reply as Ama" value="@kofi yes" onChangeText={() => {}} onSend={onSend} sendLabel="Send" testID="box" /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('opens the keyboard on Reply through its handle', () => {
    const ref = createRef<ComposerHandle>();
    wrap(<Composer ref={ref} label="Comment as Ama" value="" onChangeText={() => {}} onSend={() => {}} sendLabel="Send" testID="box" />);
    ref.current?.focus();
    expect(document.activeElement).toBe(screen.getByTestId('box'));
  });
});
