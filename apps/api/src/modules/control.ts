import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { isCountryCode } from '@yuhshi/geo';
import { control as R, isCostThing } from '@yuhshi/registers/control';
import { costsIn, EVERYWHERE, growthIn, moneyIn, monthOf, safetyIn, sweepControl, useIn, type CountryCost } from '../control';
import { flushMeter } from '../meter';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/** The staff page with growth, costs and safety (registers/control.v1.json). Totals only: a country with few people is shown together with others like it. */
export function controlModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    const { db } = ctx;
    async function look(id: unknown, reply: FastifyReply) {
      const now = ctx.now();
      const m = monthOf(id, now);
      if (!m) return fail(reply, 'invalid', 'Choose a month.', { field: 'month' });
      await flushMeter(ctx);
      const [growth, use, money, safety, c] = [await growthIn(db, m, now), await useIn(db, m), await moneyIn(db, m, ctx.environment), await safetyIn(db, m, now), await costsIn(db, m)];
      const newHere = new Map((await db.query<{ country: string; n: string }>('SELECT country, count(*) AS n FROM users WHERE country IS NOT NULL AND created_at >= $1::date AND created_at < $2::date GROUP BY 1', [m.from, m.to])).map((r) => [r.country, Number(r.n)]));
      const few = c.countries.filter((x) => x.people < R.few);
      const seen = c.countries.filter((x) => x.people >= R.few);
      const row = (x: CountryCost) => ({ country: x.country, people: x.people, free: x.free, joined: newHere.get(x.country) ?? 0, incomeMinor: money.byCountry.get(x.country) ?? 0, costs: x.costs, usd: x.usd, each: x.each, budget: x.budget, budgetEach: x.eachBudget, own: x.own, state: x.state, step: m.now ? x.step : 0 });
      const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
      const steps = await db.query<{ what: string; about: string; usd: string; note: string | null; name: string | null; at: string | Date }>(
        `SELECT * FROM (
           SELECT 'price' AS what, p.thing AS about, p.usd, p.note, u.display_name AS name, p.at FROM control_prices p JOIN users u ON u.id = p.by_id
           UNION ALL SELECT 'budget', b.place, b.usd, b.note, u.display_name, b.at FROM control_budgets b JOIN users u ON u.id = b.by_id
           UNION ALL SELECT 'bill', b.name, b.usd_minor / 100.0, NULL, u.display_name, b.at FROM control_bills b JOIN users u ON u.id = b.by_id
           UNION ALL SELECT 'bill-out', b.name, b.usd_minor / 100.0, NULL, u.display_name, b.removed_at FROM control_bills b JOIN users u ON u.id = b.removed_by WHERE b.removed_at IS NOT NULL
         ) s ORDER BY at DESC LIMIT 30`);
      return reply.send({
        ok: true, month: m.id, isNow: m.now, day: m.now ? now.getUTCDate() : m.days, days: m.days, test: ctx.environment === 'test',
        growth, use, safety,
        money: { minor: money.minor, byKind: money.byKind, bills: money.bills, billsMinor: money.billsMinor },
        costs: {
          prices: R.things.map((t) => ({ id: t.id, ...c.prices[t.id as keyof typeof c.prices] })),
          freeUsd: c.countries.reduce((a, x) => a + x.usd, 0), paidUsd: sum(c.paid), sharedUsd: sum(c.shared), freePeople: c.countries.reduce((a, x) => a + x.free, 0),
          byThing: R.things.map((t) => ({ id: t.id, usd: c.countries.reduce((a, x) => a + x.costs[t.id as keyof typeof x.costs], 0) })),
          budgetEach: c.budgetForAll,
          countries: seen.map(row),
          few: few.length ? { countries: few.length, people: few.reduce((a, x) => a + x.people, 0), usd: few.reduce((a, x) => a + x.usd, 0) } : null,
        },
        steps: steps.map((s) => ({ what: s.what, about: s.about, usd: Number(s.usd), note: s.note, by: s.name, at: new Date(s.at).toISOString() })),
      });
    }
    const noteOf = (v: unknown): string | null => (typeof v === 'string' && v.trim().length >= R.limits.noteMin ? v.trim().slice(0, R.limits.note) : null);
    const usdOf = (v: unknown, most: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= most ? v : null);
    const staff = (req: Parameters<typeof requireStaffRole>[1], reply: FastifyReply) => requireStaffRole(ctx, req, reply, R.role);

    app.get<{ Querystring: { month?: string } }>('/internal/v1/control', async (req, reply) => ((await staff(req, reply)) ? look(req.query.month, reply) : reply));

    app.post<{ Body: { thing?: unknown; usd?: unknown; note?: unknown; month?: unknown } }>('/internal/v1/control/prices', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const { thing } = req.body ?? {};
      const usd = usdOf(req.body?.usd, R.limits.usdMax);
      const note = noteOf(req.body?.note);
      if (!isCostThing(thing)) return fail(reply, 'invalid', 'Choose what the price is for.', { field: 'thing' });
      if (usd === null) return fail(reply, 'invalid', 'Write the price in US dollars, as a number.', { field: 'usd' });
      if (!note) return fail(reply, 'invalid', 'Say where the price is from, such as the bill and its date.', { field: 'note' });
      await db.query('INSERT INTO control_prices (thing, usd, note, by_id, at) VALUES ($1, $2, $3, $4, $5)', [thing, usd, note, me, ctx.now().toISOString()]);
      await sweepControl(ctx);
      return look(req.body.month, reply);
    });
    app.post<{ Body: { place?: unknown; usd?: unknown; note?: unknown; month?: unknown } }>('/internal/v1/control/budgets', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const { place } = req.body ?? {};
      const usd = usdOf(req.body?.usd, R.limits.usdMax);
      const note = noteOf(req.body?.note);
      if (typeof place !== 'string' || (place !== EVERYWHERE && !isCountryCode(place))) return fail(reply, 'invalid', 'Choose a country, or every country.', { field: 'place' });
      if (usd === null) return fail(reply, 'invalid', 'Write the budget in US dollars, as a number.', { field: 'usd' });
      if (!note) return fail(reply, 'invalid', 'Say why. The other staff read this.', { field: 'note' });
      await db.query('INSERT INTO control_budgets (place, usd, note, by_id, at) VALUES ($1, $2, $3, $4, $5)', [place, usd, note, me, ctx.now().toISOString()]);
      await sweepControl(ctx);
      return look(req.body.month, reply);
    });
    app.post<{ Body: { name?: unknown; usd?: unknown; month?: unknown } }>('/internal/v1/control/bills', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const m = monthOf(req.body?.month, ctx.now());
      const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
      const usd = usdOf(req.body?.usd, R.limits.billUsdMax);
      if (!m) return fail(reply, 'invalid', 'Choose a month.', { field: 'month' });
      if (!name) return fail(reply, 'invalid', 'Write whose bill it is.', { field: 'name' });
      if (!usd || Math.round(usd * 100) < 1) return fail(reply, 'invalid', 'Write the amount in US dollars, as a number.', { field: 'usd' });
      await db.query('INSERT INTO control_bills (id, month, name, usd_minor, by_id, at) VALUES ($1, $2, $3, $4, $5, $6)', [randomUUID(), m.from, name, Math.round(usd * 100), me, ctx.now().toISOString()]);
      return look(m.id, reply);
    });
    app.delete<{ Params: { id: string } }>('/internal/v1/control/bills/:id', async (req, reply) => {
      const me = await staff(req, reply);
      if (!me) return reply;
      const b = (await db.query<{ m: string }>("UPDATE control_bills SET removed_at = $2, removed_by = $3 WHERE id = $1 AND removed_at IS NULL RETURNING to_char(month, 'YYYY-MM') AS m", [req.params.id, ctx.now().toISOString(), me]))[0];
      return b ? look(b.m, reply) : fail(reply, 'notFound', 'This bill was already taken out.');
    });
  };
}
