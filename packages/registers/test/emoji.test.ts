/** The full emoji picker (owner, 2026-12-11: "Every single emoji ... should be available"; registers/emoji.v1.json). */
import { describe, expect, it } from 'vitest';
import { emoji, emojiKey, emojiSourceWords, entryFor, inTone, searchEmoji } from '../src/emoji';

describe('the emoji register', () => {
  it("holds every emoji up to its version in WhatsApp's eight groups, each once", () => {
    expect(emoji.groups.map((g) => g.id)).toEqual(['smileys', 'animals', 'food', 'activity', 'travel', 'objects', 'symbols', 'flags']);
    const all = emoji.groups.flatMap((g) => g.emoji.map((e) => e[0]));
    expect(all.length).toBeGreaterThan(1800);
    expect(new Set(all).size).toBe(all.length);
    for (const e of ['😀', '😂', '🥰', '🙏', '👍', '🔥', '❤️', '🌍', '☕', '🍲', '🎉', '🇨🇲', '🇳🇬', '🫠']) expect(all).toContain(e);
    // Skin tones and hair parts alone are never shown.
    for (const e of ['🏻', '🦰']) expect(all).not.toContain(e);
  });

  it('keeps every search word lower case and every tone list to five', () => {
    for (const g of emoji.groups) {
      for (const e of g.emoji) {
        expect(e[1]).toBe(e[1].toLowerCase());
        if (e[2]) expect(e[2]).toHaveLength(5);
      }
    }
  });

  it('gives people and hands the chosen skin tone', () => {
    const wave = entryFor('👋')!;
    expect(inTone(wave, 0)).toBe('👋');
    expect(inTone(wave, 3)).toBe('👋🏽');
    expect(inTone(entryFor('🐶')!, 3)).toBe('🐶');
    expect(entryFor('👋🏿')).toBe(wave);
  });

  it('searches from the start of words', () => {
    const smile = searchEmoji('smil').map((e) => e[0]);
    expect(smile).toContain('😀');
    expect(searchEmoji('heart red').map((e) => e[0])).toContain('❤️');
    expect(searchEmoji('wesome')).toEqual([]);
    expect(searchEmoji('   ')).toEqual([]);
    expect(searchEmoji('👍').map((e) => e[0])).toEqual(['👍']);
  });

  it("searches the person's own language's words and the English ones (owner: \"It should work for 122 languages\")", () => {
    expect(emojiKey('😀')).toBe('emoji.1f600');
    const source = emojiSourceWords();
    expect(Object.keys(source)).toHaveLength(emoji.groups.reduce((n, g) => n + g.emoji.length, 0));
    expect(source['emoji.1f600']).toContain('grinning');
    const ar = { 'emoji.1f600': 'وجه مبتسم ابتسامة', 'emoji.2764-fe0f': 'قلب أحمر حب' };
    expect(searchEmoji('ابتس', 120, ar).map((e) => e[0])).toEqual(['😀']);
    expect(searchEmoji('قلب حب', 120, ar).map((e) => e[0])).toEqual(['❤️']);
    expect(searchEmoji('grinn', 120, ar).map((e) => e[0])).toContain('😀');
    expect(searchEmoji('ابتس')).toEqual([]);
  });
  it('puts the best matches first: hearts for "heart", crying faces for "cry", never a face that only has "heartbreaker"', () => {
    const top = (q: string, n = 6) => searchEmoji(q, n).map((e) => e[0]);
    expect(top('heart', 12)).toContain('❤️');
    expect(top('heart', 12)).not.toContain('😉');
    expect(top('cry', 3)).toContain('😢');
    expect(top('fire', 3)).toContain('🔥');
  });
});
