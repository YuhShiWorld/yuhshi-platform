/**
 * @yuhshi/registers — the single sources everything public is built from (YuhReach, Framework V1 WF-1).
 * The JSON lives in /registers at the repo root; this package types it, joins it and is where
 * the universal rules are tested.
 */
import { isCulturePart, type CulturePart } from './culture-art';
import names from '../../../registers/names.v1.json';
import catalog from '../../../registers/catalog.v1.json';
import addresses from '../../../registers/addresses.v1.json';
import placements from '../../../registers/placements.v1.json';
import search from '../../../registers/search.v1.json';
import breadcrumbs from '../../../registers/breadcrumbs.v1.json';
import contacts from '../../../registers/contacts.v1.json';
import placeholders from '../../../registers/placeholders.v1.json';
import company from '../../../registers/company.v1.json';
import storage from '../../../registers/storage.v1.json';
import navigation from '../../../registers/navigation.v1.json';
import countries from '../../../registers/countries.v1.json';
import waysIn from '../../../registers/ways-in.v1.json';
import orders from '../../../registers/orders.v1.json';
import { currencyDigits, moneyDigits } from './currency-digits';
import currencies from '../../../registers/currencies.v1.json';
import safety from '../../../registers/safety.v1.json';
import crisis from '../../../registers/crisis.v1.json';
import photos from '../../../registers/photos.v1.json';
import avatars from '../../../registers/avatars.v1.json';
import placesRegister from '../../../registers/places.v1.json';
import languagesRegister from '../../../registers/languages.v1.json';
import scriptsRegister from '../../../registers/scripts.v1.json';
import languageWaves from '../../../registers/language-waves.v1.json';

export { names, catalog, addresses, placements, search, breadcrumbs, contacts, placeholders, company, storage, navigation, countries, waysIn, orders, currencies };
// Partner registers (partners, connectors, coverage) are staff and server only: '@yuhshi/registers/partners'.

export type NameEntry = (typeof names.names)[number];
export type CatalogItem = (typeof catalog.items)[number] & { name?: string; label?: string };
export type PageEntry = (typeof addresses.pages)[number];
export type Language = string;

const nameByName = new Map<string, NameEntry>(names.names.map((n) => [n.name, n]));
const itemById = new Map<string, CatalogItem>(catalog.items.map((i) => [i.id, i as CatalogItem]));
const pageById = new Map<string, PageEntry>(addresses.pages.map((p) => [p.id, p]));

export const siteLanguages: readonly string[] = addresses.siteLanguages;
export const ORIGIN = `https://${addresses.host}`;

export function nameEntry(name: string): NameEntry | undefined {
  return nameByName.get(name);
}

export function page(id: string): PageEntry {
  const p = pageById.get(id);
  if (!p) throw new Error(`Unknown page "${id}": add it to registers/addresses.v1.json`);
  return p;
}

export function isLive(pageId: string): boolean {
  return page(pageId).status === 'live';
}

/**
 * What stands in front of an address on yuhshi.com for a language (Address Framework, owner 2026-12-09): nothing for
 * English, `/fr` for a language the site is in, and English for one it isn't in yet, so no link leads nowhere.
 */
export const siteFolder = (lang: Language = 'en'): string => (lang !== 'en' && siteLanguages.includes(lang) ? `/${lang}` : '');
/** The home page in a language. */
export const siteHome = (lang: Language = 'en'): string => siteFolder(lang) || '/';

/** The address of a page in a language. */
export function href(pageId: string, lang: Language = 'en'): string {
  const path = page(pageId).path;
  return path === '/' ? siteHome(lang) : `${siteFolder(lang)}${path}`;
}

/** Text for an item: a Yuh name carries its plain word in brackets ("YuhWork (Services)"). */
export function itemLabel(item: CatalogItem): string {
  if (item.name) {
    const n = nameByName.get(item.name);
    if (!n) throw new Error(`"${item.name}" is not in the names register`);
    return n.kind === 'plan' ? n.name : `${n.name} (${n.plainWord})`;
  }
  return item.label ?? item.id;
}

export interface FooterLink {
  id: string;
  label: string;
  href: string;
}
export interface FooterColumn {
  id: string;
  label: string;
  links: FooterLink[];
}

/**
 * The footer model (Placeholder and Footer Framework, Part 2): exactly what the placements
 * register places there, limited to pages that are live. Empty columns are left out.
 */
import { menuSort } from './menu-order';
export function footerModel(lang: Language = 'en'): { columns: FooterColumn[]; legal: FooterLink[] } {
  const link = (id: string): FooterLink | null => {
    const item = itemById.get(id);
    if (!item) throw new Error(`Footer item "${id}" is not in the catalog`);
    return isLive(item.page) ? { id, label: itemLabel(item), href: href(item.page, lang) } : null;
  };
  const columns = placements.footer.columns
    // Menu order (owner, 2026-12-18, LOCKED): the columns keep their order; links inside each column are A–Z.
    .map((c) => ({ id: c.id, label: c.label, links: menuSort(c.items.map(link).filter((l): l is FooterLink => l !== null), (l) => l.label, lang) }))
    .filter((c) => c.links.length > 0);
  const legal = placements.footer.legal.map(link).filter((l): l is FooterLink => l !== null);
  return { columns, legal };
}

type SearchPage = { index: boolean; structuredData: string[]; words: Record<string, { title: string; description: string }> };
const searchPages = search.pages as Record<string, SearchPage>;

/** The head of a page: title, description, canonical and language versions. */
export function pageHead(pageId: string, lang: Language = 'en') {
  const entry = searchPages[pageId];
  if (!entry) throw new Error(`No search entry for "${pageId}" (rule "seo")`);
  const words = entry.words[lang];
  if (!words) throw new Error(`No ${lang} words for "${pageId}" (rule "seo")`);
  const languages: Record<string, string> = Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${href(pageId, l)}`]));
  languages['x-default'] = `${ORIGIN}${href(pageId)}`;
  return { ...words, canonical: `${ORIGIN}${href(pageId, lang)}`, languages, index: entry.index, structuredData: entry.structuredData };
}

/** Live, indexable pages in every site language, for the sitemap. */
export function sitemapEntries(): Array<{ url: string; languages: Record<string, string> }> {
  return addresses.pages
    .filter((p) => p.status === 'live' && p.indexable)
    .map((p) => {
      const languages: Record<string, string> = Object.fromEntries(siteLanguages.map((l) => [l, `${ORIGIN}${href(p.id, l)}`]));
      languages['x-default'] = `${ORIGIN}${href(p.id)}`;
      return siteLanguages.map((l) => ({ url: `${ORIGIN}${href(p.id, l)}`, languages }));
    })
    .flat();
}

/** The breadcrumb trail from home to the page. */
export function trail(pageId: string, lang: Language = 'en'): Array<{ id: string; label: string; href: string }> {
  const parents = breadcrumbs.parents as Record<string, string | null>;
  const labels = breadcrumbs.labels as Record<string, Record<string, string>>;
  const out: Array<{ id: string; label: string; href: string }> = [];
  let id: string | null = pageId;
  while (id) {
    out.unshift({ id, label: labels[id]?.[lang] ?? id, href: href(id, lang) });
    id = parents[id] ?? null;
  }
  return out;
}

/** Plain words and descriptions of the divisions, in register order (facts page, footer, search). */
export function divisions(): NameEntry[] {
  return names.names.filter((n) => n.kind === 'division');
}

export type StorageItem = (typeof storage.items)[number];

/** Is this device storage name in the register? Code that keeps anything on a device asks first (rule "storage"). */
export function storageItem(name: string): StorageItem | undefined {
  return storage.items.find((i) => i.name === name);
}

export interface StorageChange {
  date: string;
  items: string[];
  change: Record<string, string>;
}

/** The storage register's history, newest first (Cookies page: "the date it last changed and the history of changes"). */
export function storageChanges(): StorageChange[] {
  return [...((storage as { changes?: StorageChange[] }).changes ?? [])].sort((a, b) => b.date.localeCompare(a.date));
}

/** When an item last changed, from the history. */
export function storageItemChanged(name: string): string | undefined {
  return storageChanges().find((c) => c.items.includes(name))?.date;
}

export type Screen = (typeof navigation.screens)[number];

const pageId = (id: string) => id in (breadcrumbs.parents as Record<string, string | null>);
/** Where Back goes when there is no history: the register parent (Navigation Framework, rule "navigation"). */
export function backTarget(screenId: string, lang: Language = 'en'): { id: string; label: string; href: string } | null {
  const screen = navigation.screens.find((s) => s.id === screenId);
  if (!screen) {
    // A public page is in the breadcrumb register: Back goes one step up its trail.
    const up = pageId(screenId) ? trail(screenId, lang).at(-2) : undefined;
    return up ?? null;
  }
  if (!screen.parent) return null;
  const parent = navigation.screens.find((s) => s.id === screen.parent)!;
  const label = (parent.title as Record<string, string>)[lang] ?? parent.title.en;
  return { id: parent.id, label, href: href(parent.id, lang) };
}

/** "Back" and "Back to {screen}" words in the given language. */
export function backWords(lang: Language = 'en'): { back: string; backTo: (screen: string) => string } {
  const w = navigation.words as Record<string, Record<string, string>>;
  const backTo = w.backTo![lang] ?? w.backTo!.en!;
  return { back: w.back![lang] ?? w.back!.en!, backTo: (screen) => backTo.replace('{screen}', screen) };
}

export type CountryPack = typeof countries.defaults & { foundingExchange?: boolean };

/** The country pack for an ISO alpha-2 code: its own entry over the defaults (rule "countries"). */
export function countryPack(code: string): CountryPack {
  const own = (countries.countries as Record<string, Partial<CountryPack>>)[code.toUpperCase()] ?? {};
  return { ...countries.defaults, ...own } as CountryPack;
}

/** Sign-in and sign-up buttons in display order: YuhShi's own ways, then the separator, then outside providers (rule "ways-in"). */
export function signInOptions(mode: 'sign-up' | 'sign-in', lang: Language = 'en'): Array<{ id: string; label: string; outside: boolean } | { separator: string }> {
  const label = (l: Record<string, string>) => l[lang] ?? l.en!;
  const own = waysIn.own.filter((w) => mode === 'sign-in' || !('signInOnly' in w && w.signInOnly)).map((w) => ({ id: w.id, label: label(w.label), outside: false }));
  const outside = waysIn.outside.map((w) => ({ id: w.id, label: label(w.label), outside: true }));
  return [...own, { separator: label(waysIn.separator) }, ...outside];
}

export type OrderKind = (typeof orders.kinds)[number];

/** An order kind with its delivery way, needs and review window (rule "orders", L18). */
export function orderKind(id: string): OrderKind {
  const k = orders.kinds.find((x) => x.id === id);
  if (!k) throw new Error(`Unknown order kind: ${id}`);
  return k;
}

export { currencyDigits } from './currency-digits';
/** The currency for a country (owner rule 2026-12-01: currency follows the country, never the language). */
export function currencyFor(country: string): string {
  const entry = (currencies.countries as Record<string, { currency: string }>)[country.toUpperCase()];
  if (!entry) throw new Error(`Unknown country: ${country}`);
  return entry.currency;
}

/**
 * Shows an amount: the currency comes from the country, the language only sets how the number
 * and symbol are written. An amount already in another currency is never relabelled.
 */
export function formatMoney(minor: number, currency: string, language: Language): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency, ...moneyDigits(minor, currency) }).format(minor / 10 ** currencyDigits(currency));
}

// YuhSafe (Part XVIII): report reasons, queues, outcomes and appeals.
export { safety };
export type ReportReason = (typeof safety.reasons)[number];
export type SafetyOutcome = (typeof safety.outcomes)[number];

export function reportReason(id: string): ReportReason | undefined {
  return safety.reasons.find((r) => r.id === id);
}

export function safetyOutcome(id: string): SafetyOutcome | undefined {
  return safety.outcomes.find((o) => o.id === id);
}

/** Crisis resources per country (G12, W4.4): emergency numbers first, then checked crisis lines. Ships in the app, so it works offline. */
export { crisis };
export type CrisisEntry = {
  emergency: { dial: string; for: 'all' | 'police' | 'ambulance'; note?: string; source: string; sourceKind: string }[];
  lines: {
    id: string; name: string; call: { dial: string; display?: string; free: boolean; note?: string }[];
    text?: string; chat?: string; hours: string; languages: string[]; source: string; sourceKind: string; verifiedOn: string;
  }[];
};
export function crisisFor(country: string | null | undefined): CrisisEntry | undefined {
  if (!country) return undefined;
  return (crisis.countries as Record<string, CrisisEntry>)[country.toUpperCase()];
}
/** True when every line of the country's entry was checked within the review window, measured at `on`. */
export function crisisCurrent(country: string, on: Date): boolean {
  const e = crisisFor(country);
  if (!e || !e.emergency.length || !e.lines.length) return false;
  const max = crisis.reviewEveryDays * 86_400_000;
  return e.lines.every((l) => on.getTime() - Date.parse(l.verifiedOn) <= max);
}

/** Profile and cover photos (L26): sizes, who sees them, what never happens to them and the checks before anyone else sees one. */
export { photos };

/** Nothing beside the register's parts but a culture pattern (avatars.v1.json culture). */
const ofRegister = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k) || k === 'culture') && (o.culture === undefined || isCulturePart(o.culture));
/** YuhShi avatar parts (L26): every part free, drawn on the phone. */
export { avatars };
export type AvatarParts = { [K in keyof typeof avatars.parts]: (typeof avatars.parts)[K]['options'][number] } & { culture?: CulturePart };
/** True when every avatar part is one of the register's options; the app and the server use the same check. */
export function isAvatarSpec(v: unknown): v is AvatarParts {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(avatars.parts) as (keyof typeof avatars.parts)[];
  return ofRegister(o, keys) && keys.every((k) => (avatars.parts[k].options as readonly string[]).includes(o[k] as string));
}
export type CoverParts = { [K in keyof typeof avatars.cover.parts]: (typeof avatars.cover.parts)[K]['options'][number] } & { culture?: CulturePart };
/** True when every YuhShi cover part is one of the register's options. */
export function isCoverSpec(v: unknown): v is CoverParts {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(avatars.cover.parts) as (keyof typeof avatars.cover.parts)[];
  return ofRegister(o, keys) && keys.every((k) => (avatars.cover.parts[k].options as readonly string[]).includes(o[k] as string));
}

// Cases from outside the in-app reports (YuhSafe, G6, L14, L19): mail, copyright, trademark, brand and username review.
import casesRegister from '../../../registers/cases.v1.json';
export const cases = casesRegister;
export type CaseKind = keyof typeof casesRegister.kinds;

import exchangesRegister from '../../../registers/exchanges.v1.json';
/** A YuhShi (exchange): lengths, turns, matching, prompts, cards, stamps and keeping (rule "exchanges"). */
export const exchanges = exchangesRegister;
export type ExchangeLength = (typeof exchangesRegister.lengths)[number]['id'];
export type MatchingMode = (typeof exchangesRegister.matching.modes)[number]['id'];

import createRegister from '../../../registers/create.v1.json';
/** Create and Save (L27): the Orbit Mark on saved files, what may be saved and how (rule "create"). */
export const create = createRegister;
export { titleCaseProblems, toTitleCase, SMALL_WORDS, toSentenceCase, sentenceCaseProblems, keepNames } from './case';


/**
 * The shared CruxOmni list (owner, 2026-12-10, LOCKED): all 248 countries and territories and all 122 languages,
 * generated from LynkOmni v0.184.0 by scripts/generate-places.py. Every list of places or languages reads these,
 * whatever each item's readiness (owner: "listed where applicable even if not yet built").
 */
export type Place = (typeof placesRegister.places)[number];
export type LanguageEntry = (typeof languagesRegister.languages)[number];
export const places: readonly Place[] = placesRegister.places;
export const languages: readonly LanguageEntry[] = languagesRegister.languages;
export const scripts = scriptsRegister.scripts as Record<string, { font: string; direction: 'ltr' | 'rtl'; noForcedCase: boolean }>;
export { languageWaves };
/** Every language code people can choose from: the 121 plus Norwegian "no" (served by Bokmål). */
export const languageCodes: readonly string[] = [...languages.map((l) => l.code), ...Object.keys(languagesRegister.aliases)];
export const placeByCode = (code: string): Place | undefined => places.find((p) => p.code === code.toUpperCase());
export const languageByCode = (code: string): LanguageEntry | undefined => {
  const c = (languagesRegister.aliases as Record<string, string>)[code] ?? code;
  return languages.find((l) => l.code === c);
};

