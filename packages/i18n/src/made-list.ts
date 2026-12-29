// Written by tools/translate; never by hand. One line for each language the tool has made.
import type { MadeLanguage } from './made';

export const MADE: readonly MadeLanguage[] = [];

/** Emoji search words, fetched when the emoji picker first opens. */
export const MADE_EMOJI: Readonly<Record<string, () => Promise<Record<string, string>>>> = {};
