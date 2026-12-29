/** Reactions in calls (registers/calls.v1.json reactions): one of eight, never anything else, and never a flood. */
import { describe, expect, it } from 'vitest';
import { calls } from '@yuhshi/registers/calls';
import { ar, en } from '@yuhshi/i18n';
import { isCard, saysGoodbye } from '../src/calls/Goodbye';
import { mayShow, pairFlags, reactionMessage, readReaction } from '../src/calls/reactions';
import { captionMessage, readCaption } from '../src/calls/live-captions';

describe('call reactions', () => {
  it('has the eight the owner approved, each with its words in every pack', () => {
    expect(calls.reactions.all.map((r) => r.id)).toEqual(['wave', 'laughing', 'clapping', 'thinking', 'idea', 'hand', 'stamp', 'countries']);
    for (const r of calls.reactions.all) for (const p of [en, ar] as Record<string, string>[]) expect(p[`call.react.${r.id}`], r.id).toBeTruthy();
  });
  it('travels beside captions without being taken for one, and nothing else gets through', () => {
    for (const r of calls.reactions.all) {
      const raw = reactionMessage(r.id as never);
      expect(readReaction(raw)).toBe(r.id);
      expect(readCaption(raw)).toBeNull();
    }
    expect(readReaction(captionMessage('Hello', 'en', true))).toBeNull();
    for (const bad of ['{"v":1,"react":"<img>"}', '{"v":2,"react":"wave"}', 'wave', 7, '{"v":1,"react":"wave","x":"' + 'y'.repeat(80) + '"}']) expect(readReaction(bad), String(bad).slice(0, 30)).toBeNull();
  });
  it('shows one of a person’s at a time, never a flood', () => {
    const last = new Map<string, number>();
    expect([0, 100, calls.reactions.everyMs, calls.reactions.everyMs + 1].map((t) => mayShow(last, 'a', t))).toEqual([true, false, true, false]);
    expect(mayShow(last, 'b', 100)).toBe(true);
  });
  it('shows two different countries, and one flag when everyone is from the same place', () => {
    expect(pairFlags('GH', ['GH', 'GH', null, 'BR', 'IN'])).toEqual(['GH', 'BR']);
    expect(pairFlags('GH', ['GH', 'GH'])).toEqual(['GH']);
    expect(pairFlags(null, ['BR'])).toEqual(['BR']);
  });
});

describe('the goodbye card (owner, 2026-12-08)', () => {
  const p = (keeping: boolean) => ({ userId: 'u', username: null, displayName: 'Kofi', country: 'GH', keeping });
  it('follows a call that ended kindly, never a Report, a Block, Next or a call nobody answered', () => {
    expect(['end', 'they-left', 'left', 'ended', 'report', 'block', 'next', 'no-answer', 'moved', 'wrote', 'later-hour'].filter(saysGoodbye)).toEqual(['end', 'they-left', 'left', 'ended']);
  });
  it('is a card only where there is something to do', () => {
    expect(isCard({ people: [p(true)], stamp: null })).toBe(false);
    expect(isCard({ people: [p(true), p(false)], stamp: null })).toBe(true);
    expect(isCard({ people: [p(true)], stamp: 'BR' })).toBe(true);
  });
});
