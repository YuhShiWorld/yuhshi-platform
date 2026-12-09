/** Rules "now" and "gender-matching" (owner, 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { adBetweenMatches, allowedPreference, callHeight, canMatch, dailyCallsLeft, now, nowOpen, type Seeker } from '../src/now';

const p = (o: Partial<Seeker>): Seeker => ({ userId: 'u', gender: null, wants: 'anyone', countries: [], country: 'NG', learning: null, speaks: [], ...o });

describe('YuhShi Now', () => {
  it('only goes through the relay and never ranks anyone', () => {
    expect(now.calls.transport).toMatch(/relay/);
    expect(now.never).toEqual(expect.arrayContaining(['leaderboards', 'rankings']));
  });
  it('stays closed everywhere until all four launch conditions are met', () => {
    expect(now.launchBar.items).toHaveLength(4);
    expect(nowOpen('NG')).toBe(false);
  });
  it('matches different countries, each side’s countries and languages', () => {
    expect(canMatch(p({ userId: 'a', country: 'NG' }), p({ userId: 'b', country: 'NG' }))).toBe(false);
    expect(canMatch(p({ userId: 'a', country: 'NG', countries: ['BR'] }), p({ userId: 'b', country: 'GH' }))).toBe(false);
    expect(canMatch(p({ userId: 'a', country: 'NG', learning: 'pt', speaks: ['yo'] }), p({ userId: 'b', country: 'BR', speaks: ['pt'] }))).toBe(true);
    expect(canMatch(p({ userId: 'a', country: 'NG', learning: 'pt' }), p({ userId: 'b', country: 'BR', speaks: ['es'] }))).toBe(false);
  });
  it('caps new accounts each day until they are trusted', () => {
    expect(dailyCallsLeft({ joinedAt: '2026-12-08', callsToday: 5, now: '2026-12-09' })).toBe(now.safety.newAccountDailyCalls.limit - 5);
    expect(dailyCallsLeft({ joinedAt: '2026-11-01', callsToday: 99, now: '2026-12-09' })).toBeNull();
  });
});

describe('gender-based matching', () => {
  it('needs both sides to agree', () => {
    const woman = p({ userId: 'a', country: 'NG', gender: 'woman', wants: 'women' });
    expect(canMatch(woman, p({ userId: 'b', country: 'BR', gender: 'man' }))).toBe(false);
    expect(canMatch(woman, p({ userId: 'b', country: 'BR', gender: 'woman' }))).toBe(true);
    expect(canMatch(p({ userId: 'a', country: 'NG', gender: 'man', wants: 'women' }), p({ userId: 'b', country: 'BR', gender: 'woman', wants: 'women' }))).toBe(false);
  });
  it('is off in every country until counsel clears it; then Plus, and women-only free for women', () => {
    expect(allowedPreference({ asked: 'women', gender: 'woman', plus: false, country: 'NG' })).toBe('anyone');
    expect(allowedPreference({ asked: 'women', gender: 'woman', plus: false, country: 'NG', preview: true })).toBe('women');
    expect(allowedPreference({ asked: 'women', gender: 'man', plus: false, country: 'NG', preview: true })).toBe('anyone');
    expect(allowedPreference({ asked: 'men', gender: 'woman', plus: true, country: 'NG', preview: true })).toBe('men');
    expect(now.gender.choices).toContain('prefer-not-to-say');
  });
});

describe('paying for YuhShi Now (owner, 2026-12-09)', () => {
  it('gives Plus 720p on Wi-Fi, Free 360p, and 240p after heavy use without a cut-off', () => {
    expect(callHeight({ plus: true, wifi: true, hoursToday: 1 })).toBe(720);
    expect(callHeight({ plus: true, wifi: false, hoursToday: 1 })).toBe(360);
    expect(callHeight({ plus: false, wifi: true, hoursToday: 1 })).toBe(360);
    expect(callHeight({ plus: true, wifi: true, hoursToday: 7 })).toBe(240);
    expect(now.quality.free.limit).toBe('none');
  });
  it('shows Free users one ad between matches, never in a call, and never gifts', () => {
    expect(adBetweenMatches({ plus: false, inCall: false, matchesThisSession: 2 })).toBe(true);
    expect(adBetweenMatches({ plus: false, inCall: true, matchesThisSession: 2 })).toBe(false);
    expect(adBetweenMatches({ plus: true, inCall: false, matchesThisSession: 2 })).toBe(false);
    expect(adBetweenMatches({ plus: false, inCall: false, matchesThisSession: 0 })).toBe(false);
    expect(now.gifts).toMatch(/never/);
  });
});
