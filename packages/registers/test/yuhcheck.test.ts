/** YuhCheck's list and what an address gives away (registers/yuhcheck.v1.json). */
import { describe, expect, it } from 'vitest';
import en from '../../../registers/names.v1.json';
import { checksIn, isOurs, looksLikeOurs, mixesLetters, nearlyOurs, siteOf, webAddress, yuhcheck } from '../src/yuhcheck';

describe('YuhCheck', () => {
  it('has each check once, in a group people see', () => {
    expect(new Set(yuhcheck.checks.map((c) => c.id)).size).toBe(yuhcheck.checks.length);
    expect(yuhcheck.groups.flatMap(checksIn)).toHaveLength(yuhcheck.checks.length);
    expect(JSON.stringify(en)).toContain('"name":"YuhCheck"');
  });
  it('knows YuhShi’s own addresses from ones that dress up as them', () => {
    for (const u of ['https://yuhshi.com', 'https://app.yuhshi.com/a']) expect(isOurs(u), u).toBe(true);
    for (const u of ['http://yuhshi.com', 'https://yuhshi.com.evil.example', 'https://notyuhshi.com', 'https://x@yuhshi.com', 'nonsense']) expect(isOurs(u), u).toBe(false);
    for (const h of ['yuhshi-login.com', 'yuhsh1.com', 'my.yuhshl.net', 'yuhshi.com.evil.example', 'уuhshi.com']) expect(looksLikeOurs(h), h).toBe(true);
    for (const h of ['example.com', 'yushi.com', 'yuhsha.com']) expect(looksLikeOurs(h), h).toBe(false);
    expect([nearlyOurs('yuhsha.com'), nearlyOurs('yushi.jp'), nearlyOurs('example.com'), nearlyOurs('yuhshi-x.com')]).toEqual([true, true, false, false]);
    expect([mixesLetters('gооgle.com'), mixesLetters('пример.com'), mixesLetters('münchen.de')]).toEqual([true, false, false]);
  });
  it('reads what people paste, and nothing else', () => {
    expect(webAddress(' Example.com/A b')).toBeNull();
    expect(webAddress('Example.com/A')).toBe('https://example.com/A');
    expect(webAddress('http://example.com')).toBe('http://example.com/');
    for (const bad of ['', 'word', 'javascript:alert(1)', 'mailto:a@b.co', 'https://', 'data:,x']) expect(webAddress(bad), bad).toBeNull();
    expect(siteOf('https://WWW.Example.com./x')).toBe('example.com');
  });
});
