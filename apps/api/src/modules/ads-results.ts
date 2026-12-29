import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { ORIGIN } from '@yuhshi/registers';
import { ads as R, isAdFormat, roleAtLeast, type AdFormat, type AdReport, type AdRole } from '@yuhshi/registers/ads';
import { isCode, newCode } from '@yuhshi/registers/links';
import { adById, dayOf, type Ad } from '../ads';
import { canHelp, helpOf, reportOf, resultsOf, startHelp } from '../ads-results';
import { adRoleOf } from '../ads-running';
import { requireUser } from '../auth';
import { orgById } from '../orgs';
import { fail, type AppContext } from '../server';
import { cleanText } from './spaces';

/** What an ad brought, for its business, and a report by a link that ends by itself (registers/ads.v1.json results). */
const T = R.results;
const DAY = 86_400_000;
const linkOf = (code: string) => `${ORIGIN}/ad-report/${code}`;

export function adsResultsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    const may = async (req: FastifyRequest, reply: FastifyReply, orgId: unknown, least: AdRole): Promise<string | null> => {
      const userId = await requireUser(db, ctx.now(), req, reply);
      if (!userId) return null;
      const role = typeof orgId === 'string' ? await adRoleOf(db, orgId, userId) : null;
      if (!role) return none(reply);
      return roleAtLeast(role, least) ? userId : (fail(reply, 'forbidden', 'The owner or a manager of the business does this.'), null);
    };
    const forAd = async (req: FastifyRequest, reply: FastifyReply, least: AdRole): Promise<Ad | null> => {
      const a = await adById(db, (req.params as { id: string }).id);
      return (await may(req, reply, a?.org_id ?? null, least)) && a ? (a.practice ? none(reply) : a) : null;
    };

    // ---- Results ----

    const help = async (a: Ad) => {
      const e = await helpOf(db, a.id);
      return { can: canHelp(a) && a.state === 'running', now: e ? { out: e.out, until: new Date(e.to_at).toISOString(), word: e.word, by: e.by_share } : null };
    };
    type Rep = { id: string; what: AdReport; made_at: string | Date; code: string | null; link_until: string | Date | null };
    const reports = async (a: Ad) => (await db.query<Rep>('SELECT id, what, made_at, code, link_until FROM ad_reports WHERE ad_id = $1 ORDER BY made_at DESC, id DESC', [a.id])).map((r) => {
      const on = r.code !== null && r.link_until !== null && new Date(r.link_until).getTime() > ctx.now().getTime();
      return { id: r.id, report: r.what, link: on ? { url: linkOf(r.code!), until: new Date(r.link_until!).toISOString() } : null };
    });
    const notes = async (where: string, id: string) => (await db.query<{ id: string; format: string; about: string; words: string; at: string | Date }>(`SELECT id, format, about, words, at FROM ad_notes WHERE ${where} = $1 ORDER BY at DESC, id DESC`, [id])).map((x) => ({ id: x.id, format: x.format, about: x.about, words: x.words, at: new Date(x.at).toISOString() }));
    app.get<{ Params: { id: string }; Querystring: { days?: string } }>('/v1/ads/:id/results', async (req, reply) => {
      const a = await forAd(req, reply, 'look');
      if (!a) return reply;
      const days = Number(req.query.days ?? 0);
      if (days && !T.periods.includes(days)) return fail(reply, 'invalid', 'Choose a period from the list.', { field: 'days' });
      return reply.header('cache-control', 'private, no-store').send({ ok: true, ...(await resultsOf(ctx, a, days)), help: await help(a), offer: a.offer ? { code: a.offer, count: a.offer_count, on: a.offer_on ? dayOf(a.offer_on) : null } : null, notes: await notes('ad_id', a.id), reports: await reports(a) });
    });

    // ---- Did it really help ----

    app.post<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/ads/:id/help', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      if (req.body?.on === false) {
        await db.query("UPDATE ad_helps SET ended_at = $2, word = 'stopped' WHERE ad_id = $1 AND ended_at IS NULL", [a.id, ctx.now().toISOString()]);
        return reply.send({ ok: true, help: await help(a) });
      }
      if (!canHelp(a)) return fail(reply, 'conflict', 'This works for ads that open something people order on YuhShi.');
      if (a.state !== 'running') return fail(reply, 'conflict', 'The ad has to be running first.');
      const r = await startHelp(ctx, a);
      if (r === 'few') return fail(reply, 'conflict', `This needs at least ${T.help.minBefore} orders in the last ${T.help.days} days in two groups of countries. Try again when there are more.`);
      if (r === 'busy') return fail(reply, 'conflict', 'Another ad for the same thing is being checked. Wait until it is done.');
      return reply.send({ ok: true, help: await help(a) });
    });

    // ---- Orders with the ad's code, counted by the business ----

    app.put<{ Params: { id: string }; Body: { count?: unknown } }>('/v1/ads/:id/offer', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      const n = req.body?.count;
      if (!a.offer) return fail(reply, 'conflict', 'This ad has no code.');
      if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > T.offer.countMax) return fail(reply, 'invalid', 'Write how many orders came with the code, as a number.', { field: 'count' });
      const on = dayOf(ctx.now());
      await db.query('UPDATE ads SET offer_count = $2, offer_on = $3::date WHERE id = $1', [a.id, n, on]);
      return reply.send({ ok: true, offer: { code: a.offer, count: n, on } });
    });

    // ---- Notes of what worked ----

    app.get<{ Querystring: { org?: string; format?: string } }>('/v1/ads/notes', async (req, reply) => {
      if (!(await may(req, reply, req.query.org, 'look'))) return reply;
      const f = isAdFormat(req.query.format) ? (req.query.format as AdFormat) : null;
      const all = await notes('org_id', req.query.org!);
      // The same kind of ad first, the newest of each on top.
      return reply.send({ ok: true, notes: [...all.filter((x) => x.format === f), ...all.filter((x) => x.format !== f)].slice(0, T.notes.offered) });
    });
    app.post<{ Params: { id: string }; Body: { words?: unknown } }>('/v1/ads/:id/notes', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      const words = cleanText(req.body?.words, T.notes.max + 1).trim();
      if (!words || [...words].length > T.notes.max) return fail(reply, 'invalid', `Write what worked, in up to ${T.notes.max} characters.`, { field: 'words' });
      if ((await db.query('SELECT 1 FROM ad_notes WHERE org_id = $1', [a.org_id])).length >= T.notes.most) return fail(reply, 'conflict', `You can keep ${T.notes.most} notes. Delete one first.`);
      const now = ctx.now();
      await db.query('INSERT INTO ad_notes (id, org_id, ad_id, format, about, words, at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [newId('adNote', now.getTime()), a.org_id, a.id, a.format, a.name, words, now.toISOString()]);
      return reply.send({ ok: true, notes: await notes('ad_id', a.id) });
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/notes/:id', async (req, reply) => {
      const x = (await db.query<{ org_id: string }>('SELECT org_id FROM ad_notes WHERE id = $1', [req.params.id]))[0];
      if (!(await may(req, reply, x?.org_id ?? null, 'admin'))) return reply;
      await db.query('DELETE FROM ad_notes WHERE id = $1', [req.params.id]);
      return reply.send({ ok: true });
    });

    // ---- Reports ----

    app.post<{ Params: { id: string }; Body: { days?: unknown } }>('/v1/ads/:id/reports', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      const days = req.body?.days ?? 0;
      if (days !== 0 && !T.periods.includes(days as number)) return fail(reply, 'invalid', 'Choose a period from the list.', { field: 'days' });
      if ((await db.query('SELECT 1 FROM ad_reports WHERE ad_id = $1', [a.id])).length >= T.report.most) return fail(reply, 'conflict', `You can keep ${T.report.most} reports of an ad. Delete one first.`);
      const what = await reportOf(ctx, a, (await orgById(db, a.org_id!))!.name, days as number);
      if (!what.facts.views) return fail(reply, 'conflict', 'Nobody saw the ad in this time, so there is nothing to report.');
      await db.query('INSERT INTO ad_reports (id, ad_id, what, made_at) VALUES ($1, $2, $3::jsonb, $4)', [newId('adReport', ctx.now().getTime()), a.id, JSON.stringify(what), what.madeAt]);
      return reply.send({ ok: true, reports: await reports(a) });
    });
    /** A link for some days, another one in place of it, or none. */
    app.put<{ Params: { id: string; report: string }; Body: { days?: unknown } }>('/v1/ads/:id/reports/:report/link', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      const days = req.body?.days ?? null;
      if (days !== null && !T.report.days.includes(days as number)) return fail(reply, 'invalid', 'Choose how long the link works.', { field: 'days' });
      const r = await db.query('UPDATE ad_reports SET code = $3, link_until = $4 WHERE id = $1 AND ad_id = $2 RETURNING id', [req.params.report, a.id, days === null ? null : newCode((k) => new Uint8Array(randomBytes(k)), 16), days === null ? null : new Date(ctx.now().getTime() + (days as number) * DAY).toISOString()]);
      return r.length ? reply.send({ ok: true, reports: await reports(a) }) : none(reply) ?? reply;
    });
    app.delete<{ Params: { id: string; report: string } }>('/v1/ads/:id/reports/:report', async (req, reply) => {
      const a = await forAd(req, reply, 'admin');
      if (!a) return reply;
      await db.query('DELETE FROM ad_reports WHERE id = $1 AND ad_id = $2', [req.params.report, a.id]);
      return reply.send({ ok: true, reports: await reports(a) });
    });
    /** yuhshi.com/ad-report/{code}. Ended, stopped and never made answer the same. */
    app.get<{ Params: { code: string } }>('/v1/public/ad-reports/:code', async (req, reply) => {
      const r = isCode(req.params.code) ? (await db.query<Rep>('SELECT id, what, made_at, code, link_until FROM ad_reports WHERE code = $1 AND link_until > $2', [req.params.code, ctx.now().toISOString()]))[0] : null;
      if (!r) return fail(reply, 'notFound', 'There is no report here.');
      return reply.header('cache-control', 'no-store').header('x-robots-tag', 'noindex').send({ ok: true, report: r.what, until: new Date(r.link_until!).toISOString() });
    });
  };
}
