/** The web address system on the site (owner, 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { addresses } from '@yuhshi/registers';
import { GET as security } from '../app/.well-known/security.txt/route';
import { GET as llms } from '../app/llms.txt/route';
import { preferredLanguage, stepFor } from '../lib/addresses';

describe('addresses on yuhshi.com', () => {
  const right = (path: string, search = '', reads = 'en') => stepFor(path, search, reads);
  it('puts everything that is wrong with an address right in one step', () => {
    expect(right('/Glint/M4X8WDZK/')).toEqual({ redirect: '/glint/m4x8wdzk', status: 301 });
    expect(right('/glint/m4x8wdzk', '?utm_source=x&lang=fr')).toEqual({ redirect: '/glint/m4x8wdzk?lang=fr', status: 301 });
    expect(right('/en/FAQ/', '?fbclid=1')).toEqual({ redirect: '/help', status: 301 });
    expect(right('/plans/pass', '?country=ng')).toEqual({ redirect: '/pricing/personal?country=ng', status: 301 });
  });
  it('has English at the root and never jumps to another language by itself', () => {
    expect(right('/', '', 'fr')).toEqual({ page: { path: '/en' } });
    expect(right('/en')).toEqual({ redirect: '/', status: 301 });
    expect(right('/en/support')).toEqual({ redirect: '/support', status: 301 });
    expect(right('/support', '', 'fr')).toEqual({ page: { path: '/en/support' } });
    expect(right('/not-a-page')).toEqual({ page: { path: '/en/not-a-page' } });
    // A language the site isn't in yet leads to the English page, for now.
    expect(right('/ar/emails/stop', '?key=k')).toEqual({ redirect: '/emails/stop?key=k', status: 302 });
    expect(preferredLanguage('fr-FR,fr;q=0.9,en;q=0.8')).toBe('en');
  });
  it('reads items by their code and people by their username, without a language where they are never in search', () => {
    expect(right('/market/lagos-cookbook-x3ad6pqe')).toEqual({ item: { kind: 'market', code: 'x3ad6pqe', name: 'lagos-cookbook', lang: 'en' } });
    expect(right('/@ama.mensah')).toEqual({ person: { username: 'ama.mensah', lang: 'en' } });
    expect(right('/en/@ama.mensah')).toEqual({ redirect: '/@ama.mensah', status: 301 });
    // A public list of saved videos (owner, 2026-12-17): its own address under the person.
    expect(right('/@ama.mensah/lists/k7m2p9qa')).toEqual({ list: { username: 'ama.mensah', code: 'k7m2p9qa', lang: 'en' } });
    expect(right('/@ama.mensah/lists/not-a-code!')).toEqual({ page: { path: '/en/@ama.mensah/lists/not-a-code!' } });
    for (const p of ['/blog/videos-now-fill-the-whole-screen', '/blog/topics/safety', '/facts', '/countries/ghana', '/invite/abcd2345']) expect(right(p)).toEqual({ page: { path: `/en${p}` } });
    for (const p of ['/_next/static/x.js', '/sitemap.xml', '/llms.txt', '/yuhshi-day.ics', '/.well-known/security.txt']) expect(right(p)).toBeNull();
  });
  it('sends each old address to a live page, and never to another old one', () => {
    const live = new Set(addresses.pages.filter((p) => p.status === 'live').map((p) => p.path));
    for (const r of addresses.redirects) expect(live.has(r.to), r.from).toBe(true);
  });
  it('never starts a page with a language’s code, so an address can’t be read two ways', () => {
    for (const p of addresses.pages) expect(right(p.path), p.path).not.toHaveProperty('status', 302);
  });
});
describe('what search engines, AI readers and testers look for', () => {
  it('lists live, searchable pages for AI readers, from the registers alone', async () => {
    const text = await (await llms()).text();
    expect(text).toMatch(/^# YuhShi\n\n> /);
    expect(text).toContain('https://yuhshi.com/pricing');
    expect(text).not.toMatch(/yuhshi\.com\/(en|@|invite|emails)/);
  });
  it('says where to report a weakness, for less than a year ahead', async () => {
    const text = await (await security()).text();
    expect(text).toContain('Contact: mailto:security@yuhshi.com');
    const ends = Date.parse(/Expires: (.+)/.exec(text)![1]!) - Date.now();
    expect(ends).toBeGreaterThan(30 * 86_400_000);
    expect(ends).toBeLessThan(365 * 86_400_000);
  });
});
