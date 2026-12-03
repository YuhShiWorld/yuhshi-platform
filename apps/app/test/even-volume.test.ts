/** Even volume in the players (registers/video.v1.json loudness): turned down only, music left as made. */
import { describe, expect, it } from 'vitest';
import { volumeAt, type Level } from '../src/even-volume';

const loud: Level = { integrated: -8, gainDb: -6, shortTerm: [-10, -10, -2, -2, -10], stepSeconds: 0.5, music: false };

describe('Even volume in players', () => {
  it('plays a sound with no measurement, or a quiet one, at full volume', () => {
    expect(volumeAt(null, 0, true)).toBe(1);
    expect(volumeAt({ ...loud, integrated: -20, gainDb: 0, shortTerm: [-20, -20] }, 0.5, true)).toBe(1);
  });
  it('turns a loud video down to the target, and softens its sudden peaks only when Even volume is on', () => {
    expect(volumeAt(loud, 0, false)).toBeCloseTo(10 ** (-6 / 20), 3);
    expect(volumeAt(loud, 1.0, false)).toBeCloseTo(10 ** (-6 / 20), 3);
    expect(volumeAt(loud, 1.0, true)).toBeLessThan(volumeAt(loud, 0, true));
  });
  it('never softens moments of music its creator marked as music', () => {
    expect(volumeAt({ ...loud, music: true }, 1.0, true)).toBeCloseTo(10 ** (-6 / 20), 3);
  });
});
