/** YuhStore's rules in one place (registers/store.v1.json; yuhstoreRules in @yuhshi/contracts). */
import { describe, expect, it } from 'vitest';
import { ecosystemPrices, yuhstoreRules } from '@yuhshi/contracts';
import { priceIn } from '../src/market';
import { appKept, appPriceIn, appPriceProblem, appScore, openKinds, readUses, safeAddress, starsOf, store, usesFor } from '../src/store';

describe('YuhStore', () => {
  it('has no way to ask for what is never reachable', () => {
    const uses = store.uses.map((u) => u.id);
    for (const never of yuhstoreRules.neverReachable) expect(uses).not.toContain(never);
    expect(usesFor('mini-app')).not.toContain('market-sales');
    expect(readUses('mini-app', ['name', 'messages'])).toBeNull();
    expect(readUses('mini-app', ['save', 'name'])).toEqual(['name', 'save']);
    expect(openKinds).toEqual(['mini-app', 'connected-app']);
  });
  it('gives a mini app no network of any kind', () => {
    expect(store.miniApp.policy).toContain("default-src 'none'");
    expect(store.miniApp.policy).toContain("connect-src 'none'");
    expect(store.miniApp.policy).not.toMatch(/https?:|\*|'self'|unsafe-eval/);
  });
  it('keeps 90% for developers from the first sale, in whole cents', () => {
    expect(ecosystemPrices.dev.appSales.sharePercent).toBe(10);
    expect(appKept(999)).toBe(899);
  });
  it('lets a developer ask less for a place, never more than its band', () => {
    expect(appPriceProblem({ amount: 999, way: 'once', bands: { D: priceIn(999, 'D') } })).toBeNull();
    expect(appPriceProblem({ amount: 999, way: 'once', bands: { D: priceIn(999, 'D') + 1 } })).toBe('band');
    expect(appPriceIn({ amount: 999, way: 'once', bands: { C: 150 } }, 'C')).toBe(150);
    expect(appPriceIn({ amount: 999, way: 'once' }, 'A')).toBe(999);
    expect([{}, { free: true, amount: 100 }, { amount: 99 }, { amount: 98, way: 'once' }, { amount: 50001, way: 'once' }, { amount: 99, way: 'once', trialDays: 5 }].map((p) => appPriceProblem(p as never))).toEqual(['none', 'both', 'way', 'low', 'high', 'trial']);
  });
  it('shows stars only from enough reviews, and orders by language first, never by price', () => {
    expect(starsOf(45, 9)).toBeNull();
    expect(starsOf(46, 10)).toBe(4.6);
    const me = { languages: ['fr'], lite: true };
    expect(appScore({ languages: ['fr'], lite: false, stars: null }, me)).toBeGreaterThan(appScore({ languages: ['en'], lite: true, stars: 5 }, me));
  });
  it('opens and returns only to plain https addresses that aren’t YuhShi’s own', () => {
    expect(safeAddress('https://tutorbridge.com/back?x=1')).toBe('https://tutorbridge.com/back?x=1');
    for (const bad of ['http://a.com', 'https://yuhshi.com/', 'https://x.yuhshi.com/', 'https://10.0.0.1/', 'https://[::1]/', 'https://a.com:8443/', 'https://u:p@a.com/', 'https://a.com/#x', 'https://a.internal/', 'data:text/html,x', '', null]) expect(safeAddress(bad), String(bad)).toBeNull();
  });
});
