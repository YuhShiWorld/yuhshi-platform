/**
 * Days the world shares (registers/world-days.v1.json; Master Blueprint D3 and D6): a country's opening, and two cities
 * paired for a day. Which city someone knows is their own word and shown to nobody; no numbers and no ranking.
 */
import type { FastifyInstance } from 'fastify';
import { newId } from '@yuhshi/contracts';
import type { Db } from '@yuhshi/db';
import { isCountryCode } from '@yuhshi/geo';
import { cityName, isTodaySomewhere, openingsNow, twinTopic, worldDays as R } from '@yuhshi/registers/world-days';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';
import { notify } from './notifications';

const DAY = 86_400_000;
export type Twin = { id: string; a_city: string; a_country: string; b_city: string; b_country: string; day: string; state: 'waiting' | 'approved' | 'off'; made_by: string; decided_by: string | null };
const COLUMNS = "id, a_city, a_country, b_city, b_country, to_char(day, 'YYYY-MM-DD') AS day, state, made_by, decided_by";
const today = (now: Date) => now.toISOString().slice(0, 10);

/** The twin day someone may still join, when its date is today somewhere. */
export async function twinToday(db: Db, id: string, now: Date): Promise<Twin | null> {
  const t = (await db.query<Twin>(`SELECT ${COLUMNS} FROM twin_days WHERE id = $1 AND state = 'approved'`, [id]))[0];
  return t && isTodaySomewhere(t.day, now) ? t : null;
}

/** Once an hour: whoever lives in a country that has just opened is told once, as YuhShi said it would. */
export async function tellOpenings(ctx: AppContext, opened: Readonly<Record<string, string>> = R.opening.opened): Promise<number> {
  const now = ctx.now();
  let told = 0;
  for (const o of openingsNow(opened, today(now))) {
    const people = await ctx.db.query<{ id: string }>('SELECT id FROM users u WHERE country = $1 AND created_at < $2 AND NOT EXISTS (SELECT 1 FROM opening_told t WHERE t.user_id = u.id AND t.country = $1) ORDER BY id LIMIT 500', [o.country, `${o.on}T00:00:00.000Z`]);
    for (const p of people) {
      await ctx.db.transaction(async (tx) => {
        if (!(await tx.query('INSERT INTO opening_told (user_id, country, at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING user_id', [p.id, o.country, now.toISOString()])).length) return;
        await notify(tx, { userId: p.id, kind: 'country-open', subject: o.country, link: { country: o.country }, now });
        told++;
      });
    }
  }
  return told;
}

/** After a twin day, whoever still waits meets someone from the other city's country the usual way. */
export async function endTwinDays(ctx: AppContext): Promise<void> {
  const now = ctx.now();
  const waiting = await ctx.db.query<{ id: string; twin: string }>("SELECT id, twin FROM exchanges WHERE twin IS NOT NULL AND status = 'matching'");
  for (const x of waiting) {
    const [id, side] = x.twin.split(':') as [string, 'a' | 'b'];
    if (await twinToday(ctx.db, id, now)) continue;
    const t = (await ctx.db.query<Twin>(`SELECT ${COLUMNS} FROM twin_days WHERE id = $1`, [id]))[0];
    await ctx.db.query('UPDATE exchanges SET twin = NULL, wanted_country = CASE WHEN (SELECT country FROM users WHERE id = asker_id) = $2 THEN NULL ELSE $2 END WHERE id = $1', [x.id, t ? (side === 'a' ? t.b_country : t.a_country) : null]);
  }
}

export function worldDaysModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    app.get('/v1/world-days', async (req, reply) => {
      const me = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!me) return reply;
      const now = ctx.now();
      const rows = await ctx.db.query<Twin>(`SELECT ${COLUMNS} FROM twin_days WHERE state = 'approved' AND day BETWEEN $1 AND $2 ORDER BY day, id`, [today(new Date(now.getTime() - DAY)), today(new Date(now.getTime() + R.twin.showDaysBefore * DAY))]);
      const mine = await ctx.db.query<{ twin: string }>("SELECT twin FROM exchanges WHERE asker_id = $1 AND twin IS NOT NULL AND status <> 'ended'", [me]);
      return reply.send({
        ok: true, openings: openingsNow(R.opening.opened, today(now)),
        twins: rows.map((t) => ({ id: t.id, day: t.day, a: { city: t.a_city, country: t.a_country }, b: { city: t.b_city, country: t.b_country }, topic: twinTopic(t.a_city, t.b_city), mine: (mine.find((m) => m.twin.startsWith(`${t.id}:`))?.twin.split(':')[1] as 'a' | 'b' | undefined) ?? null })),
      });
    });

    // The Console: one person pairs two cities, another approves. Off at once, by anyone with the role.
    const board = async (me: string) => ({ ok: true, twins: (await ctx.db.query<Twin>(`SELECT ${COLUMNS} FROM twin_days ORDER BY (state = 'waiting') DESC, day DESC LIMIT 100`)).map((t) => ({ ...t, made_by: undefined, decided_by: undefined, mine: t.made_by === me, past: !isTodaySomewhere(t.day, ctx.now()) && t.day < today(ctx.now()) })) });
    app.get('/internal/v1/twin-days', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      return me ? reply.send(await board(me)) : reply;
    });
    app.post<{ Body: Record<string, unknown> }>('/internal/v1/twin-days', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const b = req.body ?? {};
      const [aCity, bCity] = [cityName(b.aCity), cityName(b.bCity)];
      if (!aCity) return fail(reply, 'invalid', 'Write the first city.', { field: 'aCity' });
      if (typeof b.aCountry !== 'string' || !isCountryCode(b.aCountry)) return fail(reply, 'invalid', 'Choose the first city’s country.', { field: 'aCountry' });
      if (!bCity) return fail(reply, 'invalid', 'Write the second city.', { field: 'bCity' });
      if (typeof b.bCountry !== 'string' || !isCountryCode(b.bCountry) || b.bCountry === b.aCountry) return fail(reply, 'invalid', 'Choose the second city’s country, a different one.', { field: 'bCountry' });
      const day = typeof b.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.day) && !Number.isNaN(Date.parse(b.day)) ? b.day : null;
      if (!day || day <= today(ctx.now())) return fail(reply, 'invalid', 'Choose a day after today.', { field: 'day' });
      if ((await ctx.db.query("SELECT 1 FROM twin_days WHERE day = $1 AND state <> 'off'", [day])).length) return fail(reply, 'conflict', 'There is a city twin day on this day already.', { field: 'day' });
      await ctx.db.query("INSERT INTO twin_days (id, a_city, a_country, b_city, b_country, day, state, made_by, made_at) VALUES ($1, $2, $3, $4, $5, $6, 'waiting', $7, $8)", [newId('event', ctx.now().getTime()), aCity, b.aCountry, bCity, b.bCountry, day, me, ctx.now().toISOString()]);
      return reply.send(await board(me));
    });
    app.post<{ Params: { id: string }; Body: { step?: unknown } }>('/internal/v1/twin-days/:id', async (req, reply) => {
      const me = await requireStaffRole(ctx, req, reply, 'content');
      if (!me) return reply;
      const t = (await ctx.db.query<Twin>(`SELECT ${COLUMNS} FROM twin_days WHERE id = $1`, [req.params.id]))[0];
      const step = req.body?.step;
      if (!t || (step !== 'approve' && step !== 'off') || t.state === 'off' || (step === 'approve' && t.state !== 'waiting')) return fail(reply, 'invalid', 'That isn’t possible now.');
      if (step === 'approve' && t.made_by === me) return fail(reply, 'forbidden', 'Someone else approves what you made.');
      await ctx.db.query('UPDATE twin_days SET state = $2, decided_by = $3, decided_at = $4 WHERE id = $1', [t.id, step === 'approve' ? 'approved' : 'off', me, ctx.now().toISOString()]);
      return reply.send(await board(me));
    });
  };
}
