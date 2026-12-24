import { describe, expect, it } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import { applyPreset, deliveryFor, isPaused, keepUp, mayLetLiveThrough, newKeepUp, presetOf, presetsFor } from '../src/keepup';
import { isLow, keptAsWritten, lostKept, translateChoice, translation } from '../src/translation';

describe('RATING: rate this translation (LOCKED)', () => {
  it('has its rules; ratings are staff only, no rewards, offensive hides at once', () => {
    const ids = universal.rules.map((r) => r.id);
    expect(ids).toContain('translated-text');
    expect(ids).toContain('keep-up-settings');
    expect(translation.rating.visibleTo).toMatch(/staff only/);
    expect(translation.rewards).toBe(false);
    expect(translation.offensive).toMatchObject({ hidesForReader: true, kindWordsOnOriginalOnly: true, neverAloneAsEvidence: true });
    expect(isLow(2)).toBe(true);
    expect(isLow(3)).toBe(false);
  });
  it('never translates languages you understand; follows your choice per language; else asks', () => {
    const o = { understood: ['fr'], reading: 'en', choices: { pcm: 'always' as const, es: 'never' as const } };
    expect(translateChoice('fr-CM', o)).toBe('never');
    expect(translateChoice('en-GB', o)).toBe('never');
    expect(translateChoice('pcm', o)).toBe('always');
    expect(translateChoice('es', o)).toBe('never');
    expect(translateChoice('sw', o)).toBe('ask');
  });
  it('keeps names, @usernames, #tags and Yuh names as written', () => {
    expect(keptAsWritten('Thanks @ama.mensah for the #jollof on YuhGlints and G-YuhGo')).toEqual(['@ama.mensah', '#jollof', 'YuhGlints', 'G-YuhGo']);
    expect(lostKept('Hi @kofi.b on YuhHop', 'Salut @kofi.b sur Yuhhop')).toEqual(['YuhHop']);
  });
});

describe('Keep up settings (LOCKED under RATING)', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  it('starts with Live, rooms and new YuhGlints right away and the rest daily; teens start with round-ups', () => {
    const s = newKeepUp('person');
    expect(s.kinds).toMatchObject({ live: 'now', rooms: 'now', glints: 'now', yarns: 'daily', events: 'daily' });
    expect(Object.values(newKeepUp('person', true).kinds).every((t) => t === 'daily')).toBe(true);
    expect(keepUp.levels).not.toContain('highlights');
  });
  it('delivers by the person’s own choice; nothing while paused or with Nothing; quiet hours become the round-up except chosen Live (never teens)', () => {
    const s = newKeepUp('person');
    expect(deliveryFor(s, 'glints', { now, quietHours: false, teen: false })).toBe('now');
    expect(deliveryFor(s, 'yarns', { now, quietHours: false, teen: false })).toBe('daily');
    expect(deliveryFor(s, 'live', { now, quietHours: true, teen: false })).toBe('daily');
    expect(deliveryFor({ ...s, liveThroughQuiet: true }, 'live', { now, quietHours: true, teen: false })).toBe('now');
    expect(deliveryFor({ ...s, liveThroughQuiet: true }, 'live', { now, quietHours: true, teen: true })).toBe('daily');
    expect(deliveryFor({ ...s, level: 'nothing' }, 'live', { now, quietHours: false, teen: false, important: true })).toBeNull();
    const paused = { ...s, pausedUntil: '2026-12-18T12:00:00Z' };
    expect(isPaused(paused, now)).toBe(true);
    expect(deliveryFor(paused, 'live', { now, quietHours: false, teen: false, important: true })).toBeNull();
    expect(deliveryFor(paused, 'live', { now: new Date('2026-12-19T00:00:00Z'), quietHours: false, teen: false })).toBe('now');
    expect(deliveryFor({ ...s, level: 'live-only' }, 'glints', { now, quietHours: false, teen: false })).toBeNull();
    expect(deliveryFor({ ...s, kinds: { ...s.kinds, live: 'off' } }, 'live', { now, quietHours: false, teen: false, important: true })).toBeNull();
    expect(deliveryFor({ ...s, kinds: { ...s.kinds, live: 'daily' } }, 'live', { now, quietHours: false, teen: false, important: true })).toBe('now');
    expect(mayLetLiveThrough(4, false)).toBe(true);
    expect(mayLetLiveThrough(5, false)).toBe(false);
    expect(mayLetLiveThrough(0, true)).toBe(false);
  });
});

describe('Keep up alerts (owner, 2026-12-23)', () => {
  it('offers one short list that fits what is kept up with, most to least, then My choice', () => {
    expect(presetsFor('person')).toEqual(['everything', 'essentials', 'videos', 'yarns', 'live-only', 'daily', 'weekly', 'quiet', 'nothing', 'choice']);
    // A YuhTopic has no videos, YuhYarns or Live of its own.
    expect(presetsFor('topic')).toEqual(['everything', 'essentials', 'daily', 'weekly', 'quiet', 'nothing', 'choice']);
    // Teens: round-ups only.
    expect(presetsFor('person', true)).toEqual(['daily', 'weekly', 'nothing', 'choice']);
  });
  it('starts on The essentials, and every choice is only a quick way to set the Keep up setting', () => {
    const start = newKeepUp('person');
    expect(presetOf('person', start)).toBe('essentials');
    for (const p of presetsFor('person')) {
      if (p === 'choice') continue;
      expect(presetOf('person', applyPreset('person', p, start)), p).toBe(p);
    }
    const now = new Date('2026-12-23T12:00:00Z');
    const at = (p: Parameters<typeof applyPreset>[1], kind: string) => deliveryFor(applyPreset('person', p, start), kind, { now, quietHours: false, teen: false });
    expect([at('videos', 'glints'), at('videos', 'yarns'), at('videos', 'live')]).toEqual(['now', null, null]);
    expect([at('yarns', 'yarns'), at('yarns', 'glints')]).toEqual(['now', null]);
    expect([at('daily', 'glints'), at('daily', 'live')]).toEqual(['daily', 'daily']);
    expect(at('weekly', 'glints')).toBe('weekly');
    expect(at('nothing', 'live')).toBeNull();
    expect([at('live-only', 'live'), at('live-only', 'glints')]).toEqual(['now', null]);
    // Quiet: everything, in YuhShi only, never on the phone; another choice puts the phone back.
    const quiet = applyPreset('person', 'quiet', start);
    expect(quiet.where).toEqual(['app']);
    expect(applyPreset('person', 'everything', quiet).where).toContain('phone');
    // A pause is kept through a choice, and a setting made by hand is My choice.
    const paused = { ...start, pausedUntil: '2027-01-01T00:00:00.000Z' };
    expect(applyPreset('person', 'daily', paused).pausedUntil).toBe(paused.pausedUntil);
    expect(presetOf('person', { ...start, kinds: { ...start.kinds, listings: 'weekly' } })).toBe('choice');
  });
});
