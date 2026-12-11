/** Rule 24 (owner, 2026-12-11): the app's bottom bar steps aside while the keyboard is up. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { SETTLE_MS, typingOnTouch, useKeyboardOpen, useWritingBar, useWritingBarShown } from '../src/typing';

const touch = (coarse: boolean) => {
  window.matchMedia = ((q: string) => ({ matches: coarse && q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
};

afterEach(() => {
  document.body.innerHTML = '';
});

describe('typing on a touch screen', () => {
  it('counts a focused text field or text area on a touch screen', () => {
    touch(true);
    document.body.innerHTML = '<input id="a" type="text"><textarea id="b"></textarea>';
    (document.getElementById('a') as HTMLInputElement).focus();
    expect(typingOnTouch()).toBe(true);
    (document.getElementById('b') as HTMLTextAreaElement).focus();
    expect(typingOnTouch()).toBe(true);
  });

  it('leaves the bar alone for a ticked box, nothing focused, or a computer with a mouse', () => {
    touch(true);
    document.body.innerHTML = '<input id="c" type="checkbox"><textarea id="b"></textarea>';
    (document.getElementById('c') as HTMLInputElement).focus();
    expect(typingOnTouch()).toBe(false);
    (document.activeElement as HTMLElement).blur();
    expect(typingOnTouch()).toBe(false);
    touch(false);
    (document.getElementById('b') as HTMLTextAreaElement).focus();
    expect(typingOnTouch()).toBe(false);
  });
});

describe('the bottom bar while typing', () => {
  it('hides at once, and stays hidden while the focus moves from the field to Send, so Send stays under the finger', () => {
    vi.useFakeTimers();
    touch(true);
    document.body.innerHTML = '<textarea id="b"></textarea><button id="send">Send</button>';
    const { result } = renderHook(() => useKeyboardOpen());
    act(() => (document.getElementById('b') as HTMLTextAreaElement).focus());
    expect(result.current).toBe(true);
    act(() => (document.getElementById('send') as HTMLButtonElement).focus());
    expect(result.current).toBe(true);
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 1));
    expect(result.current).toBe(false);
    vi.useRealTimers();
  });
});

describe('the bottom bar while a writing bar is on screen', () => {
  // Owner, 2026-12-11: "the bottom bar should not be shown here as it should be replaced by the bar above it. This
  // should be applicable in both case where the keyboard is popped up or collapsed."
  it('stays away while any writing bar is open, keyboard up or down, and comes back when the last one closes', () => {
    touch(false);
    const shown = renderHook(() => useWritingBarShown());
    expect(shown.result.current).toBe(false);
    const comments = renderHook(() => useWritingBar());
    expect(shown.result.current).toBe(true);
    const turns = renderHook(() => useWritingBar());
    comments.unmount();
    expect(shown.result.current).toBe(true);
    turns.unmount();
    expect(shown.result.current).toBe(false);
  });

  it('can be switched off by a bar that is not docked', () => {
    const shown = renderHook(() => useWritingBarShown());
    const bar = renderHook(({ on }) => useWritingBar(on), { initialProps: { on: false } });
    expect(shown.result.current).toBe(false);
    bar.rerender({ on: true });
    expect(shown.result.current).toBe(true);
    bar.unmount();
    expect(shown.result.current).toBe(false);
  });
});
