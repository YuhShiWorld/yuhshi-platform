// The web address system (owner, 2026-12-09; registers/addresses.v1.json "items"): yuhshi.com/<kind>/<name>-<code>.
// The code alone finds the item; the readable name is decoration, so renames never break links.
import { siteFolder } from './index';
import addressesRegister from '../../../registers/addresses.v1.json';

export const links = addressesRegister.items;
const C = addressesRegister.items.code;
export type ItemKind = (typeof addressesRegister.items.kinds)[number]['id'];
export const PUBLIC_ORIGIN = `https://${addressesRegister.hosts.public}`;
/** A receipt shown to someone else (Address Framework section 6). In small letters; read in any case. */
export const receiptLink = (code: string): string => `https://${addressesRegister.hosts.pay}${addressesRegister.pay.receipt.replace('{code}', code)}`;

const ALPHABET = C.alphabet;
const BLOCKED = C.blocked.map((w) => w.toLowerCase());

/** How long new codes are for a kind that already has `count` items: 8, growing by one past 1% of the space. */
export function codeLength(count: number): number {
  let n = C.length;
  while (count >= Math.pow(ALPHABET.length, n) * C.growAtShare) n += C.growBy;
  return n;
}

/** Whether a code is well formed: only the 31 characters, at least 8 long. */
export function isCode(code: string): boolean {
  return code.length >= C.length && code.length <= 16 && [...code].every((ch) => ALPHABET.includes(ch));
}

/** Whether a code would spell a word on the blocked list (checked in every launch language). */
export function codeBlocked(code: string): boolean {
  return BLOCKED.some((w) => code.includes(w));
}

/** The server adds its own longer list here (apps/api/src/blocked-words.ts), so the app never holds those words. */
let alsoRefused: (code: string) => boolean = () => false;
export const refuseCodes = (refused: (code: string) => boolean): void => void (alsoRefused = refused);

/**
 * A new random code. `random` returns bytes (a secure generator on the server); characters come from rejection
 * sampling so every character is equally likely, and codes that spell a blocked word are drawn again.
 */
export function newCode(random: (n: number) => Uint8Array, length: number = C.length): string {
  const limit = 256 - (256 % ALPHABET.length);
  for (;;) {
    let out = '';
    while (out.length < length) {
      for (const b of random(length * 2)) {
        if (b < limit && out.length < length) out += ALPHABET[b % ALPHABET.length];
      }
    }
    if (!codeBlocked(out) && !alsoRefused(out)) return out;
  }
}

// Standard transliteration for the scripts YuhShi launches with; other scripts leave only the code.
const TRANSLIT: Record<string, string> = {
  // Cyrillic
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
  // Greek
  α: 'a', β: 'v', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'i', θ: 'th', ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p', ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'f', χ: 'ch', ψ: 'ps', ω: 'o',
  // Arabic (simplified ALA-LC, no diacritics)
  ا: 'a', أ: 'a', إ: 'i', آ: 'a', ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: '', غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n', ه: 'h', و: 'w', ي: 'y', ى: 'a', ة: 'a', ء: '',
  // Latin letters that do not decompose
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l', þ: 'th', ð: 'd', ı: 'i', ŋ: 'ng', ɛ: 'e', ɔ: 'o', ƙ: 'k', ɗ: 'd', ɓ: 'b', ƴ: 'y',
};

/**
 * The readable part of an address (rules 7 to 10): romanised, lower case, words joined by dashes, no symbols, at most
 * 60 characters, cut at a word; reserved words dropped. Personal data never belongs in a title, and the server also
 * refuses titles with contact details before an address is made.
 */
export function addressName(title: string): string {
  const N = addressesRegister.items.names;
  const plain = [...title.toLowerCase().normalize('NFKD')]
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const words = plain.split('-').filter((w) => w && !N.reserved.includes(w));
  let out = '';
  for (const w of words) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > N.maxChars) break;
    out = next;
  }
  return out;
}

/** The path of a member-made item: `/glint/<code>` or `/<section>/<name>-<code>`. */
export function itemPath(kind: ItemKind, o: { code: string; title?: string | null; parent?: string | null }): string {
  const k = addressesRegister.items.kinds.find((x) => x.id === kind);
  if (!k) throw new Error(`Unknown item kind ${kind}`);
  const name = o.title ? addressName(o.title) : '';
  const last = name ? `${name}-${o.code}` : o.code;
  if (!k.path.includes('{name}')) return k.path.replace('{code}', o.code);
  return k.path.replace('{course}', o.parent ?? '').replace('{name}-{code}', last);
}

/** Every kind of posted video has its own address: a YuhSaga shares /glint with the YuhGlints, a YuhLesson has its own page. */
export const videoKind = (format: string): 'glint' | 'yarn' | 'lesson' => (format === 'yarns' ? 'yarn' : format === 'lessons' ? 'lesson' : 'glint');
/** Which videos an address of a kind may show. */
export const formatsOf = (kind: string): readonly string[] => (kind === 'glint' || kind === 'drop' ? ['glints', 'sagas'] : kind === 'yarn' ? ['yarns'] : []);

/** Full share link on yuhshi.com (never app.yuhshi.com), optionally in a language. */
export function shareLink(kind: ItemKind, o: { code: string; title?: string | null; lang?: string }): string {
  return `${PUBLIC_ORIGIN}${o.lang ? siteFolder(o.lang) : ''}${itemPath(kind, o)}`;
}

/**
 * Reads an address back: the kind and the code from the last part (the readable name is ignored), and whether the
 * address is in its one canonical form (lower case, no trailing slash, the current name). Unknown paths give null.
 */
export function readAddress(path: string): { kind: ItemKind; code: string; name: string } | null {
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, '').toLowerCase();
  const parts = clean.split('/').filter(Boolean);
  if (parts.length && /^[a-z]{2}(-[a-z]{2})?$/.test(parts[0]!) && parts.length > 1) parts.shift();
  const section = parts[0];
  const last = parts[parts.length - 1] ?? '';
  // Only a course has something inside it. Deeper addresses elsewhere are shelves (/market/templates/spreadsheets), whatever their words look like.
  if (parts.length > 2 && section !== 'courses') return null;
  const m = /^(?:(.*)-)?([2-9a-hjkmnp-z]{8,16})$/.exec(last);
  if (!m) return null;
  const bySection: Record<string, ItemKind> = { courses: parts.length > 2 ? 'course-lesson' : 'course', lessons: 'lesson', market: 'market', events: 'event', work: 'work', apps: 'app', shop: 'shop', glint: 'glint', drop: 'drop', set: 'set', yarn: 'yarn', live: 'live' };
  const kind = section ? bySection[section] : undefined;
  if (!kind || !isCode(m[2]!)) return null;
  return { kind, code: m[2]!, name: m[1] ?? '' };
}

/** Whether a path must never have a public address (exchanges, YuhChat, calls, Wallet, settings). */
export function neverPublic(section: string): boolean {
  return (addressesRegister.items.neverPublic as readonly string[]).includes(section);
}
