/**
 * Rule "keyboard" (registers/universal.v1.json; owner, 2026-12-10: "the text field should stay above the keyboard area
 * at all times ... across all applicable areas in the entire YuhShi ecosystem" and "across all devices as well"): the
 * field being typed in is never hidden by the on-screen keyboard, whether the device makes the page shorter (Android,
 * Chrome) or draws the keyboard over it (iOS, Safari, in-app browsers).
 */
import { writingIn } from '../src/gesture';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { View } from 'react-native';
import { motion, parts } from '@yuhshi/tokens';
import universal from '../../../registers/universal.v1.json';
import { Button, Composer, roomTop, expectedKeyboardInset, keyboardJustPutAway, useCloseWithKeyboard, KeyboardGroup, KeyboardHides, KeyboardRoom, KeyboardScroll, keyboardInsetFromViewport, keyboardOverlap, revealDelta, TextField, ThemeProvider } from '../src';

const root = join(process.cwd(), '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
function files(dir: string, ext: RegExp, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === 'node_modules' || name === 'dist' || name === '.next') continue;
    const p = join(dir, name);
    if (statSync(join(root, p)).isDirectory()) files(p, ext, out);
    else if (ext.test(name)) out.push(p);
  }
  return out;
}
const code = [...files('apps/app/src', /\.tsx?$/), ...files('packages/ui/src', /\.tsx?$/)];

/** The opening tags of a JSX element in a file (up to the `>` that closes the tag, braces respected). */
function openingTags(text: string, name: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(`<${name}\\b`, 'g'))) {
    let depth = 0;
    for (let j = m.index!; j < text.length; j++) {
      const c = text[j];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) {
        out.push(text.slice(m.index!, j + 1));
        break;
      }
    }
  }
  return out;
}

const G = parts.keyboard.gap;

// The browser's visual viewport (what the keyboard shrinks), there from the start as in every current browser.
const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });

describe('where the keyboard is', () => {
  it('a browser that draws the keyboard over the page reports how much it covers', () => {
    expect(keyboardInsetFromViewport({ innerHeight: 800, height: 500, offsetTop: 0, scale: 1 })).toBe(300);
    // Safari panned the page up to show the field: the keyboard still covers the bottom from the page's view.
    expect(keyboardInsetFromViewport({ innerHeight: 800, height: 500, offsetTop: 120, scale: 1 })).toBe(180);
  });
  it('a browser that made the page shorter, pinch zoom and small bars are not a keyboard', () => {
    expect(keyboardInsetFromViewport({ innerHeight: 500, height: 500, offsetTop: 0, scale: 1 })).toBe(0);
    expect(keyboardInsetFromViewport({ innerHeight: 800, height: 400, offsetTop: 0, scale: 2 })).toBe(0);
    expect(keyboardInsetFromViewport({ innerHeight: 800, height: 750, offsetTop: 0, scale: 1 })).toBe(0);
  });
  it('a view reaches under the keyboard only by the part below its top edge, and not at all once the page is shorter', () => {
    expect(keyboardOverlap(800, 500)).toBe(300);
    expect(keyboardOverlap(500, 500)).toBe(0);
    expect(keyboardOverlap(800, null)).toBe(0);
    // A phone's own bar or a slightly shorter window is not counted twice.
    expect(keyboardOverlap(548, 500)).toBe(0);
  });
});

describe('where the keyboard is expected', () => {
  // Owner's screenshots (the preview inside the Claude app on an Android phone: a screen 412 by 891, the page 756 to 785
  // high under the app's own bar) are never told about the keyboard. On 2026-12-18 it covered 367 of the page, twice,
  // and any room bigger than that showed as an empty band ("this should be adjusted ... to exactly fit"): the share is
  // that keyboard's, so the room ends exactly where it starts.
  it('takes its share of the screen, not of the page, so a page inside another app makes exactly the keyboard\'s room', () => {
    const k = parts.keyboard;
    const phone = expectedKeyboardInset({ page: 785, screenWidth: 412, screenHeight: 891, wide: false, last: null });
    expect(phone).toBe(Math.round(891 * k.expectedShare));
    expect(Math.abs(phone - 367)).toBeLessThanOrEqual(1);
    // Turned on its side, the keyboard takes more of the shorter height.
    expect(expectedKeyboardInset({ page: 380, screenWidth: 891, screenHeight: 412, wide: true, last: null })).toBe(Math.round(380 * k.expectedShareWide));
    // A tablet's keyboard is not half its screen.
    expect(expectedKeyboardInset({ page: 1300, screenWidth: 1024, screenHeight: 1366, wide: false, last: null })).toBe(k.expectedMax);
    // Once the device has shown its keyboard, that is what counts.
    expect(expectedKeyboardInset({ page: 785, screenWidth: 412, screenHeight: 891, wide: false, last: 310 })).toBe(310);
  });
});

describe('bringing the field into view', () => {
  it('scrolls a field under the keyboard up until it is a gap clear of it', () => {
    expect(revealDelta({ fieldTop: 600, fieldBottom: 648, viewTop: 0, viewBottom: 500 })).toBe(648 + G - 500);
  });
  it('scrolls a field above the area down until it is a gap clear of the top', () => {
    expect(revealDelta({ fieldTop: -40, fieldBottom: 8, viewTop: 0, viewBottom: 500 })).toBe(-40 - G);
  });
  it('leaves a field that is already in view alone', () => {
    expect(revealDelta({ fieldTop: 100, fieldBottom: 148, viewTop: 0, viewBottom: 500 })).toBe(0);
  });
  it('keeps the top of a field taller than the room in view, never pushing it off the top', () => {
    expect(revealDelta({ fieldTop: 300, fieldBottom: 900, viewTop: 0, viewBottom: 500 })).toBe(300 - G);
  });
});

const behaviours: string[] = [];

describe('on a page (the Live panel, sheets, pop-ups)', () => {
  const rects: Record<string, { top: number; height: number }> = {};
  beforeAll(() => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const r = rects[this.getAttribute('data-testid') ?? ''] ?? { top: 0, height: 0 };
      return { x: 0, y: r.top, left: 0, top: r.top, width: 360, height: r.height, right: 360, bottom: r.top + r.height, toJSON() {} } as DOMRect;
    });
    (HTMLElement.prototype as unknown as { scroll: (o: { top: number; behavior?: string }) => void }).scroll = function (this: HTMLElement, o: { top: number; behavior?: string }) {
      behaviours.push(o.behavior ?? 'auto');
      this.scrollTop = o.top;
    };
  });
  afterEach(() => cleanup());

  it('a scrolling area brings the focused field back above the keyboard when the area gets shorter', async () => {
    // The panel is 600 high and the field sits near its bottom, in view.
    rects.panel = { top: 0, height: 600 };
    rects.search = { top: 500, height: 48 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="panel">
          <View style={{ height: 500 }} />
          <TextField label="Search languages" testID="search" />
        </KeyboardScroll>
      </ThemeProvider>,
    );
    const panel = screen.getByTestId('panel');
    const field = screen.getByTestId('search');
    act(() => void fireEvent.focus(field));
    await new Promise((r) => setTimeout(r, 50));
    expect(panel.scrollTop).toBe(0);
    // The keyboard opens: the panel shrinks to 300 and the field is now below its bottom (the bug in the Live panel).
    rects.panel = { top: 0, height: 300 };
    // The panel's own layout change (what the browser reports when it resizes) brings the field back.
    const layout = (panel as unknown as { __reactLayoutHandler?: (e: unknown) => void }).__reactLayoutHandler;
    expect(layout).toBeTypeOf('function');
    act(() => layout!({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 300 } } }));
    await waitFor(() => expect(panel.scrollTop).toBe(548 + G - 300));
  });

  it('keeps the words above a field in view with it where both fit, and wholly out of the way where they do not (2026-12-25)', async () => {
    for (const [height, to] of [[300, 40 - G], [90, Math.max(100 - G, 64)]] as const) {
      rects.ask = { top: 0, height };
      // Scrolled past: the label is 40 above the area and the box 20 of its own height above it.
      rects.question = { top: 100 - 200, height: 48 };
      rects['question-label'] = { top: 40 - 200, height: 24 };
      const { unmount } = render(
        <ThemeProvider preference="light">
          <KeyboardScroll testID="ask">
            <TextField label="What would you like to know?" testID="question" />
          </KeyboardScroll>
        </ThemeProvider>,
      );
      screen.getByTestId('ask').scrollTop = 200;
      act(() => void fireEvent.focus(screen.getByTestId('question')));
      await waitFor(() => expect(screen.getByTestId('ask').scrollTop).toBe(Math.max(0, to)));
      unmount();
    }
  });

  it('a field that focuses as it appears (a drop-down\'s search box) is brought into view too', async () => {
    // React focuses an autoFocus field before it fills the field's ref, so the area must read the ref when it measures.
    rects.drop = { top: 0, height: 300 };
    rects.find = { top: 500, height: 48 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="drop">
          <View style={{ height: 500 }} />
          <TextField label="Search languages" autoFocus testID="find" />
        </KeyboardScroll>
      </ThemeProvider>,
    );
    expect(document.activeElement).toBe(screen.getByTestId('find'));
    await waitFor(() => expect(screen.getByTestId('drop').scrollTop).toBe(548 + G - 300));
  });

  it('brings the field back when the words above it wrap onto more lines while it is focused (a narrower screen)', async () => {
    rects.narrow = { top: 0, height: 300 };
    rects.lang = { top: 500, height: 48 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="narrow">
          <View style={{ height: 500 }} />
          <TextField label="Search languages" testID="lang" />
        </KeyboardScroll>
      </ThemeProvider>,
    );
    const area = screen.getByTestId('narrow');
    act(() => void fireEvent.focus(screen.getByTestId('lang')));
    await waitFor(() => expect(area.scrollTop).toBe(548 + G - 300));
    // The column gets narrower (wide screens, a shorter window): the words above wrap and push the field 120 down,
    // while the area itself keeps its size. Only what it holds reports the change.
    rects.lang = { top: 300 - G - 48 + 120, height: 48 };
    const content = (area.firstElementChild as unknown as { __reactLayoutHandler?: (e: unknown) => void }).__reactLayoutHandler;
    expect(content).toBeTypeOf('function');
    act(() => content!({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 668 } } }));
    await waitFor(() => expect(area.scrollTop).toBe(548 + G - 300 + 120));
  });

  it('where the keyboard is drawn over the page (iOS, Safari), the area makes room at its end and lifts the field above it', async () => {
    rects.sheet = { top: 0, height: window.innerHeight };
    rects.note = { top: 600, height: 48 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="sheet" contentContainerStyle={{ paddingBottom: 8 }}>
          <View style={{ height: 600 }} />
          <TextField label="Note" testID="note" />
        </KeyboardScroll>
      </ThemeProvider>,
    );
    const sheet = screen.getByTestId('sheet');
    act(() => void fireEvent.focus(screen.getByTestId('note')));
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(sheet.scrollTop).toBe(648 + G - (window.innerHeight - 300)));
    expect(getComputedStyle(sheet.firstElementChild as HTMLElement).paddingBottom).toBe(`${8 + 300}px`);
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(getComputedStyle(sheet.firstElementChild as HTMLElement).paddingBottom).toBe('8px'));
  });

  it('the keyboard put away by the person (the phone\'s down arrow) leaves the field too, so a writing bar folds with it', async () => {
    // Owner, 2026-12-18: "Collapse the comment section with keyboard at every time ... across all applicable devices and browsers".
    render(
      <ThemeProvider preference="light">
        <TextField label="Note" testID="down-note" />
      </ThemeProvider>,
    );
    const field = screen.getByTestId('down-note') as HTMLElement;
    act(() => {
      field.focus();
      fireEvent.focus(field);
    });
    expect(document.activeElement).toBe(field);
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(document.activeElement).not.toBe(field));
    expect(keyboardJustPutAway()).toBe(true);
  });

  it("inside another app's window (never told of a keyboard) the page growing back is the keyboard put away, with no empty space (NEW UPDATE, 2026-12-22)", async () => {
    render(
      <ThemeProvider preference="light">
        <TextField label="Note" testID="grow-note" />
      </ThemeProvider>,
    );
    const field = screen.getByTestId('grow-note') as HTMLElement;
    act(() => {
      field.focus();
      fireEvent.focus(field);
    });
    const full = window.innerHeight;
    const resize = (h: number) => {
      Object.defineProperty(window, 'innerHeight', { value: h, configurable: true, writable: true });
      vv.height = h;
      act(() => {
        window.dispatchEvent(new Event('resize'));
        vv.dispatchEvent(new Event('resize'));
      });
    };
    // The window itself is made shorter for the keyboard (the visible area with it), then grows back.
    resize(full - 320);
    expect(document.activeElement).toBe(field);
    resize(full);
    await waitFor(() => expect(document.activeElement).not.toBe(field));
    expect(keyboardJustPutAway()).toBe(true);
    // A browser bar folding (less than a keyboard) leaves the field alone.
    act(() => {
      field.focus();
      fireEvent.focus(field);
    });
    resize(full - 40);
    resize(full);
    expect(document.activeElement).toBe(field);
  });

  it('a section opened to write in closes with the keyboard as one unit, from the keyboard report or the field left untouched (NEW UPDATE, 2026-12-18)', async () => {
    let closed = 0;
    function Section() {
      useCloseWithKeyboard(true, () => closed++);
      return <TextField label="Reply" testID="unit-field" />;
    }
    render(
      <ThemeProvider preference="light">
        <Section />
      </ThemeProvider>,
    );
    const field = screen.getByTestId('unit-field') as HTMLElement;
    act(() => {
      field.focus();
      fireEvent.focus(field);
    });
    // The page is told: the keyboard comes and goes.
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(closed).toBe(1));
    // The page is never told, but the field loses its focus with nothing touched while the keyboard was up.
    act(() => {
      field.focus();
      fireEvent.focus(field);
    });
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await new Promise((r) => setTimeout(r, 450));
    act(() => void field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null })));
    expect(closed).toBeGreaterThanOrEqual(2);
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
  });

  it('bottom bars step aside while someone types on a touch screen and come back after, so the field sits on the keyboard like the comments bar', async () => {
    // Owner, 2026-12-11: the space under a field "should be same as that of the Comment ... through out the entire
    // YuhShi ecosystem", with the Live bottom bar removed while typing.
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      render(
        <ThemeProvider preference="light">
          <TextField label="Search languages" testID="dock-search" />
          <TextField label="Note" testID="dock-note" />
          <KeyboardHides>
            <View testID="dock-bar" />
          </KeyboardHides>
        </ThemeProvider>,
      );
      expect(screen.getByTestId('dock-bar')).toBeTruthy();
      act(() => void fireEvent.focus(screen.getByTestId('dock-search')));
      expect(screen.queryByTestId('dock-bar')).toBeNull();
      // Moving straight to another field keeps the bar away: no flash between two fields.
      act(() => {
        fireEvent.blur(screen.getByTestId('dock-search'));
        fireEvent.focus(screen.getByTestId('dock-note'));
      });
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      expect(screen.queryByTestId('dock-bar')).toBeNull();
      act(() => void fireEvent.blur(screen.getByTestId('dock-note')));
      await waitFor(() => expect(screen.getByTestId('dock-bar')).toBeTruthy());
    } finally {
      window.matchMedia = media;
    }
  });

  it("a writing bar floats on a keyboard that is only expected and its section keeps its whole room, so nothing is left empty when the keyboard goes unseen (owner, 2026-12-23)", async () => {
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      render(
        <ThemeProvider preference="light">
          <KeyboardRoom testID="float-room">
            <View testID="float-list" />
            <Composer label="Comment" value="" onChangeText={() => undefined} onSend={() => undefined} sendLabel="Send" testID="float-box" sendTestID="float-send" collapsible />
          </KeyboardRoom>
        </ThemeProvider>,
      );
      const box = screen.getByTestId('float-box') as HTMLElement;
      act(() => {
        box.focus();
        fireEvent.focus(box);
      });
      // Nothing reported a keyboard: the room is not taken (no empty space can be left), and the bar is marked floating.
      await waitFor(() => expect(roomTop()).toBeNull());
      expect(getComputedStyle(screen.getByTestId('float-room')).paddingBottom).toBe('0px');
      expect(document.activeElement).toBe(box);
      // A touch on the bar's own Send is a tap on it, even where a very short window put the bar that low.
      act(() => void screen.getByTestId('float-send').dispatchEvent(new MouseEvent('pointerdown', { clientY: window.innerHeight - 10, bubbles: true })));
      expect(document.activeElement).toBe(box);
      // A touch where the keyboard would be proves it is gone: the field is left, and the bar folds.
      act(() => void window.dispatchEvent(new MouseEvent('pointerdown', { clientY: window.innerHeight - 10, bubbles: true })));
      await waitFor(() => expect(document.activeElement).not.toBe(box));
      // An ordinary field still gets its room (forms and search keep the room they had).
      render(
        <ThemeProvider preference="light">
          <TextField label="Note" testID="float-note" />
        </ThemeProvider>,
      );
      act(() => void fireEvent.focus(screen.getByTestId('float-note')));
      await waitFor(() => expect(roomTop()).not.toBeNull());
      act(() => void fireEvent.blur(screen.getByTestId('float-note')));
    } finally {
      window.matchMedia = media;
    }
  });

  it('on a computer, with no keyboard on the screen, bottom bars stay', () => {
    render(
      <ThemeProvider preference="light">
        <TextField label="Search" testID="desk-search" />
        <KeyboardHides>
          <View testID="desk-bar" />
        </KeyboardHides>
      </ThemeProvider>,
    );
    act(() => void fireEvent.focus(screen.getByTestId('desk-search')));
    expect(screen.getByTestId('desk-bar')).toBeTruthy();
    act(() => void fireEvent.blur(screen.getByTestId('desk-search')));
  });

  it('on a touch screen the field moves the moment it is focused, to where it will sit above the keyboard, without an animation of its own', async () => {
    // Owner, 2026-12-11: "it should appear at the top of the keyboard the same time with the Keyboard". The keyboard
    // seen last (300 high, in the test above) is still on its way: the field already sits a gap above where it will be.
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      rects.soon = { top: 0, height: window.innerHeight };
      rects.reply = { top: 600, height: 48 };
      render(
        <ThemeProvider preference="light">
          <KeyboardScroll testID="soon">
            <View style={{ height: 600 }} />
            <TextField label="Reply" testID="reply" />
          </KeyboardScroll>
        </ThemeProvider>,
      );
      behaviours.length = 0;
      act(() => void fireEvent.focus(screen.getByTestId('reply')));
      await waitFor(() => expect(screen.getByTestId('soon').scrollTop).toBe(648 + G - (window.innerHeight - 300)));
      expect(behaviours).not.toContain('smooth');
    } finally {
      window.matchMedia = media;
    }
  });

  it('a search field goes to the top of the room so its suggestions show under it, not hidden below it', async () => {
    // Owner, 2026-12-11: "the suggestions pushed up as well and not hidden below the text field".
    rects.results = { top: 0, height: 300 };
    rects.query = { top: 100, height: 48 };
    rects['query-group'] = { top: 76, height: 824 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="results">
          <View style={{ height: 100 }} />
          <KeyboardGroup testID="query-group">
            <TextField label="Search languages" testID="query" />
            <View style={{ height: 752 }} />
          </KeyboardGroup>
        </KeyboardScroll>
      </ThemeProvider>,
    );
    act(() => void fireEvent.focus(screen.getByTestId('query')));
    // The group's top (with the label "Search languages") goes to the top, not the box under the label.
    await waitFor(() => expect(screen.getByTestId('results').scrollTop).toBe(76 - G));
  });

  it('a search field outside any scrolling area takes its group (label included) to the top of the page, its suggestions under it', () => {
    rects.top = { top: 0, height: 48 };
    const into = vi.fn();
    render(
      <ThemeProvider preference="light">
        <KeyboardGroup testID="top-group">
          <TextField label="Search" testID="top" />
        </KeyboardGroup>
      </ThemeProvider>,
    );
    (screen.getByTestId('top-group') as HTMLElement & { scrollIntoView: (o: unknown) => void }).scrollIntoView = into;
    act(() => void fireEvent.focus(screen.getByTestId('top')));
    return waitFor(() => expect(into).toHaveBeenCalledWith({ block: 'start' }));
  });

  it('the button right after a field comes up above the keyboard with it, and a button further down does not', async () => {
    // Owner, 2026-12-11: "the action button that is needed right after should show up same time with the input or tect field".
    rects.form = { top: 0, height: 400 };
    rects.topic = { top: 280, height: 48 };
    rects.add = { top: 380, height: 48 };
    rects.far = { top: 900, height: 48 };
    render(
      <ThemeProvider preference="light">
        <KeyboardScroll testID="form">
          <View style={{ height: 280 }} />
          <TextField label="Your YuhTopic" testID="topic" />
          <Button label="Add this YuhTopic" onPress={() => undefined} testID="add" />
          <View style={{ height: 470 }} />
          <Button label="Find someone" onPress={() => undefined} testID="far" />
        </KeyboardScroll>
      </ThemeProvider>,
    );
    act(() => void fireEvent.focus(screen.getByTestId('topic')));
    await waitFor(() => expect(screen.getByTestId('form').scrollTop).toBe(428 + G - 400));
  });

  it('outside any scrolling area the page brings the button right after the field into view too, then the field', async () => {
    rects.pfield = { top: 500, height: 48 };
    rects.pbutton = { top: 580, height: 48 };
    render(
      <ThemeProvider preference="light">
        <TextField label="Your name" testID="pfield" />
        <Button label="Continue" onPress={() => undefined} testID="pbutton" />
      </ThemeProvider>,
    );
    const order: string[] = [];
    for (const id of ['pfield', 'pbutton']) (screen.getByTestId(id) as HTMLElement & { scrollIntoView: () => void }).scrollIntoView = () => void order.push(id);
    act(() => void fireEvent.focus(screen.getByTestId('pfield')));
    await waitFor(() => expect(order).toEqual(['pfield', 'pbutton', 'pfield']));
  });

  it('a field outside any scrolling area is left to the page itself', () => {
    rects.alone = { top: 0, height: 48 };
    const into = vi.fn();
    render(
      <ThemeProvider preference="light">
        <TextField label="Name" testID="alone" />
      </ThemeProvider>,
    );
    const field = screen.getByTestId('alone') as HTMLElement & { scrollIntoView: (o: unknown) => void };
    field.scrollIntoView = into;
    act(() => void fireEvent.focus(field));
    return waitFor(() => expect(into).toHaveBeenCalledWith({ block: 'nearest' }));
  });

  it('a room ends where a keyboard drawn over the page starts', async () => {
    rects.room = { top: 0, height: window.innerHeight };
    render(
      <KeyboardRoom testID="room">
        <View />
      </KeyboardRoom>,
    );
    const room = screen.getByTestId('room');
    expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/);
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(getComputedStyle(room).paddingBottom).toBe('300px'));
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await waitFor(() => expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/));
  });
  it('a keyboard that goes before the room is measured leaves no room behind', async () => {
    // M1, 2026-12-24: on "Write to us" the field was left at once, the measuring answered late, and the room stayed with no keyboard.
    rects.late = { top: 0, height: window.innerHeight };
    render(
      <KeyboardRoom testID="late">
        <View />
      </KeyboardRoom>,
    );
    const room = screen.getByTestId('late');
    vv.height = window.innerHeight - 300;
    act(() => void vv.dispatchEvent(new Event('resize')));
    vv.height = window.innerHeight;
    act(() => void vv.dispatchEvent(new Event('resize')));
    await new Promise((done) => setTimeout(done, 120));
    expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/);
  });
  it('a button pressed right after typing stays under the finger until it is let go', async () => {
    // M1, 2026-12-25: the press took the focus, the room closed, the button moved away and the press was lost.
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      rects.press = { top: 0, height: window.innerHeight };
      const done = vi.fn();
      render(
        <ThemeProvider preference="light">
          <KeyboardRoom testID="press">
            <TextField label="Web address" testID="press-field" />
            <Button label="Check it" onPress={done} testID="press-button" />
          </KeyboardRoom>
        </ThemeProvider>,
      );
      const room = screen.getByTestId('press');
      const button = screen.getByTestId('press-button');
      act(() => void fireEvent.focus(screen.getByTestId('press-field')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toBe('300px'));
      act(() => void fireEvent(button, new Event('pointerdown', { bubbles: true })));
      act(() => void fireEvent.blur(screen.getByTestId('press-field')));
      await act(async () => new Promise<void>((r) => setTimeout(r, 150)));
      expect(getComputedStyle(room).paddingBottom).toBe('300px');
      act(() => {
        fireEvent(button, new Event('pointerup', { bubbles: true }));
        fireEvent.click(button);
      });
      expect(done).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/));
    } finally {
      window.matchMedia = media;
    }
  });
  it('a page never told about the keyboard (inside another app) still ends above it while a field is typed in, and gets its room back after', async () => {
    // Owner's screenshot, 2026-12-11: "The input field is cut. Adjust it so the suggested emojis show ... over and over".
    // The keyboard seen last (300 high, in the tests above) is where it is expected; the page reports nothing.
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      rects.inapp = { top: 0, height: window.innerHeight };
      render(
        <ThemeProvider preference="light">
          <KeyboardRoom testID="inapp">
            <TextField label="Search emoji" testID="inapp-search" />
          </KeyboardRoom>
        </ThemeProvider>,
      );
      const room = screen.getByTestId('inapp');
      expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/);
      act(() => void fireEvent.focus(screen.getByTestId('inapp-search')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toBe('300px'));
      act(() => void fireEvent.blur(screen.getByTestId('inapp-search')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/));
      // A keyboard that never came or went away unseen (owner's screenshot, 2026-12-18): a tap on the empty room it
      // was expected in leaves the field and gives the room back.
      const field = screen.getByTestId('inapp-search') as HTMLInputElement;
      act(() => field.focus());
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toBe('300px'));
      act(() => void fireEvent.click(screen.getByTestId('keyboard-room-away')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/));
      expect(screen.queryByTestId('keyboard-room-away')).toBeNull();
      // Where the device does report its keyboard, a keyboard it puts away (Android's back button) gives the room back,
      // though the field is still focused.
      act(() => void fireEvent.focus(screen.getByTestId('inapp-search')));
      vv.height = window.innerHeight - 300;
      act(() => void vv.dispatchEvent(new Event('resize')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toBe('300px'));
      vv.height = window.innerHeight;
      act(() => void vv.dispatchEvent(new Event('resize')));
      await waitFor(() => expect(getComputedStyle(room).paddingBottom).toMatch(/^(0px|)$/));
      act(() => void fireEvent.blur(screen.getByTestId('inapp-search')));
    } finally {
      window.matchMedia = media;
    }
  });

  it('on a computer a focused field makes no room, as no keyboard comes', async () => {
    rects.desk = { top: 0, height: window.innerHeight };
    render(
      <ThemeProvider preference="light">
        <KeyboardRoom testID="desk">
          <TextField label="Search emoji" testID="desk-field" />
        </KeyboardRoom>
      </ThemeProvider>,
    );
    act(() => void fireEvent.focus(screen.getByTestId('desk-field')));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(getComputedStyle(screen.getByTestId('desk')).paddingBottom).toMatch(/^(0px|)$/);
    act(() => void fireEvent.blur(screen.getByTestId('desk-field')));
  });
});

describe('rule "keyboard" across the ecosystem', () => {
  it('is in the universal register', () => {
    expect(universal.rules.map((r) => r.id)).toContain('keyboard');
  });

  it('every vertical scrolling area in the app and @yuhshi/ui is a KeyboardScroll (horizontal strips have no fields)', () => {
    const plain = code
      .filter((f) => !f.endsWith('keyboard.tsx'))
      .flatMap((f) => openingTags(read(f), 'ScrollView').filter((t) => !/\bhorizontal\b/.test(t)).map((t) => `${f}: ${t.slice(0, 80)}`));
    expect(plain).toEqual([]);
    for (const list of ['FlatList', 'SectionList', 'VirtualizedList']) expect(code.filter((f) => new RegExp(`<${list}\\b`).test(read(f)))).toEqual([]);
  });

  it('the app\'s root and every Modal end where the keyboard starts', () => {
    expect(read('apps/app/src/App.tsx')).toMatch(/<KeyboardRoom\b/);
    for (const f of code) {
      const text = read(f);
      const modals = openingTags(text, 'Modal').length;
      if (modals) expect(openingTags(text, 'KeyboardRoom').length, f).toBeGreaterThanOrEqual(modals);
    }
  });

  it('text is typed only in TextField, HandleField and the docked Composer, and each keeps itself in view', () => {
    const typing = code.filter((f) => /<TextInput\b/.test(read(f)));
    expect(typing.sort()).toEqual(['packages/ui/src/components/Composer.tsx', 'packages/ui/src/components/HandleField.tsx', 'packages/ui/src/components/OnPictureField.tsx', 'packages/ui/src/components/TextField.tsx']);
    for (const f of typing) expect(read(f), f).toMatch(/reveal\.focus\(box, group(, name(, note)?)?\)[\s\S]*reveal\.blur\(box\)/);
  });

  it('the watch on the window\'s own height stops when its page is gone, so it never fails after a page is taken down', () => {
    expect(read('packages/ui/src/keyboard.tsx')).toMatch(/const outerWatch = setInterval\(\(\) => \{[\s\S]{0,200}typeof window === 'undefined'[\s\S]{0,60}clearInterval\(outerWatch\)/);
  });

  it('puts every scroll area back where it stood before the keyboard, always when the keyboard is put away (owner, 2026-12-23)', () => {
    const k = read('packages/ui/src/keyboard.tsx');
    // Kept when typing begins, before the field is brought into view; put back when typing ends.
    expect(k).toMatch(/if \(!was && now\) \{[\s\S]{0,160}before\.current = offset\(\);/);
    expect(k).toMatch(/else if \(was && !now && before\.current !== null\)[\s\S]{0,600}scrollTo\(\{ y: to, animated: false \}\)/);
    expect(k).toMatch(/if \(!moved\.current \|\| keyboardJustPutAway\(\)\)/);
    expect(k).toMatch(/onScrollBeginDrag=\{[\s\S]{0,160}moved\.current = true/);
    // The field's own focus tells the areas first, so the place kept is the one before any move.
    expect(k).toMatch(/setTyping\(field\);\s*reveal\.focus\(field, group, label, note\);/);
    expect(parts.keyboard.viewBackMs).toBeGreaterThan(motion.maxShift);
  });

  it('gives the section back exactly as it was: the resting bar is one line even with unsent words, and typing is never "keyboard use" (owner, 2026-12-23)', () => {
    const c = read('packages/ui/src/components/Composer.tsx');
    // At rest: no tools row, no label above, the words on one line with the Draft note beside them.
    expect(c).toMatch(/const resting = !!collapsible && !focused && !lingering && !open && !active && !replying && !speakingNow;\s*const started = !resting;/);
    expect(c).not.toMatch(/const started = [^;]*value\.length > 0/);
    expect(c).toMatch(/maxHeight: lineHeight \* \(resting \|\| \(open && where === 'inside'\) \? 1 : C\.maxLines\)/);
    // An open panel (emoji, stickers, GIFs) shows whole: the sheet's title folds first, then the panel gets shorter.
    expect(read('packages/ui/src/components/Sheet.tsx')).toMatch(/const titleFolds = !!footer && \(keyboardUp \|\| footPanel\)/);
    expect(c).toMatch(/Math\.max\(top \+ space\.xs - r\.top, r\.bottom - clipBottom\(el\)\)/);
    expect(c).toMatch(/restingDraft && draftLabel && !note \? <Text[^>]*-draft/);
    // A phone's own keyboard sends Space, Enter and arrows: in a box they are writing, so no no-touch button appears.
    expect(writingIn({ tagName: 'TEXTAREA' })).toBe(true);
    expect(writingIn({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(writingIn({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(writingIn({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(writingIn({ tagName: 'BUTTON' })).toBe(false);
    expect(read('packages/ui/src/gesture.ts')).toMatch(/if \(writingIn\(e\.target\) && e\.key !== 'Tab' && e\.key !== 'Escape'\) return;/);
  });

  it('never cuts a writing bar lifted over the keyboard\'s place: it folds the quick row, then the label, then sits lower (owner, 2026-12-23)', () => {
    const c = read('packages/ui/src/components/Composer.tsx');
    expect(c).toMatch(/const showQuick = !!quick && focused && touchInput && !open && tight < 1;/);
    expect(c).toMatch(/where === 'above' && !resting && tight < 2/);
    expect(c).toMatch(/slotBottom - \(liftTop - parts\.keyboard\.dock\) - drop/);
    // Measured once settled, never in the middle of a move, and with a margin so it cannot flicker.
    expect(c).toMatch(/setTimeout\(look, C\.fitCheckMs\), setTimeout\(look, C\.fitCheckMs \+ motion\.maxShift\)/);
    expect(c).toMatch(/const spare = \(level: 0 \| 1 \| 2\) => \(level < tight \? space\.sm : 0\);/);
  });

  it('every button can come up with the field just above it', () => {
    expect(read('packages/ui/src/components/Button.tsx')).toMatch(/useKeyboardAction[\s\S]*<Pressable\s+ref=\{keep\}/);
  });

  it('every search field sits in a KeyboardGroup with its suggestions or results', () => {
    const searching = code.filter((f) => openingTags(read(f), 'TextField').some((t) => /label=\{[^}]*search/i.test(t)));
    expect(searching.length).toBeGreaterThanOrEqual(4);
    for (const f of searching) expect(read(f), f).toMatch(/<KeyboardGroup\b/);
  });

  it('every bottom bar steps aside while typing, and panels sit the dock space clear of the keyboard', () => {
    const chrome = read('apps/app/src/components/Chrome.tsx');
    expect(chrome).toMatch(/export function TabBar[\s\S]*useKeyboardOpen\(\)[\s\S]*if \(typing && !wide\) return null;/);
    const create = read('apps/app/src/create/camera/Create.tsx');
    expect(create).toMatch(/<KeyboardHides>\s*<ModeStrip\b/);
    expect(create).toMatch(/function Panel\([\s\S]*?paddingBottom: parts\.keyboard\.dock/);
    expect(parts.keyboard.dock).toBeLessThanOrEqual(parts.keyboard.gap);
  });

  it('web pages make room for the keyboard and keep a gap round the field being typed in', () => {
    expect(read('apps/app/public/index.html')).toMatch(/interactive-widget=resizes-content/);
    for (const layout of ['apps/console/app/layout.tsx', 'apps/site/app/[lang]/layout.tsx']) expect(read(layout), layout).toMatch(/interactiveWidget: 'resizes-content'/);
    for (const css of ['apps/console/app/globals.css', 'apps/site/app/[lang]/globals.css']) expect(read(css), css).toMatch(/input, select, textarea \{ scroll-margin-block: var\(--yh-keyboard-gap\); \}/);
  });
});

