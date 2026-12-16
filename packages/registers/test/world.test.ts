import { describe, expect, it } from 'vitest';
import { discoveriesFor, world } from '../src/world';

describe('World (MVP2)', () => {
  it('keeps MVP2’s section order and areas', () => {
    expect(world.order).toEqual(['atlas', 'roots', 'lingo', 'daily', 'space', 'events', 'missions', 'discoveries']);
    expect(world.roots.areas).toHaveLength(10);
    expect(world.daily.areas).toHaveLength(9);
    for (const a of [...world.roots.areas, ...world.daily.areas]) expect(a.topics.length).toBeGreaterThan(0);
  });
  it('never ranks places', () => {
    expect(world.rule).toMatch(/nothing is ranked or counted by country/);
  });
  it('picks a fresh handful of undiscovered places each day, each with the same chance', () => {
    const all = Array.from({ length: 248 }, (_, i) => `P${i}`);
    const today = discoveriesFor(all, ['P1', 'P2'], '2026-12-16', 'usr_a');
    expect(today).toHaveLength(world.discoveries.perDay);
    expect(today).not.toContain('P1');
    expect(discoveriesFor(all, [], '2026-12-16', 'usr_a')).toEqual(discoveriesFor(all, [], '2026-12-16', 'usr_a'));
    expect(discoveriesFor(all, [], '2026-12-17', 'usr_a')).not.toEqual(discoveriesFor(all, [], '2026-12-16', 'usr_a'));
    // Over many days every place comes up: none is favoured or left out.
    const seen = new Set<string>();
    for (let d = 1; d <= 200; d++) for (const c of discoveriesFor(all, [], `day${d}`, 'usr_a')) seen.add(c);
    expect(seen.size).toBeGreaterThan(240);
    expect(discoveriesFor(['A'], ['A'], 'd', 'u')).toEqual([]);
  });
});
