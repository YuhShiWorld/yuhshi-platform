import type { FastifyInstance } from 'fastify';
import type { CountryAvailability } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { countryPack } from '@yuhshi/registers';
import { fail, type AppContext } from '../server';

/** Platform module: health and country availability (E1, G4). */
export function platformModule(ctx: AppContext) {
  return async (app: FastifyInstance) => {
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
  };
}
