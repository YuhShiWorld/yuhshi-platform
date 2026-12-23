/** YuhExplore's rules (registers/explore.v1.json). */
import { describe, expect, it } from 'vitest';
import { events } from '../src/events';
import { explore, overlaps, timeAllowed } from '../src/explore';

const now = new Date('2026-12-23T12:00:00.000Z');
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

describe('YuhExplore', () => {
  it('fits everyone on the stage: the host and the largest group', () => {
    expect(explore.group.max + 1).toBe(events.stageMax);
    expect(explore.group.default).toBeLessThanOrEqual(explore.group.max);
  });
  it('is online only, with no public counts or ratings', () => {
    for (const never of ['travel', 'physical goods', 'public counts', 'public ratings']) expect(explore.never).toContain(never);
  });
  it('takes times from half an hour to 90 days ahead', () => {
    expect(timeAllowed(at(29), now)).toBe(false);
    expect(timeAllowed(at(30), now)).toBe(true);
    expect(timeAllowed(at(90 * 1440), now)).toBe(true);
    expect(timeAllowed(at(90 * 1440 + 1), now)).toBe(false);
  });
  it('never lets a host be in two sessions at once; back to back is fine', () => {
    expect(overlaps({ startsAt: at(0), minutes: 60 }, { startsAt: at(59), minutes: 30 })).toBe(true);
    expect(overlaps({ startsAt: at(0), minutes: 60 }, { startsAt: at(60), minutes: 30 })).toBe(false);
    expect(overlaps({ startsAt: at(60), minutes: 30 }, { startsAt: at(0), minutes: 120 })).toBe(true);
  });
});
