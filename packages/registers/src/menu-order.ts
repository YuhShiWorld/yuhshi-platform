/**
 * Menu order (owner, 2026-12-18, LOCKED "menu-order"): "Across the entire YuhShi ecosystem, Menus should follow
 * Alphabetical order for easy accessibility. Except the menu order is meant to be the way it is for a reason".
 * Items are A–Z by the words the reader sees, in the reader's language, sorted on the device (works offline). Groups keep
 * their designed order; items inside each are A–Z. A fixed order needs one of the recorded reasons (registers/menus.v1.json).
 */
import menus from '../../../registers/menus.v1.json';

export const MENU = menus;
export type FixedReason = (typeof menus.reasons)[number]['id'];
export const FIXED_REASONS = menus.reasons.map((r) => r.id) as FixedReason[];

const collators = new Map<string, Intl.Collator>();
/** The language's own sorting: accents and case don't break the order, numbers sort naturally ("Step 2" before "Step 10"). */
export function menuCollator(lang: string): Intl.Collator {
  let c = collators.get(lang);
  if (!c) {
    try {
      c = new Intl.Collator(lang, { numeric: true, sensitivity: 'base', usage: 'sort' });
    } catch {
      c = new Intl.Collator('en', { numeric: true, sensitivity: 'base', usage: 'sort' });
    }
    collators.set(lang, c);
  }
  return c;
}

// Icons and emoji are ignored for sorting; only the words count. So are marks that only shape the words (bidi isolates).
const NOT_WORDS = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}\u{2066}-\u{2069}\u{200E}\u{200F}]/gu;
/** The words a label sorts by. */
export function sortWords(label: string): string {
  return label.replace(NOT_WORDS, '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
}

/** Compares two labels as the reader's language sorts them. Yuh names sort exactly as shown, so all sit together under Y. */
export function compareLabels(a: string, b: string, lang: string): number {
  return menuCollator(lang).compare(sortWords(a), sortWords(b));
}

export interface MenuOrderOptions<T> {
  /** Kept first, in the order given: your own language or country (reason "own-first"). */
  first?: (item: T) => boolean;
  /** Safety and leaving always last, in their own group, A–Z inside it (reason "safety-last"). */
  last?: (item: T) => boolean;
}

/** A–Z by the words shown, in the reader's language; your own first and safety last where asked. Never changes the input. */
export function menuSort<T>(items: ReadonlyArray<T>, label: (item: T) => string, lang: string, opts: MenuOrderOptions<T> = {}): T[] {
  const first = opts.first ? items.filter(opts.first) : [];
  const last = opts.last ? items.filter((x) => !first.includes(x) && opts.last!(x)) : [];
  const middle = items.filter((x) => !first.includes(x) && !last.includes(x));
  const az = (xs: T[]) => [...xs].sort((a, b) => compareLabels(label(a), label(b), lang));
  return [...first, ...az(middle), ...az(last)];
}

/** Whether a list is already A–Z for the reader (the drift checks). */
export function isMenuSorted(labels: ReadonlyArray<string>, lang: string): boolean {
  for (let i = 1; i < labels.length; i++) if (compareLabels(labels[i - 1]!, labels[i]!, lang) > 0) return false;
  return true;
}

/** The letter a label files under in the reader's alphabet (letter headers and the jump bar). */
export function letterOf(label: string, lang: string): string {
  const w = sortWords(label);
  const ch = [...w][0] ?? '#';
  if (!/\p{L}/u.test(ch)) return '#';
  return ch.toLocaleUpperCase(lang).normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC') || ch;
}
