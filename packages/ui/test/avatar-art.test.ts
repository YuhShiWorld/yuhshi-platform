import { describe, expect, it } from 'vitest';
import { avatars } from '@yuhshi/registers';
import { avatarPartSvg, avatarSvg, defaultAvatar, isAvatarSpec, surpriseAvatar, type AvatarSpec } from '../src/avatar-art';

function* every(): Generator<AvatarSpec> {
  const keys = Object.keys(avatars.parts) as (keyof typeof avatars.parts)[];
  const walk = function* (i: number, acc: Partial<AvatarSpec>): Generator<AvatarSpec> {
    if (i === keys.length) return yield acc as AvatarSpec;
    for (const o of avatars.parts[keys[i]!].options) yield* walk(i + 1, { ...acc, [keys[i]!]: o });
  };
  yield* walk(0, {});
}

describe('YuhShi avatar (L26)', () => {
  it('draws every combination of parts under 2 KB, glossy or flat, with no lighting filters', () => {
    let n = 0;
    for (const spec of every()) {
      n++;
      for (const lite of [false, true]) {
        const svg = avatarSvg(spec, { lite });
        expect(new TextEncoder().encode(svg).length, JSON.stringify(spec)).toBeLessThanOrEqual(avatars.maxSvgBytes);
        expect(svg).not.toMatch(/<filter|feSpecular|feDiffuse|<image|href="http/);
      }
    }
    expect(n).toBe(6 * 6 * 4 * 3 * 3 * 4);
  });
  it('carries a culture pattern of any allowed length in place of the plain one, still under 2 KB', async () => {
    const { coverSvg, defaultCover } = await import('../src/avatar-art');
    const d = `M0 0${'L9 9 '.repeat(103)}`.trim();
    const culture = { id: 'lns_01JD3Z8K7Q2M4N5P6R7S8T9V0W', d };
    const all = [avatarSvg({ ...defaultAvatar, background: 'fusion', ring: 'tilted', sparks: 'many', pattern: 'dots', culture }), coverSvg({ ...defaultCover, sparks: 'many', paths: 'double', culture })];
    for (const svg of all) {
      expect(svg).toContain('fill-rule="evenodd"');
      expect(new TextEncoder().encode(svg).length).toBeLessThanOrEqual(avatars.maxSvgBytes);
    }
    expect(all[0]).not.toContain('cx="15" cy="12"');
    expect(avatarSvg({ ...defaultAvatar, culture: { id: culture.id, d: '"/><script>' } })).toBe(avatarSvg(defaultAvatar));
    expect(isAvatarSpec({ ...defaultAvatar, culture })).toBe(true);
  });
  it('is flat on Lite: no gloss gradient', () => {
    expect(avatarSvg(defaultAvatar, { lite: true })).not.toMatch(/radialGradient/);
    expect(avatarSvg(defaultAvatar)).toMatch(/radialGradient/);
  });
  it('accepts only register parts, and Surprise me always gives one', () => {
    expect(isAvatarSpec(defaultAvatar)).toBe(true);
    expect(isAvatarSpec({ ...defaultAvatar, head: 'gold' })).toBe(false);
    expect(isAvatarSpec({ ...defaultAvatar, crown: 'yes' })).toBe(false);
    expect(isAvatarSpec(null)).toBe(false);
    for (let i = 0; i < 50; i++) expect(isAvatarSpec(surpriseAvatar())).toBe(true);
  });
  it('has no paid, ranked or badge parts and never the logo', () => {
    const all = JSON.stringify(avatars.parts);
    expect(all).not.toMatch(/crown|badge|rank|gold|premium|frame|logo|emblem/i);
  });
});

describe('YuhShi cover (L26)', async () => {
  const { coverSvg, defaultCover, isCoverSpec, surpriseCover } = await import('../src/avatar-art');
  it('draws every combination under 2 KB, plus the none cover, with no lighting filters', () => {
    const p = avatars.cover.parts;
    let n = 0;
    for (const base of p.base.options) for (const paths of p.paths.options) for (const sparks of p.sparks.options) for (const pattern of p.pattern.options) {
      n++;
      for (const lite of [false, true]) {
        const svg = coverSvg({ base, paths, sparks, pattern }, { lite });
        expect(new TextEncoder().encode(svg).length).toBeLessThanOrEqual(avatars.cover.maxSvgBytes);
        expect(svg).not.toMatch(/<filter|<image|href="http/);
      }
    }
    expect(n).toBe(6 * 4 * 3 * 4);
    expect(coverSvg(null, { hue: '#20C6B2' })).toMatch(/<path/);
  });
  it('accepts only register parts', () => {
    expect(isCoverSpec(defaultCover)).toBe(true);
    expect(isCoverSpec({ ...defaultCover, base: 'gold' })).toBe(false);
    for (let i = 0; i < 30; i++) expect(isCoverSpec(surpriseCover())).toBe(true);
  });
  it('draws each option tile as a close-up of that part, and every option in a part looks different', () => {
    for (const part of ['background', 'wings', 'ring', 'sparks', 'pattern'] as const) {
      const drawn = (avatars.parts[part].options as readonly string[]).map((o) => avatarPartSvg({ ...defaultAvatar, [part]: o } as AvatarSpec, part, { id: 't' }));
      expect(new Set(drawn).size, part).toBe(drawn.length);
      for (const svg of drawn) {
        expect(new TextEncoder().encode(svg).length).toBeLessThanOrEqual(avatars.maxSvgBytes);
        expect(svg).not.toMatch(/<filter|<image|href="http|radialGradient/);
      }
    }
  });
});
