import { describe, expect, it } from 'vitest';
import {
  appendEvent, apiError, bandPriceUsd, canMove, canonicalJson, compareOutbox, deviceMayEmit, eventCatalog,
  idTime, isBalanced, liveHoursFor, liveRules, planPrices, planNames, planAllowances, pointsCashable, ecosystemPrices, ecosystemNames, yuhstoreRules, isId, maySyncNow, money, newId, retryDelayMs, syncPriorities, syncStates, ulid, verifyChain,
  type EventEnvelope, type OutboxOperation,
} from '../src/index';

describe('ids', () => {
  it('makes sortable prefixed IDs and reads their time', () => {
    const a = newId('user', 1_700_000_000_000);
    expect(isId(a, 'user')).toBe(true);
    expect(isId(a, 'exchange')).toBe(false);
    expect(idTime(a)).toBe(1_700_000_000_000);
    expect(ulid(1, new Uint8Array(10)) < ulid(2, new Uint8Array(10))).toBe(true);
  });
  it('counts up within one millisecond, so records written together keep their order', () => {
    const t = 1_700_000_000_123;
    const ids = Array.from({ length: 50 }, () => newId('points', t));
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(50);
  });
  it('rejects malformed IDs', () => {
    expect(isId('usr_lowercase', 'user')).toBe(false);
    expect(isId('usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W_x', 'user')).toBe(false);
  });
});

describe('event log', () => {
  const actor = { kind: 'user' as const, id: 'usr_01JD3Z8K7Q2M4N5P6R7S8T9V0W' };
  const base = { actor, subject: 'xch_01JD3Z8K7Q2M4N5P6R7S8T9V0W', occurredAt: '2026-11-27T10:00:00.000Z' };
  function chain(): EventEnvelope[] {
    const e1 = appendEvent(undefined, { ...base, id: 'evt_1', type: 'exchange.requested', payload: { mode: 'audio' } });
    const e2 = appendEvent(e1, { ...base, id: 'evt_2', type: 'exchange.accepted', payload: {} });
    const e3 = appendEvent(e2, { ...base, id: 'evt_3', type: 'exchange.completed', actor: { kind: 'server', id: 'core' }, payload: { seconds: 60 } });
    return [e1, e2, e3];
  }
  it('hashes canonically regardless of key order', () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe('{"a":[1,{"c":3,"d":2}],"b":1}');
  });
  it('links each event to the one before', () => {
    const [e1, e2] = chain();
    expect(e1!.seq).toBe(1);
    expect(e1!.prevHash).toBe('0'.repeat(64));
    expect(e2!.prevHash).toBe(e1!.hash);
    expect(verifyChain(chain())).toEqual([]);
  });
  it('detects a quiet change', () => {
    const events = chain();
    events[1] = { ...events[1]!, payload: { sneaky: true } };
    expect(verifyChain(events)).toEqual([{ seq: 2, problem: 'hash-mismatch' }]);
  });
  it('detects a removed event', () => {
    const [e1, , e3] = chain();
    expect(verifyChain([e1!, e3!]).map((p) => p.problem)).toEqual(['broken-link', 'bad-sequence']);
  });
  it('lets devices send only device events; money and safety decisions are server-only', () => {
    expect(deviceMayEmit('report.filed')).toBe(true);
    for (const t of ['stamp.awarded', 'moderation.decided', 'payment.confirmed', 'ledger.posted', 'payout.sent', 'exchange.completed']) {
      expect(deviceMayEmit(t)).toBe(false);
    }
    expect(deviceMayEmit('made.up')).toBe(false);
    for (const t of ['age.check_passed', 'age.signal_recorded', 'username.claimed', 'username.changed', 'exchange.media_expired']) {
      expect(deviceMayEmit(t)).toBe(false);
    }
    for (const spec of Object.values(eventCatalog)) if (spec.module === 'money') expect(spec.origin).toBe('server');
  });
});

describe('sync', () => {
  it('has exactly the six postcard statuses', () => {
    expect([...syncStates].sort()).toEqual(['delivered', 'failed', 'needs-attention', 'on-its-way', 'saved-locally', 'submitted']);
  });
  it('never jumps to delivered without the server', () => {
    expect(canMove('saved-locally', 'delivered')).toBe(false);
    expect(canMove('submitted', 'delivered')).toBe(true);
  });
  it('sends safety first, then oldest first', () => {
    const op = (priority: OutboxOperation['priority'], createdAt: string): OutboxOperation => ({ opId: `op_${createdAt}`, kind: 'x', priority, payload: {}, createdAt, attempts: 0, state: 'saved-locally' });
    const q = [op('media', '1'), op('safety', '3'), op('essential', '2'), op('safety', '1')].sort(compareOutbox);
    expect(q.map((o) => `${o.priority}${o.createdAt}`)).toEqual(['safety1', 'safety3', 'essential2', 'media1']);
    expect(syncPriorities[0]).toBe('safety');
  });
  it('backs off with a ceiling and holds media on weak connections', () => {
    expect(retryDelayMs(1)).toBe(2000);
    expect(retryDelayMs(50)).toBe(900000);
    expect(maySyncNow('media', 'weak')).toBe(false);
    expect(maySyncNow('safety', 'weak')).toBe(true);
    expect(maySyncNow('safety', 'offline')).toBe(false);
  });
});

describe('money', () => {
  it('uses whole minor units in USD by default', () => {
    expect(money(599)).toEqual({ minor: 599, currency: 'USD' });
    expect(() => money(5.99)).toThrow();
  });
  it('prices bands from the USD base', () => {
    expect(bandPriceUsd(599, 'A').minor).toBe(599);
    expect(bandPriceUsd(599, 'B').minor).toBe(359);
    expect(bandPriceUsd(599, 'C').minor).toBe(209);
    expect(bandPriceUsd(599, 'D').minor).toBe(119);
  });
  it('accepts only balanced postings', () => {
    expect(isBalanced([{ account: 'provider:escrow', amount: money(1000) }, { account: 'user:x:wallet', amount: money(-900) }, { account: 'yuhshi:fees', amount: money(-100) }])).toBe(true);
    expect(isBalanced([{ account: 'a', amount: money(1000) }, { account: 'b', amount: money(-999) }])).toBe(false);
    expect(isBalanced([{ account: 'a', amount: money(1000) }])).toBe(false);
  });
});

describe('plan prices', () => {
  it('match the locked Band A prices', () => {
    expect(planPrices.pass.plus).toEqual({ monthly: 999, yearly: 7999 });
    expect(planPrices.pass.pro).toEqual({ monthly: 2499, yearly: 19999 });
    expect(planPrices.pass.max).toEqual({ monthly: 3499, yearly: 27999 });
    expect(planPrices.pass.fam).toEqual({ monthly: 4999, yearly: 39999, seats: 5 });
    expect(planPrices.pass.life).toEqual({ once: 99900, founders: 49900, foundersLimit: 10000 });
    expect(planPrices.org.team.perSeatMonthly).toBe(2500);
    expect(planPrices.org.business.perSeatMonthly).toBe(3900);
  });
});

describe('api', () => {
  it('builds plain errors with retry hints', () => {
    expect(apiError('rateLimited', 'Too many tries. Wait a minute.', { retryAfter: 60 })).toEqual({ ok: false, code: 'rateLimited', message: 'Too many tries. Wait a minute.', retryable: true, retryAfter: 60 });
    expect(apiError('invalid', 'Enter an email.', { field: 'email' }).retryable).toBe(false);
    expect(apiError('unavailableByLaw', 'Not available in your country.').code).toBe('unavailableByLaw');
  });
});

describe('giving (L25)', () => {
  it('gift and payout events are written by the server only', async () => {
    const { eventCatalog } = await import('../src/events');
    const names = Object.keys(eventCatalog).filter((n) => n.startsWith('gift.') || ['payout.requested', 'payout.paid', 'payout.failed'].includes(n));
    expect(names.sort()).toEqual(['gift.converted', 'gift.given', 'gift.held', 'gift.purchased', 'gift.ready', 'gift.returned', 'gift.reversed', 'payout.failed', 'payout.paid', 'payout.requested']);
    for (const n of names) expect(eventCatalog[n as keyof typeof eventCatalog].origin, n).toBe('server');
  });

  it('85/15 always adds up exactly, store fees never come out of either share', async () => {
    const { splitGiftValue, inAppGiftPrice } = await import('../src/gifts');
    const { money } = await import('../src/money');
    for (const minor of [0, 1, 10, 25, 50, 99, 150, 10000, 12345]) {
      const { recipient, yuhshi } = splitGiftValue(money(minor));
      expect(recipient.minor + yuhshi.minor).toBe(minor);
    }
    expect(splitGiftValue(money(100)).recipient.minor).toBe(85);
    expect(inAppGiftPrice(money(100), 0.3).minor).toBe(143);
    expect(() => splitGiftValue(money(-1))).toThrow();
  });

  it('gifts are never allowed in exchanges, chats, messages or games', async () => {
    const { giftPlaces, giftNeverIn, isGiftPlace } = await import('../src/gifts');
    for (const p of giftNeverIn) expect(isGiftPlace(p)).toBe(false);
    expect(giftPlaces).toContain('live');
    // G-YuhGo takes gifts; two-person YuhGo and YuhHop never do (owner, 2026-12-08 and 2026-12-16).
    expect(isGiftPlace('group-call')).toBe(true);
    expect(isGiftPlace('yuhgo')).toBe(false);
    expect(isGiftPlace('yuhhop')).toBe(false);
  });

  it('nobody keeps more than 90%; less where YuhShi does more (owner, 2026-12-17: "Prices accepted")', async () => {
    const { creatorShares, ecosystemPrices } = await import('../src/money');
    const all = [...Object.values(creatorShares.market), ...Object.values(creatorShares.work), creatorShares.explore, creatorShares.eventTickets, creatorShares.storeApps];
    for (const share of all) expect(share).toBeLessThanOrEqual(creatorShares.ceiling);
    expect(creatorShares.ceiling).toBe(0.9);
    expect(creatorShares.market).toEqual({ digitalFiles: 0.9, learnOwnLink: 0.9, monthlyPacks: 0.88, learnThroughYuhshi: 0.85, studioLicence: 0.85 });
    expect(creatorShares.work).toEqual({ free: 0.87, plus: 0.88, pro: 0.89, max: 0.9, fam: 0.9, life: 0.9, team: 0.9, business: 0.9 });
    expect([creatorShares.explore, creatorShares.eventTickets, creatorShares.storeApps]).toEqual([0.85, 0.9, 0.9]);
    expect(1 - ecosystemPrices.dev.appSales.sharePercent / 100).toBe(creatorShares.storeApps);
    // Gifts stay within the same ceiling.
    const { points } = await import('../../registers/src/points');
    for (const share of Object.values(points.gifts.receiverShare)) expect(share).toBeLessThanOrEqual(creatorShares.ceiling);
  });
});

describe('plans, 2026-12-08 (owner)', () => {
  const tiers = ['plus', 'pro', 'max', 'fam'] as const;
  it('yearly is 8 months\' price, rounded to .99 (about 4 months free) on every tier', () => {
    for (const t of tiers) {
      const p = planPrices.pass[t];
      expect(p.yearly % 100, t).toBe(99);
      expect(Math.abs(p.yearly - p.monthly * 8), t).toBeLessThan(100);
    }
  });
  it('YuhOrg Team can never be a cheaper way to one person\'s Max: at least 2 seats cost more than YuhPass Max', () => {
    expect(planPrices.org.team.perSeatMonthly * planPrices.org.team.minSeats).toBeGreaterThan(planPrices.pass.max.monthly);
    expect(planPrices.org.business.perSeatMonthly).toBeGreaterThan(planPrices.org.team.perSeatMonthly);
  });
  it('each tier costs more than the one before; Fam stays far below 5 Max plans', () => {
    const m = tiers.map((t) => planPrices.pass[t].monthly);
    for (let i = 1; i < m.length; i++) expect(m[i]).toBeGreaterThan(m[i - 1]!);
    expect(planPrices.pass.fam.monthly).toBeLessThan(planPrices.pass.max.monthly * 2);
    expect(planPrices.pass.life.founders).toBeLessThan(planPrices.pass.life.once);
  });
  it('names follow family + tier', () => {
    for (const n of Object.values(planNames.pass)) expect(n).toMatch(/^YuhPass [A-Z][a-z]+$/);
    for (const n of Object.values(planNames.org)) expect(n).toMatch(/^YuhOrg [A-Z][a-z]+$/);
    for (const n of Object.values(planNames.addon)) expect(n).toMatch(/^YuhAddon /);
    expect(planNames.addon.giftPass).toBe('YuhAddon Gift Pass');
    expect(planNames.addon.liveHours).toBe('YuhAddon YuhPub Hours');
  });
  it('bonus points never become cash, and Life carries no monthly points', () => {
    expect(pointsCashable('gift-paid')).toBe(true);
    for (const s of ['gift-from-bonus', 'bonus', 'passport-milestone', 'mission'] as const) expect(pointsCashable(s), s).toBe(false);
    expect(planAllowances.life.bonusPoints).toBe(0);
    expect(planAllowances.fam.storageShared).toBe(true);
    expect(planAllowances.plus.liveHours).toBe(10);
    expect(planAllowances.pro.liveHours).toBe(30);
    expect(planAllowances.max.liveHours).toBe(40);
    expect(planAllowances.life.liveHours).toBe(10);
  });
  it('Live covers its cost in every band at full use (Unit Economics Model, 2026-12-08)', () => {
    // Cost per Live hour, phone-sent, 20 viewers, Data Saver default: about US$0.60. Store fee 15%. Tier costs from the model.
    const hourCost = 0.6;
    const tierCost = { plus: 0.45, pro: 0.8, max: 2.1 } as const;
    const share = { A: 1, B: 0.6, C: 0.35, D: 0.2 } as const;
    for (const t of ['plus', 'pro', 'max'] as const) {
      for (const b of ['A', 'B', 'C', 'D'] as const) {
        const revenue = (planPrices.pass[t].monthly / 100) * share[b] * 0.85;
        const cost = tierCost[t] + liveHoursFor(t, b) * hourCost;
        expect(revenue - cost, `${t} band ${b}`).toBeGreaterThan(0);
      }
    }
    expect(liveRules.viewersPerHour).toBe(20);
    expect(liveHoursFor('plus', 'D')).toBe(1.5);
    // A Live Hours pack makes money: 10 hours at about US$0.60.
    expect((planPrices.addon.liveHours.price / 100) * 0.85).toBeGreaterThan(planPrices.addon.liveHours.hours * hourCost);
  });
});

describe('developers, partners, ads, campaigns and research, 2026-12-08 (owner)', () => {
  const e = ecosystemPrices;
  it('YuhAPI stays below the market: under X per-use reads and Google and DeepL translation', () => {
    expect(e.dev.perThousandCalls / 1000).toBeLessThan(0.5); // X: US$0.005 a read = 0.5 cents
    expect(e.dev.perMillionTranslationChars).toBeLessThan(2500); // DeepL US$25 per million
    expect(e.dev.perMillionTranslationChars * 0.97).toBeGreaterThan(2000); // covers Google's US$20 list cost after card fees
    expect(e.dev.pro.monthly).toBeLessThan(20000); // X's old Basic US$200
    expect(e.dev.appSales.sharePercent).toBeLessThan(15); // app stores' 15%
  });
  it('campaigns and research take less than the market, and participants get their full pay', () => {
    expect(e.campaign.brandFeePercent + 10).toBeLessThan(25); // Collabstr 10% + 15%
    expect(e.insights.feePercent.company).toBeLessThan(42.8); // Prolific corporate
    expect(e.insights.feePercent.nonProfit).toBeLessThan(33.3); // Prolific academic
    expect(e.insights.participantPerHour.minimum).toBeGreaterThanOrEqual(800);
  });
  it('partners earn within the market range, paid only from real payments', () => {
    expect(e.partners.affiliate.firstYearPercent).toBeGreaterThanOrEqual(20);
    expect(e.partners.affiliate.firstYearPercent).toBeLessThanOrEqual(50);
    expect(e.ads.cpmFloor).toBeLessThan(906); // Facebook about US$9.06
  });
  it('names follow family + tier', () => {
    for (const n of Object.values(ecosystemNames.dev)) expect(n).toMatch(/^YuhDev [A-Z][a-z]+$/);
    for (const n of Object.values(ecosystemNames.partners)) expect(n).toMatch(/^YuhPartners [A-Z][a-z]+$/);
    expect(ecosystemNames.insights.trends).toBe('YuhInsights Trends');
  });
});

describe('YuhStore, 2026-12-08 (owner)', () => {
  it('keeps members in control and never sells ranking', () => {
    expect(yuhstoreRules.paidRanking).toBe(false);
    expect(yuhstoreRules.bonusPointsAccepted).toBe(false);
    for (const n of ['exchanges', 'messages', 'calls', 'contacts', 'location'] as const) expect(yuhstoreRules.neverReachable).toContain(n);
    expect(yuhstoreRules.unusedWarningDays).toBeLessThan(yuhstoreRules.unusedAccessDays);
  });
  it('shows stars only from 10 reviews and refunds within 14 days', () => {
    expect(yuhstoreRules.starsFromReviews).toBe(10);
    expect(yuhstoreRules.refundDays).toBe(14);
    expect(ecosystemPrices.dev.appSales).toEqual({ freeUpToCents: 0, sharePercent: 10 });
  });
});
