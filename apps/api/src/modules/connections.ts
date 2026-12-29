import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { appendToStream, type Db } from '@yuhshi/db';
import { testConnection, vaultName } from '@yuhshi/providers';
import { connectors, coverage as directory, coverageFor, type Connector, type CoverageSlot } from '@yuhshi/registers/partners';
import { hashToken, requestToken, requireSession } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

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
  contract_ref: string | null;
  contract_signed_on: string | null;
}

/** A ready message to send to the partner when asking for access (owner never writes it from scratch). */
export function requestMessage(c: Connector): string {
  const fields = c.fields.map((f) => `- ${f.label}`).join('\n');
  const worldwide = c.countries === 'global' || ('coverage' in c && c.coverage === 'worldwide');
  const covered = worldwide ? 'all countries you serve, except where sanctions rules exclude them' : (c.countries as string[]).join(', ');
  return [
    `Hello ${c.name} team,`,
    '',
    `CruxOmni Group would like to use ${c.name} for YuhShi (yuhshi.com), its global person-to-person platform, for: ${c.roles.join(', ')}.`,
    `Countries: ${covered}.`,
    '',
    c.fields.length ? `Please give us test (sandbox) access first, then live access, with:\n${fields}` : 'Please send us your onboarding steps and contract.',
    c.webhook ? `Webhooks should be sent to ${connectors.webhookBase}/${c.id}.` : '',
    '',
    'Please also share your pricing, the documents you need from us, and your data-protection terms.',
    '',
    'Thank you,',
    'CruxOmni Group, for YuhShi',
  ]
    .filter((line, i, all) => !(line === '' && all[i - 1] === ''))
    .join('\n');
}

function requireStaff(ctx: AppContext, req: FastifyRequest, reply: FastifyReply): Promise<string | null> {
  // The private side holds partner keys: staff must have signed in with a passkey (L21, W1.3).
  return requireStaffRole(ctx, req, reply, 'connections');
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
 * Connections (owner request 2026-12-01): YuhShi's private side for plugging in every partner.
 * Staff paste keys once; they go to the vault and are never shown again. Test first, then switch
 * countries on, test environment before live. Every change is logged without any key.
 */
export function connectionsModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    /**
     * Where the person stands before the private side opens, always answered with 200 so the staff console
     * never shows an error just because someone is signed out. Says nothing beyond yes or no.
     */
    app.get('/internal/v1/whoami', async (req, reply) => {
      const { token } = requestToken(req);
      const session = token
        ? (
            await ctx.db.query<{ user_id: string; method: string }>('SELECT user_id, method FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2', [
              hashToken(token),
              ctx.now().toISOString(),
            ])
          )[0]
        : undefined;
      if (!session) return reply.send({ ok: true, signedIn: false, staff: false, passkey: false });
      const staff = (await ctx.db.query<{ roles: string[] }>('SELECT roles FROM staff WHERE user_id = $1', [session.user_id]))[0];
      const owner = ctx.ownerUserIds.includes(session.user_id) || !!staff?.roles.includes('owner');
      // Which parts of the private side this person may open (connections, safety, legal, content); the owner sees all.
      // content: choosing YuhSpotlight videos (MVP2).
      // Every Console area a staff role opens (YuhBlog, YuhFeedback and the translation board too: left out, their tabs
      // never showed for real staff, only in the checks).
      const areas = ['connections', 'safety', 'legal', 'content', 'blog', 'feedback', 'support', 'translation', 'control', 'maintenance'];
      // A cultural advisor's yes is only theirs to give, so the owner doesn't have this one by being the owner (registers/lenses.v1.json).
      const advises = staff?.roles.includes('culture') ? ['culture'] : [];
      const roles = [...(owner ? areas : (staff?.roles ?? []).filter((r) => areas.includes(r))), ...advises];
      return reply.send({ ok: true, signedIn: true, staff: roles.length > 0, passkey: session.method === 'passkey', roles });
    });

    app.get('/internal/v1/connections', async (req, reply) => {
      const me = await requireStaff(ctx, req, reply);
      if (!me) return reply;
      const rows = await ctx.db.query<Row>('SELECT * FROM connections');
      const approvals = await ctx.db.query<{ id: string; connector_id: string; environment: Env; countries: string[]; requested_by: string; requested_at: string }>(
        "SELECT id, connector_id, environment, countries, requested_by, requested_at FROM connection_approvals WHERE status = 'waiting'",
      );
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
        howSure: (directory.howSure as Record<string, { level: string; source: string; note: string } | undefined>)[c.id] ?? null,
        fields: c.fields.map((f) => ({ id: f.id, label: f.label, secret: f.secret, hint: 'hint' in f ? f.hint : undefined })),
        automaticTest: c.test !== 'manual' && c.test !== 'none',
        requestMessage: requestMessage(c),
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
                contract: r?.contract_ref ? { reference: r.contract_ref, signedOn: new Date(r.contract_signed_on as string).toISOString().slice(0, 10) } : null,
                waitingApprovals: approvals.filter((a) => a.connector_id === c.id && a.environment === env).map((a) => ({ id: a.id, countries: a.countries, requestedBy: a.requested_by, requestedAt: a.requested_at })),
              },
            ];
          }),
        ),
      }));
      return reply.send({ ok: true, me, connectors: list });
    });

    /**
     * One country at a glance (L21 phase 2): for every slot, which partners serve it and the one next step
     * for each (request keys, test, switch on, go live), or the written reason it has no partner yet.
     */
    app.get<{ Params: { country: string } }>('/internal/v1/coverage/:country', async (req, reply) => {
      if (!(await requireStaff(ctx, req, reply))) return reply;
      const country = req.params.country.toUpperCase();
      if (!/^[A-Z]{2}$/.test(country) || !(country in directory.countries)) return fail(reply, 'notFound', 'There is no such country.');
      const rows = await ctx.db.query<Row>('SELECT * FROM connections');
      const slots = Object.entries(coverageFor(country)).map(([slot, entry]) => {
        const base = { slot, what: directory.slots[slot as CoverageSlot] };
        if ('gap' in entry) return { ...base, gap: entry.gap, partners: [] };
        return {
          ...base,
          partners: entry.partners.map((id) => {
            const c = findConnector(id)!;
            const test = rows.find((r) => r.connector_id === id && r.environment === 'test');
            const live = rows.find((r) => r.connector_id === id && r.environment === 'live');
            const ready = (r?: Row) => !!r && c.fields.every((f) => r.fields_set.includes(f.id));
            const next = live?.countries.includes(country)
              ? 'live'
              : test?.countries.includes(country)
                ? 'go-live'
                : test?.last_test_ok
                  ? 'switch-on-test'
                  : ready(test)
                    ? 'test'
                    : 'request-keys';
            return { id, name: c.name, next };
          }),
        };
      });
      return reply.send({ ok: true, country, excluded: (directory.excluded as Record<string, string>)[country] ?? null, slots });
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
      const adding = wanted.filter((x) => !(row?.countries ?? []).includes(x));
      if (env === 'live' && adding.length) {
        if (!row?.contract_ref) return fail(reply, 'conflict', 'File the signed contract before going live.');
        const approvalId = newId('approval', now.getTime());
        await ctx.db.transaction(async (tx) => {
          await tx.query("UPDATE connection_approvals SET status = 'withdrawn', decided_by = $3, decided_at = $4 WHERE connector_id = $1 AND environment = $2 AND status = 'waiting'", [c.id, env, staffId, now.toISOString()]);
          await tx.query(
            "INSERT INTO connection_approvals (id, connector_id, environment, countries, requested_by, requested_at, status) VALUES ($1, $2, $3, $4, $5, $6, 'waiting')",
            [approvalId, c.id, env, wanted, staffId, now.toISOString()],
          );
          await log(tx, now, staffId, { connector: c.id, environment: env, action: 'live-requested', countries: wanted });
        });
        return reply.status(202).send({ ok: true, waitingForSecondStaff: true, approvalId, message: 'A second staff member must approve before this goes live.' });
      }
      // Switching countries off (or test countries) takes effect at once.
      await ctx.db.transaction(async (tx) => {
        await tx.query('UPDATE connections SET countries = $3, updated_by = $4, updated_at = $5 WHERE connector_id = $1 AND environment = $2', [c.id, env, wanted, staffId, now.toISOString()]);
        await log(tx, now, staffId, { connector: c.id, environment: env, action: 'countries', countries: wanted });
      });
      return reply.send({ ok: true, countriesOn: wanted });
    });

    app.post<{ Params: { approvalId: string } }>('/internal/v1/connections/approvals/:approvalId/approve', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const a = (await ctx.db.query<{ id: string; connector_id: string; environment: Env; countries: string[]; requested_by: string; status: string }>(
        'SELECT * FROM connection_approvals WHERE id = $1',
        [req.params.approvalId],
      ))[0];
      if (!a || a.status !== 'waiting') return fail(reply, 'notFound', 'There is nothing waiting to approve here.');
      if (a.requested_by === staffId) return fail(reply, 'conflict', 'A different staff member must approve this.');
      const row = await rowFor(ctx.db, a.connector_id, a.environment);
      const testRow = await rowFor(ctx.db, a.connector_id, 'test');
      if (!row?.last_test_ok || !testRow?.last_test_ok || !row.contract_ref) return fail(reply, 'conflict', 'The tests or contract changed since this was asked. Ask again.');
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query("UPDATE connection_approvals SET status = 'approved', decided_by = $2, decided_at = $3 WHERE id = $1", [a.id, staffId, now.toISOString()]);
        await tx.query('UPDATE connections SET countries = $3, updated_by = $4, updated_at = $5 WHERE connector_id = $1 AND environment = $2', [a.connector_id, a.environment, a.countries, staffId, now.toISOString()]);
        await log(tx, now, staffId, { connector: a.connector_id, environment: a.environment, action: 'live-approved', countries: a.countries, requestedBy: a.requested_by });
      });
      return reply.send({ ok: true, countriesOn: a.countries });
    });

    app.put<{ Params: { id: string }; Body: { reference?: unknown; signedOn?: unknown } }>('/internal/v1/connections/:id/contract', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const c = findConnector(req.params.id);
      if (!c) return fail(reply, 'notFound', 'There is no such connection.');
      const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
      const signedOn = typeof req.body?.signedOn === 'string' ? req.body.signedOn : '';
      if (!reference || reference.length > 200) return fail(reply, 'invalid', 'Give the contract reference or the name of the filed copy.', { field: 'reference' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(signedOn) || new Date(signedOn).getTime() > ctx.now().getTime()) return fail(reply, 'invalid', 'Give the date it was signed.', { field: 'signedOn' });
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO connections (connector_id, environment, contract_ref, contract_signed_on, updated_by, updated_at) VALUES ($1, 'live', $2, $3, $4, $5)
           ON CONFLICT (connector_id, environment) DO UPDATE SET contract_ref = $2, contract_signed_on = $3, updated_by = $4, updated_at = $5`,
          [c.id, reference, signedOn, staffId, now.toISOString()],
        );
        await log(tx, now, staffId, { connector: c.id, environment: 'live', action: 'contract-filed', signedOn });
      });
      return reply.send({ ok: true });
    });

    app.delete<{ Params: { id: string; env: string } }>('/internal/v1/connections/:id/:env', async (req, reply) => {
      const staffId = await requireStaff(ctx, req, reply);
      if (!staffId) return reply;
      const c = findConnector(req.params.id);
      const env = req.params.env as Env;
      if (!c || !ENVS.includes(env)) return fail(reply, 'notFound', 'There is no such connection.');
      for (const f of c.fields) await ctx.vault.remove(vaultName(c.id, env, f.id));
      const now = ctx.now();
      await ctx.db.transaction(async (tx) => {
        await tx.query(
          "UPDATE connections SET fields_set = '{}', countries = '{}', last_test_ok = NULL, last_test_at = NULL, last_test_msg = NULL, updated_by = $3, updated_at = $4 WHERE connector_id = $1 AND environment = $2",
          [c.id, env, staffId, now.toISOString()],
        );
        await tx.query("UPDATE connection_approvals SET status = 'withdrawn', decided_by = $3, decided_at = $4 WHERE connector_id = $1 AND environment = $2 AND status = 'waiting'", [c.id, env, staffId, now.toISOString()]);
        await log(tx, now, staffId, { connector: c.id, environment: env, action: 'unplugged' });
      });
      return reply.send({ ok: true, message: `Unplugged: the keys are removed from YuhShi and every country is off. Also revoke them in the ${c.name} dashboard.` });
    });
  };
}
