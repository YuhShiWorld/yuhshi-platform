/** The web address system on the site (owner, 2026-12-09). */
import { describe, expect, it } from 'vitest';
import { preferredLanguage, stepFor } from '../lib/addresses';

describe('addresses on yuhshi.com', () => {
  it('keeps one style: lower case, no trailing slash, no tracking tags', () => {
    expect(stepFor('/en/Glint/M4X8WDZK/', '')).toEqual({ redirect: '/en/glint/m4x8wdzk', status: 301 });
    expect(stepFor('/en/glint/m4x8wdzk', '?utm_source=x&lang=fr')).toEqual({ redirect: '/en/glint/m4x8wdzk?lang=fr', status: 301 });
  });
  it('opens a link without a language in the reader’s language', () => {
    expect(stepFor('/glint/m4x8wdzk', '', 'en')).toEqual({ redirect: '/en/glint/m4x8wdzk', status: 302 });
    expect(stepFor('/support', '', 'en')).toEqual({ redirect: '/en/support', status: 302 });
    expect(stepFor('/faq', '', 'en')).toEqual({ redirect: '/en/faq', status: 302 });
    expect(stepFor('/not-a-page', '', 'en')).toBeNull();
    expect(stepFor('/@ama.mensah', '', 'en')).toEqual({ redirect: '/en/@ama.mensah', status: 302 });
    expect(preferredLanguage('fr-FR,fr;q=0.9,en;q=0.8')).toBe('en');
  });
  it('reads items by their code and people by their username; other pages pass', () => {
    expect(stepFor('/en/market/lagos-cookbook-x3ad6pqe', '')).toEqual({ item: { kind: 'market', code: 'x3ad6pqe', name: 'lagos-cookbook', lang: 'en' } });
    expect(stepFor('/en/@ama.mensah', '')).toEqual({ person: { username: 'ama.mensah', lang: 'en' } });
    // A public list of saved videos (owner, 2026-12-17): its own address under the person, in the reader's language.
    expect(stepFor('/en/@ama.mensah/lists/k7m2p9qa', '')).toEqual({ list: { username: 'ama.mensah', code: 'k7m2p9qa', lang: 'en' } });
    expect(stepFor('/@ama.mensah/lists/k7m2p9qa', '', 'fr')).toEqual({ redirect: '/fr/@ama.mensah/lists/k7m2p9qa', status: 302 });
    expect(stepFor('/en/@ama.mensah/lists/not-a-code!', '')).toBeNull();
    // YuhBlog (B25): its own pages in every language; without one, the reader's.
    expect(stepFor('/en/blog', '')).toBeNull();
    expect(stepFor('/en/blog/videos-now-fill-the-whole-screen', '')).toBeNull();
    expect(stepFor('/blog/topics/safety', '', 'fr')).toEqual({ redirect: '/fr/blog/topics/safety', status: 302 });
    expect(stepFor('/en/facts', '')).toBeNull();
    expect(stepFor('/_next/static/x.js', '')).toBeNull();
  });
});
