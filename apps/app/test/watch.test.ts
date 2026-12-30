/** Which copy a video plays and when it waits for a tap (Data Saver, L28; registers/video.v1.json quality). */
import { describe, expect, it } from 'vitest';
import { mbPerMinute, playPlan } from '../src/video-data';

const both = { main: { bytes: 4_000_000, height: 720 }, small: { bytes: 900_000, height: 360 } };
const mainOnly = { main: { bytes: 4_000_000, height: 720 }, small: null };

describe('playing videos with Data Saver (L28)', () => {
  it('plays at once on mobile data under Data Saver, picking the 360p copy (owner, 2026-12-03: never waits for a tap)', () => {
    expect(playPlan(both, { quality: 'data-saver', metered: true, lite: false })).toMatchObject({ copy: 'small', bytes: 900_000, tapFirst: false });
    expect(playPlan(mainOnly, { quality: 'data-saver', metered: true, lite: false })).toMatchObject({ copy: 'main', bytes: 4_000_000, tapFirst: false });
  });
  it('plays at once on Wi-Fi, up to the setting', () => {
    expect(playPlan(both, { quality: 'data-saver', metered: false, lite: false })).toMatchObject({ copy: 'main', bytes: 4_000_000, tapFirst: false });
    expect(playPlan(both, { quality: 'balanced', metered: true, lite: false })).toMatchObject({ copy: 'main', bytes: 4_000_000, tapFirst: false });
  });
  it('plays High at once too, and Lite always takes the smallest copy', () => {
    expect(playPlan(both, { quality: 'high', metered: true, lite: false }).tapFirst).toBe(false);
    expect(playPlan(both, { quality: 'high', metered: false, lite: true })).toMatchObject({ copy: 'small', bytes: 900_000, tapFirst: false });
  });
  it('says data per minute from the register', () => {
    expect(mbPerMinute('data-saver', true)).toBe(3.8);
    expect(mbPerMinute('balanced', true)).toBe(12.8);
    expect(mbPerMinute('high', false)).toBe(22.5);
  });
});
