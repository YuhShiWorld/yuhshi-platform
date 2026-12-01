/**
 * Real name and display name (Master Blueprint L19). Everyone gives their real name at sign-up and
 * chooses a display name for the public. The real name is never shown to other members, never
 * searchable or indexed, and used only where the law or payments require it.
 */

export const REAL_NAME_MAX = 100;
export const DISPLAY_NAME_MAX = 50;
export const REAL_NAME_CHANGE_DAYS = 30;

export type PersonNameProblem = 'empty' | 'tooLong' | 'noLetters' | 'contactDetails' | 'controlCharacters';

export const personNameMessages: Record<PersonNameProblem, string> = {
  empty: 'Add a name.',
  tooLong: 'That name is too long.',
  noLetters: 'A name needs at least one letter.',
  contactDetails: 'Names cannot hold email addresses, web addresses or phone numbers.',
  controlCharacters: 'That name has characters that cannot be shown.',
};

/** Tidies spaces only: names are kept in the person's own script, spelling and order. */
export function tidyPersonName(input: string): string {
  return input.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function check(input: string, max: number): { ok: true; name: string } | { ok: false; reason: PersonNameProblem } {
  if (/[\p{Cc}\p{Cf}]/u.test(input.replace(/[\t\n\r]/g, ' ').replace(/[‌‍]/g, ''))) return { ok: false, reason: 'controlCharacters' };
  const name = tidyPersonName(input);
  if (!name) return { ok: false, reason: 'empty' };
  if ([...name].length > max) return { ok: false, reason: 'tooLong' };
  if (!/\p{L}/u.test(name)) return { ok: false, reason: 'noLetters' };
  if (/@|:\/\/|www\.|\.(com|net|org|io|me|app)\b|\d[\d\s().-]{5,}\d/iu.test(name)) return { ok: false, reason: 'contactDetails' };
  return { ok: true, name };
}

/** The real name as written on the person's documents, in any script; one field, no first/last split. */
export function checkRealName(input: string) {
  return check(input, REAL_NAME_MAX);
}

/** The name everyone else sees. Nicknames are welcome. */
export function checkDisplayName(input: string) {
  return check(input, DISPLAY_NAME_MAX);
}

/** Where the real name may be used: nowhere else. */
export const realNameUses = ['payment-partner-checks', 'seller-identity-checks', 'payouts', 'tax-reports', 'invoices-where-law-requires', 'legal-requests-with-valid-process', 'account-recovery'] as const;
