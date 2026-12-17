// The full emoji picker (owner, 2026-12-11; registers/emoji.v1.json, built by scripts/generate-emoji.py from
// emojibase-data). The app loads this file only when the picker first opens, so it never slows the app's start.
import emojiRegister from '../../../registers/emoji.v1.json';

/** One emoji: the emoji, its search words, and (people and hands) its five one-tone versions, light to dark. */
export type EmojiEntry = [emoji: string, words: string, tones?: string[]];
export type EmojiGroupId = 'smileys' | 'animals' | 'food' | 'activity' | 'travel' | 'objects' | 'symbols' | 'flags';
export interface EmojiGroup {
  id: EmojiGroupId;
  /** The emoji that stands for the group on its tab. */
  tab: string;
  emoji: EmojiEntry[];
}

export const emoji = emojiRegister as unknown as { version: number; maxVersion: number; drawnByAll: number; newer: Record<string, number>; recentMax: number; rule: string; groups: EmojiGroup[] };

/** The Unicode emoji version an emoji came in, when it is newer than every phone draws; null otherwise. */
export function newerThanAll(e: string): number | null {
  return emoji.newer[e] ?? null;
}

/** The emoji of a list this phone can draw (`draws(version)` says whether its emoji font has that version). */
export function drawable<T extends EmojiEntry | string>(list: readonly T[], draws: (version: number) => boolean): T[] {
  return list.filter((x) => {
    const v = emoji.newer[typeof x === 'string' ? x : x[0]];
    return v === undefined || draws(v);
  });
}

/** 0 is the plain yellow; 1 to 5 are light to dark. */
export type SkinTone = 0 | 1 | 2 | 3 | 4 | 5;

/** The emoji in the person's skin tone, where it has one. */
export function inTone(e: EmojiEntry, tone: SkinTone): string {
  return tone && e[2] ? (e[2][tone - 1] ?? e[0]) : e[0];
}

const ALL: EmojiEntry[] = emoji.groups.flatMap((g) => g.emoji);

/**
 * The key an emoji's search words have in every language ("emoji.1f600"): the emoji's code points. Each language's
 * search words (packages/i18n/emoji/<code>.json) use these keys, are written by the translation tool and pass the
 * full translation testing with the rest of the language (owner, 2026-12-11: "It should work for 122 languages").
 */
export function emojiKey(e: string): string {
  return `emoji.${[...e].map((c) => c.codePointAt(0)!.toString(16)).join('-')}`;
}

/** The English search words of every emoji, by key: the source the translation tool translates for each language. */
export function emojiSourceWords(): Record<string, string> {
  return Object.fromEntries(ALL.map((e) => [emojiKey(e[0]), e[1]]));
}

const KEYS = new Map(ALL.map((e) => [e, emojiKey(e[0])]));
const lower = (s: string) => s.trim().toLocaleLowerCase();

/**
 * Emoji whose search words start with every word typed ("sm" finds smile, never "awesome"), in picker order.
 * `local` is the person's own language's search words (by emojiKey); English words always match too, so search
 * works in every language from its first day. Typing an emoji itself finds it too.
 */
export function searchEmoji(query: string, limit = 120, local?: Readonly<Record<string, string>> | null): EmojiEntry[] {
  const typed = lower(query).split(/\s+/).filter(Boolean);
  if (!typed.length) return [];
  const out: EmojiEntry[] = [];
  for (const e of ALL) {
    if (e[0] === query.trim() || e[2]?.includes(query.trim())) {
      out.push(e);
    } else {
      const own = local?.[KEYS.get(e)!];
      const words = (own ? `${e[1]} ${lower(own)}` : e[1]).split(/\s+/);
      if (typed.every((t) => words.some((w) => w.startsWith(t)))) out.push(e);
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** Finds the entry for an emoji, in any tone (for Recent, which keeps what was picked). */
export function entryFor(char: string): EmojiEntry | null {
  return ALL.find((e) => e[0] === char || e[2]?.includes(char)) ?? null;
}
