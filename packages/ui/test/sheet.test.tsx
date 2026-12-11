/**
 * Sheets (owner, 2026-12-10, every YuhShi app and site): swipe on touch devices, Close only where swiping isn't
 * possible (a mouse or trackpad, a TV, keyboard use); a screen reader always has Close; a tap outside closes.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { gestureDistance, gestureEnd, gestureStarts, Sheet, sheetContentTakesDrag, sheetDragEnd, sheetDragOffset, sheetMaxHeight, sheetShowsClose, sheetTopLine, ThemeProvider } from '../src';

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
      <Sheet open title="Phrases in English" closeLabel="Close" words={{ handle: 'Drag down to close' }} onClose={onClose} testID="sheet">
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
    expect(screen.getByLabelText('Drag down to close')).toBeTruthy();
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
  it('keyboard use shows Close', async () => {
    pointers(false, true);
    show();
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })));
    expect(screen.getByTestId('sheet-close')).toBeTruthy();
    // Pressing down keeps the layout still, so the press lands where it started; the click hands back to touch.
    act(() => void document.dispatchEvent(new Event('pointerdown')));
    expect(screen.getByTestId('sheet-close')).toBeTruthy();
    await act(async () => {
      document.dispatchEvent(new Event('click'));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByTestId('sheet-close')).toBeNull();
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
  it('as easy as YouTube (owner, 2026-12-10): a drag past 20% (at most 120 points) or a flick at 0.3 closes; less settles back', () => {
    expect(sheetDragEnd({ dy: 50, vy: 0.1, height: 300 })).toBe('back');
    expect(sheetDragEnd({ dy: 61, vy: 0.1, height: 300 })).toBe('close');
    expect(sheetDragEnd({ dy: 15, vy: 0.3, height: 300 })).toBe('close');
    expect(sheetDragEnd({ dy: 15, vy: 0.29, height: 300 })).toBe('back');
    expect(sheetDragEnd({ dy: 121, vy: 0.2, height: 700 })).toBe('close');
    expect(sheetDragEnd({ dy: 119, vy: 0.2, height: 700 })).toBe('back');
  });
  it('one fixed height, no kick (owner, 2026-12-11): a drag only moves the sheet down, never up, and a drag up settles back', () => {
    expect(sheetDragOffset(80)).toBe(80);
    expect(sheetDragOffset(-40)).toBe(0);
    expect(sheetDragEnd({ dy: -200, vy: -2, height: 700 })).toBe('back');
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

describe('one gesture setting for YuhShi (owner, 2026-12-10)', () => {
  it('completes a flick at 0.3 points per ms or a drag past 20% of the item, at most 120 points, and springs back otherwise', () => {
    expect(gestureDistance(300)).toBe(60);
    expect(gestureDistance(2000)).toBe(120);
    expect(gestureEnd({ delta: 10, velocity: 0.3, size: 800 })).toBe('complete');
    expect(gestureEnd({ delta: 119, velocity: 0.1, size: 800 })).toBe('back');
    expect(gestureEnd({ delta: 120, velocity: 0.1, size: 800 })).toBe('complete');
    expect(gestureEnd({ delta: 200, velocity: -0.4, size: 800 })).toBe('back');
  });
  it('starts after 6 points, mostly along its own direction', () => {
    expect(gestureStarts(6, 0)).toBe(false);
    expect(gestureStarts(7, 0)).toBe(true);
    expect(gestureStarts(12, 10)).toBe(false);
  });
});

describe('the veil follows the sheet (owner, 2026-12-10)', () => {
  it('never animates the Modal itself, so no dim layer trails behind a closing sheet', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'components', 'Sheet.tsx'), 'utf8') as string;
    expect(src).toContain('animationType="none"');
    expect(src).not.toMatch(/animationType=\{[^}]*'slide'/);
    expect(src).toMatch(/opacity: veil/);
  });
});

describe('long lists drop down (owner, 2026-12-10)', () => {
  it('shows one field with the choice, opens the list in place, and closes when picked; short lists and lists with hints stay shown', async () => {
    const { Choice, choiceIsMenu } = await import('../src');
    const five = ['a', 'b', 'c', 'd', 'e'].map((v) => ({ value: v, label: `Option ${v}` }));
    expect(choiceIsMenu(five)).toBe(true);
    expect(choiceIsMenu(five.slice(0, 4))).toBe(false);
    expect(choiceIsMenu(five.map((o) => ({ ...o, hint: 'Read this first' })))).toBe(false);
    expect(choiceIsMenu(five, 'full')).toBe(false);
    expect(choiceIsMenu(five.slice(0, 3), 'menu')).toBe(true);
    const picked: string[] = [];
    render(
      <ThemeProvider preference="light">
        <Choice label="Language" options={five} value="a" onChange={(v) => picked.push(v)} testID="lang" />
      </ThemeProvider>,
    );
    expect(screen.queryByTestId('lang-c')).toBeNull();
    fireEvent.click(screen.getByTestId('lang-menu'));
    fireEvent.click(screen.getByTestId('lang-c'));
    expect(picked).toEqual(['c']);
    expect(screen.queryByTestId('lang-c')).toBeNull();
    expect(screen.getByTestId('lang-menu')).toBeTruthy();
  });
});

describe('one standard height, YouTube’s (owner, 2026-12-11: "none goes above that height")', () => {
  it('upright phones and tablets: the line sits under a full-width 16:9 video below the top safe area', () => {
    expect(sheetTopLine({ width: 360, height: 780, top: 24 })).toBe(227); // Android phone: the sheet keeps 553 of 780 (71%)
    expect(sheetTopLine({ width: 390, height: 844, top: 47 })).toBe(266); // iPhone: 578 of 844 (68%)
    expect(sheetTopLine({ width: 768, height: 1024, top: 24 })).toBe(456); // iPad upright: 568 of 1024 (55%)
  });
  it('sideways screens and computers: never taller than YouTube’s player, two thirds of the screen', () => {
    expect(sheetTopLine({ width: 844, height: 390 })).toBe(130);
    expect(sheetTopLine({ width: 1280, height: 720 })).toBe(240);
    expect(sheetTopLine({ width: 1280, height: 720, top: 300 })).toBe(300);
  });
  it('a sheet stops at the line whatever it sits in: the screen, or a video stage that starts lower and ends above the tab bar', () => {
    const line = sheetTopLine({ width: 390, height: 844, top: 47 });
    expect(sheetMaxHeight({ line, roomTop: 0, room: 844 })).toBe(578);
    expect(sheetMaxHeight({ line, roomTop: 100, room: 660 })).toBe(494);
    // A short sheet is never stretched: the limit is a ceiling only.
    expect(sheetMaxHeight({ line, roomTop: 0, room: 844 })).toBeLessThanOrEqual(844 - line);
  });
  it('with the keyboard open it gets shorter instead of climbing, but keeps room for the field and its suggestions', () => {
    const line = sheetTopLine({ width: 390, height: 844, top: 47 });
    // The room ends where a 336-point keyboard starts: the sheet keeps the same top line.
    expect(sheetMaxHeight({ line, roomTop: 0, room: 844 - 336 })).toBe(844 - 336 - line);
    // Sideways with a keyboard there is almost no room under the line: it keeps 240 points (the field stays in view).
    expect(sheetMaxHeight({ line: 130, roomTop: 0, room: 390 - 160 })).toBe(230);
    expect(sheetMaxHeight({ line: 130, roomTop: 0, room: 300 })).toBe(240);
  });
});

describe('the bottom bar is never raised or pushed (owner, 2026-12-11: "Same way facebook operates with the bottom bar")', () => {
  it('every sheet from the bottom opens over the whole app and covers the bottom bar; only side panels stay inside their parent', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(process.cwd(), 'src/components/Sheet.tsx'), 'utf8');
    expect(src).toMatch(/const inside = layer === 'overlay' && side;/);
    expect(src).toMatch(/if \(inside\) return open \? body : null;/);
  });
});
