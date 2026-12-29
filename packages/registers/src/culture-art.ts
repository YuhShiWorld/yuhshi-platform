/**
 * Culture art that isn't a lens (registers/lenses.v1.json `culture`, gifts.v1.json `culture`, avatars.v1.json `culture`): a
 * YuhGift or a pattern drawn by or with people of a culture. Both wait for the same two cultural advisors as a lens. A pattern
 * is one drawn line of numbers, so an avatar stays under 2 KB and nothing in it can run or load anything.
 */
export type CultureGift = { id: string; name: string; origin: string; meaning: string; artist: string; places: string[] };
export type CulturePattern = CultureGift & { d: string };
/** What an avatar or a YuhShi cover keeps: which pattern, and its line, which the server puts in each time it is shown. */
export type CulturePart = { id: string; d?: string };

export const isCultureId = (v: unknown): v is string => typeof v === 'string' && /^lns_[0-9A-Z]{26}$/.test(v);
export const PATTERN_MAX = 520;
const NEEDS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)/y;

/**
 * The line of a pattern, written again from its own letters and numbers; null when it isn't a whole drawing of `fill`
 * shapes on a 100 × 100 sheet, or is too long. A phone app stops on a broken line, so every letter must have its numbers.
 */
export function patternPath(d: unknown): string | null {
  if (typeof d !== 'string' || d.length > PATTERN_MAX * 4) return null;
  const out: string[] = [];
  let i = 0;
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i]!)) i++;
  };
  skip();
  while (i < d.length) {
    const letter = d[i]!;
    const n = NEEDS[letter.toLowerCase()];
    if (n === undefined || (!out.length && letter.toLowerCase() !== 'm')) return null;
    i++;
    const numbers: string[] = [];
    for (;;) {
      skip();
      // The two switches of an arc may be written without a space after them.
      if (letter.toLowerCase() === 'a' && (numbers.length % 7 === 3 || numbers.length % 7 === 4) && /[01]/.test(d[i] ?? '')) {
        numbers.push(d[i]!);
        i++;
        continue;
      }
      NUMBER.lastIndex = i;
      const m = NUMBER.exec(d);
      if (!m) break;
      const v = Number(m[0]);
      if (Math.abs(v) > 300) return null;
      numbers.push(String(Math.round(v * 10) / 10));
      i = NUMBER.lastIndex;
    }
    if (n === 0 ? numbers.length : !numbers.length || numbers.length % n) return null;
    out.push(letter + numbers.join(' '));
    skip();
  }
  const said = out.join('');
  return out.length > 1 && said.length <= PATTERN_MAX ? said : null;
}
/** The line inside a picture file an artist sent: one or more filled paths on a 100 × 100 sheet, and nothing else drawn. */
export function patternOfSvg(svg: string): string | null {
  if (!/<svg\b[^>]*\bviewBox=["']0 0 100 100["']/.test(svg) || /<(?!\/?(?:svg|g|path|title|desc)\b|\?xml|!--)[a-z!]/i.test(svg) || /\b(?:transform|stroke|on[a-z]+|href)\s*=/i.test(svg)) return null;
  const lines = [...svg.matchAll(/<path\b[^>]*?\sd=["']([^"']+)["']/g)].map((m) => m[1]!.trim());
  return lines.length ? patternPath(lines.join(' ')) : null;
}
export function isCulturePart(v: unknown): v is CulturePart {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).every((k) => k === 'id' || k === 'd') && isCultureId(o.id) && (o.d === undefined || patternPath(o.d) !== null);
}
