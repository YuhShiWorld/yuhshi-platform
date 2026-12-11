/** Public engagement levels (owner, 2026-12-11): words and minerals for the public, real counts for the creator. */
import { describe, expect, it } from 'vitest';
import { mineralSvg, minerals } from '@yuhshi/icons/src/minerals/index';
import { engagement as E, floorLevel, mineralId, mineralIds, mineralLevel, settle, similarKey, wordId, wordLevel, wordStrength, type EngagementStats } from '../src/engagement';

const now = new Date('2026-12-11T12:00:00Z');
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const base: EngagementStats = { format: 'glints', topic: 'Music', postedAt: daysAgo(10), viewers: 0, recentViewers: 0, reactors: 0, talkers: 0, repliers: 0, comments: 0, reported: 0 };
const v = (o: Partial<EngagementStats>): EngagementStats => ({ ...base, ...o });
const many = (n: number, value: number) => Array.from({ length: n }, () => value);

describe('engagement register', () => {
  it('has five words for YuhLike, YuhComment and YuhDate and the 11 minerals, Stone to Diamond, as real milestones', () => {
    expect(E.words.YuhLike.levels.map((l) => l.from)).toEqual([5, 500, 10_000, 100_000, 1_000_000]);
    expect(E.words.YuhComment.levels.map((l) => l.from)).toEqual([5, 100, 1_000, 25_000, 250_000]);
    expect(E.words.YuhDate.levels).toHaveLength(5);
    expect(mineralIds).toEqual(['stone', 'iron', 'copper', 'bronze', 'silver', 'gold', 'platinum', 'pearl', 'sapphire', 'ruby', 'diamond']);
    expect(E.minerals.levels.map((l) => l.from)).toEqual([5, 100, 1_000, 5_000, 10_000, 50_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000]);
    // Every step is harder than the one before; nothing below 5 people (analytics.totalsFrom).
    for (const ls of [E.words.YuhLike.levels, E.words.YuhComment.levels, E.minerals.levels]) {
      expect(ls[0]!.from).toBe(5);
      ls.slice(1).forEach((l, i) => expect(l.from).toBeGreaterThan(ls[i]!.from));
    }
  });
  it('draws every mineral from the YuhShi icon set, in the same order', () => {
    expect([...minerals]).toEqual(mineralIds);
    for (const m of mineralIds) expect(mineralSvg(m)).toContain('aria-hidden="true"');
  });
  it('never shows numbers in public, and lessons keep their stars', () => {
    expect(E.public).toMatch(/never a number/);
    expect(E.lessons).toMatch(/star/);
  });
});

describe('the first test: enough real people', () => {
  it('shows no word under 5 people', () => {
    expect(floorLevel('YuhLike', v({ reactors: 4 }), now)).toBe(0);
    expect(floorLevel('YuhComment', v({ talkers: 4 }), now)).toBe(0);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(1), viewers: 4, recentViewers: 4 }), now)).toBe(0);
    expect(mineralLevel(v({ viewers: 4 }), [])).toBe(0);
  });
  it('climbs YuhLike by people who reacted', () => {
    expect(floorLevel('YuhLike', v({ reactors: 5 }), now)).toBe(1);
    expect(floorLevel('YuhLike', v({ reactors: 499 }), now)).toBe(1);
    expect(floorLevel('YuhLike', v({ reactors: 10_000 }), now)).toBe(3);
    expect(floorLevel('YuhLike', v({ reactors: 1_000_000 }), now)).toBe(5);
  });
  it('needs real back-and-forth for Lively discussion and stops at Active conversation when many comments are reported', () => {
    expect(floorLevel('YuhComment', v({ talkers: 2000, repliers: 700 }), now)).toBe(3);
    expect(floorLevel('YuhComment', v({ talkers: 2000, repliers: 100 }), now)).toBe(2);
    expect(floorLevel('YuhComment', v({ talkers: 2000, repliers: 700, comments: 5000, reported: 600 }), now)).toBe(2);
    expect(floorLevel('YuhComment', v({ talkers: 50, comments: 60, reported: 30 }), now)).toBe(1);
  });
  it('says Freshly posted only in the first week, then needs people still watching', () => {
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(2), viewers: 40, recentViewers: 40 }), now)).toBe(1);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(10), viewers: 400, recentViewers: 99 }), now)).toBe(0);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(10), viewers: 400, recentViewers: 150 }), now)).toBe(2);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(100), viewers: 9000, recentViewers: 1000 }), now)).toBe(3);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(100), viewers: 20_000, recentViewers: 1000 }), now)).toBe(2);
    expect(floorLevel('YuhDate', v({ postedAt: daysAgo(800), viewers: 250_000, recentViewers: 100_000 }), now)).toBe(5);
  });
  it('gives minerals by different people who watched, up to Diamond at 10 million', () => {
    expect(mineralId(mineralLevel(v({ viewers: 5 }), []))).toBe('stone');
    expect(mineralId(mineralLevel(v({ viewers: 99 }), []))).toBe('stone');
    expect(mineralId(mineralLevel(v({ viewers: 50_000 }), []))).toBe('gold');
    expect(mineralId(mineralLevel(v({ viewers: 10_000_000 }), []))).toBe('diamond');
  });
});

describe('the second test: stands out against similar videos', () => {
  it('stops at the third word while there are fewer than 50 similar videos', () => {
    expect(wordLevel('YuhLike', v({ reactors: 2_000_000 }), many(10, 1), now)).toBe(3);
  });
  it('needs the top half, quarter, tenth or 2% for the higher words', () => {
    const peers = [...many(97, 10), 2_000_000, 2_000_000, 2_000_000];
    expect(wordLevel('YuhLike', v({ reactors: 2_000_000 }), peers, now)).toBe(5);
    const crowded = many(100, 3_000_000);
    expect(wordLevel('YuhLike', v({ reactors: 2_000_000 }), crowded, now)).toBe(1);
  });
  it('lifts a top-1% video one mineral from Silver up, never past Diamond, never below Silver', () => {
    const peers = many(200, 10);
    expect(mineralId(mineralLevel(v({ viewers: 12_000 }), peers))).toBe('gold');
    expect(mineralId(mineralLevel(v({ viewers: 6_000 }), peers))).toBe('bronze');
    expect(mineralId(mineralLevel(v({ viewers: 12_000_000 }), peers))).toBe('diamond');
    expect(mineralId(mineralLevel(v({ viewers: 12_000 }), many(20, 10)))).toBe('silver');
  });
  it('compares with the same format, YuhTopic and age', () => {
    expect(similarKey(v({}), now)).toBe(similarKey(v({ topic: 'music', postedAt: daysAgo(20) }), now));
    expect(similarKey(v({}), now)).not.toBe(similarKey(v({ format: 'yarns' }), now));
    expect(similarKey(v({}), now)).not.toBe(similarKey(v({ postedAt: daysAgo(2) }), now));
  });
});

describe('calm changes', () => {
  it('rises at once and falls only after 7 days below', () => {
    const up = settle({ level: 2, belowSince: null }, 3, now);
    expect(up).toEqual({ level: 3, belowSince: null });
    const dip = settle(up, 2, now);
    expect(dip.level).toBe(3);
    const later = settle(dip, 2, new Date(now.getTime() + 6 * 86_400_000));
    expect(later.level).toBe(3);
    expect(settle(later, 2, new Date(now.getTime() + 7 * 86_400_000))).toEqual({ level: 2, belowSince: null });
    expect(settle(dip, 3, new Date(now.getTime() + 86_400_000))).toEqual({ level: 3, belowSince: null });
  });
  it('turns ids back into strengths for the style', () => {
    expect(wordId('YuhComment', 3)).toBe('lively');
    expect(wordStrength('YuhComment', 'lively')).toBe(3);
    expect(wordStrength('YuhLike', null)).toBe(0);
  });
});
