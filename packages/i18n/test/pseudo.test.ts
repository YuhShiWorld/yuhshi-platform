import { describe, expect, it } from 'vitest';
import { chooseableLanguages, directionOf, en, makePseudo, PSEUDO, pseudoText, words } from '../src';

describe('pretend languages for the screen checks (stage L2)', () => {
  const codes = Object.keys(PSEUDO) as Array<keyof typeof PSEUDO>;
  it('are never offered to anyone, preview or not', () => {
    for (const preview of [true, false]) expect(chooseableLanguages(preview).filter((l) => l.code in PSEUDO)).toEqual([]);
  });
  it('keep placeholders, Yuh names and addresses as they are', () => {
    for (const c of codes) expect(pseudoText('{name} shared a YuhYarn with @ama.mensah at https://yuhshi.com/x', c)).toMatch(/^\{name\} .*YuhYarn .*@ama\.mensah.* https:\/\/yuhshi\.com\/x$/);
    for (const c of codes) for (const [k, v] of Object.entries(en)) expect((pseudoText(v, c).match(/\{\w+\}/g) ?? []).sort(), k).toEqual((v.match(/\{\w+\}/g) ?? []).sort());
  });
  it('the long one is about 40% longer with a joined word, and a short label grows by at least four letters', () => {
    expect([...pseudoText('Undo', 'en-XA')].length).toBeGreaterThanOrEqual(8);
    const s = 'Nobody can see or hear you while the people on stage share their pictures.';
    expect([...pseudoText(s, 'en-XA')].length).toBeGreaterThan(s.length * 1.3);
    expect([...pseudoText(s, 'en-XA')].length).toBeLessThan(s.length * 1.6);
  });
  it('work like a language: words, numbers, dates and direction', () => {
    codes.forEach(makePseudo);
    expect(words('ar-XB').dir).toBe('rtl');
    expect(directionOf('en-XA')).toBe('ltr');
    expect(words('en-XA').t('common.tryAgain')).not.toBe(en['common.tryAgain']);
    expect(words('en-XB').number(1200)).toBe('1,200');
  });
});
