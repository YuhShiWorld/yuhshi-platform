import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { isId, newId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import type { OrgRole } from '@yuhshi/registers/business';
import { insights as R } from '@yuhshi/registers/insights';
import { requireSession } from '../auth';
import { dayAfter, dayOf, numbersOf, trendsUntil, type Numbers } from '../insights';
import { orgById, orgPeople, roleIn, type Org } from '../orgs';
import { fail, type AppContext } from '../server';
import { resultsOf, surveyById, type Survey } from '../surveys';
import { notify } from './notifications';
import { offPlatform, people } from './posts';
import { cleanText } from './spaces';

/**
 * YuhInsights (registers/insights.v1.json): the owner's own numbers, reports the owner keeps and shares with people in
 * the team, and YuhInsights Trends. Someone in the team opens only what was shared with them; surveys are looked after by
 * the owner and the admins (modules/surveys.ts).
 */
type Report = { id: string; org_id: string; maker_id: string; name: string; days: number | null; from_day: string; to_day: string; data: Numbers; updated_at: string | Date };
const REPORT = "id, org_id, maker_id, name, days, to_char(from_day, 'YYYY-MM-DD') AS from_day, to_char(to_day, 'YYYY-MM-DD') AS to_day, data, updated_at";
const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && dayOf(new Date(d)) === d;
const iso = (d: string | Date) => new Date(d).toISOString();

export function insightsModule(ctx: AppContext) {
  const { db } = ctx;
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => (fail(reply, 'notFound', 'There is nothing here.'), null);
    async function inOrg(req: FastifyRequest, reply: FastifyReply, orgId: unknown, least: OrgRole): Promise<{ org: Org; role: OrgRole; userId: string } | null> {
      const s = await requireSession(db, ctx.now(), req, reply);
      if (!s) return null;
      const org = typeof orgId === 'string' ? await orgById(db, orgId) : null;
      const role = org && (await roleIn(db, org.id, s.userId));
      if (!org || !role || (least === 'owner' && role !== 'owner') || (least === 'admin' && role === 'member')) return none(reply);
      return { org, role, userId: s.userId };
    }
    /** The days asked for: the last 7, 30 or 90, or from one day to another within what is kept. */
    function period(q: { days?: unknown; from?: unknown; to?: unknown }): { days: number | null; from: string; to: string } | null {
      const today = dayOf(ctx.now());
      if (q.from !== undefined || q.to !== undefined) {
        if (!isDay(q.from) || !isDay(q.to) || q.from > q.to || q.to > today || q.from < dayAfter(today, 1 - R.backDays)) return null;
        return { days: null, from: q.from, to: q.to };
      }
      const days = Number(q.days ?? R.rangeStart);
      return R.ranges.includes(days) ? { days, from: dayAfter(today, 1 - days), to: today } : null;
    }
    const wrongDays = (reply: FastifyReply) => fail(reply, 'invalid', `Choose days from the last ${R.backDays}.`, { field: 'days' });
    const shared = async (ids: string[]) => {
      const m = new Map<string, string[]>();
      for (const r of await db.query<{ subject_id: string; user_id: string }>('SELECT s.subject_id, s.user_id FROM insight_shares s JOIN org_people p ON p.org_id = s.org_id AND p.user_id = s.user_id AND p.state = \'in\' WHERE s.subject_id = ANY($1) ORDER BY s.at', [ids])) m.set(r.subject_id, [...(m.get(r.subject_id) ?? []), r.user_id]);
      return m;
    };
    const mayOpen = async (id: string, userId: string) => (await db.query("SELECT 1 FROM insight_shares s JOIN org_people p ON p.org_id = s.org_id AND p.user_id = s.user_id AND p.state = 'in' WHERE s.subject_id = $1 AND s.user_id = $2", [id, userId])).length > 0;

    app.get<{ Querystring: { org?: string; days?: string; from?: string; to?: string } }>('/v1/insights', async (req, reply) => {
      const x = await inOrg(req, reply, req.query.org, 'member');
      if (!x) return reply;
      const p = period(req.query);
      if (!p) return wrongDays(reply);
      const { org, role, userId } = x;
      const reports = await db.query<Report>(`SELECT ${REPORT} FROM insight_reports WHERE org_id = $1 ORDER BY updated_at DESC, id DESC`, [org.id]);
      const surveys = await db.query<Survey>("SELECT * FROM surveys WHERE org_id = $1 AND state <> 'gone' ORDER BY updated_at DESC, id DESC LIMIT 200", [org.id]);
      const who = await shared([...reports, ...surveys].map((r) => r.id));
      const mine = (id: string) => who.get(id)?.includes(userId) ?? false;
      const list = [
        ...reports.filter((r) => role === 'owner' || mine(r.id)).map((r) => ({ id: r.id, kind: 'report' as const, name: r.name, at: iso(r.updated_at), state: null, sharedWith: role === 'owner' ? (who.get(r.id) ?? []) : null })),
        ...surveys.filter((s) => role !== 'member' || (mine(s.id) && ['open', 'closed'].includes(s.state))).map((s) => ({ id: s.id, kind: s.kind, name: s.title, at: iso(s.closed_at ?? s.opened_at ?? s.updated_at), state: s.state, sharedWith: role === 'member' ? null : (who.get(s.id) ?? []) })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1));
      const team = role === 'member' ? [] : (await orgPeople(db, org.id)).filter((o) => o.state === 'in' && o.user_id !== userId && o.role !== 'owner');
      const names = await people(db, team.map((t) => t.user_id), ctx.now());
      const until = await trendsUntil(db, org.id, ctx.now());
      return reply.send({
        ok: true, orgId: org.id, name: org.name, kind: org.kind, role, ...p, first: dayAfter(dayOf(ctx.now()), 1 - R.backDays), today: dayOf(ctx.now()),
        numbers: role === 'owner' ? await numbersOf(db, org.owner_id, p.from, p.to, ctx.environment) : null,
        list, team: team.map((t) => ({ ...(names.get(t.user_id) ?? { userId: t.user_id, username: null, displayName: null, country: null }), role: t.role })),
        trends: role === 'member' ? null : until ? { until: iso(until.until), included: until.included } : { until: null, included: false },
      });
    });

    // ---- Reports ----

    async function report(req: FastifyRequest, reply: FastifyReply, owner = false): Promise<{ r: Report; role: OrgRole; userId: string; org: Org } | null> {
      const r = (await db.query<Report>(`SELECT ${REPORT} FROM insight_reports WHERE id = $1`, [(req.params as { id: string }).id]))[0];
      const x = await inOrg(req, reply, r?.org_id ?? '', owner ? 'owner' : 'member');
      if (!x || !r) return null;
      return x.role === 'owner' || (await mayOpen(r.id, x.userId)) ? { r, ...x } : none(reply);
    }
    const send = async (reply: FastifyReply, id: string, x: { org: Org; role: OrgRole }) => {
      const r = (await db.query<Report>(`SELECT ${REPORT} FROM insight_reports WHERE id = $1`, [id]))[0]!;
      return reply.send({ ok: true, report: { id: r.id, orgId: r.org_id, business: x.org.name, name: r.name, days: r.days, from: r.from_day, to: r.to_day, numbers: r.data, at: iso(r.updated_at), mine: x.role === 'owner', sharedWith: x.role === 'owner' ? ((await shared([id])).get(id) ?? []) : null } });
    };
    const nameOf = (v: unknown, reply: FastifyReply): string | null => {
      const name = cleanText(v, R.reports.nameMax).replace(/\s+/g, ' ');
      if (!name || [...name].length > R.reports.nameMax) return fail(reply, 'invalid', `Give the report a name of up to ${R.reports.nameMax} characters.`, { field: 'name' }), null;
      if (offPlatform(name)) return fail(reply, 'invalid', 'A name can’t hold phone numbers, addresses, links or payment details.', { field: 'name' }), null;
      return name;
    };

    app.post<{ Body: Record<string, unknown> }>('/v1/insights/reports', async (req, reply) => {
      const x = await inOrg(req, reply, req.body?.org, 'owner');
      if (!x) return reply;
      const p = period(req.body);
      if (!p) return wrongDays(reply);
      const name = nameOf(req.body.name, reply);
      if (!name) return reply;
      if (Number((await db.query<{ n: string }>('SELECT count(*) AS n FROM insight_reports WHERE org_id = $1', [x.org.id]))[0]!.n) >= R.reports.perBusiness) return fail(reply, 'conflict', `A business can keep ${R.reports.perBusiness} reports. Delete one first.`);
      const now = ctx.now();
      const id = newId('insightReport', now.getTime());
      await db.query('INSERT INTO insight_reports (id, org_id, maker_id, name, days, from_day, to_day, data, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)', [id, x.org.id, x.userId, name, p.days, p.from, p.to, JSON.stringify(await numbersOf(db, x.org.owner_id, p.from, p.to, ctx.environment)), now.toISOString()]);
      reply.code(201);
      return send(reply, id, x);
    });
    app.get('/v1/insights/reports/:id', async (req, reply) => {
      const x = await report(req, reply);
      return x ? send(reply, x.r.id, x) : reply;
    });
    /** A new name, or the newest numbers. "The last 30 days" moves on with the days; chosen days stay. */
    app.put<{ Params: { id: string }; Body: { name?: unknown; renew?: unknown } }>('/v1/insights/reports/:id', async (req, reply) => {
      const x = await report(req, reply, true);
      if (!x) return reply;
      const name = req.body?.name === undefined ? x.r.name : nameOf(req.body.name, reply);
      if (!name) return reply;
      await db.query('UPDATE insight_reports SET name = $2 WHERE id = $1', [x.r.id, name]);
      if (req.body?.renew === true) {
        const today = dayOf(ctx.now());
        const [from, to] = x.r.days ? [dayAfter(today, 1 - x.r.days), today] : [x.r.from_day, x.r.to_day];
        if (from < dayAfter(today, 1 - R.backDays)) return fail(reply, 'conflict', 'These days are too long ago to count again. The report keeps its numbers.');
        await db.query('UPDATE insight_reports SET from_day = $2, to_day = $3, data = $4, updated_at = $5 WHERE id = $1', [x.r.id, from, to, JSON.stringify(await numbersOf(db, x.org.owner_id, from, to, ctx.environment)), ctx.now().toISOString()]);
      }
      return send(reply, x.r.id, x);
    });
    app.delete('/v1/insights/reports/:id', async (req, reply) => {
      const x = await report(req, reply, true);
      if (!x) return reply;
      await db.query('DELETE FROM insight_shares WHERE subject_id = $1', [x.r.id]);
      await db.query('DELETE FROM insight_reports WHERE id = $1', [x.r.id]);
      return reply.send({ ok: true });
    });
    /** The same numbers as a table file, for the owner's own books. */
    app.get('/v1/insights/reports/:id/file', async (req, reply) => {
      const x = await report(req, reply);
      if (!x) return reply;
      const n = x.r.data;
      const few = `fewer than ${R.few}`;
      // A name that starts like a formula stays words when a spreadsheet opens it.
      const cell = (v: string | number | null) => `"${String(v ?? few).replace(/^([=+\-@\t])/, '\'$1').replace(/"/g, '""')}"`;
      const rows: Array<Array<string | number | null>> = [['Report', x.r.name], ['Business', x.org.name], ['From', x.r.from_day], ['To', x.r.to_day], [], ['Visitors', n.visitors], ['Orders', n.orders], ['Repeat buyers', n.repeat], ['Countries reached', n.countries], [], ['From', 'To', 'Orders'], ...n.series.map((s) => [s.from, s.to, s.orders]), [], ['Country', 'Orders'], ...n.byCountry.map((c) => [c.country, c.orders]), ...(n.others ? [['Other countries', n.others]] : [])];
      return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="yuhinsights-report.csv"').header('cache-control', 'no-store').send(`\uFEFF${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`);
    });

    /** Who in the team may open a report (the owner says) or a survey's results (the owner or an admin). */
    app.put<{ Params: { id: string }; Body: { people?: unknown } }>('/v1/insights/shares/:id', async (req, reply) => {
      const { id } = req.params;
      const isReport = isId(id, 'insightReport');
      const orgId = isReport ? (await db.query<{ org_id: string }>('SELECT org_id FROM insight_reports WHERE id = $1', [id]))[0]?.org_id : (await surveyById(db, id))?.org_id;
      const x = await inOrg(req, reply, orgId ?? '', isReport ? 'owner' : 'admin');
      if (!x) return reply;
      const team = (await orgPeople(db, x.org.id)).filter((p) => p.state === 'in' && p.role !== 'owner').map((p) => p.user_id);
      const want = Array.isArray(req.body?.people) ? [...new Set(req.body.people as unknown[])] : null;
      if (!want || !want.every((u) => typeof u === 'string' && team.includes(u))) return fail(reply, 'invalid', 'Choose people from your team.', { field: 'people' });
      const now = ctx.now();
      await db.transaction(async (tx) => {
        const had = (await tx.query<{ user_id: string }>('SELECT user_id FROM insight_shares WHERE subject_id = $1', [id])).map((r) => r.user_id);
        await tx.query('DELETE FROM insight_shares WHERE subject_id = $1 AND NOT (user_id = ANY($2))', [id, want]);
        for (const u of want as string[]) {
          if (had.includes(u)) continue;
          await tx.query('INSERT INTO insight_shares (subject_id, org_id, user_id, at) VALUES ($1, $2, $3, $4)', [id, x.org.id, u, now.toISOString()]);
          if (u !== x.userId) await notify(tx, { userId: u, kind: 'report-shared', subject: id, actorId: x.userId, now });
        }
      });
      return reply.send({ ok: true, sharedWith: (await shared([id])).get(id) ?? [] });
    });

    // ---- YuhInsights Trends ----

    app.get<{ Querystring: { org?: string; country?: string } }>('/v1/insights/trends', async (req, reply) => {
      const x = await inOrg(req, reply, req.query.org, 'admin');
      if (!x) return reply;
      const until = await trendsUntil(db, x.org.id, ctx.now());
      const country = req.query.country ?? '';
      if (country && !isCountryCode(country)) return fail(reply, 'invalid', 'Choose a country from the list.', { field: 'country' });
      const rows = until ? await db.query<{ kind: string; name: string; level: string; day: string }>("SELECT kind, name, level, to_char(day, 'YYYY-MM-DD') AS day FROM insight_trend_rows WHERE country = $1 ORDER BY kind, place", [country]) : [];
      return reply.send({ ok: true, orgId: x.org.id, owner: x.role === 'owner', open: until !== null, until: until ? iso(until.until) : null, included: until?.included ?? false, country, day: rows[0]?.day ?? null, kinds: Object.fromEntries(R.trends.kinds.map((k) => [k, rows.filter((r) => r.kind === k).map((r) => ({ name: r.name, level: r.level }))])) });
    });

    /** A survey's results for someone in the team they were shared with. */
    app.get<{ Params: { id: string }; Querystring: { country?: string } }>('/v1/insights/surveys/:id', async (req, reply) => {
      const s = await surveyById(db, req.params.id);
      const x = await inOrg(req, reply, s?.org_id ?? '', 'member');
      if (!x || !s) return reply;
      if ((x.role === 'member' && !(await mayOpen(s.id, x.userId))) || !['open', 'closed'].includes(s.state)) return none(reply) ?? reply;
      return reply.send({ ok: true, survey: { id: s.id, kind: s.kind, title: s.title, lang: s.lang, state: s.state, people: s.people, questions: s.questions, closesAt: s.closes_at ? iso(s.closes_at) : null, manage: x.role !== 'member', sharedWith: x.role === 'member' ? null : ((await shared([s.id])).get(s.id) ?? []), orgId: s.org_id }, results: await resultsOf(db, s, req.query.country) });
    });
  };
}
