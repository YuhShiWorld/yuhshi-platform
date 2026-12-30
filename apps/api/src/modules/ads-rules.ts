import type { FastifyInstance, FastifyReply } from 'fastify';
import { newId } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { adPlaces, ads as R, MILLI, readRule, resultOf, topicsOf, type AdFormat, type AdGoal } from '@yuhshi/registers/ads';
import { askWaits } from '../ads-copy';
import { dayOf } from '../ads';
import type { Rule } from '../ads-rules';
import { fail, type AppContext } from '../server';
import { adRunner } from './ads-bring';
import { allowedUrl } from './link-previews';
import { cleanText } from './spaces';

/**
 * For a whole business at once (registers/ads.v1.json rules, always, talks, file): the rules that look after its ads, the
 * choices for every ad, everyone who waits for an answer in one list, and the results of every ad between two days.
 */
export function adsRulesModule(ctx: AppContext) {
  const { db } = ctx;
  const few = (n: number) => (n === 0 || n >= R.few ? n : null);
  return async (app: FastifyInstance) => {
    const none = (reply: FastifyReply) => fail(reply, 'notFound', 'There is nothing here.');

    // ---- Rules ----

    const rules = async (org: string) => ({
      rules: (await db.query<Rule & { campaign: string | null }>('SELECT r.id, r.campaign_id, r.whens, r.cents, r.days, r.dos, r.most_cents, r.is_on, c.name AS campaign FROM ad_rules r LEFT JOIN ad_campaigns c ON c.id = r.campaign_id WHERE r.org_id = $1 ORDER BY r.at, r.id', [org]))
        .map((r) => ({ id: r.id, campaign: r.campaign_id ? { id: r.campaign_id, name: r.campaign } : null, when: r.whens, cents: r.cents, days: r.days, does: r.dos, mostCents: r.most_cents, on: r.is_on })),
      done: (await db.query<{ ad_id: string; name: string; day: string; did: string; was: number | null; now: number | null }>(
        "SELECT d.ad_id, a.name, d.day::text AS day, d.did, d.was, d.now FROM ad_rule_done d JOIN ad_rules r ON r.id = d.rule_id JOIN ads a ON a.id = d.ad_id WHERE r.org_id = $1 AND a.state <> 'gone' ORDER BY d.day DESC, a.name, d.ad_id LIMIT $2", [org, R.rules.listed]))
        .map((d) => ({ adId: d.ad_id, name: d.name, day: d.day, did: d.did, wasCents: d.was, nowCents: d.now })),
    });
    app.get<{ Querystring: { org?: string } }>('/v1/ads/rules', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      return m ? reply.send({ ok: true, ...(await rules(m.orgId)) }) : reply;
    });
    const WRONG = { when: 'Choose when.', cents: 'Write an amount.', days: 'Choose over how many days.', does: 'Choose what happens then.', mostCents: 'Write the most it may use a day.' } as const;
    app.post<{ Body: { org?: unknown; campaign?: unknown } & Record<string, unknown> }>('/v1/ads/rules', async (req, reply) => {
      const b = req.body ?? {};
      const m = await adRunner(ctx, req, reply, b.org);
      if (!m) return reply;
      const x = readRule(b);
      if ('wrong' in x) return fail(reply, 'invalid', WRONG[x.wrong], { field: x.wrong });
      const campaign = b.campaign ?? null;
      if (campaign !== null && !(await db.query('SELECT 1 FROM ad_campaigns WHERE id = $1 AND org_id = $2', [campaign, m.orgId])).length) return none(reply);
      if ((await db.query('SELECT 1 FROM ad_rules WHERE org_id = $1', [m.orgId])).length >= R.rules.perBusiness) return fail(reply, 'conflict', `A business can have up to ${R.rules.perBusiness} rules. Delete one first.`);
      const { rule } = x;
      if ((await db.query('SELECT 1 FROM ad_rules WHERE org_id = $1 AND campaign_id IS NOT DISTINCT FROM $2 AND whens = $3 AND cents IS NOT DISTINCT FROM $4 AND days = $5 AND dos = $6 AND most_cents IS NOT DISTINCT FROM $7', [m.orgId, campaign, rule.when, rule.cents, rule.days, rule.does, rule.mostCents])).length) return fail(reply, 'conflict', 'You already have this rule.');
      const now = ctx.now();
      await db.query('INSERT INTO ad_rules (id, org_id, campaign_id, whens, cents, days, dos, most_cents, by_id, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [newId('adRule', now.getTime()), m.orgId, campaign, rule.when, rule.cents, rule.days, rule.does, rule.mostCents, m.userId, now.toISOString()]);
      return reply.status(201).send({ ok: true, ...(await rules(m.orgId)) });
    });
    const one = async (id: string) => (await db.query<{ org_id: string }>('SELECT org_id FROM ad_rules WHERE id = $1', [id]))[0]?.org_id ?? 'none';
    app.put<{ Params: { id: string }; Body: { on?: unknown } }>('/v1/ads/rules/:id', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, await one(req.params.id));
      if (!m) return reply;
      // Whoever switches it on answers for what it raises.
      await db.query('UPDATE ad_rules SET is_on = $2, by_id = CASE WHEN $2 THEN $3 ELSE by_id END WHERE id = $1', [req.params.id, req.body?.on === true, m.userId]);
      return reply.send({ ok: true, ...(await rules(m.orgId)) });
    });
    app.delete<{ Params: { id: string } }>('/v1/ads/rules/:id', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, await one(req.params.id));
      if (!m) return reply;
      await db.query('DELETE FROM ad_rules WHERE id = $1', [req.params.id]);
      return reply.send({ ok: true, ...(await rules(m.orgId)) });
    });

    // ---- For every ad ----

    const always = async (org: string) => {
      const r = (await db.query<{ countries_out: string[]; avoid: string[]; privacy_url: string | null }>('SELECT countries_out, avoid, privacy_url FROM ad_always WHERE org_id = $1', [org]))[0];
      return { countriesOut: r?.countries_out ?? [], avoid: r?.avoid ?? [], privacyUrl: r?.privacy_url ?? null };
    };
    const topics = () => new Set((Object.keys(R.formats) as AdFormat[]).flatMap((f) => topicsOf(f)));
    app.get<{ Querystring: { org?: string } }>('/v1/ads/always', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      return m ? reply.send({ ok: true, always: await always(m.orgId) }) : reply;
    });
    app.put<{ Body: { org?: unknown; countriesOut?: unknown; avoid?: unknown; privacyUrl?: unknown } }>('/v1/ads/always', async (req, reply) => {
      const b = req.body ?? {};
      const m = await adRunner(ctx, req, reply, b.org);
      if (!m) return reply;
      const was = await always(m.orgId);
      const list = (v: unknown, was: string[], ok: (x: string) => boolean): string[] | null => (v === undefined ? was : Array.isArray(v) && v.length <= R.limits.countriesMax && v.every((x) => typeof x === 'string' && ok(x)) ? [...new Set(v as string[])] : null);
      const out = list(b.countriesOut, was.countriesOut, isCountryCode);
      if (!out) return fail(reply, 'invalid', 'Choose countries from the list.', { field: 'countriesOut' });
      const all = topics();
      const avoid = list(b.avoid, was.avoid, (x) => (adPlaces as readonly string[]).includes(x) || all.has(x));
      if (!avoid) return fail(reply, 'invalid', 'Choose YuhTopics and places from the list.', { field: 'avoid' });
      if (adPlaces.every((p) => avoid.includes(p))) return fail(reply, 'invalid', 'Keep at least one place, so your ads can show.', { field: 'avoid' });
      const page = b.privacyUrl === undefined ? was.privacyUrl : b.privacyUrl === null || b.privacyUrl === '' ? null : typeof b.privacyUrl === 'string' ? allowedUrl(cleanText(b.privacyUrl, 500)) : '';
      if (page !== null && !page?.startsWith('https:')) return fail(reply, 'invalid', 'Add the full address of your own privacy page, starting with https.', { field: 'privacy' });
      await db.query('INSERT INTO ad_always (org_id, countries_out, avoid, privacy_url) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id) DO UPDATE SET countries_out = $2, avoid = $3, privacy_url = $4', [m.orgId, out, avoid, page]);
      return reply.send({ ok: true, always: await always(m.orgId) });
    });

    // ---- Everyone who waits for an answer ----

    app.get<{ Querystring: { org?: string } }>('/v1/ads/inbox', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      if (!m) return reply;
      const rows = await db.query<{ id: string; ad_id: string; name: string; words: string; lang: string; answer: string | null; country: string | null; asked_at: string | Date; answered_at: string | Date | null; waits: boolean }>(
        `SELECT k.id, k.ad_id, a.name, k.words, k.lang, k.answer, k.country, k.asked_at, k.answered_at, ${askWaits} AS waits FROM ad_asks k JOIN ads a ON a.id = k.ad_id WHERE k.org_id = $1 AND a.state <> 'gone' ORDER BY ${askWaits} DESC, coalesce(k.last_at, k.asked_at) DESC, k.id LIMIT 100`, [m.orgId]);
      const lines = rows.length ? await db.query<{ id: string; ask_id: string; by_business: boolean; words: string; at: string | Date }>('SELECT id, ask_id, by_business, words, at FROM ad_ask_lines WHERE ask_id = ANY($1) ORDER BY at, id', [rows.map((r) => r.id)]) : [];
      const forms = await db.query<{ ad_id: string; name: string; n: string | number }>("SELECT a.id AS ad_id, a.name, count(*) AS n FROM ad_leads l JOIN ads a ON a.id = l.ad_id WHERE l.org_id = $1 AND a.state <> 'gone' GROUP BY a.id, a.name ORDER BY max(l.at) DESC", [m.orgId]);
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        talks: rows.map((r) => ({ id: r.id, adId: r.ad_id, ad: r.name, words: r.words, lang: r.lang, answer: r.answer, country: r.country, askedAt: new Date(r.asked_at).toISOString(), waits: r.waits, lines: lines.filter((l) => l.ask_id === r.id).map((l) => ({ id: l.id, business: l.by_business, words: l.words, at: new Date(l.at).toISOString() })) })),
        forms: forms.map((f) => ({ adId: f.ad_id, ad: f.name, count: Number(f.n) })),
      });
    });

    // ---- The results of every ad, to keep ----

    app.get<{ Querystring: { org?: string; from?: string; to?: string } }>('/v1/ads/file', async (req, reply) => {
      const m = await adRunner(ctx, req, reply, req.query.org);
      if (!m) return reply;
      const day = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
      const { from, to } = req.query;
      if (!day(from) || !day(to) || to < from || to > dayOf(ctx.now()) || Date.parse(to) - Date.parse(from) >= R.file.daysMost * 86_400_000) return fail(reply, 'invalid', 'Choose a first and a last day, up to a year.', { field: 'from' });
      type Row = { id: string; name: string; campaign: string | null; goal: AdGoal | null; format: AdFormat } & Record<'views' | 'clicks' | 'milli' | 'leads' | 'messages' | 'installs' | 'watched' | 'done' | 'sales' | 'places', string | number>;
      const rows = await db.query<Row>(
        `SELECT a.id, a.name, c.name AS campaign, c.goal, a.format, ${['views', 'clicks', 'milli', 'leads', 'messages', 'installs', 'watched', 'done', 'sales', 'places'].map((k) => `sum(d.${k}) AS ${k}`).join(', ')}
           FROM ad_days d JOIN ads a ON a.id = d.ad_id LEFT JOIN ad_campaigns c ON c.id = a.campaign_id WHERE a.org_id = $1 AND a.state <> 'gone' AND d.day BETWEEN $2::date AND $3::date GROUP BY a.id, a.name, c.name, c.goal, a.format ORDER BY sum(d.milli) DESC, a.name, a.id`, [m.orgId, from, to]);
      return reply.header('cache-control', 'private, no-store').send({
        ok: true,
        rows: rows.map((r) => {
          const what = resultOf(r.goal ?? 'traffic');
          return { id: r.id, name: r.name, campaign: r.campaign, format: r.format, goal: r.goal ?? 'traffic', views: Number(r.views), clicks: Number(r.clicks), spentCents: Math.round(Number(r.milli) / MILLI), results: what === 'sales' || what === 'places' ? few(Number(r[what])) : Number(r[what]) };
        }),
      });
    });
  };
}
