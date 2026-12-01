import { describe, expect, it } from 'vitest';
import { avatars } from '@yuhshi/registers';
import { avatarSvg, defaultAvatar, isAvatarSpec, surpriseAvatar, type AvatarSpec } from '../src/avatar-art';

function* every(): Generator<AvatarSpec> {
  const keys = Object.keys(avatars.parts) as (keyof AvatarSpec)[];
  const walk = function* (i: number, acc: Partial<AvatarSpec>): Generator<AvatarSpec> {
    if (i === keys.length) return yield acc as AvatarSpec;
    for (const o of avatars.parts[keys[i]!].options) yield* walk(i + 1, { ...acc, [keys[i]!]: o });
  };
  yield* walk(0, {});
}

describe('Yuhshi avatar (L26)', () => {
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
