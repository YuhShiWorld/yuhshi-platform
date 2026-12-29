import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { storage } from '@yuhshi/registers';
import { fail } from './server';

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Tokens are stored only as their SHA-256 hash, so a database leak gives no working links or sessions. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const SESSION_DAYS = 30;
/** The sign-in cookie on app.yuhshi.com (storage register, L15). */
export const SESSION_COOKIE = storage.sessionCookie.name;
export type SignInMethod = 'email-link' | 'username' | 'passkey' | 'google' | 'microsoft' | 'apple' | 'email-code' | 'phone-code' | 'password' | 'other-device' | 'qr' | 'home-code' | 'recovery';

export interface Session {
  userId: string;
  sessionId: string;
  method: SignInMethod;
}

/** Device names are for the "Your devices" list only: short, plain text. */
export function cleanDeviceName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const name = input.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return name || null;
}

/** Starts a session for one device and returns the token (shown once) and the session's id. */
/** A session on a shared phone ends after this many hours (storage register, sharedPhone). */
export const SHARED_SESSION_HOURS = storage.sharedPhone.sessionHours;

export async function createSession(db: Db, input: { userId: string; method: SignInMethod; deviceName: string | null; now: Date; shared?: boolean }) {
  const token = randomToken();
  const sessionId = newId('session', input.now.getTime());
  const life = input.shared ? SHARED_SESSION_HOURS * 60 * 60 * 1000 : SESSION_DAYS * 24 * 60 * 60 * 1000;
  await db.query(
    'INSERT INTO sessions (token_hash, id, user_id, method, device_name, created_at, expires_at, shared) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
    [hashToken(token), sessionId, input.userId, input.method, input.deviceName, input.now.toISOString(), new Date(input.now.getTime() + life).toISOString(), input.shared === true],
  );
  return { token, sessionId };
}

/** The app's address (app.yuhshi.com): sign-in links and provider returns land here, where the sign-in cookie lives. */
export function appOrigin(siteOrigin: string): string {
  return `https://app.${new URL(siteOrigin).hostname}`;
}

/** The cookie that carries a web session on app.yuhshi.com: __Host-, Secure, HttpOnly, SameSite Lax. */
export function sessionCookie(token: string, shared = false): string {
  const c = storage.sessionCookie;
  // On a shared phone the cookie ends when the browser closes.
  const age = shared ? '' : ` Max-Age=${SESSION_DAYS * 24 * 60 * 60};`;
  return `${c.name}=${token}; Path=${c.path};${age} Secure; HttpOnly; SameSite=${c.sameSite}`;
}

export function clearedSessionCookie(): string {
  const c = storage.sessionCookie;
  return `${c.name}=; Path=${c.path}; Max-Age=0; Secure; HttpOnly; SameSite=${c.sameSite}`;
}

function cookieToken(req: FastifyRequest): string {
  const raw = req.headers.cookie ?? '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SESSION_COOKIE) return v.join('=');
  }
  return '';
}

/** The token a request carries: the app's Bearer header, or the web cookie. */
export function requestToken(req: FastifyRequest): { token: string; viaCookie: boolean } {
  const header = req.headers.authorization ?? '';
  if (header.startsWith('Bearer ')) return { token: header.slice(7).trim(), viaCookie: false };
  return { token: cookieToken(req), viaCookie: true };
}

/** The signed-in session, or a 401 with plain words. Cookie requests that change things must carry Yuhshi-Request: 1. */
export async function requireSession(db: Db, now: Date, req: FastifyRequest, reply: FastifyReply): Promise<Session | null> {
  const { token, viaCookie } = requestToken(req);
  if (!token) {
    await fail(reply, 'unauthenticated', 'Please sign in to continue.');
    return null;
  }
  if (viaCookie && req.method !== 'GET' && req.headers['yuhshi-request'] !== '1') {
    await fail(reply, 'forbidden', 'This request did not come from the YuhShi app.');
    return null;
  }
  const rows = await db.query<{ user_id: string; id: string | null; method: SignInMethod }>(
    // A paused account ("someone else got in") has no working sessions until it is recovered.
    'SELECT s.user_id, s.id, s.method FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.frozen_at IS NULL',
    [hashToken(token), now.toISOString()],
  );
  if (!rows[0]) {
    await fail(reply, 'unauthenticated', 'Your session has ended. Please sign in again.');
    return null;
  }
  return { userId: rows[0].user_id, sessionId: rows[0].id ?? '', method: rows[0].method };
}

/** The signed-in person, or a 401 with plain words. */
export async function requireUser(db: Db, now: Date, req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  return (await requireSession(db, now, req, reply))?.userId ?? null;
}
