import type { FastifyInstance } from 'fastify';
import type { CountryAvailability } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { countryPack } from '@yuhshi/registers';
import { requireUser } from '../auth';
import { fail, type AppContext } from '../server';
import { guardSwitches, offFor } from '../switches';
import { switches } from '@yuhshi/registers/switches';

/** Platform module: health and country availability (E1, G4). */
export function platformModule(ctx: AppContext) {
  const platform = async (app: FastifyInstance) => {
    // In front of every route of every module (registers/switches.v1.json): this one is registered first.
    guardSwitches(ctx, app);

    app.get('/health', async () => {
      await ctx.db.query('SELECT 1');
      return { ok: true };
    });

    app.get<{ Params: { code: string } }>('/v1/countries/:code', async (req, reply) => {
      const code = req.params.code.toUpperCase();
      if (!isCountryCode(code)) return fail(reply, 'notFound', 'We could not find that country.');
      const pack = countryPack(code);
      // Unavailable by law only when the lawyer has confirmed it; money only where open (G4, S4).
      const status = pack.status === 'unavailableByLaw' && !pack.legalConfirmed ? 'notOpenYet' : (pack.status as CountryAvailability['status']);
      const availability: CountryAvailability = { country: code, status, moneyAllowed: status === 'open' && pack.moneyAllowed, limits: pack.limits };
      return { ok: true, ...availability };
    });

    // What isn't open where this person is, so the app can say so before they try.
    app.get('/v1/closed', async (req, reply) => {
      const userId = await requireUser(ctx.db, ctx.now(), req, reply);
      if (!userId) return reply;
      const country = (await ctx.db.query<{ country: string | null }>('SELECT country FROM users WHERE id = $1', [userId]))[0]?.country ?? null;
      return reply.send({ ok: true, closed: (await offFor(ctx, switches.features, country)).map((f) => f.id) });
    });
  };
  // Fastify keeps a module's hooks to itself; this asks for them to count for the whole server.
  return Object.assign(platform, { [Symbol.for('skip-override')]: true });
}
