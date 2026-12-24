import { describe, expect, it } from 'vitest';
import { briefFlags, campaign, campaignCost, campaignFee, campaignKept } from '../src/campaign';

describe('YuhCampaign', () => {
  it('adds 8% for the business and gives the creator their YuhWork part', () => {
    expect([campaignFee(12000), campaignCost(12000)]).toEqual([960, 12960]);
    expect(campaignFee(510)).toBe(41);
    expect([campaignKept(12000, 'free'), campaignKept(12000, 'max')]).toEqual([10440, 10800]);
  });
  it('keeps the approved chips first and only what can be posted now', () => {
    expect(campaign.categories.slice(0, 4).map((c) => c.id)).toEqual(['food', 'travel', 'language', 'music']);
    expect(campaign.post.kinds).toEqual(['glints', 'yarns', 'sagas']);
  });
  it('points staff at pay for likes, scams and what isn’t allowed, and leaves an ordinary brief alone', () => {
    expect(briefFlags('We pay for each video. Cook our mix and tell us what you like about it.')).toEqual([]);
    expect(briefFlags('Bonus of $5 per 1000 views')).toContain('likes');
    expect(briefFlags('More followers? You get paid for likes')).toContain('likes');
    expect(briefFlags('Show our casino night')).toContain('notAllowed');
  });
});
