import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { codeLength, isCode, newCode, PUBLIC_ORIGIN } from '@yuhshi/registers/links';
import { isProgramme, PROGRAMMES, sharePercent, yuhpartners as R, type PartnerState, type Programme } from '@yuhshi/registers/yuhpartners';
import { requireSession } from '../auth';
import { orgById } from '../orgs';
import { cameThrough, connectShares } from '../partner-shares';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';
import { offPlatformWords, people } from './posts';
import { cleanText } from './spaces';

/**
 * YuhPartners (registers/yuhpartners.v1.json): asking to be a partner, the link, what a partner sees (never who, how many
 * only from 5, and a month's money in one sum), what someone who came through a link is told and can end, and the desk.
 */
const ROLE = 'content';
const NOTHING = 'There is nothing here.';
type Partner = { id: string; user_id: string; programme: Programme; org_id: string | null; code: string; words: string; state: PartnerState; reason: string | null; note: string | null; sent_at: string | Date; decided_at: string | Date | null; updated_at: string | Date };
const iso = (d: string | Date | null) => (d ? new Date(d).toISOString() : null);
const linkOf = (p: Pick<Partner, 'code'>) => `${PUBLIC_ORIGIN}${R.link.address.replace('{code}', p.code)}`;

export function yuhpartnersModule(ctx: AppContext) {
  connectShares();
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    async function who(req: FastifyRequest, reply: FastifyReply) {
      const s = await requireSession(db, ctx.now(), req, reply);
      return s ? ((await db.query<{ id: string; age_checked_at: string | Date | null }>('SELECT id, age_checked_at FROM users WHERE id = $1', [s.userId]))[0] ?? null) : null;
    }
    /** What customers and the site see: a business's name for a reseller, the person's own for the others. */
    async function nameOf(p: Pick<Partner, 'user_id' | 'org_id'>): Promise<string | null> {
      const org = p.org_id ? await orgById(db, p.org_id) : null;
      const by = (await people(db, [p.user_id], ctx.now())).get(p.user_id);
      return org?.name ?? by?.displayName ?? (by?.username ? `@${by.username}` : null);
    }
    const byCode = async (raw: unknown) => {
      const code = String(raw ?? '').toLowerCase();
      return isCode(code) ? ((await db.query<Partner>("SELECT * FROM partners WHERE code = $1 AND state = 'in' AND programme <> 'integration'", [code]))[0] ?? null) : null;
    };

    // ---- Being a partner ----

    async function mine(userId: string) {
      const rows = await db.query<Partner>('SELECT * FROM partners WHERE user_id = $1', [userId]);
      const places = [];
      for (const p of PROGRAMMES.flatMap((x) => rows.filter((r) => r.programme === x))) {
        const n = Number((await db.query<{ n: number | string }>('SELECT count(*) AS n FROM partner_customers WHERE place_id = $1 AND ended_at IS NULL AND (until IS NULL OR until > $2)', [p.id, ctx.now().toISOString()]))[0]!.n);
        places.push({
          id: p.id, programme: p.programme, state: p.state, reason: p.reason, note: p.note, words: p.words, business: p.org_id ? ((await orgById(db, p.org_id))?.name ?? null) : null, percent: sharePercent(p.programme),
          link: p.state === 'in' && p.programme !== 'integration' ? linkOf(p) : null, paying: n >= R.few ? n : null,
        });
      }
      const months = await db.query<{ month: string; n: number | string }>("SELECT to_char(added_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month, sum(amount_minor) AS n FROM partner_shares WHERE user_id = $1 AND state = 'added' GROUP BY 1 HAVING sum(amount_minor) > 0 ORDER BY 1 DESC LIMIT 12", [userId]);
      const businesses = await db.query<{ id: string; name: string }>('SELECT id, name FROM orgs WHERE owner_id = $1 ORDER BY created_at', [userId]);
      return { ok: true, places, months: months.map((m) => ({ month: m.month, usdMinor: Number(m.n) })), businesses };
    }
    app.get('/v1/partners', async (req, reply) => {
      const m = await who(req, reply);
      return m ? reply.send({ ...(await mine(m.id)), ageChecked: Boolean(m.age_checked_at) }) : reply;
    });
    app.post<{ Body: { programme?: unknown; words?: unknown; orgId?: unknown; rules?: unknown } }>('/v1/partners', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      if (!m.age_checked_at) return fail(reply, 'ageCheckNeeded', 'Check your age first. YuhPartners is for adults.');
      const b = req.body ?? {};
      if (!isProgramme(b.programme)) return fail(reply, 'invalid', 'Choose how you want to work with us.', { field: 'programme' });
      const words = cleanText(b.words, R.apply.whereMax);
      const n = [...words].length;
      if (n < R.apply.whereMin) return fail(reply, 'invalid', 'Tell us a little more, so a person can answer you.', { field: 'words' });
      if (n > R.apply.whereMax) return fail(reply, 'invalid', `Keep it under ${R.apply.whereMax} characters.`, { field: 'words' });
      if (offPlatformWords(words)) return fail(reply, 'invalid', 'Leave out phone numbers, addresses and payment details. A link to your site or page is fine.', { field: 'words' });
      let org: string | null = null;
      if (b.programme === 'reseller') {
        const o = typeof b.orgId === 'string' ? await orgById(db, b.orgId) : null;
        if (!o || o.owner_id !== m.id) return fail(reply, 'invalid', 'Choose your business. A reseller is a business in YuhBusiness.', { field: 'orgId' });
        org = o.id;
      }
      if (b.rules !== true) return fail(reply, 'invalid', 'Read the rules and tick the box first.', { field: 'rules' });
      const at = ctx.now().toISOString();
      const was = (await db.query<Partner>('SELECT * FROM partners WHERE user_id = $1 AND programme = $2', [m.id, b.programme]))[0];
      if (was && (was.state === 'in' || was.state === 'paused')) return fail(reply, 'conflict', 'You are in this already.');
      // Ended by YuhShi: a person has to open it again.
      if (was?.state === 'ended' && was.reason) return fail(reply, 'conflict', 'This was ended by YuhShi. Write to us in YuhSupport if you think that is wrong.');
      if (was) await db.query("UPDATE partners SET words = $2, org_id = $3, state = 'waiting', reason = NULL, note = NULL, rules_at = $4, sent_at = $4, updated_at = $4 WHERE id = $1", [was.id, words, org, at]);
      else {
        const total = Number((await db.query<{ n: string | number }>('SELECT count(*) AS n FROM partners'))[0]!.n);
        let code = '';
        do code = newCode((k) => new Uint8Array(randomBytes(k)), codeLength(total));
        while ((await db.query('SELECT 1 FROM partners WHERE code = $1', [code])).length);
        await db.query("INSERT INTO partners (id, user_id, programme, org_id, code, words, state, rules_at, sent_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, 'waiting', $7, $7, $7) ON CONFLICT (user_id, programme) DO NOTHING", [newId('partner', ctx.now().getTime()), m.id, b.programme, org, code, words, at]);
      }
      return reply.send({ ...(await mine(m.id)), ageChecked: true });
    });
    /** Leaving: nothing new is counted from now on. Shares of payments already made are still added. */
    app.post<{ Params: { id: string } }>('/v1/partners/:id/leave', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const done = await db.query("UPDATE partners SET state = 'ended', reason = NULL, updated_at = $3 WHERE id = $1 AND user_id = $2 AND state IN ('waiting', 'in') RETURNING id", [req.params.id, m.id, ctx.now().toISOString()]);
      if (!done.length) return fail(reply, 'conflict', 'This has changed. Load the page again.');
      return reply.send({ ...(await mine(m.id)), ageChecked: Boolean(m.age_checked_at) });
    });

    // ---- Coming through someone's link ----

    app.get<{ Params: { code: string } }>('/v1/public/partners/:code', async (req, reply) => {
      const p = await byCode(req.params.code);
      const name = p && (await nameOf(p));
      if (!p || !name) return fail(reply, 'notFound', NOTHING);
      return reply.header('cache-control', 'no-store').send({ ok: true, partner: { name, programme: p.programme, percent: sharePercent(p.programme) } });
    });
    /** They read on the page that this is counted, and chose to come through it. The newest one counts until a first payment. */
    app.post<{ Body: { code?: unknown } }>('/v1/partners/through', async (req, reply) => {
      const m = await who(req, reply);
      if (!m) return reply;
      const p = await byCode(req.body?.code);
      if (!p || p.user_id === m.id) return fail(reply, 'notFound', NOTHING);
      await db.query('INSERT INTO partner_links (user_id, place_id, opened_at) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET place_id = $2, opened_at = $3', [m.id, p.id, ctx.now().toISOString()]);
      return reply.send({ ok: true });
    });
    async function customer(req: FastifyRequest, reply: FastifyReply) {
      const m = await who(req, reply);
      if (!m) return null;
      const orgId = (req.query as { org?: unknown }).org;
      if (orgId === undefined) return { userId: m.id };
      const o = typeof orgId === 'string' ? await orgById(db, orgId) : null;
      return o?.owner_id === m.id ? { orgId: o.id } : (fail(reply, 'notFound', NOTHING), null);
    }
    app.get('/v1/partners/through', async (req, reply) => {
      const c = await customer(req, reply);
      if (!c) return reply;
      const x = await cameThrough(db, c, ctx.now());
      const p = x && (await db.query<Partner>('SELECT * FROM partners WHERE id = $1', [x.partnerId]))[0];
      const name = p && (await nameOf(p));
      return reply.send({ ok: true, through: x && name ? { name, programme: x.programme, percent: sharePercent(x.programme), until: x.until, paid: x.paid } : null });
    });
    /** Ended by the customer: at once, for good, and without a word to the partner. */
    app.delete('/v1/partners/through', async (req, reply) => {
      const c = await customer(req, reply);
      if (!c) return reply;
      const now = ctx.now().toISOString();
      const [column, id] = 'userId' in c ? ['user_id', c.userId] : ['org_id', c.orgId];
      const owner = 'userId' in c ? c.userId : (await orgById(db, c.orgId))!.owner_id;
      await db.transaction(async (tx) => {
        await tx.query(`UPDATE partner_customers SET ended_at = $2 WHERE ${column} = $1 AND ended_at IS NULL`, [id, now]);
        await tx.query('DELETE FROM partner_links WHERE user_id = $1', [owner]);
      });
      return reply.send({ ok: true });
    });

    // ---- The Console ----

    async function desk(staff: string) {
      const rows = await db.query<Partner>("SELECT * FROM partners WHERE state IN ('waiting', 'in', 'paused') ORDER BY (state = 'waiting') DESC, CASE WHEN state = 'waiting' THEN sent_at END, decided_at DESC LIMIT 300");
      const by = await people(db, rows.map((r) => r.user_id), ctx.now());
      const items = [];
      for (const p of rows) {
        const [t] = await db.query<{ n: number | string; cents: number | string }>("SELECT (SELECT count(*) FROM partner_customers WHERE place_id = $1 AND ended_at IS NULL) AS n, (SELECT coalesce(sum(amount_minor), 0) FROM partner_shares WHERE place_id = $1 AND state = 'added') AS cents", [p.id]);
        items.push({ id: p.id, at: iso(p.updated_at), programme: p.programme, state: p.state, words: p.words, sentAt: iso(p.sent_at), person: by.get(p.user_id)?.username ?? null, country: by.get(p.user_id)?.country ?? null, business: p.org_id ? ((await orgById(db, p.org_id))?.name ?? null) : null, paying: Number(t!.n), addedMinor: Number(t!.cents), canAct: p.user_id !== staff });
      }
      const steps = await db.query<{ place_id: string; did: string; reason: string | null; by_id: string | null; at: string | Date }>('SELECT * FROM partner_decisions ORDER BY id DESC LIMIT 30');
      const did = await people(db, steps.map((s) => s.by_id).filter((x): x is string => !!x), ctx.now());
      return { ok: true, items, reasons: R.reasons, steps: steps.map((s) => ({ id: s.place_id, did: s.did, reason: s.reason, by: s.by_id ? (did.get(s.by_id)?.username ?? null) : null, at: iso(s.at) })) };
    }
    /** From which state each step goes, and to which. */
    const STEPS: Record<string, { from: PartnerState[]; to: PartnerState; why?: boolean }> = {
      approve: { from: ['waiting'], to: 'in' }, decline: { from: ['waiting'], to: 'declined', why: true }, pause: { from: ['in'], to: 'paused', why: true }, resume: { from: ['paused'], to: 'in' }, end: { from: ['in', 'paused'], to: 'ended', why: true },
    };
    app.get('/internal/v1/yuhpartners', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      return staff ? reply.header('cache-control', 'no-store').send(await desk(staff)) : reply;
    });
    app.post<{ Params: { id: string }; Body: { did?: unknown; reason?: unknown; note?: unknown; at?: unknown } }>('/internal/v1/yuhpartners/:id', async (req, reply) => {
      const staff = await requireStaffRole(ctx, req, reply, ROLE);
      if (!staff) return reply;
      const { did, reason, at: read } = req.body ?? {};
      const p = (await db.query<Partner>('SELECT * FROM partners WHERE id = $1', [req.params.id]))[0];
      if (!p) return fail(reply, 'notFound', NOTHING);
      if (p.user_id === staff) return fail(reply, 'forbidden', 'Someone else has to decide about you.');
      const step = typeof did === 'string' && Object.hasOwn(STEPS, did) ? STEPS[did]! : null;
      if (!step) return fail(reply, 'invalid', 'Choose what to do.');
      if (!step.from.includes(p.state) || read !== iso(p.updated_at)) return fail(reply, 'conflict', 'This has changed. Load the page again.');
      if (step.why && !R.reasons.includes(reason as string)) return fail(reply, 'invalid', 'Choose the reason.', { field: 'reason' });
      const note = cleanText(req.body?.note, R.apply.noteMax).slice(0, R.apply.noteMax);
      // Working together on something is talked about: a yes says what happens next.
      if (did === 'approve' && p.programme === 'integration' && !note) return fail(reply, 'invalid', 'Say what happens next. They read this.', { field: 'note' });
      const now = ctx.now();
      const moved = await db.transaction(async (tx) => {
        const done = await tx.query('UPDATE partners SET state = $2, reason = $3, note = $4, decided_at = $5, updated_at = $5 WHERE id = $1 AND state = $6 AND updated_at = $7 RETURNING id', [p.id, step.to, step.why ? reason : null, note || null, now.toISOString(), p.state, iso(p.updated_at)]);
        if (!done.length) return false;
        // Ended for breaking the rules: what was still waiting is not paid. Pausing only holds it.
        if (did === 'end') await tx.query("UPDATE partner_shares SET state = 'dropped' WHERE place_id = $1 AND state = 'waiting'", [p.id]);
        await tx.query('INSERT INTO partner_decisions (place_id, did, reason, by_id, at) VALUES ($1, $2, $3, $4, $5)', [p.id, did, step.why ? reason : null, staff, now.toISOString()]);
        await notify(tx, { userId: p.user_id, kind: 'partner-answered', subject: `${p.id}:${now.getTime()}`, now });
        return true;
      });
      return moved ? reply.send(await desk(staff)) : fail(reply, 'conflict', 'This has changed. Load the page again.');
    });
  };
}
