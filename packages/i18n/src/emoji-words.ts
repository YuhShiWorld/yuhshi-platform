/**
 * Each language's emoji search words (packages/i18n/emoji/<code>.json; owner, 2026-12-11: "It should work for 122
 * languages that will be added subsequently"). Written by the translation tool and tested with the rest of the
 * language; a language can't be chosen without them. English needs no file: its words are in registers/emoji.v1.json.
 *
 * Loaded only when the emoji picker first opens, so no language's list slows the app's start.
 */
import { MADE_EMOJI } from './made-list';

type Words = Readonly<Record<string, string>>;

/** Each language that has its emoji search words; the tool writes its line with its file. */
export const EMOJI_WORDS: Readonly<Record<string, () => Promise<Words>>> = MADE_EMOJI;

const cache = new Map<string, Promise<Words | null>>();

/** The language's emoji search words, or null where the language has none (English, or not translated yet). */
export function loadEmojiWords(lang: string): Promise<Words | null> {
  const load = EMOJI_WORDS[lang];
  if (!load) return Promise.resolve(null);
  if (!cache.has(lang)) cache.set(lang, load().catch(() => null));
  return cache.get(lang)!;
}
