import type { FastifyInstance } from 'fastify';
import { newId, normaliseUsername } from '@yuhshi/contracts';
import { appendToStream } from '@yuhshi/db';
import { hashToken, randomToken, requireUser, SESSION_DAYS } from '../auth';
import { fail, type AppContext } from '../server';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,63}$/;
const LINK_MINUTES = 15;
const LINKS_PER_HOUR = 5;

/**
 * Identity module (YuhID). Sign-in by one-time email link, by email or username; passkeys come next (W1.3).
 * No text-message codes (Master Blueprint L4). The same answer is given whether or not an
 * account exists, so nobody can learn who uses Yuhshi.
 */
export function identityModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /** Sends a one-time link, with a limit of 5 an hour per address. Returns false when the limit is reached. */
    async function sendLink(email: string): Promise<boolean> {
      const now = ctx.now();
      const recent = await ctx.db.query<{ n: string | number }>(
        'SELECT count(*) AS n FROM email_links WHERE email = $1 AND expires_at > $2',
        [email, new Date(now.getTime() - 60 * 60 * 1000 + LINK_MINUTES * 60 * 1000).toISOString()],
      );
      if (Number(recent[0]?.n ?? 0) >= LINKS_PER_HOUR) return false;
      const token = randomToken();
      await ctx.db.query('INSERT INTO email_links (token_hash, email, expires_at) VALUES ($1, $2, $3)', [
        hashToken(token),
        email,
        new Date(now.getTime() + LINK_MINUTES * 60 * 1000).toISOString(),
      ]);
      await ctx.providers.email.send({
        from: 'no-reply',
        to: email,
        subject: 'Your Yuhshi sign-in link',
        text: `Open this link within ${LINK_MINUTES} minutes to sign in to Yuhshi:\n\n${ctx.siteOrigin}/en/signin#token=${token}\n\nIf you didn't ask for this, you can ignore this email.`,
      });
      return true;
    }

    app.post<{ Body: { email?: unknown } }>('/v1/auth/email/start', async (req, reply) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!EMAIL.test(email)) return fail(reply, 'invalid', 'Enter an email address like name@example.com.', { field: 'email' });
      if (!(await sendLink(email))) return fail(reply, 'rateLimited', 'Too many sign-in emails. Wait a few minutes, then try again.', { retryAfter: 600 });
      return reply.status(202).send({ ok: true, message: 'Check your email for a sign-in link.' });
    });

    // "Continue with username": the link goes to the account's email. The answer is the same
    // whether or not the username exists, so usernames cannot be used to find accounts.
    app.post<{ Body: { username?: unknown } }>('/v1/auth/username/start', async (req, reply) => {
      const name = normaliseUsername(typeof req.body?.username === 'string' ? req.body.username : '');
      if (!name) return fail(reply, 'invalid', 'Enter your username.', { field: 'username' });
      const owner = (await ctx.db.query<{ email: string }>('SELECT u.email FROM usernames n JOIN users u ON u.id = n.owner_id WHERE n.name = $1', [name]))[0];
      if (owner) await sendLink(owner.email);
      return reply.status(202).send({ ok: true, message: 'If that username is yours, check your email for a sign-in link.' });
    });

    app.post<{ Body: { token?: unknown } }>('/v1/auth/email/finish', async (req, reply) => {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const now = ctx.now();
      const result = await ctx.db.transaction(async (tx) => {
        const links = await tx.query<{ email: string }>(
          'UPDATE email_links SET used_at = $2 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2 RETURNING email',
          [hashToken(token), now.toISOString()],
        );
        const email = links[0]?.email;
        if (!email) return null;
        let user = (await tx.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]))[0];
        let isNew = false;
        if (!user) {
          user = { id: newId('user', now.getTime()) };
          isNew = true;
          await tx.query('INSERT INTO users (id, email) VALUES ($1, $2)', [user.id, email]);
          await appendToStream(tx, user.id, {
            id: newId('event', now.getTime()),
            type: 'user.registered',
            occurredAt: now.toISOString(),
            actor: { kind: 'server', id: 'identity' },
            subject: user.id,
            payload: { method: 'email-link' },
          });
        }
        const session = randomToken();
        await tx.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
          hashToken(session),
          user.id,
          new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString(),
        ]);
        return { userId: user.id, sessionToken: session, isNew };
      });
      if (!result) return fail(reply, 'invalid', 'This sign-in link has expired or was already used. Ask for a new one.');
      return reply.send({ ok: true, ...result });
    });

    app.post('/v1/auth/signout', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const token = req.headers.authorization!.slice(7).trim();
      await ctx.db.query('UPDATE sessions SET revoked_at = $2 WHERE token_hash = $1', [hashToken(token), ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });

    app.get('/v1/me', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const me = (await ctx.db.query<{ age_checked_at: string | null; name: string | null; display_name: string | null; real_name: string | null }>(
        "SELECT u.age_checked_at, u.display_name, u.real_name, n.name FROM users u LEFT JOIN usernames n ON n.owner_id = u.id AND n.status = 'current' WHERE u.id = $1",
        [userId],
      ))[0];
      return reply.send({ ok: true, userId, username: me?.name ?? null, displayName: me?.display_name ?? null, namesSet: Boolean(me?.real_name && me?.display_name), ageChecked: Boolean(me?.age_checked_at) });
    });
  };
}
