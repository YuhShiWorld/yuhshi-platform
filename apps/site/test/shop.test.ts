/** YuhMarket, YuhStore and YuhWork on yuhshi.com (registers/market.v1.json publicPages). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addresses, pageHead } from '@yuhshi/registers';
import { market as M } from '@yuhshi/registers/market';
import { store as S } from '@yuhshi/registers/store';
import { GET } from '../app/market/[...shelf]/route';
import { stepFor } from '../lib/addresses';
import { categoryLabel, GROUPS, inApp, readShelf, SHOPS, tabsFor, USES } from '../lib/shop';

describe('YuhMarket’s, YuhStore’s and YuhWork’s public pages', () => {
  it('reads an item, an app and a service from their addresses, and the lists open in the reader’s language', () => {
    expect(stepFor('/en/market/lagos-nights-k7fq2m9x', '')).toMatchObject({ item: { kind: 'market', code: 'k7fq2m9x' } });
    expect(stepFor('/en/apps/phrasequest-w5nk9tdq', '')).toMatchObject({ item: { kind: 'app', code: 'w5nk9tdq' } });
    expect(stepFor('/en/work/logos-with-a-story-r4tw8hzn', '')).toMatchObject({ item: { kind: 'work', code: 'r4tw8hzn' } });
    for (const p of ['/market', '/apps', '/work']) expect(stepFor(p, '')).toEqual({ redirect: `/en${p}`, status: 302 });
    const r = GET(new Request('https://yuhshi.com/market/books', { headers: { 'accept-language': 'en-GB' } }));
    expect([r.status, r.headers.get('location')]).toEqual([302, '/en/market/books']);
  });
  it('knows only the register’s kinds, A–Z, each with words', () => {
    expect(readShelf(undefined)).toEqual({});
    expect(readShelf(['books', 'ebooks'])).toMatchObject({ group: { id: 'books' }, category: 'ebooks' });
    for (const bad of [['nothing'], ['books', 'beats'], ['books', 'ebooks', 'more'], ['apps'], ['courses']]) expect(readShelf(bad)).toBeNull();
    for (const k of ['market', 'app', 'work'] as const) {
      const tabs = tabsFor(k, 'en');
      expect(tabs.map((t) => t.label)).toEqual([...tabs.map((t) => t.label)].sort((a, b) => a.localeCompare(b, 'en')));
      for (const t of tabs) expect(t.label).not.toBe(t.id);
      expect(addresses.pages.find((p) => p.id === SHOPS[k].page)).toMatchObject({ status: 'live', path: SHOPS[k].base });
      expect(pageHead(SHOPS[k].page).title).toContain(SHOPS[k].name);
    }
    for (const g of GROUPS) for (const c of g.categories) expect(categoryLabel('market', c.id)).toBe(c.label.en);
    for (const u of S.uses) expect(USES[u.id], u.id).toBeTruthy();
  });
  it('opens the same thing in YuhShi, and only YuhMarket’s home for one that isn’t open to everyone', () => {
    expect(inApp('market', 'lst_1')).toBe('https://app.yuhshi.com/market?id=lst_1');
    expect(inApp('app', 'app_1')).toBe('https://app.yuhshi.com/market/app?id=app_1');
    expect(inApp('work', 'wsv_1')).toBe('https://app.yuhshi.com/work/service?id=wsv_1');
    expect(inApp('app')).toBe('https://app.yuhshi.com/market');
  });
  it('shows no price and no count of people', () => {
    for (const f of ['components/Shop.tsx', 'lib/shop.ts']) expect(readFileSync(resolve(__dirname, '..', f), 'utf8')).not.toMatch(/\bstars\b|reviews|people (bought|added|asked)|offers:|amount/);
  });
});
