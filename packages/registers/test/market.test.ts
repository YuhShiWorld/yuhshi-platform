/** Rule "market": YuhMarket categories, sale ways, previews and watermarks (owner, 2026-12-08 and 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { names, orders } from '../src/index';
import universal from '../../../registers/universal.v1.json';
import { bandOf, elsewhereFor, plainDigits, priceIn, pricesIn, market, marketCategories, marketCategory, previewMarked, priceProblem, fromPrice, keptOf, orderKindOf, readSaleId, saleId, SALE_WAYS, waysFor, fileTypesFor } from '../src/market';

const ids = marketCategories().map((c) => c.id);

describe('rule "market"', () => {
  it('is a universal rule', () => {
    expect(universal.rules.map((r) => r.id)).toContain('market');
  });

  it('keeps the approved tabs, ten groups and 43 categories, each category once', () => {
    expect(market.tabs).toEqual(['all', 'books', 'music-audio', 'art-photos', 'video', 'templates', 'design', 'software', 'culture', 'courses', 'apps']);
    expect(market.groups.map((g) => g.id)).toEqual(market.tabs.slice(1));
    expect(ids).toHaveLength(43);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of marketCategories()) {
      expect(c.id, c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.label.en.length, c.id).toBeLessThanOrEqual(40);
      expect(c.kinds.length, c.id).toBeGreaterThan(0);
    }
  });

  it('sells each category only as order kinds the orders register allows for YuhMarket', () => {
    const allowed = orders.kinds.filter((k) => (k.divisions as readonly string[]).includes('YuhMarket')).map((k) => k.id);
    expect(allowed).toEqual(expect.arrayContaining(['file', 'licence', 'subscription']));
    for (const c of marketCategories()) for (const k of c.kinds) expect(allowed, `${c.id} ${k}`).toContain(k);
    for (const w of market.saleWays) expect(allowed, w.id).toContain(w.orderKind);
    expect(market.saleWays.find((w) => w.id === 'licence')!.licences).toEqual(market.licenceTypes.map((l) => l.id));
  });

  it('sends services, single lessons, live sessions and tickets to where they live, and courses and apps to theirs', () => {
    expect(elsewhereFor('services')).toBe('YuhWork');
    expect(elsewhereFor('single lessons')).toBe('YuhLearn');
    expect(elsewhereFor('live sessions')).toBe('YuhExplore');
    expect(elsewhereFor('tickets')).toBe('YuhEvents');
    expect(elsewhereFor('ebooks')).toBeNull();
    for (const e of market.elsewhere) expect(names.names.map((n) => n.name), e.goesTo).toContain(e.goesTo);
    expect(marketCategory('courses').group.opensIn).toBe('YuhLearn');
    expect((marketCategory('courses').category as { minLessons?: number }).minLessons).toBe(3);
    expect(marketCategory('apps').group.opensIn).toBe('YuhStore');
    expect(ids).not.toContain('services');
  });

  it('shows previews clean at normal size and marks them on zoom or download until paid; paid and free are always clean', () => {
    for (const kind of ['image', 'pages', 'sample', 'video'] as const) {
      expect(previewMarked({ kind, action: 'view', paid: false, free: false }), kind).toBe(false);
      expect(previewMarked({ kind, action: 'zoom', paid: false, free: false }), kind).toBe(true);
      expect(previewMarked({ kind, action: 'download', paid: false, free: false }), kind).toBe(true);
      expect(previewMarked({ kind, action: 'download', paid: true, free: false }), kind).toBe(false);
      expect(previewMarked({ kind, action: 'zoom', paid: false, free: true }), kind).toBe(false);
    }
    expect(previewMarked({ kind: 'audio', action: 'play', paid: false, free: false })).toBe(true);
    expect(previewMarked({ kind: 'audio', action: 'play', paid: true, free: false })).toBe(false);
    expect(market.previews.byKind.video).toMatchObject({ moving: true, maxSeconds: 30 });
    expect(market.previews.byKind.audio).toMatchObject({ maxSeconds: 30, spokenTag: 'YuhShi' });
    expect(market.previews.byKind.pages.maxPages).toBeLessThanOrEqual(5);
    expect(market.previews.mark.carries).toEqual(['the YuhShi mark', "the author's @username"]);
    expect(market.previews.mark.never).toEqual(expect.arrayContaining(['on a bought item', 'on a free item', 'on the original file']));
    expect(market.previews.markFrom).toMatch(/@yuhshi\/brand/);
    expect(market.previews.drawnOn).toMatch(/original is never sent before payment/);
    for (const c of marketCategories()) expect(Object.keys(market.previews.byKind), c.id).toContain(c.preview);
  });

  it('protects cultures and refuses the never-sold list', () => {
    expect(market.groups.find((g) => g.id === 'culture')!.cultureRules).toBe(true);
    expect(market.culture).toMatchObject({ sacredNeedsConsent: true, stereotypesAllowed: false });
    expect(market.neverSold).toEqual(expect.arrayContaining(['physical goods', 'nfts or crypto', 'gambling items', 'adult content', 'malware or hacking tools']));
    expect(orders.scope.physicalGoods).toBe(false);
  });
});

describe('YuhMarket: ways to sell and prices (session M3)', () => {
  it('offers each category only its own ways, and one item is never both free and priced', () => {
    for (const c of marketCategories()) expect(waysFor(c.id).every((x) => c.kinds.includes(orderKindOf(x))), c.id).toBe(true);
    expect(priceProblem('ebooks', {})).toBe('none');
    expect(priceProblem('ebooks', { free: true })).toBeNull();
    expect(priceProblem('ebooks', { free: true, once: 499 })).toBe('both');
    expect(priceProblem('ebooks', { once: market.listing.price.minCents - 1 })).toBe('low');
    expect(priceProblem('ebooks', { once: market.listing.price.maxCents + 1 })).toBe('high');
    expect(priceProblem('beats', { personal: 900, commercial: 300 })).toBe('order');
  });

  it('shows the lowest price, keeps 90% for the seller (88% on monthly packs), and names a sale by item and way', () => {
    expect(fromPrice({ personal: 299, commercial: 1199 })).toBe(299);
    expect(fromPrice({ free: true })).toBeNull();
    expect(keptOf(1000, 'once')).toBe(900);
    expect(keptOf(1000, 'commercial')).toBe(900);
    expect(keptOf(1000, 'monthly')).toBe(880);
    for (const x of SALE_WAYS) expect(readSaleId(saleId('lst_1', x))).toEqual({ listingId: 'lst_1', way: x });
    expect(readSaleId('lst_1:stolen')).toBeNull();
  });

  it('never takes a program as a file, in any category', () => {
    for (const c of marketCategories()) for (const t of fileTypesFor(c.id)) expect(['exe', 'apk', 'ipa', 'dmg', 'msi', 'bat', 'sh', 'js', 'jar', 'html', 'svg'], c.id).not.toContain(t);
  });

  it('costs each buyer their own place\u2019s band and never more than the seller\u2019s price (geo pricing, LOCKED)', () => {
    expect([bandOf('US'), bandOf(null)]).toEqual(['A', 'A']);
    expect(pricesIn({ once: 499 }, 'A')).toEqual({ once: 499 });
    expect(pricesIn({ free: true }, 'D')).toEqual({ free: true });
    const { minCents, maxCents } = market.listing.price;
    for (let c = minCents; c <= maxCents; c += 7) {
      const [a, b, x, d] = (['A', 'B', 'C', 'D'] as const).map((k) => priceIn(c, k)) as [number, number, number, number];
      expect(a >= b && b >= x && x >= d && d > 0, String(c)).toBe(true);
      expect(a).toBe(c);
    }
  });

  it('reads a price typed in any script\u2019s digits, with a point or a comma', () => {
    for (const t of ['4.99', '4,99', '٤٫٩٩', '۴٫۹۹', '४.९९', '৪.৯৯', '๔.๙๙', '４.９９']) expect(plainDigits(t), t).toBe('4.99');
  });
});
