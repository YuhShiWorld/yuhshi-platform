import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import { argon2id, argon2Verify } from 'hash-wasm';
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { dictionary } from '@zxcvbn-ts/language-common';
import type { Db } from '@yuhshi/db';
import { waysIn } from '@yuhshi/registers';
import type { SecretVault } from '@yuhshi/providers';
import { hashToken } from './auth';
import { fail } from './server';

/**
 * Shared pieces of the Yuhshi Sign-Up and Sign-In Framework (owner, 2026-12-03): 6-digit codes, Argon2id passwords,
 * phone numbers, growing waits after wrong tries, recovery and backup codes, Confirm it's you and the 24 restricted
 * hours after a recovery. Every number comes from `registers/ways-in.v1.json` (security).
 */
export const SECURITY = waysIn.security;

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;

export function cleanEmail(input: unknown): string | null {
  const email = typeof input === 'string' ? input.trim().toLowerCase() : '';
  return EMAIL.test(email) ? email : null;
}

/** A phone number in E.164 (+2348012345678), or null. Numbers are checked against the national plans. */
export function cleanPhone(input: unknown, country?: string | null): string | null {
  if (typeof input !== 'string' || input.length > 32) return null;
  const parsed = parsePhoneNumberFromString(input.trim(), (country?.toUpperCase() as never) || undefined);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** The last two digits, the only part of a number Yuhshi ever shows (to its owner). */
export const lastTwo = (e164: string) => e164.slice(-2);

/** Phone numbers are found by a keyed hash, so a copy of the database cannot be searched for a number. */
export async function phoneHash(vault: SecretVault, e164: string): Promise<string> {
  let key = await vault.get('platform/phone-key');
  if (!key) {
    key = randomBytes(32).toString('base64url');
    await vault.put('platform/phone-key', key);
  }
  return createHmac('sha256', Buffer.from(key, 'base64url')).update(e164).digest('hex');
}

/** Where a code went, kept only as a hash. */
export async function targetHash(vault: SecretVault, channel: 'email' | 'phone', target: string): Promise<string> {
  return channel === 'phone' ? phoneHash(vault, target) : hashToken(`email:${target}`);
}

/** A 6-digit code from the system's secure random numbers. */
export function sixDigits(): string {
  return String(randomInt(0, 10 ** SECURITY.codes.digits)).padStart(SECURITY.codes.digits, '0');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Codes are typed by people: spaces and dashes are ignored. */
export const cleanCode = (input: unknown) => (typeof input === 'string' ? input.replace(/[\s-]/g, '').toUpperCase() : '');

// ---------- Passwords (decision A): 15+ characters, Argon2id, common passwords refused ----------

const COMMON = new Set((dictionary['passwords-common'] as string[]).map((p) => p.toLowerCase()));

export type PasswordProblem = 'too-short' | 'too-long' | 'common' | 'contains-name' | 'repeated';

/** Why a new password is refused, or null. The person's own email and username may not be inside it. */
export function passwordProblem(password: string, about: { email?: string | null; username?: string | null } = {}): PasswordProblem | null {
  const p = SECURITY.password;
  const length = [...password].length;
  if (length < p.minLength) return 'too-short';
  if (length > p.maxLength) return 'too-long';
  const lower = password.toLowerCase();
  if (/^(.)\1*$/u.test(password)) return 'repeated';
  if (COMMON.has(lower) || COMMON.has(lower.replace(/[^a-z0-9]/g, ''))) return 'common';
  // Common passwords repeated or with digits added still count as common.
  const core = lower.replace(/[^a-z]/g, '');
  if (core.length >= 4 && COMMON.has(core) && core.length * 2 >= length) return 'common';
  const local = about.email?.split('@')[0]?.toLowerCase();
  if ((local && local.length >= 4 && lower.includes(local)) || (about.username && about.username.length >= 4 && lower.includes(about.username.toLowerCase()))) return 'contains-name';
  return null;
}

export const PASSWORD_WORDS: Record<PasswordProblem, string> = {
  'too-short': `Use at least ${SECURITY.password.minLength} characters. A few unrelated words make a strong, easy password.`,
  'too-long': `Use at most ${SECURITY.password.maxLength} characters.`,
  common: 'That password is too common. Choose something only you would think of.',
  'contains-name': 'Leave your email and username out of your password.',
  repeated: 'Use more than one character.',
};

export async function hashPassword(password: string): Promise<string> {
  const h = SECURITY.password.hash;
  return argon2id({ password: password.normalize('NFKC'), salt: randomBytes(16), iterations: h.iterations, memorySize: h.memoryKiB, parallelism: h.parallelism, hashLength: 32, outputType: 'encoded' });
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: password.normalize('NFKC'), hash: encoded });
  } catch {
    return false;
  }
}

// ---------- Wrong tries: a growing wait after 5, never a wipe ----------

/** Seconds still to wait for this key, or 0. */
export async function waitLeft(db: Db, key: string, now: Date): Promise<number> {
  const row = (await db.query<{ wait_until: string | null }>('SELECT wait_until FROM sign_in_waits WHERE key = $1', [key]))[0];
  if (!row?.wait_until) return 0;
  return Math.max(0, Math.ceil((new Date(row.wait_until).getTime() - now.getTime()) / 1000));
}

/** Records a wrong try; from the sixth on, each one adds a longer wait (1, 5, 15, then 60 minutes). */
export async function wrongTry(db: Db, key: string, now: Date): Promise<number> {
  const rows = await db.query<{ failures: number }>(
    `INSERT INTO sign_in_waits (key, failures, updated_at) VALUES ($1, 1, $2)
     ON CONFLICT (key) DO UPDATE SET failures = sign_in_waits.failures + 1, updated_at = $2 RETURNING failures`,
    [key, now.toISOString()],
  );
  const failures = Number(rows[0]?.failures ?? 1);
  const w = SECURITY.wrongTries;
  if (failures < w.freeTries) return 0;
  const minutes = w.waitMinutes[Math.min(failures - w.freeTries, w.waitMinutes.length - 1)]!;
  await db.query('UPDATE sign_in_waits SET wait_until = $2 WHERE key = $1', [key, new Date(now.getTime() + minutes * 60_000).toISOString()]);
  return minutes * 60;
}

export async function rightTry(db: Db, key: string): Promise<void> {
  await db.query('DELETE FROM sign_in_waits WHERE key = $1', [key]);
}

export function waitWords(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  return minutes <= 1 ? 'Too many tries. Wait a minute, then try again.' : `Too many tries. Wait ${minutes} minutes, then try again. Nothing on your account has changed.`;
}

// ---------- Recovery and backup codes ----------

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const group = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(0, ALPHABET.length)]).join('');

/** A recovery code (4 groups of 5) and 10 backup codes (2 groups of 4), shown once and kept only as hashes. */
export function newRecoveryCodes(): { recoveryCode: string; backupCodes: string[] } {
  return {
    recoveryCode: [group(5), group(5), group(5), group(5)].join('-'),
    backupCodes: Array.from({ length: SECURITY.recoveryCodes.backupCodes }, () => `${group(4)}-${group(4)}`),
  };
}

export const codeHash = (code: string) => hashToken(`code:${cleanCode(code)}`);

// ---------- Confirm it's you and the restricted hours ----------

/** A sensitive change: the session must have confirmed it is the person within the last 10 minutes. */
export async function requireConfirmed(db: Db, now: Date, sessionId: string, reply: FastifyReply): Promise<boolean> {
  const row = (await db.query<{ confirmed_until: string | null }>('SELECT confirmed_until FROM sessions WHERE id = $1', [sessionId]))[0];
  if (row?.confirmed_until && new Date(row.confirmed_until) > now) return true;
  await fail(reply, 'confirmNeeded', "Confirm it's you to make this change.");
  return false;
}

/** In the 24 hours after a recovery, changes to ways in and money wait. Safety tools never do. */
export async function requireNotRestricted(db: Db, now: Date, userId: string, reply: FastifyReply): Promise<boolean> {
  const row = (await db.query<{ restricted_until: string | null }>('SELECT restricted_until FROM users WHERE id = $1', [userId]))[0];
  if (!row?.restricted_until || new Date(row.restricted_until) <= now) return true;
  await fail(reply, 'restricted', `Your account was recovered recently. For your safety, this can be changed from ${new Date(row.restricted_until).toISOString()}.`);
  return false;
}

/** What is missing before buying, gifts or payouts: both a confirmed email and a confirmed phone number. */
export async function contactsMissing(db: Db, userId: string): Promise<Array<'email' | 'phone'>> {
  const row = (await db.query<{ email_confirmed_at: string | null; phone_confirmed_at: string | null }>('SELECT email_confirmed_at, phone_confirmed_at FROM users WHERE id = $1', [userId]))[0];
  const missing: Array<'email' | 'phone'> = [];
  if (!row?.email_confirmed_at) missing.push('email');
  if (!row?.phone_confirmed_at) missing.push('phone');
  return missing;
}

/** Money needs both contacts; a missing one is asked and confirmed at that moment (owner, 2026-12-03). */
export async function requireBothContacts(db: Db, userId: string, reply: FastifyReply): Promise<boolean> {
  const missing = await contactsMissing(db, userId);
  if (!missing.length) return true;
  const what = missing.length === 2 ? 'an email address and a phone number' : missing[0] === 'email' ? 'an email address' : 'a phone number';
  await fail(reply, 'contactsNeeded', `Add and confirm ${what} first. Receipts go to your email, and both help keep your money safe.`, { field: missing.join(',') });
  return false;
}

/** Masks an email for its owner's own screens: a***@e***.com. */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const [host = '', ...rest] = domain.split('.');
  return `${local.slice(0, 1)}***@${host.slice(0, 1)}***.${rest.join('.')}`;
}

// ---------- "Keep your account safe" reminders ----------

/** Days after Do later at which a notification is due: 14, 30, then every 60 days. */
export function reminderPoints(ageDays: number): number[] {
  const r = SECURITY.reminders;
  const points = [...r.notificationDays];
  let next = points[points.length - 1]! + r.thenEveryDays;
  while (next <= ageDays) {
    points.push(next);
    next += r.thenEveryDays;
  }
  return points.filter((p) => p <= ageDays);
}

export function safeReminder(
  input: { missing: boolean; laterAt: Date | null; snoozedUntil: Date | null; cardDismissedAt: Date | null; notifiedAt: Date | null },
  now: Date,
): { card: boolean; notify: boolean } {
  if (!input.missing || !input.laterAt) return { card: false, notify: false };
  if (input.snoozedUntil && input.snoozedUntil > now) return { card: false, notify: false };
  const start = input.snoozedUntil && input.snoozedUntil > input.laterAt ? input.snoozedUntil : input.laterAt;
  const age = (now.getTime() - start.getTime()) / 86_400_000;
  const card = age >= SECURITY.reminders.profileCardDay && !input.cardDismissedAt;
  const points = reminderPoints(age);
  const last = points[points.length - 1];
  const notify = last !== undefined && (!input.notifiedAt || input.notifiedAt.getTime() < start.getTime() + last * 86_400_000);
  return { card, notify };
}
