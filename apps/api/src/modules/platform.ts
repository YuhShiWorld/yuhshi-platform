import type { FastifyInstance } from 'fastify';
import type { CountryAvailability } from '@yuhshi/contracts';
import { isCountryCode } from '@yuhshi/geo';
import { fail, type AppContext } from '../server';

/** Countries opened through the launch gate (S4). None yet: Yuhshi is pre-launch. Moves to country packs (W1 next). */
const openCountries = new Set<string>();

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
      const open = openCountries.has(code);
      const availability: CountryAvailability = { country: code, status: open ? 'open' : 'notOpenYet', moneyAllowed: open, limits: [] };
      return { ok: true, ...availability };
    });
  };
}
