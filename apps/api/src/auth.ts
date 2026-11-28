import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '@yuhshi/db';
import { fail } from './server';

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Tokens are stored only as their SHA-256 hash, so a database leak gives no working links or sessions. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const SESSION_DAYS = 30;

/** The signed-in person, or a 401 with plain words. */
export async function requireUser(db: Db, now: Date, req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    await fail(reply, 'unauthenticated', 'Please sign in to continue.');
    return null;
  }
  const rows = await db.query<{ user_id: string }>(
    'SELECT user_id FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2',
    [hashToken(token), now.toISOString()],
  );
  if (!rows[0]) {
    await fail(reply, 'unauthenticated', 'Your session has ended. Please sign in again.');
    return null;
  }
  return rows[0].user_id;
}
