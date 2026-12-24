/** YuhLive Support in the conversation (owner approved, 2026-12-24): every change has its words, and YuhAssist helps while you wait. */
import { describe, expect, it } from 'vitest';
import { ar, en, words } from '@yuhshi/i18n';
import { support as S, supportLine, teamFor, teamGuess } from '@yuhshi/registers/support';
import { aspects } from '@yuhshi/brand';
import { parts } from '@yuhshi/tokens';

const t = (lang: string) => (k: string, v?: object) => words(lang).t(k as never, (v ?? {}) as never);

describe('the lines between messages', () => {
  it('has every change and every team in words, with nothing left unfilled', () => {
    for (const lang of ['en', 'ar'])
      for (const kind of S.changes.kinds)
        for (const team of [...S.assigning.teams, null, 'any']) {
          const line = supportLine({ kind, name: 'John', to: 'Mercy', team }, t(lang));
          expect(line, `${lang} ${kind} ${team}`).not.toMatch(/\{\w+\}|support\.|undefined/);
          expect(line.length).toBeGreaterThan(3);
        }
  });
  it('says it the way the owner approved', () => {
    const line = (kind: string, team: string | null = null) => supportLine({ kind, name: 'John', to: 'Mercy', team }, t('en'));
    expect(line('joined')).toBe('John joined');
    expect(line('passing', 'payments')).toBe('John is transferring you to our payments team');
    expect(line('moved', 'payments')).toBe('John transferred you to Mercy, payments team');
    expect(line('moved')).toBe('John transferred you to Mercy');
    expect(line('lost')).toBe('John lost connection. We’re finding someone else');
    expect(supportLine({ kind: 'joined', name: null, to: null, team: null }, t('en'))).toBe('YuhSupport joined');
  });
  it('never promises a time or tells how many are waiting', () => {
    for (const pack of [en, ar] as Array<Record<string, string>>)
      for (const k of ['support.line.queue', 'support.line.next', 'support.line.looking', 'support.live.queue', 'support.line.nobody']) expect(pack[k]).not.toMatch(/\d|\{|minute|دقيق/);
  });
});

describe('which team', () => {
  it('sends danger to safety, a topic to its team, and lets YuhAssist only suggest real teams', () => {
    expect(teamFor('payments', false)).toBe('payments');
    expect(teamFor('payments', true)).toBe('safety');
    expect(teamFor('other', false)).toBe('any');
    expect(teamGuess('signOut')).toBe('account');
    expect(teamGuess('nonsense')).toBeNull();
    for (const fact of Object.keys(S.assist.topics)) expect([null, ...S.assigning.teams]).toContain(teamGuess(fact));
  });
});

describe('the emblem as a profile picture (owner, 2026-12-24: "fill in without crop")', () => {
  it('is bigger than before and stays inside the circle', () => {
    const { share, drop } = parts.emblemFace;
    expect(share).toBeGreaterThan(0.75);
    // The emblem's own circle is 1/0.947 of its width, its middle 34.2% down its height (measured on the drawing).
    const height = share / aspects['emblem-light'];
    const off = Math.abs((0.342 - 0.5 + drop) * height);
    expect(share / 0.947 / 2 + off).toBeLessThan(0.5);
  });
});
