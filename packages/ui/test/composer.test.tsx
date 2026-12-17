import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { Composer, composerLabel, composerPanelHeight, handlesIn, mentionSpans, ThemeProvider, type ComposerHandle } from '../src';
import { parts } from '@yuhshi/tokens';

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

  it('opens a panel in the keyboard\'s place under the tools and Send, and every way back to typing closes it', () => {
    const onClose = vi.fn();
    const bar = (panel: boolean) => (
      <ThemeProvider preference="light">
        <Composer label="Comment as Ama" value="" onChangeText={() => {}} onSend={() => {}} sendLabel="Send" tools={<span data-testid="tools" />} panel={panel ? <span data-testid="emoji" /> : null} onPanelClose={onClose} panelCloseLabel="Back to typing" testID="box" />
      </ThemeProvider>
    );
    const { rerender } = render(bar(true));
    // The panel comes after the tools and Send, so they never move when it opens.
    const order = [...document.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
    expect(order.indexOf('emoji')).toBeGreaterThan(order.indexOf('tools'));
    expect(order.indexOf('box-panel')).toBeGreaterThan(order.indexOf('tools'));
    // Its close button (a grip on touch screens, a button on computers).
    fireEvent.click(screen.getByRole('button', { name: 'Back to typing' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    // Esc on a keyboard closes the panel only: the sheet round the bar never hears it.
    const sheet = vi.fn();
    document.addEventListener('keyup', sheet);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyUp(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(sheet).not.toHaveBeenCalled();
    document.removeEventListener('keyup', sheet);
    // A tap in the box to type.
    // A tap in the box a moment later (not the focus a browser hands back as the panel opens) goes back to typing.
    const later = Date.now() + 2000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    fireEvent.focus(screen.getByTestId('box'));
    clock.mockRestore();
    expect(onClose).toHaveBeenCalledTimes(3);
    rerender(bar(false));
    expect(screen.queryByTestId('box-panel')).toBeNull();
    fireEvent.keyUp(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('sizes a panel like the keyboard on touch screens, fixed on computers, and to its content while typing in it', () => {
    const C = parts.composer;
    expect(composerPanelHeight({ touch: true, keyboardUp: false, keyboard: 300, screen: 800 })).toBe(300);
    expect(composerPanelHeight({ touch: true, keyboardUp: false, keyboard: 120, screen: 800 })).toBe(C.panelMin);
    expect(composerPanelHeight({ touch: true, keyboardUp: false, keyboard: 700, screen: 800 })).toBe(800 * C.panelMaxShare);
    expect(composerPanelHeight({ touch: false, keyboardUp: false, keyboard: 0, screen: 900 })).toBe(C.panelDesk);
    expect(composerPanelHeight({ touch: true, keyboardUp: true, keyboard: 300, screen: 800 })).toBeUndefined();
  });
});
