import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireSession } from './auth';
import { fail, type AppContext } from './server';

/**
 * Staff with the given role (or the owner) only, signed in with a passkey. Everyone else gets a plain
 * "not here", so the private side is not even visible to members.
 */
export async function requireStaffRole(ctx: AppContext, req: FastifyRequest, reply: FastifyReply, role: string): Promise<string | null> {
  const session = await requireSession(ctx.db, ctx.now(), req, reply);
  if (!session) return null;
  const userId = session.userId;
  const staff = (await ctx.db.query<{ roles: string[] }>('SELECT roles FROM staff WHERE user_id = $1', [userId]))[0];
  const allowed = ctx.ownerUserIds.includes(userId) || staff?.roles.includes(role) || staff?.roles.includes('owner');
  if (!allowed) {
    await fail(reply, 'notFound', 'There is nothing here.');
    return null;
  }
  if (session.method !== 'passkey') {
    await fail(reply, 'forbidden', 'Sign in with your passkey to open the private side.');
    return null;
  }
  return userId;
}
