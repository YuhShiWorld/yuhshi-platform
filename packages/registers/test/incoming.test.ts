/** How a call comes in (owner, 2026-12-25; registers/calls.v1.json incoming). */
import { describe, expect, it } from 'vitest';
import { aboutOf, callBackAt, laterNow, nightIn, weakToAnswer } from '../src/calls';

const at = (iso: string) => new Date(iso);
describe('a call coming in', () => {
  it('says why only with the register’s own words', () => {
    expect(['talk', 'question', 'important', 'pay me', null, 3].map(aboutOf)).toEqual(['talk', 'question', 'important', null, null, null]);
  });
  it('knows when it is night in a country, and says nothing by day or where a country has several times', () => {
    expect(nightIn('JP', at('2026-12-25T17:10:00Z'))).toBe('Asia/Tokyo');
    expect(nightIn('JP', at('2026-12-25T03:00:00Z'))).toBeNull();
    // 22:00 and 06:59 are night, 21:59 and 07:00 are not.
    expect(['20:59', '21:00', '05:59', '06:00'].map((t) => nightIn('NG', at(`2026-12-25T${t}:00Z`)) !== null)).toEqual([false, true, true, false]);
    expect(nightIn('US', at('2026-12-25T08:00:00Z'))).toBeNull();
    expect(nightIn(null, at('2026-12-25T00:00:00Z'))).toBeNull();
    expect(nightIn('XX', at('2026-12-25T00:00:00Z'))).toBeNull();
  });
  it('offers tonight until 18:00 on the person’s clock, then tomorrow', () => {
    expect(laterNow('Africa/Douala', at('2026-12-25T16:59:00Z'))).toEqual(['10m', '1h', 'tonight']);
    expect(laterNow('Africa/Douala', at('2026-12-25T17:00:00Z'))).toEqual(['10m', '1h', 'tomorrow']);
  });
  it('works out the time on the person’s own clock, also when the clocks change', () => {
    const now = at('2026-12-25T10:00:00Z');
    expect(callBackAt('10m', now, null).toISOString()).toBe('2026-12-25T10:10:00.000Z');
    expect(callBackAt('tonight', now, 'Africa/Douala').toISOString()).toBe('2026-12-25T19:00:00.000Z');
    expect(callBackAt('tomorrow', now, 'Asia/Kolkata').toISOString()).toBe('2026-12-26T04:30:00.000Z');
    expect(callBackAt('tomorrow', at('2026-03-28T20:00:00Z'), 'Europe/Paris').toISOString()).toBe('2026-03-29T08:00:00.000Z');
    // Late, or from a zone nobody knows: never a time that has gone by.
    expect(callBackAt('tonight', at('2026-12-25T21:00:00Z'), 'Not/Aplace').toISOString()).toBe('2026-12-26T20:00:00.000Z');
  });
  it('calls a line weak on what the browser says or two slow answers in a row', () => {
    expect(weakToAnswer({ type: '2g', trips: [] })).toBe(true);
    expect(weakToAnswer({ type: '4g', trips: [1200] })).toBe(false);
    expect(weakToAnswer({ type: '4g', trips: [1200, 100, 1300] })).toBe(false);
    expect(weakToAnswer({ trips: [100, 1200, 1300] })).toBe(true);
  });
});
