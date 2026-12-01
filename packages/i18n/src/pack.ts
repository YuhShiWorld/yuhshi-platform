import type { WordKey } from './packs/en';

/** A language pack: every source key, plus the extra plural forms the language needs (.zero, .two, .few, .many). */
export type Pack = Readonly<Record<WordKey, string>> & Readonly<Record<string, string>>;
