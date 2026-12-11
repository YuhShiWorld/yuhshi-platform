/** Rule 24 (owner, 2026-12-11): the app's bottom bar steps aside while the keyboard is up. */
import { afterEach, describe, expect, it } from 'vitest';
import { typingOnTouch } from '../src/typing';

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
