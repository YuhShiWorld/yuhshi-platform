import { describe, expect, it } from 'vitest';
import { FIXED_REASONS, MENU, compareLabels, isMenuSorted, letterOf, menuSort, sortWords } from '../src/menu-order';

const id = (s: string) => s;

describe('menu-order (owner, 2026-12-18, LOCKED)', () => {
  it('sorts by the reader language rules: accents and case never break the order', () => {
    expect(menuSort(['Vidéo', 'écran', 'Ecran', 'Audio', 'zoom'], id, 'fr')).toEqual(['Audio', 'écran', 'Ecran', 'Vidéo', 'zoom']);
    expect(isMenuSorted(['Ärger', 'Zug'], 'de')).toBe(true);
  });
  it('sorts in the five check languages', () => {
    for (const lang of MENU.checkLanguages) {
      const labels = { en: ['Zebra', 'apple', 'Mango'], fr: ['Zèbre', 'abricot', 'Été'], ar: ['ياسمين', 'أمل', 'باب'], ja: ['わ', 'あ', 'か'], hi: ['ज्ञान', 'अनार', 'कमल'] }[lang as 'en']!;
      expect(isMenuSorted(menuSort(labels, id, lang), lang)).toBe(true);
    }
    expect(menuSort(['ياسمين', 'أمل', 'باب'], id, 'ar')[0]).toBe('أمل');
    expect(menuSort(['わ', 'あ', 'か'], id, 'ja')).toEqual(['あ', 'か', 'わ']);
  });
  it('sorts numbers naturally', () => {
    expect(menuSort(['Step 10', 'Step 2', 'Step 1'], id, 'en')).toEqual(['Step 1', 'Step 2', 'Step 10']);
  });
  it('ignores icons and emoji', () => {
    expect(sortWords('⭐ Favourites')).toBe('Favourites');
    expect(menuSort(['🔔 Notifications', 'Account', '🎨 Appearance'], id, 'en')).toEqual(['Account', '🎨 Appearance', '🔔 Notifications']);
  });
  it('keeps Yuh names exactly as shown, together under Y', () => {
    expect(menuSort(['YuhKin', 'Wallet', 'YuhBlog', 'Account', 'Zones'], id, 'en')).toEqual(['Account', 'Wallet', 'YuhBlog', 'YuhKin', 'Zones']);
  });
  it('puts your own first and safety and leaving last, A–Z inside each', () => {
    const items = ['Sign out', 'Privacy', 'Report', 'Account', 'English'];
    expect(menuSort(items, id, 'en', { first: (x) => x === 'English', last: (x) => x === 'Sign out' || x === 'Report' })).toEqual(['English', 'Account', 'Privacy', 'Report', 'Sign out']);
  });
  it('never changes the list it was given (so a menu never reshuffles under the finger)', () => {
    const items = ['b', 'a'];
    menuSort(items, id, 'en');
    expect(items).toEqual(['b', 'a']);
  });
  it('files labels under their letter', () => {
    expect(letterOf('écran', 'fr')).toBe('E');
    expect(letterOf('🔔 Notifications', 'en')).toBe('N');
    expect(letterOf('2FA', 'en')).toBe('#');
  });
  it('records every fixed menu with one of the reasons', () => {
    expect(FIXED_REASONS).toEqual(['locked', 'steps', 'amounts', 'scale', 'pairs', 'safety-last', 'by-heart', 'own-first', 'dates']);
    for (const f of MENU.fixed as Array<{ id: string; reason: string; where: string }>) {
      expect(FIXED_REASONS, f.id).toContain(f.reason);
      expect(f.where, f.id).toBeTruthy();
    }
    expect(compareLabels('a', 'B', 'en')).toBeLessThan(0);
  });
});
