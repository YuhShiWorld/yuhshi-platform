/** Universal rules applied to the site's own source (registers/universal.v1.json). */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { findInternalNames } from '@yuhshi/contracts';
import { placeholders } from '@yuhshi/registers';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === 'node_modules' || f === '.next' || f === 'fonts' ? [] : files(p);
    return /\.(tsx?|css)$/.test(f) ? [p] : [];
  });
}
const root = join(__dirname, '..');
const source = ['app', 'components', 'lib'].flatMap((d) => files(join(root, d))).map((p) => ({ p, text: readFileSync(p, 'utf8') }));

describe('site source', () => {
  it('never writes a language into an address: href(), siteFolder() or siteHome() do it (rule "addresses")', () => {
    for (const { p, text } of source.filter((f) => !/lib\/addresses\.ts$/.test(f.p))) expect(text, p).not.toMatch(/(?<![\w.])["'`]\/en(?=[\/"'`?#])|["'`}]\/\$\{(\w+\.)?(lang|l)\}/);
  });
  it('never shows an internal name', () => {
    for (const { p, text } of source) expect(findInternalNames(text), p).toEqual([]);
  });
  it('never links WhatsApp', () => {
    for (const { p, text } of source) expect(text.toLowerCase(), p).not.toMatch(/whatsapp|wa\.me/);
  });
  it('never shows filler text or the retired tagline', () => {
    for (const { p, text } of source.filter((f) => f.p.endsWith('.tsx'))) {
      for (const bad of placeholders.neverOnScreen) expect(text.toLowerCase(), p).not.toMatch(new RegExp(`\\b${bad.toLowerCase()}\\b`));
      expect(text, p).not.toMatch(/collect followers|Collect the world/);
    }
  });
  it('types the tagline and copyright line nowhere: they come from @yuhshi/contracts', () => {
    for (const { p, text } of source) {
      expect(text, p).not.toContain('person to person');
      expect(text, p).not.toContain('All rights reserved');
    }
  });
  it('uses no raw colours in components (tokens only)', () => {
    for (const { p, text } of source.filter((f) => f.p.endsWith('.tsx'))) expect(text, p).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
  it('types no email address: every address comes from the contacts register (L14)', () => {
    for (const { p, text } of source) expect(text, p).not.toMatch(/[a-z0-9._+-]+@([a-z]+\.)?(yuhshi|cruxomni)\.com/i);
  });
  it('sets no cookies and keeps nothing on the device: public pages are cookieless (L15)', () => {
    for (const { p, text } of source) {
      expect(text, p).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB|next\/headers|set-cookie/i);
    }
  });
  it('gives every page below Home a Back link and breadcrumbs to its parent (L16, no dead ends)', () => {
    const pages = source.filter(({ p }) => /app\/\[lang\]\/[^/[]+\/page\.tsx$/.test(p));
    expect(pages.length).toBeGreaterThan(0);
    for (const { p, text } of pages) {
      // Either directly, or through the shared PublicPage frame, which carries both.
      if (/<PublicPage pageId=/.test(text) || /<PricePage \{\.\.\.props\} pageId=/.test(text) || /<ServicePage id=/.test(text)) continue;
      expect(text, p).toMatch(/<BackLink pageId=/);
      expect(text, p).toMatch(/<Breadcrumbs pageId=/);
    }
    const frame = source.find(({ p }) => p.endsWith(join('components', 'PublicPage.tsx')))!.text;
    expect(frame).toMatch(/<BackLink pageId=/);
    expect(frame).toMatch(/<Breadcrumbs pageId=/);
  });
  it('keeps pages fast to return to: no unload handlers, same-site prefetch only (L16)', () => {
    for (const { p, text } of source) expect(text, p).not.toMatch(/['"](?:before)?unload['"]|onunload|onbeforeunload/);
    const layout = source.find(({ p }) => p.endsWith(join('[lang]', 'layout.tsx')))!.text;
    expect(layout).toMatch(/type="speculationrules"/);
    expect(layout).not.toMatch(/https?:\/\//);
  });
  it('turns a wrong address into a page with Back and Home, never a dead end (L16)', () => {
    const nf = source.find(({ p }) => p.endsWith('global-not-found.tsx'));
    expect(nf, 'global-not-found.tsx').toBeTruthy();
    expect(nf!.text).toMatch(/index: false/);
    // One screen for every way of getting there, also a country or an item that isn't there.
    expect(nf!.text).toMatch(/<NotFoundPage /);
    expect(source.find(({ p }) => p.endsWith(join('[lang]', 'not-found.tsx')))!.text).toMatch(/<NotFoundPage /);
    const page = source.find(({ p }) => p.endsWith('NotFoundPage.tsx'))!.text;
    expect(page).toMatch(/<BackLink /);
    expect(page).toMatch(/href\('home'/);
  });
  it('loads no third-party scripts', () => {
    for (const { p, text } of source) expect(text, p).not.toMatch(/<script[^>]+src=["']https?:/);
  });
  it('uses only the agreed waiting words', () => {
    const form = readFileSync(join(root, 'components/PledgeForm.tsx'), 'utf8');
    expect(form).toContain("'Working'");
    expect(placeholders.waiting.words).toContain('Working');
  });
});

describe('outside sign-in (L17)', () => {
  it('loads nothing from Google, Microsoft or Apple on any page', () => {
    for (const { p, text } of source) {
      expect(text, p).not.toMatch(/accounts\.google\.com|gstatic\.com|login\.microsoftonline\.com|appleid\.(apple|cdn-apple)\.com/);
    }
  });
});
