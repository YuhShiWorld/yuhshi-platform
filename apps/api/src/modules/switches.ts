import type { FastifyInstance, FastifyReply } from 'fastify';
import { isCountryCode } from '@yuhshi/geo';
import { EVERYWHERE, switches } from '@yuhshi/registers/switches';
import { missingBefore, switchedPartners, switchesOf, switchFor } from '../switches';
import { fail, type AppContext } from '../server';
import { requireStaffRole } from '../staff';

/**
 * The Console's switches (registers/switches.v1.json): a feature on or off, everywhere or in one place. Off is at once.
 * On needs a second staff member where money and people are real; in test mode one is enough. Every step is logged.
 */
const iso = (d: string | Date) => new Date(d).toISOString();

export function switchesModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
    async function look(staffId: string) {
      const set = await ctx.db.query<{ feature: string; place: string; is_on: boolean }>('SELECT feature, place, is_on FROM feature_switches ORDER BY place');
      const asks = await ctx.db.query<{ feature: string; place: string; asked_by: string; asked_at: string | Date }>('SELECT feature, place, asked_by, asked_at FROM feature_switch_asks ORDER BY asked_at');
      const steps = await ctx.db.query<{ feature: string; place: string; step: string; name: string | null; note: string | null; at: string | Date }>(
        'SELECT s.feature, s.place, s.step, u.display_name AS name, s.note, s.at FROM feature_switch_steps s JOIN users u ON u.id = s.by_id ORDER BY s.id DESC LIMIT 400',
      );
      return {
        ok: true,
        oneIsEnough: ctx.environment === 'test',
        coming: switches.coming.names,
        features: [
          ...switches.features.map((f) => ({ id: f.id, name: f.name, what: f.what, places: f.places, on: ctx.environment === 'live' ? f.on : true, partner: false, needs: f.needs, missing: missingBefore(ctx, f) })),
          ...switchedPartners.map((c) => ({ ...switchFor(`partner:${c.id}`)!, what: c.roles.join(','), partner: true, missing: [] as string[] })),
        ].map((f) => ({
          ...f,
          set: set.filter((s) => s.feature === f.id).map((s) => ({ place: s.place, on: s.is_on })),
          asks: asks.filter((a) => a.feature === f.id).map((a) => ({ place: a.place, at: iso(a.asked_at), mine: a.asked_by === staffId })),
          steps: steps.filter((s) => s.feature === f.id).slice(0, 20).map((s) => ({ place: s.place, step: s.step, by: s.name, note: s.note, at: iso(s.at) })),
        })),
      };
    }
    const target = (body: { feature?: unknown; place?: unknown } | undefined, reply: FastifyReply): { feature: string; place: string } | null => {
      const f = switchFor(body?.feature);
      const place = body?.place;
      if (!f || typeof place !== 'string' || (place !== EVERYWHERE && (!f.places || !isCountryCode(place)))) {
        void fail(reply, 'invalid', 'Choose a feature and a place.');
        return null;
      }
      return { feature: f.id, place };
    };

    app.get('/internal/v1/switches', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, switches.role);
      return staffId ? reply.send(await look(staffId)) : reply;
    });

    app.post<{ Body: { feature?: unknown; place?: unknown; on?: unknown; note?: unknown } }>('/internal/v1/switches', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, switches.role);
      if (!staffId) return reply;
      const t = target(req.body, reply);
      if (!t) return reply;
      const on = req.body.on === true;
      const f = switchFor(t.feature)!;
      // One country at a time: "everywhere" only lifts a stop, and every country keeps its own switch.
      const lifts = on && t.place === EVERYWHERE && !f.on;
      if (lifts && !(await switchesOf(ctx.db, f.id)).has(EVERYWHERE)) return fail(reply, 'invalid', `${f.name} opens one country at a time. Choose a country.`);
      const missing = on && !lifts ? missingBefore(ctx, f) : [];
      if (missing.length) return fail(reply, 'conflict', `This can’t be switched on yet. Still missing: ${missing.join('; ')}.`);
      const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 300) || null : null;
      if (!on && !note) return fail(reply, 'invalid', 'Say why it is switched off. The other staff read this.', { field: 'note' });
      if (on && !lifts && f.needs === 'counsel' && ctx.environment === 'live' && !note) return fail(reply, 'invalid', 'Say which lawyer cleared it for this country, and when.', { field: 'note' });
      const at = ctx.now().toISOString();
      const done = await ctx.db.transaction(async (tx) => {
        const step = (s: string) => tx.query('INSERT INTO feature_switch_steps (feature, place, step, by_id, note, at) VALUES ($1, $2, $3, $4, $5, $6)', [t.feature, t.place, s, staffId, note, at]);
        const set = async (v: boolean) => {
          if (v && lifts) await tx.query('DELETE FROM feature_switches WHERE feature = $1 AND place = $2', [t.feature, t.place]);
          else await tx.query('INSERT INTO feature_switches (feature, place, is_on, changed_at) VALUES ($1, $2, $3, $4) ON CONFLICT (feature, place) DO UPDATE SET is_on = $3, changed_at = $4', [t.feature, t.place, v, at]);
          await tx.query('DELETE FROM feature_switch_asks WHERE feature = $1 AND place = $2', [t.feature, t.place]);
          await step(v ? 'on' : 'off');
        };
        if (!on) return set(false);
        if (ctx.environment === 'test') return set(true);
        const asked = (await tx.query<{ asked_by: string }>('SELECT asked_by FROM feature_switch_asks WHERE feature = $1 AND place = $2 FOR UPDATE', [t.feature, t.place]))[0];
        if (asked && asked.asked_by !== staffId) return set(true);
        if (asked) return 'waiting' as const;
        const added = await tx.query('INSERT INTO feature_switch_asks (feature, place, asked_by, asked_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING feature', [t.feature, t.place, staffId, at]);
        if (added.length) await step('asked');
        return undefined;
      });
      if (done === 'waiting') return fail(reply, 'conflict', 'You asked for this already. A second staff member has to agree.');
      return reply.send(await look(staffId));
    });

    // The one who asked takes it back, or another says no.
    app.post<{ Body: { feature?: unknown; place?: unknown } }>('/internal/v1/switches/take-back', async (req, reply) => {
      const staffId = await requireStaffRole(ctx, req, reply, switches.role);
      if (!staffId) return reply;
      const t = target(req.body, reply);
      if (!t) return reply;
      await ctx.db.transaction(async (tx) => {
        const gone = await tx.query('DELETE FROM feature_switch_asks WHERE feature = $1 AND place = $2 RETURNING feature', [t.feature, t.place]);
        if (gone.length) await tx.query("INSERT INTO feature_switch_steps (feature, place, step, by_id, at) VALUES ($1, $2, 'taken-back', $3, $4)", [t.feature, t.place, staffId, ctx.now().toISOString()]);
      });
      return reply.send(await look(staffId));
    });
  };
}
