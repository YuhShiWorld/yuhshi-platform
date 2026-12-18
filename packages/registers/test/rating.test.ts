import { describe, expect, it } from 'vitest';
import universal from '../../../registers/universal.v1.json';
import { deliveryFor, isPaused, keepUp, mayLetLiveThrough, newKeepUp } from '../src/keepup';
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
    expect(deliveryFor({ ...s, kinds: { ...s.kinds, live: 'off' } }, 'live', { now, quietHours: false, teen: false, important: true })).toBe('now');
    expect(mayLetLiveThrough(4, false)).toBe(true);
    expect(mayLetLiveThrough(5, false)).toBe(false);
    expect(mayLetLiveThrough(0, true)).toBe(false);
  });
});
