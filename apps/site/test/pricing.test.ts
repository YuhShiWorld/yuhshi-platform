import { planPrices } from '@yuhshi/contracts';
import { planPriceCents } from '@yuhshi/registers/billing';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());
const load = async (answer: object | null) => {
  vi.resetModules();
  vi.stubEnv('YUHSHI_API_ORIGIN', answer ? 'https://api.example' : undefined as never);
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(answer), { status: 200 }));
  return import('../lib/pricing');
};

describe('the price pages', () => {
  it('without a country the approved prices, in dollars', async () => {
    const p = await (await load(null)).pricesFor('en', undefined);
    expect(p).toMatchObject({ country: null, band: 'A', currency: 'USD', dollars: false });
    expect(p.say(planPrices.pass.plus.monthly)).toBe('$9.99');
    expect(p.to('yuhpass')).toBe('/en/pricing/personal');
  });
  it('for a country its price level and its own money, like the checkout', async () => {
    const p = await (await load({ ok: true, currency: 'NGN', rate: 1500 })).pricesFor('en', 'ng');
    expect(p.country).toBe('NG');
    expect(p.band).not.toBe('A');
    const cents = planPriceCents({ tier: 'plus', period: 'monthly' }, p.band);
    expect(cents).toBeLessThan(999);
    expect(p.say(cents).replace(/[^\d]/g, '')).toMatch(new RegExp(`^${String(Math.round((cents / 100) * 1500)).slice(0, 3)}`));
    expect(p.to('yuhorg')).toBe('/en/pricing/business?country=ng');
  });
  it('says dollars where there is no fresh rate, and nothing for a country that doesn’t exist', async () => {
    expect(await (await load(null)).pricesFor('en', 'GH')).toMatchObject({ country: 'GH', currency: 'USD', dollars: true });
    for (const x of ['ZZ', 'usa', '<b>']) expect((await (await load(null)).pricesFor('en', x)).country).toBeNull();
  });
  it('never promises to save more than a year really does', async () => {
    const { yearSaves } = await load(null);
    expect(yearSaves(999, 7999)).toBe(0.33);
  });
});
