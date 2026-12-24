/** Rules "links" and "reactions" (owner, 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { addressName, codeBlocked, codeLength, isCode, itemPath, links, neverPublic, newCode, readAddress, shareLink } from '../src/links';
import { video } from '../src/video';

const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

describe('web addresses', () => {
  it('makes 8-character codes from the 31 safe characters, never a blocked word', () => {
    expect(links.code.alphabet).toHaveLength(31);
    expect(links.code.alphabet).not.toMatch(/[0o1li]/);
    for (let i = 0; i < 500; i++) {
      const c = newCode(rnd);
      expect(c).toHaveLength(8);
      expect(isCode(c)).toBe(true);
      expect(codeBlocked(c)).toBe(false);
    }
    expect(Math.pow(31, 8)).toBeGreaterThan(852e9);
  });
  it('grows to 9 characters past 1% of a kind’s codes', () => {
    expect(codeLength(1_000_000)).toBe(8);
    expect(codeLength(Math.pow(31, 8) * 0.01)).toBe(9);
  });
  it('makes readable names: romanised, lower case, dashes, 60 characters, no reserved words', () => {
    expect(addressName('Portuguese in 30 Days!')).toBe('portuguese-in-30-days');
    expect(addressName('Café crème & croissants')).toBe('cafe-creme-and-croissants');
    expect(addressName('Москва ночью')).toBe('moskva-nochyu');
    expect(addressName('سوق لاغوس')).toBe('swq-laghws');
    expect(addressName('Admin help Lagos cookbook')).toBe('lagos-cookbook');
    expect(addressName('a '.repeat(80)).length).toBeLessThanOrEqual(60);
  });
  it('builds and reads addresses: the code alone finds the item', () => {
    expect(itemPath('glint', { code: 'm4x8wdzk' })).toBe('/glint/m4x8wdzk');
    expect(itemPath('market', { code: 'x3ad6pqe', title: 'Lagos Cookbook' })).toBe('/market/lagos-cookbook-x3ad6pqe');
    expect(shareLink('event', { code: 'b8nq4tyw', title: 'Harmattan Night' })).toBe('https://yuhshi.com/events/harmattan-night-b8nq4tyw');
    expect(readAddress('/market/a-renamed-title-x3ad6pqe')).toEqual({ kind: 'market', code: 'x3ad6pqe', name: 'a-renamed-title' });
    expect(readAddress('/fr/Glint/M4X8WDZK/')).toEqual({ kind: 'glint', code: 'm4x8wdzk', name: '' });
    expect(readAddress('/courses/portuguese-in-30-days-k7fq2m9x/greetings-r4tw8hzn')).toMatchObject({ kind: 'course-lesson', code: 'r4tw8hzn' });
    expect(readAddress('/settings/security')).toBeNull();
    // A shelf whose word looks like a code is still a shelf.
    expect(readAddress('/en/market/templates/spreadsheets')).toBeNull();
  });
  it('never gives exchanges, YuhChat, calls, Wallet or settings a public address, and keeps people out of search', () => {
    for (const s of ['exchanges', 'yuhchat', 'calls', 'wallet', 'settings']) expect(neverPublic(s)).toBe(true);
    expect(links.people.index).toBe(false);
    expect(links.search.default).toBe('noindex');
  });
});

describe('reactions', () => {
  it('has 18 in four groups, five quick picks, an icon each, no popularity symbols', () => {
    const r = video.reactions;
    expect(r.list).toHaveLength(18);
    expect(r.kinds).toEqual(r.list.map((x) => x.id));
    expect(r.list.filter((x) => x.quick).map((x) => x.id)).toEqual(r.quickPicks.slice().sort((a, b) => r.list.findIndex((x) => x.id === a) - r.list.findIndex((x) => x.id === b)));
    expect(r.groups).toEqual(['feeling', 'learning', 'culture', 'creator']);
    expect(new Set(r.list.map((x) => x.icon)).size).toBe(18);
    expect(JSON.stringify(r.list)).not.toMatch(/heart|like|crown|trophy/);
    expect(r.publicCount).toBe(false);
  });
});
