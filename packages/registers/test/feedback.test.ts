import { describe, expect, it } from 'vitest';
import navigation from '../../../registers/navigation.v1.json';
import support from '../../../registers/support.v1.json';
import universal from '../../../registers/universal.v1.json';
import { feedback, groupShown, mayAskRating, routeFor, screenshotAllowed, serviceFor, SERVICES } from '../src/feedback';

describe('rule "yuhfeedback" (B26, LOCKED)', () => {
  it('is in the universal register, and every screen belongs to a service that has YuhFeedback', () => {
    expect(universal.rules.map((r) => r.id)).toContain('yuhfeedback');
    for (const s of navigation.screens.filter((x) => x.kind !== 'public-page')) expect(feedback.services.some((f) => f.screens.includes(s.id)), s.id).toBe(true);
    expect(new Set(SERVICES).size).toBe(SERVICES.length);
    expect(feedback.parts).toEqual(['suggest', 'rate']);
    expect(serviceFor('discover.kin')).toBe('yuhkin');
    expect(serviceFor('nowhere')).toBe('yuhshi');
  });

  it('routes wrong words to the translation board and accessibility to its owner; groups under 5 are hidden', () => {
    expect(routeFor('wording')).toBe('translation-board');
    expect(routeFor('accessibility')).toBe('accessibility-owner');
    expect(routeFor('idea')).toBeNull();
    expect(groupShown(4)).toBe(false);
    expect(groupShown(5)).toBe(true);
    expect(feedback.privacy).toMatchObject({ sold: false, ads: false, analyticsText: false, anonymous: true, delete: true, download: true });
  });

  it('"Something’s not working" goes to YuhSupport with a topic it knows', () => {
    for (const [service, topic] of Object.entries(feedback.notWorking.topics)) {
      expect(SERVICES).toContain(service);
      expect(support.topics).toContain(topic);
    }
  });

  it('asks "Rate this" gently: never in calls, videos, money or sign-in, the first 7 days, quiet hours, twice a week or twice a feature', () => {
    const now = Date.UTC(2026, 11, 17);
    const base = { screen: 'discover.kin', feature: 'kin', accountAgeDays: 30, usedMinutes: 20, lastAskedAt: null, askedFeatures: [], never: false, quietHours: false, now };
    expect(mayAskRating(base)).toBe(true);
    for (const screen of ['tab.discover', 'world.now', 'profile.wallet', 'signin']) expect(mayAskRating({ ...base, screen })).toBe(false);
    expect(mayAskRating({ ...base, accountAgeDays: 3 })).toBe(false);
    expect(mayAskRating({ ...base, quietHours: true })).toBe(false);
    expect(mayAskRating({ ...base, never: true })).toBe(false);
    expect(mayAskRating({ ...base, askedFeatures: ['kin'] })).toBe(false);
    expect(mayAskRating({ ...base, lastAskedAt: now - 3 * 86_400_000 })).toBe(false);
    expect(screenshotAllowed('profile.wallet')).toBe(false);
    expect(screenshotAllowed('discover.kin')).toBe(true);
  });
});
