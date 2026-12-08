/**
 * API contract shared by apps, site and backend. Every error tells people where, why and
 * how to fix it (Framework V1, screen quality), in plain words a screen can show as is.
 */
export const API_VERSION = '2026-11-27';

export const headers = {
  /** The outbox operation ID; the server applies an operation once only. */
  idempotencyKey: 'Idempotency-Key',
  apiVersion: 'Yuhshi-Api-Version',
  /** BCP 47 language for messages, e.g. fr-CM. */
  language: 'Accept-Language',
} as const;

export const errorCodes = {
  invalid: { status: 422, retryable: false },
  unauthenticated: { status: 401, retryable: false },
  forbidden: { status: 403, retryable: false },
  notFound: { status: 404, retryable: false },
  conflict: { status: 409, retryable: false },
  rateLimited: { status: 429, retryable: true },
  /** YuhShi has not opened in this country yet: show the pledge, never a dead end. */
  notOpenYet: { status: 403, retryable: false },
  /** The law (for example sanctions, G4) does not allow this here; neutral wording only. */
  unavailableByLaw: { status: 451, retryable: false },
  /** Contact with other people needs a passed age check first (L4). */
  ageCheckNeeded: { status: 403, retryable: false },
  /** Contact with other people needs a real name and display name first (L19). */
  namesNeeded: { status: 403, retryable: false },
  /** A sensitive change needs "Confirm it's you" first (Sign-Up and Sign-In Framework); never for safety tools. */
  confirmNeeded: { status: 403, retryable: false },
  /** Buying, gifts and payouts need a confirmed email and a confirmed phone number (owner, 2026-12-03). */
  contactsNeeded: { status: 403, retryable: false },
  /** In the 24 hours after a recovery, sign-in and money changes wait (Sign-Up and Sign-In Framework). */
  restricted: { status: 403, retryable: false },
  unavailable: { status: 503, retryable: true },
  internal: { status: 500, retryable: true },
} as const;
export type ErrorCode = keyof typeof errorCodes;

export interface ApiError {
  ok: false;
  code: ErrorCode;
  /** Plain words for the person, in their language. */
  message: string;
  /** Form field the error is about, if any. */
  field?: string;
  retryable: boolean;
  /** Seconds to wait before retrying, for rateLimited and unavailable. */
  retryAfter?: number;
}

export type ApiResult<T> = ({ ok: true } & T) | ApiError;

export function apiError(code: ErrorCode, message: string, extra: { field?: string; retryAfter?: number } = {}): ApiError {
  return { ok: false, code, message, retryable: errorCodes[code].retryable, ...extra };
}

/** Lists are paged with an opaque cursor, never page numbers (stable while data changes). */
export interface Page<T> {
  items: T[];
  next: string | null;
}

/**
 * Availability per country (G4, E1). All 195 countries stay equal in content (passport, country
 * pages, learning); only accounts, sign-up and money depend on availability.
 */
export type CountryStatus = 'open' | 'notOpenYet' | 'unavailableByLaw';

export interface CountryAvailability {
  country: string;
  status: CountryStatus;
  /** Money in and out (payments, payouts) allowed; false where sanctions law requires. */
  moneyAllowed: boolean;
  /** Features held back in this country by law, with the reason shown to people. */
  limits: Array<{ feature: string; reason: string }>;
}
