/** Layout for you and Switch places in a YuhDrop (registers/video.v1.json drops.layouts; rule "yuhdrop"). */
import { describe, expect, it } from 'vitest';
import { en } from '@yuhshi/i18n';
import { DROP_LAYOUTS, fairStart, layoutsHere, moveAlong, placesFor, turnAt } from '../src/calls/drop-layout';

const PHONE = [336, 480] as const;
const DESK = [1240, 560] as const;

describe('fair order', () => {
  it('starts each viewer with a different person first, evenly, and the same one every time', () => {
    for (const n of [2, 3, 5, 10]) {
      const first = Array<number>(n).fill(0);
      for (let i = 0; i < 2000; i++) first[fairStart(`usr_${i}`, 'drp_1', n)]!++;
      for (const x of first) expect(x / (2000 / n)).toBeGreaterThan(0.75);
    }
    expect(fairStart('usr_7', 'drp_1', 5)).toBe(fairStart('usr_7', 'drp_1', 5));
    expect(new Set(Array.from({ length: 20 }, (_, i) => fairStart('usr_7', `drp_${i}`, 5))).size).toBeGreaterThan(2);
  });
  it('switching places moves everyone one on, leaves nobody out, and two people change places', () => {
    expect(moveAlong(['ama', 'kofi'], 1)).toEqual(['kofi', 'ama']);
    expect(moveAlong(['a', 'b', 'c'], -1)).toEqual(['c', 'a', 'b']);
    expect(moveAlong(['a', 'b', 'c'], 3)).toEqual(['a', 'b', 'c']);
    expect(moveAlong([], 1)).toEqual([]);
  });
});

describe('layouts', () => {
  it('show everyone the same size, inside the room, never over each other', () => {
    for (const [w, h] of [PHONE, DESK, [160, 220] as const]) for (let n = 1; n <= 10; n++) for (const l of DROP_LAYOUTS.all) {
      const p = placesFor(l, n, w, h, 8);
      if (!p) continue;
      expect(p.boxes).toHaveLength(n);
      for (const b of p.boxes) {
        expect([b.w, b.h]).toEqual([p.boxes[0]!.w, p.boxes[0]!.h]);
        expect(b.x).toBeGreaterThanOrEqual(-0.01);
        expect(b.x + b.w).toBeLessThanOrEqual(w + 0.01);
        if (!p.scroll) expect(b.y + b.h).toBeLessThanOrEqual(h + 1.01);
      }
      if (l !== 'turns') p.boxes.forEach((a, i) => p.boxes.slice(i + 1).forEach((b) => expect(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01).toBe(true)));
    }
  });
  it('offer only what fits and looks different from Grid', () => {
    expect(layoutsHere(1, ...PHONE, 8)).toEqual(['grid']);
    expect(layoutsHere(2, ...PHONE, 8)).toEqual(['grid', 'side', 'turns']);
    expect(layoutsHere(2, ...DESK, 8)).toEqual(['grid', 'stack', 'turns']);
    expect(layoutsHere(10, ...PHONE, 8)).toEqual(['grid', 'turns']);
  });
  it('have their words', () => {
    for (const l of DROP_LAYOUTS.all) expect(en).toHaveProperty([`drops.layout.${l}`]);
  });
});

describe('equal turns', () => {
  const s = DROP_LAYOUTS.turnSeconds;
  const all = () => true;
  it('give everyone the same time, and going back shows the same person', () => {
    const seen: Record<string, number> = {};
    for (let t = 0; t < s * 30; t++) seen[turnAt(['a', 'b', 'c'], t, all)!.now] = (seen[turnAt(['a', 'b', 'c'], t, all)!.now] ?? 0) + 1;
    expect(new Set(Object.values(seen))).toEqual(new Set([s * 10]));
    expect(turnAt(['a', 'b'], s + 1, all)).toEqual({ now: 'b', next: 'a' });
  });
  it('pass over someone who is not there yet, and never show nobody', () => {
    expect(turnAt(['a', 'b'], 1, (p) => p === 'b')).toEqual({ now: 'b', next: null });
    expect(turnAt(['a', 'b'], 1, () => false)!.now).toBe('a');
    expect(turnAt([], 1, all)).toBeNull();
  });
});
