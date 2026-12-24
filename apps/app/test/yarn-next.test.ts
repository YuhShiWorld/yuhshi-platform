import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { video } from '@yuhshi/registers/video';
import { addToTrail, dayOf, laterInRound, nextInRound, previousInRound, readTrail, roundFrom, upNextNow, yarnOrder, yarnQuery } from '../src/yarns';

const src = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', 'src', ...p), 'utf8');
const y = (id: string, who: string, at: string, seen = false) => ({ id, creator: { userId: who }, postedAt: at, seen });
const N = (video as unknown as { yarns: { nextPerson: { upNextSeconds: number; skips: string[]; keys: Record<string, string>; trail: { max: number } } } }).yarns.nextPerson;

describe('YuhYarns move on to the next person (owner, 2026-12-24; yarns.nextPerson)', () => {
  const people = yarnOrder([y('a1', 'ana', '2026-12-23T08:00'), y('k1', 'kofi', '2026-12-23T09:00'), y('z1', 'zed', '2026-12-23T07:00', true), y('p1', 'pri', '2026-12-23T10:00')]);
  // ana, kofi, pri have new YuhYarns; zed is watched.

  it('runs the round from the person opened, then comes round to the people before them', () => {
    expect(roundFrom(4, 1)).toEqual([1, 2, 3, 0]);
    expect(roundFrom(1, 0)).toEqual([0]);
  });

  it('goes only to people with new YuhYarns, unless the round started on someone already watched', () => {
    const round = roundFrom(people.length, 0);
    expect(people.map((p) => p.userId)).toEqual(['ana', 'kofi', 'pri', 'zed']);
    expect(nextInRound(people, round, 0, { all: false })).toBe(1);
    expect(nextInRound(people, round, 2, { all: false })).toBe(null);
    expect(nextInRound(people, round, 2, { all: true })).toBe(3);
  });

  it('skips paused, blocked and Live people, and a Live one only when it would open by itself', () => {
    const round = roundFrom(people.length, 0);
    expect(nextInRound(people, round, 0, { all: false, skip: (id) => id === 'kofi' })).toBe(2);
    expect(N.skips).toEqual(['paused', 'blocked', 'live']);
    expect(src('screens', 'YarnPlayer.tsx')).toContain('(byItself && Boolean(live[id]))');
  });

  it('Later puts a person after everyone else this round; back goes to the one before', () => {
    expect(laterInRound([0, 1, 2, 3], 1)).toEqual([0, 2, 3, 1]);
    expect(previousInRound([2, 3, 0, 1], 0)).toBe(3);
    expect(previousInRound([2, 3, 0, 1], 2)).toBe(null);
  });

  it('shows Up next for the last seconds of the last YuhYarn only', () => {
    expect(N.upNextSeconds).toBe(2);
    expect(upNextNow(1.5, true)).toBe(true);
    expect(upNextNow(3, true)).toBe(false);
    expect(upNextNow(1, false)).toBe(false);
    expect(upNextNow(0, true)).toBe(false);
  });

  it('keeps today’s trail on the device: each place once, cleared at midnight, never a number', () => {
    const now = new Date(2026, 11, 24, 9);
    let t = readTrail(null, now);
    t = addToTrail(t, 'NG', now);
    t = addToTrail(t, 'GH', now);
    t = addToTrail(t, 'NG', now);
    expect(t.places).toEqual(['NG', 'GH']);
    expect(readTrail(JSON.stringify(t), now).places).toEqual(['NG', 'GH']);
    expect(readTrail(JSON.stringify(t), new Date(2026, 11, 25, 0, 1)).places).toEqual([]);
    expect(readTrail('{broken', now)).toEqual({ day: dayOf(now), places: [] });
    expect(N.trail.max).toBeGreaterThan(0);
  });

  it('opens a round wherever a person’s YuhYarns open, and a link, chat answer or collection on its own', () => {
    expect(yarnQuery({ from: 'usr_1' })).toBe('/v1/yarns');
    expect(yarnQuery({ user: 'usr_1' })).toBe('/v1/yarns?user=usr_1');
    for (const f of [['screens', 'Home.tsx'], ['screens', 'KeepUps.tsx'], ['components', 'Mentions.tsx'], ['screens', 'Chat.tsx']]) expect(src(...f)).toContain('openYarns({ from:');
    const player = src('screens', 'YarnPlayer.tsx');
    expect(player).toContain('const alone = Boolean(request.one || request.collection || request.user);');
  });

  it('never moves on by itself with a screen reader, names the next person, and has N on keyboards', () => {
    const player = src('screens', 'YarnPlayer.tsx');
    expect(player).toContain("w.t('yarn.nextPersonButton'");
    expect(player).toContain("{!reader && after !== null");
    expect(player).toContain("e.key === 'n' || e.key === 'N'");
    expect(N.keys.N).toBe('next person');
    expect(player.match(/if \(!reader\) step\(1, false, true\)/g)?.length).toBe(3);
  });

  it('keeps the trail only on the device and clears it at sign-out', () => {
    expect(src('session.ts')).toContain("this.platform.prefs.remove('yuh_yarn_trail');");
    expect(src('platform.ts')).toContain("'yuh_yarn_trail'");
  });
});
