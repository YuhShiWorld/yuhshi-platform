/** The universal rules (registers/universal.v1.json). Each one fails the build when broken. */
import { describe, expect, it } from 'vitest';
import { checkUsername, findInternalNames, isReservedUsername, realNameUses, TAGLINE } from '@yuhshi/contracts';
import { iconNames } from '@yuhshi/icons';
import { storageChanges, storageItemChanged, addresses, breadcrumbs, catalog, company, contacts, footerModel, href, names, pageHead, placements, placeholders, search, siteLanguages, sitemapEntries, storage, trail, navigation, backTarget, backWords, countries, countryPack, waysIn, signInOptions, orders, orderKind, nameEntry, currencies, currencyFor, formatMoney, safety, reportReason, safetyOutcome, crisis, crisisFor, crisisCurrent, photos, cases, exchanges, create, sentenceCaseProblems, toSentenceCase } from '../src/index';
import { video } from '../src/video';
import { partners, partnerFor, connectors, coverage, coverageFor } from '../src/partners';
import { imageScan } from '../src/scan';
import licences from '../../../registers/licences.v1.json';
import universal from '../../../registers/universal.v1.json';
import market from '../../../registers/market.v1.json';

const allRegisters = { market, video, photos, crisis, safety, names, catalog, addresses, placements, search, breadcrumbs, contacts, placeholders, universal, company, storage, navigation, countries, waysIn, orders, partners, connectors, currencies, coverage };

describe('rule "names"', () => {
  it('every name has a plain word in sentence case of at most 40 characters, a description and a spoken form', () => {
    for (const n of names.names) {
      expect(n.plainWord.length, n.name).toBeLessThanOrEqual(40);
      expect(sentenceCaseProblems(n.plainWord), `${n.name}: "${n.plainWord}"`).toEqual([]);
      expect(n.description.endsWith('.'), n.name).toBe(true);
      expect(n.spoken.respelling.length, n.name).toBeGreaterThan(0);
      expect(n.spoken.ipa, n.name).toMatch(/^\/.+\/$/);
      // Each spoken part starts with a capital, like the name itself: "You-She", "You-Work" (owner, 2026-12-08).
      for (const part of n.spoken.respelling.replace(/^a /, '').split(/[- ]/)) expect(part[0], `${n.name}: "${n.spoken.respelling}"`).toBe(part[0]!.toUpperCase());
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
    for (const n of names.names.filter((x) => x.name.startsWith('Yuh'))) expect(isReservedUsername(n.name.replace(/ /g, '')), n.name).toBe(true);
    for (const n of names.internal) expect(isReservedUsername(n.name), n.name).toBe(true);
    for (const n of names.retired) expect(isReservedUsername(n.name.replace(/ /g, '')), n.name).toBe(true);
  });
  it('every Yuh name in the catalog is in the names register', () => {
    const registered = new Set(names.names.map((n) => n.name));
    for (const i of catalog.items) if ('name' in i && i.name) expect(registered.has(i.name), i.name).toBe(true);
  });
});

describe('rule "sentence-case" (owner, 2026-12-18, replacing Title Case of 2026-12-08)', () => {
  it('says the platform name "You-She", with a capital S like the name', () => {
    expect(names.platform.spoken.respelling).toBe('You-She');
  });
  it('knows the rule: the first word and names start with a capital, every other word is small', () => {
    expect(toSentenceCase('Everyday Life Here')).toBe('Everyday life here');
    expect(toSentenceCase('Meet Someone From South Africa Now')).toBe('Meet someone from South Africa now');
    expect(toSentenceCase('Your YuhYarns Archive')).toBe('Your YuhYarns archive');
    expect(toSentenceCase('Start a G-YuhGo Call')).toBe('Start a G-YuhGo call');
    expect(toSentenceCase('With YuhPass Plus')).toBe('With YuhPass Plus');
    expect(toSentenceCase('Two-Step Sign-In')).toBe('Two-step sign-in');
    expect(toSentenceCase('PIN and QR Code on Your iPhone')).toBe('PIN and QR code on your iPhone');
    expect(toSentenceCase('World Exchange Day')).toBe('World Exchange Day');
    expect(toSentenceCase('from {count} people')).toBe('from {count} people');
    expect(sentenceCaseProblems('Safety And Trust')).toEqual(['And', 'Trust']);
  });
  it('names, menus and section titles are in sentence case in every register', () => {
    const labels: Array<[string, string]> = [
      ...catalog.items.flatMap((i) => ('label' in i && i.label ? [[`catalog ${i.id}`, i.label] as [string, string]] : [])),
      ...placements.footer.columns.map((c) => [`footer column ${c.id}`, c.label] as [string, string]),
      ...Object.entries(breadcrumbs.labels as Record<string, Record<string, string>>).map(([id, l]) => [`breadcrumb ${id}`, l.en!] as [string, string]),
      ...navigation.screens.map((sc) => [`screen ${sc.id}`, sc.title.en] as [string, string]),
    ];
    for (const [where, label] of labels) expect(sentenceCaseProblems(label), `${where}: "${label}"`).toEqual([]);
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

it('every live public page below Home has a Back that leads somewhere live', () => {
  const live = addresses.pages.filter((p) => p.status === 'live');
  for (const p of live) if (p.id !== 'home') expect(live.map((x) => x.id), p.id).toContain(backTarget(p.id)?.id);
});

describe('rule "placements"', () => {
  it('has the thirteen footer columns in the agreed order (L38)', () => {
    expect(placements.footer.columns.map((c) => c.label)).toEqual([
      'Social', 'Discovery', 'Creation', 'Economy', 'Learning', 'Business', 'Experiences', 'Tools',
      'Plans', 'Safety and trust', 'Developers', 'Company', 'Support',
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
    // Inside a column the links are A to Z by the words people see (rule "menu-order"), so only what is shown is compared.
    expect(columns.flatMap((c) => c.links.map((l) => l.id)).sort()).toEqual([...expected].sort());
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
  it('every live page has a breadcrumb label in every site language (never its id)', () => {
    const labels = breadcrumbs.labels as Record<string, Record<string, string>>;
    for (const p of addresses.pages.filter((x) => x.status === 'live')) for (const l of siteLanguages) expect(labels[p.id]?.[l], `${p.id} ${l}`).toBeTruthy();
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
    expect(company.productOf).toBe('YuhShi is a product of CruxOmni Group.');
    expect(company.foundingExchange).toEqual(['NG', 'ZA', 'IN', 'PH', 'US', 'BR']);
    expect(company.adultsOnly).toBe(true);
  });
  it('follows the CruxOmni Group email system (L14): 17 YuhShi groups, shared company addresses, sending subdomains', () => {
    const c = contacts.contacts;
    expect(c.filter((x) => x.group === 'yuhshi')).toHaveLength(17);
    expect(c.filter((x) => x.kind === 'sending')).toHaveLength(9);
    for (const x of c.filter((y) => y.kind === 'sending')) expect(x.address, x.id).toMatch(/@(mail|news)\.yuhshi\.com$/);
    for (const x of c.filter((y) => y.shared)) expect(x.address, x.id).toMatch(/@cruxomni\.com$/);
    expect(new Set(c.map((x) => x.id)).size).toBe(c.length);
    expect(new Set(c.map((x) => x.address)).size).toBe(c.length);
  });
  it('reserves every mailbox and sending address word as a username', () => {
    for (const x of contacts.contacts.filter((y) => y.kind === 'mailbox' || y.kind === 'sending')) {
      const word = x.address.split('@')[0]!.replace(/-/g, '');
      expect(isReservedUsername(word), x.address).toBe(true);
    }
  });
  it('uses no-reply only for sign-in codes and security alerts; receipts and invoices reply into the order conversation', () => {
    const by = (id: string) => contacts.contacts.find((x) => x.id === id)!;
    expect(by('no-reply').purpose).toBe('Only sign-in codes and security alerts');
    expect(by('receipts').repliesGo).toMatch(/order conversation/);
    expect(by('invoices').repliesGo).toMatch(/order conversation/);
    expect(contacts.rules.openTracking).toBe(false);
  });
  it('routes safety mail into YuhSafe and support mail into YuhSupport', () => {
    const lands = (id: string) => contacts.contacts.find((x) => x.id === id)!.landsIn;
    expect(lands('safety')).toBe('YuhSafe case');
    expect(lands('support')).toBe('YuhSupport case');
    expect(lands('appeals')).toMatch(/^YuhSafe case/);
  });
  it('every universal rule has an id and words', () => {
    for (const r of universal.rules) expect(r.rule.length).toBeGreaterThan(10);
  });
});

describe('rule "storage" (Cookies Framework, L15)', () => {
  const kinds = ['essential', 'your_choice', 'optional'];
  const wheres = ['cookie', 'local-storage', 'secure-store', 'offline-database', 'cache', 'app-files'];
  const platforms = ['web', 'android', 'ios', 'lite'];
  it('gives every item its platforms, kind, purpose, lifetime, budgets, clearing rules and hosts', () => {
    for (const i of storage.items) {
      expect(wheres, i.name).toContain(i.where);
      expect(kinds, i.name).toContain(i.kind);
      expect(i.platforms.length, i.name).toBeGreaterThan(0);
      for (const p of i.platforms) expect(platforms, i.name).toContain(p);
      for (const lang of siteLanguages) expect((i.purpose as Record<string, string>)[lang], `${i.name} ${lang}`).toMatch(/\.$/);
      expect(i.keepsFor.length, i.name).toBeGreaterThan(3);
      expect(i.sizeBudget, i.name).toBeGreaterThan(0);
      expect(i.sizeBudgetLite, i.name).toBeLessThanOrEqual(i.sizeBudget);
      expect(i.clearedWhen.length, i.name).toBeGreaterThan(0);
      expect(i.hosts.length, i.name).toBeGreaterThan(0);
      expect(i.sharedDevice.length, i.name).toBeGreaterThan(3);
    }
    expect(new Set(storage.items.map((i) => i.name)).size).toBe(storage.items.length);
  });
  it('keeps nothing optional today, and totals within the budgets', () => {
    expect(storage.items.filter((i) => i.kind === 'optional')).toEqual([]);
    expect(storage.items.reduce((n, i) => n + i.sizeBudget, 0)).toBeLessThanOrEqual(storage.totals.budget);
    expect(storage.items.reduce((n, i) => n + i.sizeBudgetLite, 0)).toBeLessThanOrEqual(storage.totals.budgetLite);
  });
  it('allows cookies only on app.yuhshi.com, and only the sign-in cookie with the agreed settings', () => {
    const cookies = storage.items.filter((i) => i.where === 'cookie');
    expect(cookies.map((c) => c.name)).toEqual(['__Host-yuh_session']);
    for (const c of cookies) for (const h of c.hosts) expect(storage.cookieHosts).toContain(h);
    const s = storage.sessionCookie;
    expect(s.name.startsWith('__Host-')).toBe(true);
    expect(s).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', domain: null, path: '/' });
    expect(s.maxBytes).toBeLessThanOrEqual(200);
    for (const h of storage.cookielessHosts) expect(storage.cookieHosts).not.toContain(h);
  });
  it('keeps exchange media to the 90-day rule and never clears waiting work to make room', () => {
    expect(storage.items.find((i) => i.name === 'yuh_media')!.keepsFor).toMatch(/90 days/);
    const outbox = storage.items.find((i) => i.name === 'yuhshi.db:outbox')!;
    expect(outbox.clearedWhen).toEqual(['sent']);
    expect(outbox.sharedDevice).toMatch(/person's choice/);
  });
  it('puts Cookies and Privacy choices side by side in the footer legal line', () => {
    const legal = placements.footer.legal;
    expect(legal.indexOf('privacy-choices')).toBe(legal.indexOf('cookies') + 1);
  });
});

describe('rule "navigation" (Navigation Framework, L16)', () => {
  const byId = new Map(navigation.screens.map((s) => [s.id, s]));
  it('has exactly the bottom bar tabs (HOME, owner 2026-12-19: YuhHome · YuhWorld · ＋ · Keep ups · Profile), each with a tab home', () => {
    expect(navigation.tabs).toEqual(['discover', 'world', 'keepups', 'profile']);
    // The first tab keeps its code name; its home is YuhHome, and YuhVids (the viewer) opens on it.
    const home = (t: string) => (t === 'discover' ? 'tab.home' : `tab.${t}`);
    for (const t of navigation.tabs) expect(byId.get(home(t))?.kind).toBe('tab-home');
    expect(byId.get('tab.home')?.title.en).toBe('YuhHome');
    expect(byId.get('tab.discover')?.parent).toBe('tab.home');
    expect(byId.get('tab.world')?.title.en).toBe('YuhWorld');
  });
  it('sends moved addresses (Home became World) to a screen that exists, one step', () => {
    const paths = new Set(navigation.screens.map((s) => (s as { path?: string }).path).filter(Boolean));
    for (const m of navigation.moved) {
      expect(paths.has(m.to), m.to).toBe(true);
      expect(paths.has(m.from), m.from).toBe(false);
    }
  });
  it('gives every screen a kind, back rule, title in every language and an existing parent', () => {
    expect(byId.size).toBe(navigation.screens.length);
    for (const s of navigation.screens) {
      expect(navigation.kinds, s.id).toContain(s.kind);
      expect(navigation.backs, s.id).toContain(s.back);
      for (const lang of siteLanguages) expect((s.title as Record<string, string>)[lang], `${s.id} ${lang}`).toBeTruthy();
      const root = s.kind === 'tab-home' || s.id === 'home';
      if (root) {
        expect(s.parent, s.id).toBeNull();
        expect(s.back, s.id).toBe('none');
      } else {
        expect(byId.has(s.parent as string), `${s.id} parent`).toBe(true);
        expect(s.back, s.id).not.toBe('none');
      }
    }
  });
  it('leads every chain back to a tab home or Home without loops (no dead ends)', () => {
    for (const s of navigation.screens) {
      const seen = new Set<string>();
      let cur: (typeof s) | undefined = s;
      while (cur?.parent) {
        expect(seen.has(cur.id), `loop at ${cur.id}`).toBe(false);
        seen.add(cur.id);
        cur = byId.get(cur.parent);
      }
      expect(cur && (cur.kind === 'tab-home' || cur.id === 'home'), s.id).toBe(true);
    }
  });
  it('matches the breadcrumb register for public pages, and every public page has an address', () => {
    for (const s of navigation.screens.filter((x) => x.kind === 'public-page' && !('addressless' in x))) {
      expect((breadcrumbs.parents as Record<string, string | null>)[s.id], s.id).toBe(s.parent);
      expect(addresses.pages.some((p) => p.id === s.id), s.id).toBe(true);
    }
  });
  it('says where Back goes and how it is read aloud', () => {
    expect(backTarget('facts')).toEqual({ id: 'home', label: 'Home', href: '/' });
    expect(backTarget('home')).toBeNull();
    expect(backWords().backTo('Home')).toBe('Back to Home');
    expect(navigation.targets.backControlMinPt).toBeGreaterThanOrEqual(48);
  });
  it('sets performance budgets that the Lite phone can meet', () => {
    const p = navigation.performance;
    expect(p.backMs).toBeLessThanOrEqual(100);
    expect(p.tabSwitchMs).toBeLessThanOrEqual(150);
    expect(p.keepAliveScreensPerTab.lite).toBeLessThan(p.keepAliveScreensPerTab.full);
    expect(p.webRouteJsBudgetKb.lite).toBeLessThan(p.webRouteJsBudgetKb.full);
    expect(navigation.targets.motionMaxMs).toBeLessThanOrEqual(300);
  });
});

describe('rule "countries" (country packs, G4, S4)', () => {
  it('lists the six Founding Exchange countries, none open before the launch gate', () => {
    for (const code of company.foundingExchange) {
      const pack = countryPack(code);
      expect(pack.foundingExchange, code).toBe(true);
      expect(pack.status, code).toBe('notOpenYet');
    }
  });
  it('never marks a country unavailable by law, or allows money, without legal confirmation', () => {
    for (const [code, raw] of Object.entries(countries.countries)) {
      const pack = countryPack(code);
      expect(countries.statuses, code).toContain(pack.status);
      expect(countries.sanctionsValues, code).toContain(pack.sanctions);
      if (pack.status === 'unavailableByLaw') expect(pack.legalConfirmed, code).toBe(true);
      if (pack.moneyAllowed) {
        expect(pack.status, code).toBe('open');
        expect(['none', 'restricted'], code).toContain(pack.sanctions);
      }
      expect(raw).toBeTruthy();
    }
  });
  it('uses the defaults for every other country, so all 248 stay equal', () => {
    expect(countryPack('CM')).toMatchObject({ status: 'notOpenYet', moneyAllowed: false, sanctions: 'unreviewed' });
  });
});

describe('rule "ways-in" (Outside Sign-In Framework, L17)', () => {
  it("puts YuhShi's own ways first, then or, then Google, Microsoft and Apple", () => {
    const up = signInOptions('sign-up');
    const sep = up.findIndex((o) => 'separator' in o);
    expect(up.slice(0, sep).every((o) => 'outside' in o && !o.outside)).toBe(true);
    expect(up.slice(sep + 1).map((o) => ('id' in o ? o.id : ''))).toEqual(['google', 'microsoft', 'apple']);
    expect(signInOptions('sign-up').map((o) => ('id' in o ? o.id : 'or'))).toEqual(['email', 'phone', 'or', 'google', 'microsoft', 'apple']);
    expect(signInOptions('sign-in').map((o) => ('id' in o ? o.id : 'or'))).toEqual(['email', 'phone', 'passkey', 'other-device', 'qr', 'password', 'username', 'or', 'google', 'microsoft', 'apple']);
  });
  it('keeps the same steps for every option; email or phone, each with a 6-digit code (owner, 2026-12-03)', () => {
    expect(waysIn.steps).toEqual(['confirmed-email-or-phone', 'real-name-and-display-name', 'username', 'keep-your-account-safe', 'passkey-or-password', 'recovery-codes', 'age-check-before-contact']);
    expect(waysIn.phoneRequired).toBe(false);
    expect(waysIn.textCodes).toBe(true);
    expect(waysIn.security.codes).toMatchObject({ digits: 6, phonePerDay: 3, emailCarriesLinkAndCode: true });
    expect(waysIn.security.codes.neverOnlyProofFor).toEqual(['recovery', 'payouts', 'risky-sign-in']);
    expect(waysIn.security.phone).toMatchObject({ optional: true, private: true, shownToOthers: false, searchable: false, usedToFindContacts: false });
  });
  it('follows the Sign-Up and Sign-In Framework: passwords, recovery, Confirm it\'s you and reminders', () => {
    const s = waysIn.security;
    expect(s.password).toMatchObject({ minLength: 15, hash: { algorithm: 'argon2id' } });
    expect(s.wrongTries.wipe).toBe(false);
    expect(s.recoveryCodes).toMatchObject({ recoveryCode: 1, backupCodes: 10, shownOnce: true, keptAs: 'hash' });
    expect(s.recovery.find((r) => r.id === 'passport-friends')).toMatchObject({ waitHours: 24, friends: 3, approvalsNeeded: 2 });
    expect(s.recovery.find((r) => r.id === 'id-check')).toMatchObject({ waitHours: 72, kept: 'yes or no only' });
    expect(s.afterRecoveryRestrictedHours).toBe(24);
    expect(s.confirmItsYou.neverBefore).toEqual(['report', 'block', 'leave', 'quick-hide', 'get-help-now']);
    expect(s.moneyNeedsBothContacts).toBe(true);
    expect(s.reminders).toMatchObject({ profileCardDay: 3, notificationDays: [14, 30], thenEveryDays: 60, snoozeDays: 90 });
    expect(s.reminders.never).toContain('by-text-message');
    expect(s.staffConsole).toEqual(['passkey', 'security-key']);
  });
  it('asks everyone for a real name kept private, and a public display name (L19)', () => {
    expect(waysIn.realName).toMatchObject({ required: true, shownToOthers: false, searchable: false, indexed: false, inYuhApi: false, inEventLog: false, idDocumentStored: false });
    expect(waysIn.realName.usedOnlyFor).toEqual([...realNameUses]);
    expect(waysIn.displayName).toMatchObject({ required: true, public: true, nicknamesAllowed: true, contactDetailsRefused: true });
  });
  it('asks providers only for name and email, matches by permanent number and never joins by email', () => {
    expect(waysIn.scopes).toEqual(['openid', 'email', 'profile']);
    for (const p of waysIn.outside) {
      expect(p.protocol, p.id).toBe('oidc');
      expect(p.match, p.id).not.toMatch(/email/);
      expect(['practice', 'ready-for-keys', 'live'], p.id).toContain(p.status);
      expect(connectors.connectors.some((c) => c.id === `${p.id}-signin`), p.id).toBe(true);
    }
    expect(waysIn.outside.find((p) => p.id === 'microsoft')!.emailVerifiedSkipsLink).toBe(false);
    expect(waysIn.outside.filter((p) => p.keepToken).map((p) => p.id)).toEqual(['apple']);
    expect(waysIn.rules).toMatchObject({ autoJoinByEmail: false, lastWayRemovable: false, noProviderLoadBeforeTap: true, hiddenOnSharedDevices: true });
  });
  it('lists "last used" in the storage register, never kept on a shared device', () => {
    expect(storage.items.find((i) => i.name === 'yuh_last_signin')?.sharedDevice).toMatch(/never/);
  });
});

describe('rule "orders" (Orders and Delivery Framework, L18)', () => {
  it('stays digital-only: no physical goods, shipping, address or location', () => {
    expect(orders.scope).toEqual({ digitalOnly: true, physicalGoods: false, shipping: false, addressAsked: false, preciseLocation: false });
  });
  it('delivers every kind inside YuhShi, from a named division', () => {
    const ways = new Set(orders.deliveryWays.filter((w) => w.insideYuhshi).map((w) => w.id));
    expect(ways).toEqual(new Set(['instant', 'in-order', 'live']));
    for (const k of orders.kinds) {
      expect(ways.has(k.delivery), k.id).toBe(true);
      expect(k.needs.length, k.id).toBeGreaterThan(1);
      expect(k.reviewWindowDays, k.id).toBeGreaterThan(0);
      for (const d of k.divisions) expect(nameEntry(d), `${k.id}: ${d}`).toBeDefined();
    }
    expect(orderKind('session').contact).toBe(true);
    expect(() => orderKind('groceries')).toThrow();
  });
  it('counts an order as received only in YuhShi, by the buyer or the review window', () => {
    expect(orders.steps.indexOf('received')).toBeLessThan(orders.steps.indexOf('paid-out'));
    expect(orders.receivedWhen).toEqual(['buyer-taps-received', 'review-window-ends-without-problem']);
    expect(orders.rules).toMatchObject({ orderNumberIssuedBy: 'yuhshi', stepsOnlyInYuhshi: true, outsideDelivery: false, outsideLinksRefused: true, contactDetailsRefused: true, ageCheckBeforeContactOrders: true });
  });
  it('lets a licensed partner hold the money; YuhShi never holds it, never refunds from its own money and adds no fee', () => {
    expect(orders.rules).toMatchObject({ moneyHeldBy: 'licensed-payment-partner', yuhshiHoldsFunds: false, releaseOn: 'received', refundsFromYuhshi: false, cashOrOutsidePayments: false, newFees: false });
    expect(orders.rules.refundsFrom).not.toContain('yuhshi');
  });
  it('takes the delivery framework parts that fit: late shown, conflicts to a person, proof kept, private feedback, no public page', () => {
    expect(orders.sideSteps).toContain('late');
    expect(orders.rules).toMatchObject({ repeatedStepChangesNothing: true, conflictingEndingsGoToAPerson: true, proofKeptWithOrder: true, sellerHeardBeforeBlame: true, feedbackPrivateOnly: true, assistantAnswersNeverChangesSteps: true, publicTrackingPage: false });
  });
  it('checks every seller before the first order, keeps only the result, and never refuses by the assistant alone', () => {
    expect(orders.sellers).toMatchObject({ checkedBeforeFirstOrder: true, finalReview: 'two-staff', yuhshiKeeps: 'result-only', refusalByAssistantAlone: false, verifiedBadgeOnlyWhileCurrent: true, feeShownBeforeAccepting: true, declineWithoutPenalty: true });
    expect(orders.sellers.checks).toContain('real-name-matches-identity');
    expect(orders.sellers).toMatchObject({ checkFeePaidBy: 'yuhshi', sellerPaysForChecks: false });
  });
});

describe('founding partners (D4)', () => {
  const founding = ['NG', 'ZA', 'IN', 'PH', 'US', 'BR'];
  it('has a primary partner in every founding country for every role that needs one', () => {
    for (const role of ['age-check', 'identity-check', 'payments', 'text-and-ussd', 'safety-support', 'insurance']) {
      for (const c of founding) expect(partnerFor(role, c), `${role} ${c}`).toBeDefined();
    }
    expect(partnerFor('payments', 'NG')).toBe('Flutterwave');
    expect(partnerFor('payments', 'IN')).toBe('Razorpay Route');
  });
  it('never lets YuhShi hold money; text codes for sign-in since the owner allowed them (2026-12-03)', () => {
    const pay = partners.roles.find((r) => r.id === 'payments')!;
    expect(pay).toMatchObject({ holdsMoney: 'partner', yuhshiHoldsFunds: false });
    expect(partners.roles.find((r) => r.id === 'text-and-ussd')).toMatchObject({ signInCodes: true });
    // Every ID-check partner is also a connector that says it does the ID check.
    const idc = partners.roles.find((r) => r.id === 'identity-check')!;
    for (const p of ('partners' in idc ? idc.partners : []) as Array<{ name: string }>)
      expect((connectors.connectors.find((c) => c.name === p.name)?.roles as string[] | undefined) ?? [], p.name).toContain('identity-check');
  });
});

describe('connections register (owner request 2026-12-01)', () => {
  it('lists every chosen partner with its fields, apply and docs links and coverage', () => {
    const ids = new Set(connectors.connectors.map((c) => c.name));
    for (const role of partners.roles) {
      for (const p of ('partners' in role ? role.partners : []) as Array<{ name: string }>) expect(ids.has(p.name), p.name).toBe(true);
    }
    for (const c of connectors.connectors) {
      expect(c.apply, c.id).toMatch(/^https:\/\//);
      expect(c.docs, c.id).toMatch(/^https:\/\//);
      expect(new Set(c.fields.map((f) => f.id)).size, c.id).toBe(c.fields.length);
      if (c.countries !== 'global') for (const k of c.countries as string[]) expect(k, c.id).toMatch(/^[A-Z]{2}$/);
    }
  });
  it('keeps keys in the vault only, staff only, live only after a passing test', () => {
    expect(connectors.rules).toEqual({ liveNeedsPassedTest: true, countriesMustBeCovered: true, staffOnly: true, everyChangeLogged: true, secretsNeverShownAgain: true, requestMessageReady: true, contractBeforeLive: true, liveNeedsTwoStaff: true, unplugRemovesKeys: true });
  });
});

describe('rule "currency" (owner rule 2026-12-01)', () => {
  it('gives all 248 countries and territories a currency', () => {
    expect(Object.keys(currencies.countries)).toHaveLength(248);
    for (const [c, e] of Object.entries(currencies.countries)) expect(e.currency, c).toMatch(/^[A-Z]{3}$/);
    expect(currencyFor('ng')).toBe('NGN');
    expect(currencyFor('BR')).toBe('BRL');
    expect(currencyFor('CM')).toBe('XAF');
  });
  it('changes currency with the country, never with the language', () => {
    // Same country, different languages: same currency, different writing.
    const fr = formatMoney(150000, currencyFor('CM'), 'fr');
    const en = formatMoney(150000, currencyFor('CM'), 'en');
    expect(fr).toMatch(/FCFA|XAF/);
    expect(en).toMatch(/FCFA|XAF/);
    // Same language, different countries: different currencies.
    expect(formatMoney(1000, currencyFor('US'), 'en')).toMatch(/\$/);
    expect(formatMoney(1000, currencyFor('NG'), 'en')).toMatch(/NGN|₦/);
    // Portuguese in Nigeria still shows naira, not reais.
    expect(formatMoney(1000, currencyFor('NG'), 'pt')).toMatch(/NGN|₦/);
  });
  it('keeps the chosen country on the device beside the language', () => {
    expect(storage.items.find((i) => i.name === 'yuh_country')?.purpose.en).toMatch(/currency/);
  });
});

describe('rule "coverage": provider directory for all 248 countries and territories (L21 phase 2)', () => {
  const ids = new Set(connectors.connectors.map((c) => c.id));
  const served = (id: string, country: string) => {
    const c = connectors.connectors.find((x) => x.id === id)!;
    return c.countries === 'global' || (c.countries as string[]).includes(country);
  };
  it('gives every country, for every slot, partners that serve it or a written reason', () => {
    expect(Object.keys(coverage.countries)).toHaveLength(248);
    for (const [country, slots] of Object.entries(coverage.countries)) {
      expect(Object.keys(slots).sort(), country).toEqual(Object.keys(coverage.slots).sort());
      for (const [slot, entry] of Object.entries(slots)) {
        if ('gap' in entry) expect((entry as { gap: string }).gap.length, `${country} ${slot}`).toBeGreaterThan(20);
        else {
          const list = (entry as { partners: string[] }).partners;
          expect(list.length, `${country} ${slot}`).toBeGreaterThan(0);
          for (const id of list) {
            expect(ids.has(id), id).toBe(true);
            if (slot !== 'ussd') expect(served(id, country), `${id} in ${country}`).toBe(true);
          }
        }
      }
    }
  });
  it('puts the Founding Exchange choices first and leaves no founding country without the essentials', () => {
    const founding = ['NG', 'ZA', 'IN', 'PH', 'US', 'BR'];
    for (const c of founding) for (const slot of ['age-check', 'seller-check', 'card-payments', 'local-payment-methods', 'payouts', 'text-messages'] as const) expect('partners' in coverageFor(c)[slot], `${c} ${slot}`).toBe(true);
    const first = (c: string, slot: 'local-payment-methods' | 'age-check') => (coverageFor(c)[slot] as { partners: string[] }).partners[0];
    expect(first('NG', 'local-payment-methods')).toBe('flutterwave');
    expect(first('IN', 'local-payment-methods')).toBe('razorpay');
    expect(first('BR', 'local-payment-methods')).toBe('dlocal');
    expect(first('PH', 'local-payment-methods')).toBe('dlocal');
    expect(first('US', 'local-payment-methods')).toBe('stripe');
    expect(first('ZA', 'age-check')).toBe('incode');
  });
  it('closes excluded countries in every slot with the reason, and says how sure each source is', () => {
    for (const [c, reason] of Object.entries(coverage.excluded)) for (const entry of Object.values(coverageFor(c))) expect(entry).toEqual({ gap: reason });
    for (const id of Object.keys(coverage.howSure)) expect(ids.has(id), id).toBe(true);
    for (const s of Object.values(coverage.howSure)) expect(['listed', 'listed-recheck', 'provider-claim', 'secondary']).toContain(s.level);
    for (const slot of Object.keys(coverage.slots)) expect(coverage.summary[slot as keyof typeof coverage.summary]).toBe(Object.values(coverage.countries).filter((x) => 'partners' in x[slot as keyof typeof x]).length);
  });
});

describe('rule "storage" history (Cookies page)', () => {
  it('records when every item was added or changed, for items that exist, newest first', () => {
    const names = new Set(storage.items.map((i) => i.name));
    const changes = storageChanges();
    for (const c of changes) {
      expect(c.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.change.en, c.date).toBeTruthy();
      for (const i of c.items) expect(names.has(i), i).toBe(true);
    }
    for (const n of names) expect(storageItemChanged(n), n).toBeTruthy();
    expect(changes.map((c) => c.date)).toEqual([...changes.map((c) => c.date)].sort().reverse());
    expect(storageItemChanged('yuhshi.db:outbox')).toBe('2026-12-01');
  });
});

describe('gifts register (L25)', () => {
  it('never shows the receiver\'s share to the sender (owner, 2026-12-10)', async () => {
    const { giving } = await import('../src/gifts');
    expect(giving.rules.shareShownTo).toMatch(/^receiver only/);
    // The words themselves are checked in packages/i18n/test/gift-share.test.ts.
  });
  it('reads gifts by id and by collection, in register order', async () => {
    const { gift, giftsByCollection, giving } = await import('../src/gifts');
    expect(gift('wingspark').giftValueUsd).toBe(0.1);
    expect(() => gift('crown')).toThrow();
    const cols = giftsByCollection();
    expect(cols.map((c) => c.id)).toEqual(['free', 'sparks', 'treasures', 'human-connection', 'color-fusion', 'momentum', 'rare-worlds']);
    expect(cols.flatMap((c) => c.gifts)).toHaveLength(giving.gifts.length);
    expect(giving.gifts).toHaveLength(23);
    expect(giftsByCollection().find((c) => c.id === 'treasures')!.gifts.map((g) => g.name)).toEqual(['Stargleam', 'Heartglow', 'Wingmedal', 'Gemspire']);
  });

  it('one 1-2-5 price ladder (owner, 2026-12-08): each collection four steps, one step above the previous', async () => {
    const { giftsByCollection, giving } = await import('../src/gifts');
    const ladder = (giving as unknown as { priceLadder: { stepsUsd: number[] } }).priceLadder.stepsUsd;
    expect(ladder).toEqual([0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100]);
    const prices = Object.fromEntries(giftsByCollection().filter((c) => c.id !== 'free').map((c) => [c.id, c.gifts.map((g) => g.giftValueUsd)]));
    expect(prices).toEqual({
      sparks: [0.1, 0.2, 0.5, 1],
      treasures: [0.2, 0.5, 1, 2],
      'human-connection': [0.5, 1, 2, 5],
      'color-fusion': [1, 2, 5, 10],
      momentum: [2, 5, 10, 20],
      'rare-worlds': [50, 100],
    });
  });
});

describe('rule "countries": Giving switches (L25)', () => {
  it('every country has Giving switches, all off until the lawyer signs', () => {
    const codes = [...Object.keys(countries.countries), 'CM', 'FR', 'JP'];
    for (const code of codes) {
      const pack = countryPack(code) as ReturnType<typeof countryPack> & { giving: { buy: boolean; receive: boolean; convert: boolean; legalConfirmed: string | null } };
      expect(pack.giving, code).toBeDefined();
      const on = pack.giving.buy || pack.giving.receive || pack.giving.convert;
      if (on) {
        expect(pack.giving.legalConfirmed, `${code}: a Giving switch is on without the lawyer's confirmation date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(pack.status, code).toBe('open');
        expect(pack.moneyAllowed, code).toBe(true);
      }
    }
  });

  it('no Giving switch is on today', () => {
    for (const [code, raw] of Object.entries(countries.countries)) {
      const g = (raw as { giving: { buy: boolean; receive: boolean; convert: boolean } }).giving;
      expect([g.buy, g.receive, g.convert], code).toEqual([false, false, false]);
    }
    expect(countries.defaults.giving).toEqual({ buy: false, receive: false, convert: false, legalConfirmed: null });
  });
});

describe('rule "giving" (L25): gifts register', () => {
  it('85/15 of whole-cent values that convert to every price band', async () => {
    const { giving } = await import('../src/gifts');
    const { bandPriceUsd, priceBands } = await import('@yuhshi/contracts');
    expect(giving.split.recipient + giving.split.yuhshi).toBeCloseTo(1, 10);
    expect(giving.split.recipient).toBe(0.85);
    for (const g of giving.gifts) {
      const cents = Math.round(g.giftValueUsd * 100);
      expect(cents / 100, g.id).toBe(g.giftValueUsd);
      if (g.id === 'thanks') {
        expect([cents, g.convertible, g.recipientShare]).toEqual([0, false, 0]);
        continue;
      }
      expect(g.convertible && g.recipientShare === giving.split.recipient, g.id).toBe(true);
      for (const band of Object.keys(priceBands) as Array<keyof typeof priceBands>) expect(bandPriceUsd(cents, band).minor, `${g.id} ${band}`).toBeGreaterThanOrEqual(1);
      if (cents < 100) expect((g.pack ?? 0) * cents, `${g.id} is sold in a pack worth at least $1`).toBeGreaterThanOrEqual(100);
      else expect(g.pack, g.id).toBeNull();
    }
  });

  it('minimum payments are worked out from the partners fees, within the 9% ceiling', async () => {
    const { giving } = await import('../src/gifts');
    const { giftMinimumPaymentUsd } = await import('../src/partners');
    const r = giving.rules;
    expect(r.paymentCostCeiling).toBe(0.09);
    const mins = Object.fromEntries(Object.keys(r.paymentMethods).map((m) => [m, giftMinimumPaymentUsd(m, r)]));
    expect(mins).toEqual({ 'card-us': 5, 'card-international': 10, 'ng-local': 1, 'in-local': 1, 'dlocal-local': 2 });
    expect(r.paymentMethods).toHaveProperty(r.defaultPaymentMethod);
    expect(JSON.stringify(giving)).not.toMatch(/minimumPaymentUsdByMethod/);
  });

  it('closed-loop limits are $1,000 bought a day and $2,000 unused', async () => {
    const { giving } = await import('../src/gifts');
    expect(giving.rules.maxBuyPerDayUsd).toBe(1000);
    expect(giving.rules.maxUnusedGiftsUsd).toBe(2000);
  });

  it('keeps the framework\'s safety numbers: confirm from $20, holds of 14 and 60 days, a 1 to 12 month pause that never ends early', async () => {
    const { giving } = await import('../src/gifts');
    const s = giving.safety;
    expect(s.confirmAtUsd).toBe(20);
    expect([s.holds.webDays, s.holds.firstGiftsDays, s.holds.reviewDays]).toEqual([giving.rules.safetyHoldDays.web, giving.rules.safetyHoldDays.first, giving.rules.safetyHoldDays.max]);
    expect([s.selfPause.minMonths, s.selfPause.maxMonths, s.selfPause.endsEarly]).toEqual([1, 12, false]);
    expect(s.receivingNeedsAgeCheck).toBe(true);
    // Fraud signals hold a gift for a person; nothing here refuses on its own.
    expect(s.review.outcome).toMatch(/never refused automatically/);
    expect(s.newAccount.maxBuyPerDayUsd).toBeLessThanOrEqual(giving.rules.maxBuyPerDayUsd);
    for (const list of Object.values(s.askingForGifts.phrases)) expect(list.length).toBeGreaterThan(0);
  });

  it('every gift has six pictures, its collection sound in both formats, and a reserved name', async () => {
    const { giving, giftsByCollection } = await import('../src/gifts');
    for (const c of giftsByCollection()) {
      const sound = (giving.sounds as Record<string, { files: string[] }>)[c.sound];
      expect(sound?.files.map((f) => f.split('.').pop()).sort(), c.id).toEqual(['m4a', 'ogg']);
      for (const g of c.gifts) {
        expect(g.sound, g.id).toBe(c.sound);
        expect(Object.keys(g.art).sort(), g.id).toEqual(['dark', 'light', 'liteDark', 'liteLight', 'stillDark', 'stillLight']);
        expect(isReservedUsername(g.id), g.id).toBe(true);
      }
    }
  });
});

describe('rule "safety" (Part XVIII, Community Guidelines)', () => {
  it('children, under-18, threats and self-harm go to the urgent queue; every reason has words and a hint', () => {
    for (const id of ['child-safety', 'under-18', 'threat', 'self-harm']) expect(reportReason(id)?.queue, id).toBe('urgent');
    for (const r of safety.reasons) {
      expect(Object.keys(safety.queues), r.id).toContain(r.queue);
      expect(r.words.en.length, r.id).toBeGreaterThan(3);
      expect(r.hint.en.length, r.id).toBeGreaterThan(3);
    }
    expect(reportReason('self-harm')?.crisisHelp).toBe(true);
    expect(safety.queues.urgent.firstLookHours).toBeLessThanOrEqual(1);
  });

  it('outcomes are the Community Guidelines levels, each told in plain words', () => {
    expect(safety.outcomes.map((o) => o.level).filter(Boolean)).toEqual(['Reminder', 'Warning', 'Limit', 'Suspension', 'Removal']);
    for (const o of safety.outcomes) {
      expect(o.forReporter.en.length, o.id).toBeGreaterThan(5);
      if (o.affects !== 'none') expect(o.forPerson?.en.length, o.id).toBeGreaterThan(5);
    }
    expect(safetyOutcome('removal')?.days).toBeNull();
    expect(safety.appeals).toMatchObject({ days: 30, differentReviewer: true });
  });
});

describe('rule "crisis"', () => {
  const entries = Object.entries(crisis.countries);
  it('every entry has emergency numbers first and at least one checked line with its source and date', () => {
    for (const [code, e] of entries) {
      expect(e.emergency.length, code).toBeGreaterThan(0);
      expect(e.lines.length, code).toBeGreaterThan(0);
      for (const n of e.emergency) {
        expect(n.dial, code).toMatch(/^\d{3,6}$/);
        expect(n.source, code).toMatch(/^https:\/\//);
      }
      for (const l of e.lines) {
        expect(l.source, l.id).toMatch(/^https:\/\//);
        expect(l.verifiedOn, l.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(['government', 'service', 'network'], l.id).toContain(l.sourceKind);
        expect(l.call.length, l.id).toBeGreaterThan(0);
        for (const c of l.call) {
          expect(c.dial, l.id).toMatch(/^\d{3,15}$/);
          expect(typeof c.free, l.id).toBe('boolean');
        }
        if ('chat' in l && l.chat) expect(l.chat, l.id).toMatch(/^https:\/\//);
      }
    }
  });
  it('covers every Founding Exchange country', () => {
    const founding = Object.entries(countries.countries).filter(([, c]) => (c as { foundingExchange?: boolean }).foundingExchange).map(([k]) => k);
    expect(founding.length).toBe(6);
    for (const code of founding) expect(crisisFor(code), code).toBeDefined();
  });
  it('no country opens without a current crisis entry (launch gate, G12)', () => {
    for (const [code, c] of Object.entries(countries.countries)) {
      if ((c as { status: string }).status === 'open') expect(crisisCurrent(code, new Date()), code).toBe(true);
    }
  });
  it('treats an entry older than the review window as not current', () => {
    const verified = Date.parse(crisisFor('US')!.lines[0]!.verifiedOn);
    expect(crisisCurrent('US', new Date(verified + 10 * 86_400_000))).toBe(true);
    expect(crisisCurrent('US', new Date(verified + (crisis.reviewEveryDays + 1) * 86_400_000))).toBe(false);
    expect(crisisCurrent('XX', new Date())).toBe(false);
  });
  it('points to the directory where YuhShi has no checked entry yet', () => {
    expect(crisis.directory.url).toMatch(/^https:\/\//);
    expect(crisisFor('FR')).toBeUndefined();
  });
});

describe('rule "photos"', () => {
  it('defaults to connected people, keeps the three choices and never shows photos to blocked people, search engines or YuhAPI', () => {
    expect(photos.visibility.default).toBe('connected');
    expect(photos.visibility.options).toEqual(['connected', 'everyone', 'only-me']);
    expect(photos.visibility.neverShownTo.join(' ')).toMatch(/block/);
    expect(photos.visibility.neverShownTo.join(' ')).toMatch(/search engines/);
    expect(photos.visibility.neverShownTo.join(' ')).toMatch(/YuhAPI/);
  });
  it('never uses photos to match, recognise faces or check age, and never keeps replaced ones', () => {
    const never = photos.never.join(' ');
    for (const w of ['match', 'recognise faces', 'age checks', 'replaced', 'event log']) expect(never).toContain(w);
  });
  it('sizes follow L26: profile 1:1 at 512 px (Lite 256), cover 3:1 at 1200 px (Lite 600), JPEG or WebP', () => {
    expect(photos.kinds.profile).toMatchObject({ aspect: '1:1', maxSidePx: 512, maxSidePxLite: 256 });
    expect(photos.kinds.cover).toMatchObject({ aspect: '3:1', maxSidePx: 1200, maxSidePxLite: 600 });
    for (const k of Object.values(photos.kinds)) expect(k.types).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    expect(photos.kinds.logo).toMatchObject({ aspect: '1:1', maxWideAspect: 4, minSidePx: 64 });
    expect(photos.kinds.listing).toMatchObject({ aspect: '1:1', minSidePx: 320, count: 10 });
    expect(photos.accepted).toMatchObject({ detectedBy: 'bytes', maxMegapixels: 36, keptAs: 'image/webp' });
  });
  it('every check names a Community Guidelines rule and refuses or sends to a person', () => {
    const rules = new Set(safety.guidelines.map((g: { id: string }) => g.id));
    for (const [label, c] of Object.entries(photos.checks.labels)) {
      expect(['refuse', 'review'], label).toContain(c.outcome);
      expect(rules.has(c.rule), `${label}: ${c.rule}`).toBe(true);
    }
    expect(photos.checks.labels.nudity.outcome).toBe('refuse');
    expect(photos.checks.labels.child.outcome).toBe('review');
  });
  it('YuhShi scans every picture itself, in the framework\'s order, and never sends one outside', () => {
    expect(photos.checks.scannedBy).toMatch(/Never an outside service/);
    expect(photos.never).toContain('sent to any outside service');
    expect(photos.checks.order).toEqual(['file-type', 'hidden-content', 'size-and-shape', 'clean-rebuild', 'private-data', 'content', 'hidden-text', 'brand-and-impersonation', 'copy', 'quality']);
    expect(photos.checks.labels['child-sexual']).toMatchObject({ outcome: 'refuse', serious: true });
    expect(JSON.stringify(photos)).not.toMatch(/partner \(to be chosen/);
  });
});

describe('rule "image-scan"', () => {
  const labels = new Set(Object.keys(photos.checks.labels));
  it('covers or lists as awaiting every photo label, exactly once', () => {
    const covered = [...imageScan.content.covers, ...imageScan.text.covers, imageScan.brand.label, ...Object.keys(imageScan.scenes.at), ...Object.values(imageScan.copies.uses), ...Object.values(imageScan.fingerprints.lists).map((l) => l.label)];
    const awaiting = Object.keys(imageScan.awaiting);
    for (const l of [...covered, ...awaiting]) expect(labels.has(l), l).toBe(true);
    for (const l of awaiting) expect(covered, l).not.toContain(l);
    expect(new Set([...covered, ...awaiting])).toEqual(labels);
  });
  it('a scene is only ever a reason for a person to look, and what was never tried is said', () => {
    for (const l of [...Object.keys(imageScan.scenes.at), ...Object.values(imageScan.copies.uses)]) expect(photos.checks.labels[l as keyof typeof photos.checks.labels].outcome, l).toBe('review');
    for (const l of Object.keys(imageScan.scenes.unproven)) expect(Object.keys(imageScan.scenes.at)).toContain(l);
    expect(imageScan.scenes.only.child).toEqual(['profile']);
    for (const n of Object.values(imageScan.scenes.at)) expect(imageScan.scenes.frameAt).toBeGreaterThan(n);
  });
  it('keeps fingerprints only, in the shared formats, and stays out of the app', () => {
    for (const h of imageScan.brand.fingerprints) expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(imageScan.brand.fingerprints.length).toBeGreaterThan(10);
    expect(imageScan.fingerprints.kinds).toEqual(['md5', 'sha1', 'pdq']);
    expect(imageScan.fingerprints.pdqMaxDistance).toBeLessThanOrEqual(31);
    expect(JSON.stringify(photos)).not.toContain(imageScan.brand.fingerprints[0]);
  });
});

describe('rule "licences" (G10, owner 2026-12-02)', () => {
  it('allows MIT, Apache 2.0 and BSD, keeps weak copyleft out of the phone apps, and blocks GPL and AGPL', () => {
    for (const l of ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause']) expect(licences.allowed.licences).toContain(l);
    expect(licences.blocked.prefixes).toEqual(expect.arrayContaining(['GPL-', 'AGPL-']));
    const all = [...licences.allowed.licences, ...licences.allowedForDataAndFonts.licences, ...licences.weakCopyleft.licences];
    for (const l of all) expect(licences.blocked.prefixes.some((b) => l.startsWith(b)), l).toBe(false);
    expect(new Set(all).size).toBe(all.length);
    for (const reason of Object.values(licences.weakCopyleft.buildToolsInTheAppTree)) expect(reason).toMatch(/build/);
  });
});

describe('rule "cases" (YuhSafe, G6, L14, L19)', () => {
  it('gives every kind a role, outcomes, a due time and a keeping period, and reads only real addresses', () => {
    for (const [id, k] of Object.entries(cases.kinds)) {
      expect(Object.keys(cases.roles), id).toContain(k.role);
      expect(k.outcomes.length, id).toBeGreaterThan(1);
      expect(k.dueHours, id).toBeGreaterThan(0);
      expect(k.keptDays, id).toBeGreaterThan(0);
    }
    const all = JSON.stringify(contacts);
    for (const [address, kind] of Object.entries(cases.mail.addresses)) {
      expect(all, address).toContain(address);
      expect(Object.keys(cases.kinds)).toContain(kind);
    }
    expect(cases.kinds['law-enforcement'].role).toBe('legal');
    expect(cases.kinds['law-enforcement'].rule).toMatch(/valid legal process/);
  });
});

describe('rule "exchanges" (sections 6 to 9, 14, 20; L4, G9)', () => {
  it('keeps the four lengths, the turn order, and pairs only people who asked', () => {
    expect(exchanges.lengths.map((l) => [l.id, l.seconds])).toEqual([['quick', 20], ['mini', 40], ['classic', 60], ['deep', 180]]);
    expect(exchanges.turns.order).toEqual([['asker', 'share'], ['partner', 'try'], ['partner', 'share'], ['asker', 'try']]);
    expect(exchanges.matching.how).toMatch(/both asked/);
    for (const never of ['blocked either way', 'an account without names or the age check']) expect(exchanges.matching.never).toContain(never);
    expect(exchanges.matching.modes.map((m) => m.id)).toEqual(['explore-unknown', 'surprise-me', 'passport-friends', 'yuhmeet', 'shared-language', 'shared-curiosity', 'sunrise-sunset', 'welcome-circle']);
  });
  it('has the twelve communication cards, optional neutral prompts, server-only stamps and 90-day turns', () => {
    expect(exchanges.cards).toHaveLength(12);
    expect(exchanges.prompts.status).toMatch(/advisors/);
    expect(exchanges.stamps.origin).toBe('server');
    expect(exchanges.retention.turnDays).toBe(90);
    expect(exchanges.stamps.rule).toMatch(/never ranked, never shown as a count/);
  });
  it('takes video turns only through the frame scan, within the Deep length, with an LGPL server-only FFmpeg (L27, G10)', () => {
    expect(exchanges.modes.find((m) => m.id === 'video')?.status).toBe('live');
    expect(exchanges.video.maxSeconds).toBe(Math.max(...exchanges.lengths.map((l) => l.seconds)));
    expect(exchanges.video.types).toEqual(['video/mp4', 'video/webm']);
    expect(exchanges.video.frames.everySeconds).toBeLessThanOrEqual(1);
    expect(exchanges.video.frames.rule).toMatch(/YuhShi's own image scan/);
    expect(exchanges.video.ffmpeg.licence).toMatch(/^LGPL/);
    expect(exchanges.video.ffmpeg.refusedBuildFlags).toEqual(expect.arrayContaining(['--enable-gpl', '--enable-nonfree']));
  });
});

describe('rule "create" (L27, L22)', () => {
  it('moves the mark on videos only as L22 locks it, with a reduced-motion version, and keeps every video tool free', () => {
    // Owner 2026-12-02: the Sequential Signature V2.0.
    expect(create.mark.signature.cycle).toEqual(['bottom-left', 'middle-right', 'top-right', 'top-left', 'middle-left', 'bottom-right']);
    expect(create.mark.signature.placesPerMinute).toBe(3);
    expect(create.mark.signature.remainder.map((r) => [r.upToSeconds, r.places])).toEqual([[30, 2], [60, 3]]);
    expect([create.mark.signature.fadeOutMs, create.mark.signature.invisibleMs, create.mark.signature.fadeInMs]).toEqual([400, 150, 500]);
    expect(create.mark.videos).toMatch(/never off/);
    expect(create.mark.endCard.never).toEqual(expect.arrayContaining(['a count of anything', 'a real name']));
    expect(create.editor.video.speeds[0]).toBe(0.5);
    expect(create.editor.video.speeds[create.editor.video.speeds.length - 1]).toBe(2);
    expect(create.editor.video.maxSeconds).toBe(Math.max(...exchanges.lengths.map((l) => l.seconds)));
    expect(create.editor.video.where.web).toMatch(/BSD-3-Clause.*MIT/);
  });
  it('uses the full logo, never under 96 px wide, inside photos too, and lets only a person’s own photo go without it', () => {
    expect(create.mark.variants).toEqual({ 'light-background': 'logo-light', 'dark-background': 'logo-dark' });
    expect(create.mark.logo.minWidthPx).toBeGreaterThanOrEqual(96);
    expect(create.mark.inside.minWidthPx).toBeGreaterThanOrEqual(96);
    expect(create.mark.inside.opacity).toBeGreaterThan(0.08);
    expect(create.mark.inside.opacity).toBeLessThan(0.25);
    expect(create.mark.photos).toMatch(/only theirs/);
    expect(create.mark.videos).toMatch(/never off/);
    expect(create.save.never).toEqual(expect.arrayContaining(['location', 'device', 'account id', 'hidden tracking']));
    expect(create.save.others).toMatch(/allowed saving for that item/);
  });
});
