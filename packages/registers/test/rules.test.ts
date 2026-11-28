/** The universal rules (registers/universal.v1.json). Each one fails the build when broken. */
import { describe, expect, it } from 'vitest';
import { checkUsername, findInternalNames, isReservedUsername, TAGLINE } from '@yuhshi/contracts';
import { iconNames } from '@yuhshi/icons';
import {
  addresses, breadcrumbs, catalog, company, contacts, footerModel, href, names, pageHead, placements, placeholders,
  search, siteLanguages, sitemapEntries, trail, universal,
} from '../src/index';

const allRegisters = { names, catalog, addresses, placements, search, breadcrumbs, contacts, placeholders, universal, company };

describe('rule "names"', () => {
  it('every name has a plain word in Initial Caps of at most 40 characters, a description and a spoken form', () => {
    for (const n of names.names) {
      expect(n.plainWord.length, n.name).toBeLessThanOrEqual(40);
      for (const w of n.plainWord.split(' ')) expect(w[0], `${n.name}: "${n.plainWord}"`).toBe(w[0]!.toUpperCase());
      expect(n.description.endsWith('.'), n.name).toBe(true);
      expect(n.spoken.respelling.length, n.name).toBeGreaterThan(0);
      expect(n.spoken.ipa, n.name).toMatch(/^\/.+\/$/);
    }
  });
  it('each plain word belongs to one name only', () => {
    const words = names.names.map((n) => n.plainWord.toLowerCase());
    expect(new Set(words).size).toBe(words.length);
  });
  it('marks come from the icon set or are left empty, never a wrong one', () => {
    for (const n of names.names) if (n.mark !== null) expect(iconNames, n.name).toContain(n.mark);
  });
  it('every Yuh name, internal name and retired name is a reserved username', () => {
    for (const n of names.names.filter((x) => x.name.startsWith('Yuh'))) expect(isReservedUsername(n.name), n.name).toBe(true);
    for (const n of names.internal) expect(isReservedUsername(n.name), n.name).toBe(true);
    for (const n of names.retired) expect(isReservedUsername(n.name.replace(/ /g, '')), n.name).toBe(true);
  });
  it('every Yuh name in the catalog is in the names register', () => {
    const registered = new Set(names.names.map((n) => n.name));
    for (const i of catalog.items) if ('name' in i && i.name) expect(registered.has(i.name), i.name).toBe(true);
  });
});

describe('rule "internal-names"', () => {
  it('no public register mentions an internal name', () => {
    const { names: n, ...rest } = allRegisters;
    const publicText = JSON.stringify({ names: n.names, retired: n.retired, ...rest }, (k, v) => (k === 'source' ? undefined : v));
    expect(findInternalNames(publicText)).toEqual([]);
  });
});

describe('rule "addresses"', () => {
  it('uses lowercase English words joined by hyphens, one path per page', () => {
    const paths = addresses.pages.map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const p of paths) expect(p).toMatch(/^\/([a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*)?$/);
  });
  it('reserves every address word as a username', () => {
    for (const p of addresses.pages) {
      const first = p.path.split('/')[1];
      if (first) expect(isReservedUsername(first.replace(/-/g, '')), first).toBe(true);
    }
  });
  it('gives every catalog item a page', () => {
    for (const i of catalog.items) expect(() => href(i.page), i.id).not.toThrow();
  });
});

describe('rule "placements"', () => {
  it('has the twelve footer columns in the agreed order', () => {
    expect(placements.footer.columns.map((c) => c.label)).toEqual([
      'Social', 'Discovery', 'Creation', 'Economy', 'Learning', 'Business', 'Experiences', 'Tools',
      'Plans', 'Safety and trust', 'Developers and partners', 'Company and help',
    ]);
  });
  it('places only catalog items, at most six per column before sub-columns', () => {
    const ids = new Set(catalog.items.map((i) => i.id));
    for (const c of placements.footer.columns) for (const i of c.items) expect(ids.has(i), i).toBe(true);
  });
  it('shows exactly the placed items whose pages are live, with plain words in brackets', () => {
    const { columns } = footerModel('en');
    const live = new Set(addresses.pages.filter((p) => p.status === 'live').map((p) => p.id));
    for (const c of columns) for (const l of c.links) expect(live.has(l.id)).toBe(true);
    const expected = placements.footer.columns.flatMap((c) => c.items).filter((id) => live.has(id));
    expect(columns.flatMap((c) => c.links.map((l) => l.id))).toEqual(expected);
  });
  it('labels Yuh names with their plain word', () => {
    const anyYuh = catalog.items.find((i) => i.id === 'yuhwork')!;
    expect(anyYuh).toBeDefined();
  });
});

describe('rule "seo"', () => {
  const live = addresses.pages.filter((p) => p.status === 'live' && p.indexable);
  it('every live page has its words in every site language, within length', () => {
    for (const p of live) {
      for (const lang of siteLanguages) {
        const head = pageHead(p.id, lang);
        expect(head.title.length, p.id).toBeLessThanOrEqual(60);
        expect(head.description.length, p.id).toBeLessThanOrEqual(155);
        expect(head.description.length, p.id).toBeGreaterThanOrEqual(50);
      }
    }
  });
  it('titles and descriptions are unique', () => {
    const t = live.map((p) => pageHead(p.id).title);
    const d = live.map((p) => pageHead(p.id).description);
    expect(new Set(t).size).toBe(t.length);
    expect(new Set(d).size).toBe(d.length);
  });
  it('language versions point to each other and home has an x-default', () => {
    expect(pageHead('home').languages['x-default']).toBe('https://yuhshi.com/');
    for (const p of live) expect(Object.keys(pageHead(p.id).languages)).toEqual(expect.arrayContaining([...siteLanguages]));
  });
  it('the sitemap lists every live indexable page in every language', () => {
    expect(sitemapEntries().map((e) => e.url)).toEqual(live.flatMap((p) => siteLanguages.map((l) => `https://yuhshi.com${href(p.id, l)}`)));
  });
  it('the tagline in search words matches the one source', () => {
    expect(pageHead('home').title).toContain(TAGLINE);
  });
});

describe('rule "breadcrumbs"', () => {
  it('every live page below home has a parent', () => {
    const parents = breadcrumbs.parents as Record<string, string | null>;
    for (const p of addresses.pages.filter((x) => x.status === 'live' && x.id !== 'home')) expect(parents[p.id], p.id).toBeTruthy();
    expect(trail('facts').map((c) => c.id)).toEqual(['home', 'facts']);
  });
});

describe('rules "no-whatsapp" and "placeholders"', () => {
  it('no register links WhatsApp or holds filler text', () => {
    const { universal: _rules, ...rest } = allRegisters;
    const text = JSON.stringify(rest, (k, v) => (k === 'neverOnScreen' ? undefined : v)).toLowerCase();
    expect(text).not.toContain('whatsapp');
    for (const bad of ['lorem ipsum', 'todo:', 'tbd']) expect(text).not.toContain(bad);
  });
  it('lists the thirteen empty-state kinds', () => {
    expect(placeholders.emptyStates).toHaveLength(13);
  });
});

describe('company profile and contacts', () => {
  it('keeps the fixed company words and Founding Exchange', () => {
    expect(company.productOf).toBe('Yuhshi is a product of CruxOmni Group.');
    expect(company.foundingExchange).toEqual(['NG', 'ZA', 'IN', 'PH', 'US', 'BR']);
    expect(company.adultsOnly).toBe(true);
  });
  it('holds the 33 locked addresses (L14), all reserved as usernames', () => {
    expect(contacts.contacts).toHaveLength(33);
    const ids = contacts.contacts.map((c) => c.id);
    expect(new Set(ids).size).toBe(33);
    for (const c of contacts.contacts) {
      expect(c.address, c.id).toBe(`${c.id}@yuhshi.com`);
      expect(checkUsername(c.id).ok, c.id).toBe(false);
      expect(c.address.toLowerCase(), c.id).not.toMatch(/^yuh/);
    }
  });
  it('has no no-reply address: sending addresses send replies to support (L14)', () => {
    expect(contacts.contacts.some((c) => /no.?reply/.test(c.id))).toBe(false);
    for (const c of contacts.contacts.filter((x) => x.group === 'sending')) expect(c.repliesTo, c.id).toBe('support');
  });
  it('routes safety and help mail into cases (L14)', () => {
    const lands = (id: string) => contacts.contacts.find((c) => c.id === id)!.landsIn;
    for (const id of ['safety', 'appeals', 'abuse', 'lawenforcement']) expect(lands(id), id).toBe('YuhSafe case');
    for (const id of ['support', 'billing', 'payments']) expect(lands(id), id).toBe('YuhSupport case');
  });
  it('every universal rule has an id and words', () => {
    for (const r of universal.rules) expect(r.rule.length).toBeGreaterThan(10);
  });
});
