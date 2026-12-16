import { describe, expect, it } from 'vitest';
import { cleanInterests, meet, meetOrder, topicsOf } from '../src/meet';

describe('YuhMeet, YuhInterests and YuhMissions (MVP2)', () => {
  it('keeps people hidden until they choose to be shown', () => {
    expect(meet.meet.visibleByDefault).toBe(false);
  });
  it("has MVP2's 11 interests and 10 missions, each mission on its own YuhTopic", () => {
    expect(meet.interests.map((i) => i.id)).toEqual(['languages', 'music', 'food', 'education', 'technology', 'arts', 'culture', 'sports', 'hobbies', 'learning', 'collaboration']);
    expect(meet.missions.list).toHaveLength(10);
    expect(new Set(meet.missions.list.map((m) => m.topic)).size).toBe(10);
    for (const m of meet.missions.list) expect(m.ways.length).toBeGreaterThan(0);
  });
  it('never ranks missions by country or keeps streaks', () => {
    expect(meet.missions.rule).toMatch(/No streaks/);
    expect(meet.missions.rule).toMatch(/no country-versus-country rankings/);
  });
  it('keeps only known interests, each once, up to the limit', () => {
    expect(cleanInterests(['food', 'food', 'nonsense', 3, 'music'])).toEqual(['food', 'music']);
    expect(cleanInterests('food')).toEqual([]);
    expect(cleanInterests(meet.interests.map((i) => i.id))).toHaveLength(meet.meet.interestsMax);
    expect(topicsOf('food')).toContain('Street Food');
  });
  it('puts shared interests first, then a fresh order each day, never popularity', () => {
    const people = [
      { userId: 'usr_a', interests: ['music'] },
      { userId: 'usr_b', interests: ['food', 'music'] },
      { userId: 'usr_c', interests: [] },
    ];
    expect(meetOrder(people, ['food', 'music'], '2026-12-16')[0]!.userId).toBe('usr_b');
    const days = new Set(['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map((d) => meetOrder([{ userId: 'usr_x', interests: [] }, { userId: 'usr_y', interests: [] }, { userId: 'usr_z', interests: [] }], [], d).map((p) => p.userId).join()));
    expect(days.size).toBeGreaterThan(1);
  });
  it('shows YuhSpotlight only with the creator\'s yes', () => {
    expect(meet.spotlight.rule).toMatch(/only after the creator said yes/);
  });
});
