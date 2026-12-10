/**
 * Sheets (owner, 2026-12-10, every YuhShi app and site): swipe on touch devices, Close only where swiping isn't
 * possible (a mouse or trackpad, a TV, keyboard use); a screen reader always has Close; a tap outside closes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { Sheet, sheetContentTakesDrag, sheetDragEnd, sheetShowsClose, ThemeProvider } from '../src';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const device = { web: true, tv: false, finePointer: false, coarsePointer: true, keyboard: false };

function pointers(fine: boolean, coarse: boolean) {
  window.matchMedia = ((q: string) => ({ matches: q === '(any-pointer: fine)' ? fine : q === '(pointer: coarse)' ? coarse : false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
}
const show = (onClose = () => {}) =>
  render(
    <ThemeProvider preference="light">
      <Sheet open title="Phrases in English" closeLabel="Close" words={{ handle: 'Drag to resize or close', expand: 'Expand', shrink: 'Shrink' }} onClose={onClose} testID="sheet">
        <></>
      </Sheet>
    </ThemeProvider>,
  );

describe('when Close shows', () => {
  it('phones and tablets swipe, with no Close', () => {
    expect(sheetShowsClose(device)).toBe(false);
    expect(sheetShowsClose({ ...device, web: false, coarsePointer: false })).toBe(false);
  });
  it('a computer with a mouse or trackpad, a laptop with a touch screen and a trackpad, a TV and keyboard use show Close', () => {
    expect(sheetShowsClose({ ...device, finePointer: true, coarsePointer: false })).toBe(true);
    expect(sheetShowsClose({ ...device, web: false, tv: true })).toBe(true);
    expect(sheetShowsClose({ ...device, keyboard: true })).toBe(true);
  });
  it('a touch screen with a stylus or mouse plugged in still swipes when the finger is the main pointer', () => {
    expect(sheetShowsClose({ ...device, finePointer: true, coarsePointer: true })).toBe(false);
  });
  it('draws Close on a desktop and not on a phone; the handle is announced', () => {
    pointers(true, false);
    show();
    expect(screen.getByTestId('sheet-close')).toBeTruthy();
    cleanup();
    pointers(false, true);
    show();
    expect(screen.queryByTestId('sheet-close')).toBeNull();
    expect(screen.getByLabelText('Drag to resize or close')).toBeTruthy();
  });
  it('keeps a Close a screen reader can reach on a phone, not drawn on screen', async () => {
    vi.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    pointers(false, true);
    const onClose = vi.fn();
    show(onClose);
    const hidden = await screen.findByTestId('sheet-close-reader');
    expect(hidden.getAttribute('aria-label')).toBe('Close');
    fireEvent.click(hidden);
    expect(onClose).toHaveBeenCalled();
  });
  it('keyboard use shows Close', () => {
    pointers(false, true);
    show();
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })));
    expect(screen.getByTestId('sheet-close')).toBeTruthy();
    act(() => void document.dispatchEvent(new Event('pointerdown')));
  });
  it('a tap outside always closes', () => {
    pointers(false, true);
    const onClose = vi.fn();
    show(onClose);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('dragging', () => {
  const short = { start: 300, half: 400, full: 300, resizable: false };
  const tall = { start: 700, half: 400, full: 700, resizable: true };
  it('a drag down past a quarter of the sheet, or a quick flick, closes', () => {
    expect(sheetDragEnd({ ...short, dy: 70, vy: 0.2 })).toEqual({ to: 'natural', height: 300 });
    expect(sheetDragEnd({ ...short, dy: 90, vy: 0.2 })).toEqual({ to: 'close' });
    expect(sheetDragEnd({ ...short, dy: 20, vy: 2 })).toEqual({ to: 'close' });
  });
  it('a tall sheet has half and full stops: down to half, up to full, further down closes', () => {
    expect(sheetDragEnd({ ...tall, dy: 250, vy: 0.3 })).toEqual({ to: 'half', height: 400 });
    expect(sheetDragEnd({ ...tall, start: 400, dy: -200, vy: -0.3 })).toEqual({ to: 'full', height: 700 });
    expect(sheetDragEnd({ ...tall, start: 400, dy: -20, vy: -1 })).toEqual({ to: 'full', height: 700 });
    expect(sheetDragEnd({ ...tall, start: 400, dy: 120, vy: 0.3 })).toEqual({ to: 'close' });
  });
  it('a drag inside scrolled content scrolls; only at the top does a drag down move the sheet', () => {
    expect(sheetContentTakesDrag(120, { dx: 0, dy: 60 })).toBe(false);
    expect(sheetContentTakesDrag(0, { dx: 0, dy: -60 })).toBe(false);
    expect(sheetContentTakesDrag(0, { dx: 40, dy: 30 })).toBe(false);
    expect(sheetContentTakesDrag(0, { dx: 0, dy: 60 })).toBe(true);
  });
});

describe('names stay whole (owner, 2026-12-10, L20)', () => {
  it('never lets G-YuhGo or G-YuhSet break at the hyphen, and leaves other hyphens alone', async () => {
    const { keepNamesWhole } = await import('../src');
    expect(keepNamesWhole('From a G-YuhGo and a G-YuhSet')).toBe('From a G‑YuhGo and a G‑YuhSet');
    expect(keepNamesWhole('Two-step check')).toBe('Two-step check');
  });
});
