/**
 * Text on pictures and videos, YuhShi-style (open build list B11): move, pinch, twist a full 360°, snap to the centre
 * lines, the bin, one Style button and colour dots, emoji, flags and stickers, and when an item shows on a video.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COLOUR_IDS, LOOKS, inBin, lookOf, newItem, nextLook, paintOf, pinch, showsAt, snapTo, timesFor, turnTo, twoFingers, whenOf, SIZE_MAX, SIZE_MIN } from '../src/create/text-layer';
import type { TextItem } from '../src/create/edits';

const src = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', ...p), 'utf8');

describe('moving, sizing and turning', () => {
  it('snaps onto the centre lines only when close, and says which line holds it', () => {
    expect(snapTo(0.51, 0.3)).toEqual({ x: 0.5, y: 0.3, across: true, down: false });
    expect(snapTo(0.6, 0.49)).toEqual({ x: 0.6, y: 0.5, across: false, down: true });
    expect(snapTo(1.4, -0.2)).toMatchObject({ x: 1, y: 0 });
  });
  it('pinches bigger and smaller within limits and twists all the way round', () => {
    const from = twoFingers({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(pinch({ size: 0.1, angle: 0 }, from, twoFingers({ x: 0, y: 0 }, { x: 200, y: 0 })).size).toBeCloseTo(0.2);
    expect(pinch({ size: 0.1, angle: 0 }, from, twoFingers({ x: 0, y: 0 }, { x: 1, y: 0 })).size).toBe(SIZE_MIN);
    expect(pinch({ size: 0.3, angle: 0 }, from, twoFingers({ x: 0, y: 0 }, { x: 400, y: 0 })).size).toBe(SIZE_MAX);
    // A quarter turn of the fingers is a quarter turn of the item; past 360 it comes round again.
    expect(pinch({ size: 0.1, angle: 0 }, from, twoFingers({ x: 0, y: 0 }, { x: 0, y: 100 })).angle).toBe(90);
    expect(turnTo(370)).toBe(10);
    expect(turnTo(-30)).toBe(330);
    // Within 4° of straight it settles on straight, so straight is easy to find again.
    expect(turnTo(357)).toBe(0);
    expect(turnTo(183)).toBe(180);
  });
  it('removes what is let go of on the bin at the foot of the picture', () => {
    const box = { width: 360, height: 640 };
    expect(inBin({ x: 180, y: 640 - 44 - 4 }, box)).toBe(true);
    expect(inBin({ x: 180, y: 300 }, box)).toBe(false);
    expect(inBin({ x: 20, y: 600 }, box)).toBe(false);
  });
});

describe('looks and colours', () => {
  it('cycles plain, box, soft and outline with one button, and comes back round', () => {
    expect(LOOKS).toEqual(['plain', 'box', 'soft', 'outline']);
    let l: (typeof LOOKS)[number] = LOOKS[0];
    for (let i = 0; i < LOOKS.length; i++) l = nextLook(l);
    expect(l).toBe('plain');
  });
  it('reads older texts in the new terms, so nothing saved before changes', () => {
    const old = { id: 'a', text: 'Hello', x: 0.5, y: 0.85, size: 0.06, style: 'brand', box: true } as TextItem;
    expect(lookOf(old)).toEqual({ look: 'box', colour: 'spirit' });
    expect(lookOf({ ...old, style: 'dark', box: false })).toEqual({ look: 'plain', colour: 'universe' });
  });
  it('keeps words readable on every colour: light words on dark boxes and dark words on light ones', () => {
    for (const c of COLOUR_IDS) {
      const p = paintOf({ ...newItem('text'), look: 'box', colour: c });
      expect(p.box).not.toBe(p.ink);
    }
    expect(paintOf({ ...newItem('text'), look: 'outline', colour: 'white' }).stroke).not.toBe(paintOf({ ...newItem('text'), look: 'outline', colour: 'white' }).ink);
  });
});

describe('when it shows on a video', () => {
  it('shows all the way, for 3 or 5 seconds from where it is playing, or from there to the end', () => {
    expect(timesFor('all', 4, 20)).toEqual({});
    expect(timesFor('now3', 4, 20)).toEqual({ from: 4, to: 7 });
    expect(timesFor('now5', 18, 20)).toEqual({ from: 18, to: 20 });
    expect(timesFor('nowEnd', 6.5, 20)).toEqual({ from: 6.5 });
    const t = { ...newItem('text'), ...timesFor('now3', 4, 20) };
    expect(whenOf(t)).toBe('now3');
    expect(showsAt(t, 3.9)).toBe(false);
    expect(showsAt(t, 4)).toBe(true);
    expect(showsAt(t, 7)).toBe(false);
    // A photo has no time: everything shows.
    expect(showsAt(t, null)).toBe(true);
  });
});

describe('one layer everywhere text goes on a picture', () => {
  it('the photo and video editors both draw the shared layer and panel, and the old fixed places are gone', () => {
    for (const f of [src('create', 'Editor.tsx'), src('create', 'video', 'VideoEditor.tsx')]) {
      expect(f).toMatch(/<TextLayer\b/);
      expect(f).toMatch(/<TextPanel\b/);
      expect(f).toMatch(/readyItems\(/);
    }
    expect(src('create', 'frame.tsx')).not.toMatch(/PLACES|editor-text-place/);
    // Previews never paint the items (the layer does, so they can be moved); what is saved paints them in.
    expect(src('create', 'Preview.tsx')).toMatch(/renderEdit\(i, \{ \.\.\.edit, texts: \[\], lines: \[\] \}/);
    expect(src('create', 'video', 'VideoEditor.tsx')).toMatch(/const ed = \{ \.\.\.whole, texts: whole\.texts\.filter\(isBlur\), lines: \[\] \}/);
    // A made video paints each item only while its own time runs.
    expect(src('create', 'video', 'paint.ts')).toMatch(/if \(showsAt\(x, t\)\) drawText/);
  });
  it('types straight onto the picture with the field that keeps itself above the keyboard', () => {
    expect(src('create', 'TextLayer.tsx')).toMatch(/<OnPictureField\b/);
    expect(src('create', 'TextLayer.tsx')).toMatch(/onPanResponderTerminationRequest: \(\) => false/);
  });
  it('has a button for every gesture where there is no touch, and never on touch screens', () => {
    const tools = src('create', 'TextTools.tsx');
    expect(tools).toMatch(/\{input\.buttons \? \([\s\S]*editor-text-bigger[\s\S]*editor-text-turn[\s\S]*editor-text-remove/);
    expect(src('create', 'TextLayer.tsx')).toMatch(/accessibilityActions/);
  });
  it('draws flags only from the one flag file and stickers only from YuhShi\'s own art', () => {
    const p = src('create', 'item-pictures.ts');
    expect(p).toMatch(/flagSvg\(t\.code\)/);
    expect(p).toMatch(/stickerArtSvg\(t\.code\)/);
  });
});
