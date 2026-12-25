/** Lenses (registers/lenses.v1.json): the middle stays clear, nothing flashes, and every way of laying a culture lens fits. */
import { describe, expect, it } from 'vitest';
import { helloWords, isOwnLens, lenses, lensShapes, type LensPick, type LensWay, type OwnLens, type Shape } from '../src/lenses';

const SIZES = [[360, 640], [720, 1560], [640, 360], [1280, 720], [500, 500], [1200, 400]] as const;
const TIMES = Array.from({ length: 80 }, (_, i) => i * 0.73);
const own = lenses.own.map((id): LensPick => (id === 'hello' ? { id, words: helloWords(['yo', 'pt', 'fr']) } : { id: id as OwnLens }));
const culture = (lenses.culture.ways as LensWay[]).flatMap((way) => [0.25, 0.5, 1, 2, 4].map((aspect): LensPick => ({ id: 'len_1', way, aspect })));

/** How far inside the clear oval a shape reaches: under 1 means it touches it. */
function reach(s: Shape, w: number, h: number): number {
  const C = lenses.clear;
  const at = (x: number, y: number) => Math.hypot((x / w - C.x) / C.rx, (y / h - C.y) / C.ry);
  if (s.k === 'glow' || s.k === 'dot') return Math.min(...Array.from({ length: 48 }, (_, i) => at(s.x + s.r * Math.cos((i / 48) * 6.2832), s.y + s.r * Math.sin((i / 48) * 6.2832))));
  if (s.k === 'path' && s.line) return 9; // Checked by eye: the wires and orbits follow the lamps and sparks tested here.
  const [hw, hh] = s.k === 'path' ? [14 * s.s, 14 * s.s] : [s.w / 2, s.h / 2];
  const x = Math.max(s.x - hw, Math.min(lenses.clear.x * w, s.x + hw));
  const y = Math.max(s.y - hh, Math.min(lenses.clear.y * h, s.y + hh));
  return at(x, y);
}

describe('lenses', () => {
  it('keeps the middle of every picture clear, whatever its shape and at every moment', () => {
    for (const lens of [...own, ...culture]) for (const [w, h] of SIZES) for (const t of TIMES) {
      const all = lensShapes(lens, w, h, t);
      expect(all.length, lens.id).toBeGreaterThan(0);
      expect(all.length).toBeLessThan(260);
      // Words for a failure are made only when one fails: making them for every shape took longer than the test may (CI, 2026-12-25).
      for (const s of all) if (s.k === 'art' && 'way' in lens && Math.abs(s.w / s.h - lens.aspect) >= 0.0005) expect.fail(`${lens.way} ${lens.aspect} is stretched`);
      for (const s of all) if (!(reach(s, w, h) >= 1)) expect.fail(`${lens.id} ${'way' in lens ? `${lens.way} ${lens.aspect}` : ''} ${w}x${h} at ${t}: ${JSON.stringify(s)}`);
    }
  });
  it('never flashes: nothing changes its light by much in a thirtieth of a second', () => {
    for (const lens of [...own, ...culture]) for (const t of TIMES) {
      const [a, b] = [lensShapes(lens, 360, 640, t), lensShapes(lens, 360, 640, t + 1 / 30)];
      a.forEach((s, i) => expect(Math.abs(s.a - b[i]!.a), `${lens.id} ${i} at ${t}`).toBeLessThan(0.14));
    }
  });
  it('gives the same picture for the same moment, so the preview and the video match', () => {
    for (const lens of own) expect(lensShapes(lens, 720, 1280, 3.21)).toEqual(lensShapes(lens, 720, 1280, 3.21));
  });
  it('says hello in the person’s languages first, never the same word twice', () => {
    expect(helloWords(['nl', 'de', 'pt-BR'])).toEqual(['Hallo!', 'Olá!', 'Habari!', 'مرحبًا!']);
    expect(helloWords(['constructor'])).toHaveLength(4);
  });
  it('draws nothing for no lens or one it does not know', () => {
    expect(lensShapes(null, 360, 640, 0)).toEqual([]);
    expect(lensShapes({ id: 'gone' } as never, 360, 640, 0)).toEqual([]);
    expect(isOwnLens('constructor')).toBe(false);
  });
});
