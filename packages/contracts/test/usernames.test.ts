import { describe, expect, it } from 'vitest';
import vectors from '../src/usernames.v1.vectors.json';
import reservedData from '../src/usernames.v1.reserved.json';
import { canChangeUsername, checkUsername, handleKinds, isReservedUsername, suggestUsernames, usernameMessages } from '../src/usernames';
import { copyrightLine, findInternalNames, internalNames, msUntilNewYear, TAGLINE } from '../src/names';

describe('usernames.v1 shared vectors', () => {
  for (const c of vectors.cases) {
    it(`${JSON.stringify(c.input)} → ${'username' in c ? c.username : c.reason}`, () => {
      const r = checkUsername(c.input);
      if ('username' in c) expect(r).toEqual({ ok: true, username: c.username });
      else expect(r).toEqual({ ok: false, reason: c.reason });
    });
  }
});

describe('usernames.v1 rules', () => {
  it('reserves every internal name and all 247 countries and territories by code', () => {
    for (const n of internalNames) expect(isReservedUsername(n)).toBe(true);
    expect(reservedData.countryWords).toContain('cm');
    expect(reservedData.countryWords).toContain('cmr');
    expect(reservedData.countryWords.length).toBeGreaterThan(247 * 2);
  });
  it('refuses words from the advisor-reviewed blocked lists', () => {
    expect(checkUsername('nice.badword', ['badword'])).toEqual({ ok: false, reason: 'notAllowed' });
  });
  it('has a plain message for every reason', () => {
    for (const m of Object.values(usernameMessages)) expect(m.length).toBeGreaterThan(5);
  });
  it('suggests up to three free valid names', () => {
    const taken = new Set(['ama', 'ama_']);
    const s = suggestUsernames('Ama', (n) => !taken.has(n));
    expect(s).toHaveLength(3);
    for (const n of s) expect(checkUsername(n)).toEqual({ ok: true, username: n });
    expect(s).not.toContain('ama');
  });
  it('never suggests a reserved name', () => {
    expect(suggestUsernames('yuhshi', () => true)).toEqual([]);
  });
  it('allows one change every 30 days', () => {
    const now = new Date('2026-12-31T00:00:00Z');
    expect(canChangeUsername(null, now)).toBe(true);
    expect(canChangeUsername('2026-12-10T00:00:00Z', now)).toBe(false);
    expect(canChangeUsername('2026-12-01T00:00:00Z', now)).toBe(true);
  });
  it('uses the agreed labels and examples per handle kind', () => {
    expect(handleKinds.person).toMatchObject({ label: 'Your username', example: 'username' });
    expect(handleKinds.business.example).toBe('businesshandle');
    for (const k of Object.values(handleKinds)) expect(k.example).not.toContain('.');
  });
});

describe('fixed words and internal names', () => {
  it('finds internal names in any case', () => {
    expect(findInternalNames('Open YuhControl and yuhledger')).toEqual(['yuhcontrol', 'yuhledger']);
    expect(findInternalNames('YuhWallet (Wallet)')).toEqual([]);
  });
  it('knows when the © year changes: local midnight on 1 January (L38)', () => {
    expect(msUntilNewYear(new Date(2026, 11, 31, 23, 59, 0))).toBe(60_000);
    expect(msUntilNewYear(new Date(2027, 0, 1, 0, 0, 0))).toBe(new Date(2028, 0, 1).getTime() - new Date(2027, 0, 1).getTime());
    expect(msUntilNewYear(new Date(2026, 11, 31, 23, 59, 59, 900))).toBe(1000);
  });
  it('keeps the tagline and copyright line exact', () => {
    expect(TAGLINE).toBe('The world, person to person.');
    expect(copyrightLine(2026)).toBe('© 2026 CruxOmni Group. All rights reserved. YuhShi is a product of CruxOmni Group.');
  });
});

describe('gift names are reserved (L25)', () => {
  it('no one can take a gift name or a Giving word as a username', async () => {
    const { isReservedUsername } = await import('../src/usernames');
    for (const n of ['wingspark', 'wingalaxy', 'kinstellation', 'stargleam', 'gemspire', 'thanks', 'giftshop', 'giving']) expect(isReservedUsername(n), n).toBe(true);
  });
});
