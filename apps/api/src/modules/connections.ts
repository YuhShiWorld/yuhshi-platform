import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { testConnection, vaultName } from '@yuhshi/providers';
import { connectors, type Connector } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';

type Env = 'test' | 'live';
const ENVS: readonly Env[] = ['test', 'live'];
const STREAM = 'connections';

interface Row {
  connector_id: string;
  environment: Env;
  fields_set: string[];
  countries: string[];
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_test_msg: string | null;
}

/** Staff with the "connections" role (or the owner) only; everyone else gets a plain "not here". */
async function requireStaff(ctx: AppContext, req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  const userId = await requireUser(ctx.db, ctx.now(), req, reply);
  if (!userId) return null;
  if (ctx.ownerUserIds.includes(userId)) return userId;
  const staff = (await ctx.db.query<{ roles: string[] }>('SELECT roles FROM staff WHERE user_id = $1', [userId]))[0];
  if (staff?.roles.includes('connections') || staff?.roles.includes('owner')) return userId;
  await fail(reply, 'notFound', 'There is nothing here.');
  return null;
}

function findConnector(id: string): Connector | undefined {
  return connectors.connectors.find((c) => c.id === id);
}

function coverage(c: Connector): string[] | 'global' {
  return c.countries === 'global' ? 'global' : (c.countries as string[]);
}

async function rowFor(db: Db, id: string, env: Env): Promise<Row | undefined> {
  return (await db.query<Row>('SELECT * FROM connections WHERE connector_id = $1 AND environment = $2', [id, env]))[0];
}

async function log(db: Db, now: Date, staffId: string, payload: Record<string, unknown>) {
  await appendToStream(db, STREAM, {
    id: newId('event', now.getTime()),
    type: 'connection.changed',
    occurredAt: now.toISOString(),
    actor: { kind: 'user', id: staffId },
    subject: STREAM,
    payload,
  });
}

/**
 * Connections (owner request 2026-12-01): Yuhshi's private side for plugging in every partner.
 * Staff paste keys once; they go to the vault and are never shown again. Test first, then switch
 * countries on, test environment before live. Every change is logged without any key.
 */
export function connectionsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/internal/v1/connections', async (req, reply) => {
      if (!(await requireStaff(ctx, req, reply))) return reply;
      const rows = await ctx.db.query<Row>('SELECT * FROM connections');
      const list = connectors.connectors.map((c) => ({
        id: c.id,
        name: c.name,
        roles: c.roles,
        status: c.status,
        countries: coverage(c),
        integration: c.integration,
        apply: c.apply,
        docs: c.docs,
        note: 'note' in c ? c.note : undefined,
        fields: c.fields.map((f) => ({ id: f.id, label: f.label, secret: f.secret, hint: 'hint' in f ? f.hint : undefined })),
        automaticTest: c.test !== 'manual' && c.test !== 'none',
        environments: Object.fromEntries(
          ENVS.map((env) => {
            const r = rows.find((x) => x.connector_id === c.id && x.environment === env);
            const filled = r?.fields_set ?? [];
            return [
              env,
              {
                fieldsFilled: filled,
                ready: c.fields.every((f) => filled.includes(f.id)),
                countriesOn: r?.countries ?? [],
                lastTest: r?.last_test_at ? { at: r.last_test_at, ok: r.last_test_ok, message: r.last_test_msg } : null,
              },
            ];
          }),
        ),
      }));
      return reply.send({ ok: true, connectors: list });
    });

    app.put<{ Params: { id: string; env: string }; Body: { fields?: unknown } }>('/internal/v1/connections/:id/:env/keys', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const c = findConnector(req.params.id);
      const env = req.params.env as Env;
      if (!c || !ENVS.includes(env)) return fail(reply, 'notFound', 'There is no such connection.');
      const body = req.body?.fields;
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(reply, 'invalid', 'Paste at least one key.');
      const entries = Object.entries(body as Record<string, unknown>);
      const known = new Set(c.fields.map((f) => f.id));
      for (const [field, value] of entries) {
        if (!known.has(field)) return fail(reply, 'invalid', `${c.name} has no field called "${field}".`, { field });
        if (typeof value !== 'string' || !value.trim() || value.length > 8192) return fail(reply, 'invalid', 'A key is empty or too long.', { field });
      }
      for (const [field, value] of entries) await ctx.vault.put(vaultName(c.id, env, field), (value as string).trim());
      const now = ctx.now();
      const before = await rowFor(ctx.db, c.id, env);
      const filled = [...new Set([...(before?.fields_set ?? []), ...entries.map(([f]) => f)])];
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO connections (connector_id, environment, fields_set, updated_by, updated_at, last_test_ok, last_test_at, last_test_msg)
           VALUES ($1, $2, $3, $4, $5, NULL, NULL, NULL)
           ON CONFLICT (connector_id, environment) DO UPDATE SET fields_set = $3, updated_by = $4, updated_at = $5,
             last_test_ok = NULL, last_test_at = NULL, last_test_msg = NULL, countries = '{}'`,
          [c.id, env, filled, staffId, now.toISOString()],
        );
        await log(tx, now, staffId, { connector: c.id, environment: env, action: 'keys-added', fields: entries.map(([f]) => f) });
      });
      return reply.send({ ok: true, fieldsFilled: filled, message: 'Saved to the vault. Countries were switched off until the new keys pass a test.' });
    });

    app.post<{ Params: { id: string; env: string }; Body: { confirmedByHand?: unknown } }>('/internal/v1/connections/:id/:env/test', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const c = findConnector(req.params.id);
      const env = req.params.env as Env;
      if (!c || !ENVS.includes(env)) return fail(reply, 'notFound', 'There is no such connection.');
      const row = await rowFor(ctx.db, c.id, env);
      if (c.fields.length && !c.fields.every((f) => row?.fields_set.includes(f.id))) return fail(reply, 'conflict', 'Paste every key first.');
      let result: { ok: boolean; message: string };
      if (c.test === 'manual' || c.test === 'none') {
        result = req.body?.confirmedByHand === true
          ? { ok: true, message: 'Marked as working after checking in the partner dashboard.' }
          : { ok: false, message: 'This partner has no automatic test yet. Check the keys in the partner dashboard, then confirm.' };
      } else {
        const creds: Record<string, string> = {};
        for (const f of c.fields) creds[f.id] = (await ctx.vault.get(vaultName(c.id, env, f.id))) ?? '';
        result = await testConnection(c.test, creds, ctx.fetch);
      }
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO connections (connector_id, environment, updated_by, updated_at, last_test_at, last_test_ok, last_test_msg)
           VALUES ($1, $2, $3, $4, $4, $5, $6)
           ON CONFLICT (connector_id, environment) DO UPDATE SET last_test_at = $4, last_test_ok = $5, last_test_msg = $6, updated_by = $3, updated_at = $4`,
          [c.id, env, staffId, now.toISOString(), result.ok, result.message],
        );
        await log(tx, now, staffId, { connector: c.id, environment: env, action: 'tested', ok: result.ok });
      });
      return reply.send({ ok: true, passed: result.ok, message: result.message });
    });

    app.put<{ Params: { id: string; env: string }; Body: { countries?: unknown } }>('/internal/v1/connections/:id/:env/countries', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const c = findConnector(req.params.id);
      const env = req.params.env as Env;
      if (!c || !ENVS.includes(env)) return fail(reply, 'notFound', 'There is no such connection.');
      const wanted = Array.isArray(req.body?.countries) ? (req.body!.countries as unknown[]).map((x) => String(x).toUpperCase()) : null;
      if (!wanted || wanted.some((x) => !/^[A-Z]{2}$/.test(x))) return fail(reply, 'invalid', 'Choose countries by their two-letter codes.');
      const cover = coverage(c);
      const outside = cover === 'global' ? [] : wanted.filter((x) => !cover.includes(x));
      if (outside.length) return fail(reply, 'invalid', `${c.name} does not cover ${outside.join(', ')}.`);
      const row = await rowFor(ctx.db, c.id, env);
      if (wanted.length && !row?.last_test_ok) return fail(reply, 'conflict', 'Run a passing test before switching countries on.');
      if (env === 'live' && wanted.length && !(await rowFor(ctx.db, c.id, 'test'))?.last_test_ok) {
        return fail(reply, 'conflict', 'Pass the test environment first, then live.');
      }
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE connections SET countries = $3, updated_by = $4, updated_at = $5 WHERE connector_id = $1 AND environment = $2', [c.id, env, wanted, staffId, now.toISOString()]);
        await log(tx, now, staffId, { connector: c.id, environment: env, action: 'countries', countries: wanted });
      });
      return reply.send({ ok: true, countriesOn: wanted });
    });
  };
}
