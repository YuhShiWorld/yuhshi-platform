/**
 * usernames.v1 — YuhShi Username and Handle Framework, sections 1–3.
 * The same check runs on the device (instant feedback) and on the server (the only one that
 * gives a name). Proved by the shared vectors in usernames.v1.vectors.json.
 */
import data from './usernames.v1.reserved.json';

export const USERNAME_RULES_VERSION = 1;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 30;

/** One reason per check, each with its own plain message (i18n keys handle.reason.*). */
export type UsernameReason =
  | 'empty'
  | 'tooShort'
  | 'tooLong'
  | 'badCharacter'
  | 'dotAtEdge'
  | 'doubleDot'
  | 'webEnding'
  | 'reserved'
  | 'notAllowed'
  | 'review';

export type UsernameCheck = { ok: true; username: string } | { ok: false; reason: UsernameReason };

/** Handle kinds and their box label and example (section 7). Only a person has a "username". */
export const handleKinds = {
  person: { labelKey: 'handle.label.person', label: 'Your username', example: 'username' },
  business: { labelKey: 'handle.label.business', label: 'Your business handle', example: 'businesshandle' },
  app: { labelKey: 'handle.label.app', label: 'Your app handle', example: 'apphandle' },
  partner: { labelKey: 'handle.label.partner', label: 'Your partner handle', example: 'partnerhandle' },
} as const;
export type HandleKind = keyof typeof handleKinds;

/** Plain English messages; screens use the translated handle.reason.* keys. */
export const usernameMessages: Record<UsernameReason, string> = {
  empty: 'Enter a username.',
  tooShort: `Use at least ${USERNAME_MIN} characters.`,
  tooLong: `Use ${USERNAME_MAX} characters or fewer.`,
  badCharacter: 'Use only letters a to z, numbers, full stops and underscores.',
  dotAtEdge: "A username can't start or end with a full stop.",
  doubleDot: "A username can't have two full stops in a row.",
  webEnding: "A username can't end like a web address.",
  reserved: 'This username is reserved. Try another.',
  notAllowed: "This username isn't allowed. Try another.",
  review: "We'll check this username before it can be used. Try another, or wait for our reply.",
};

const brandWords: readonly string[] = data.brandWords;
const reserved = new Set<string>([...data.reserved, ...data.countryWords]);
const endings = new Set<string>(data.endings);

/** Other apps and payment services: a username may not point people off YuhShi. */
/** Other apps and payment services people use to take contact or money off YuhShi (usernames and picture text). */
export const OFF_PLATFORM_APPS = ['whatsapp', 'telegram', 'snapchat', 'instagram', 'tiktok', 'wechat', 'paypal', 'venmo', 'cashapp', 'zelle', 'onlyfans', 'discord', 'skype', 'viber', 'signalapp', 'facebook', 'messenger'];

/** Look-alike letters (section 2.5): a name that becomes a reserved word through these is held for review. */
const lookAlikes: Array<[RegExp, string]> = [
  [/rn/g, 'm'],
  [/vv/g, 'w'],
  [/0/g, 'o'],
  [/1/g, 'l'],
  [/3/g, 'e'],
  [/4/g, 'a'],
  [/5/g, 's'],
  [/7/g, 't'],
  [/8/g, 'b'],
  [/\|/g, 'l'],
];

/** Lower-case, without a typed @ and outside spaces (a typed @ is ignored, section 7.1). */
export function normaliseUsername(input: string): string {
  return input.trim().replace(/^@+/, '').toLowerCase();
}

/** The comparison form: full stops and underscores removed. */
function bare(name: string): string {
  return name.replace(/[._]/g, '');
}

function skeleton(name: string): string {
  let s = bare(name);
  for (const [from, to] of lookAlikes) s = s.replace(from, to);
  return s.replace(/i/g, 'l');
}

function isReservedForm(b: string): boolean {
  return reserved.has(b) || brandWords.some((w) => b.includes(w));
}

/**
 * Checks a username against the format and refusal rules.
 * @param blockedWords words refused anywhere in a name, or the server's own look at offensive words
 * (apps/api/src/blocked-words.ts), which can also ask for a person's look when a word is a real name.
 */
export function checkUsername(input: string, blockedWords: readonly string[] | ((name: string) => 'notAllowed' | 'review' | null) = []): UsernameCheck {
  const name = normaliseUsername(input);
  if (name.length === 0) return { ok: false, reason: 'empty' };
  if (!/^[a-z0-9._]+$/.test(name)) return { ok: false, reason: 'badCharacter' };
  if (name.length < USERNAME_MIN) return { ok: false, reason: 'tooShort' };
  if (name.length > USERNAME_MAX) return { ok: false, reason: 'tooLong' };
  if (name.startsWith('.') || name.endsWith('.')) return { ok: false, reason: 'dotAtEdge' };
  if (name.includes('..')) return { ok: false, reason: 'doubleDot' };
  const lastDot = name.lastIndexOf('.');
  if (lastDot > 0 && endings.has(name.slice(lastDot + 1))) return { ok: false, reason: 'webEnding' };

  const b = bare(name);
  if (isReservedForm(b)) return { ok: false, reason: 'reserved' };
  if ((b.match(/\d/g) ?? []).length >= 7) return { ok: false, reason: 'notAllowed' };
  if (OFF_PLATFORM_APPS.some((w) => b.includes(w))) return { ok: false, reason: 'notAllowed' };
  const word = typeof blockedWords === 'function' ? blockedWords(name) : null;
  if (word) return { ok: false, reason: word };
  if (typeof blockedWords !== 'function' && blockedWords.some((w) => w.length > 0 && b.includes(bare(w.toLowerCase())))) return { ok: false, reason: 'notAllowed' };

  const s = skeleton(name);
  if (s !== b && ([...reserved].some((r) => skeleton(r) === s) || brandWords.some((w) => s.includes(skeleton(w))))) {
    return { ok: false, reason: 'review' };
  }
  return { ok: true, username: name };
}

/** Is this word one of YuhShi's own reserved words (for tests and staff tools)? */
export function isReservedUsername(word: string): boolean {
  return isReservedForm(bare(normaliseUsername(word)));
}

/**
 * Up to three free names close to the one asked for (section 3).
 * `isFree` is answered by the server; suggestions are always valid usernames.
 */
export function suggestUsernames(input: string, isFree: (name: string) => boolean, limit = 3): string[] {
  let base = normaliseUsername(input)
    .replace(/[^a-z0-9._]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, USERNAME_MAX - 3);
  if (base.length < USERNAME_MIN) base = (base + 'yuhfriend').slice(0, Math.max(USERNAME_MIN, base.length)) || 'friend';
  const candidates = [base, `${base}_`, `_${base}`, `${base}.1`, ...Array.from({ length: 98 }, (_, i) => `${base}${i + 2}`)];
  const out: string[] = [];
  for (const c of candidates) {
    if (out.length >= limit) break;
    const check = checkUsername(c);
    if (check.ok && !out.includes(check.username) && isFree(check.username)) out.push(check.username);
  }
  return out;
}

/** Usernames may change at most once every 30 days (section 4.3). */
export const USERNAME_CHANGE_DAYS = 30;
export function canChangeUsername(lastChangedAt: string | null, now: Date = new Date()): boolean {
  if (!lastChangedAt) return true;
  return now.getTime() - Date.parse(lastChangedAt) >= USERNAME_CHANGE_DAYS * 24 * 60 * 60 * 1000;
}
