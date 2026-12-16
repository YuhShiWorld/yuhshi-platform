// YuhKin rules (MVP2; owner 2026-12-16; registers/kin.v1.json).
import { describe, expect, it } from 'vitest';
import { coreKinId, kin, kinEventTopics, kinInterests } from '../src/kin';
import { events } from '../src/events';

describe('YuhKin', () => {
  it('has one core group for every YuhInterest, each mapped to real YuhEvents topics', () => {
    expect(kinInterests).toEqual(['languages', 'music', 'food', 'education', 'technology', 'arts', 'culture', 'sports', 'hobbies', 'learning', 'collaboration']);
    expect(Object.keys(kin.eventTopics).sort()).toEqual([...kinInterests].sort());
    for (const i of kinInterests) {
      expect(kinEventTopics(i).length).toBeGreaterThan(0);
      for (const t of kinEventTopics(i)) expect(events.topics).toContain(t);
    }
    expect(coreKinId('music')).toBe('kin_music');
    expect(kinEventTopics('unknown')).toEqual([]);
  });
});
