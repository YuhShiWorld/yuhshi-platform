/** Rule "market": YuhMarket categories, sale ways, previews and watermarks (owner, 2026-12-08 and 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { names, orders, universal } from '../src/index';
import { elsewhereFor, market, marketCategories, marketCategory, previewMarked } from '../src/market';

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
