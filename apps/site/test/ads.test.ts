/** The YuhAds library on yuhshi.com (registers/ads.v1.json library): its address, its query and what it never shows. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addresses } from '@yuhshi/registers';
import { formatWord, isAdId, libraryQuery, placeWords } from '../lib/ads';

describe('YuhAds library', () => {
  it('is live at /ads', () => {
    expect(addresses.pages.find((p) => p.id === 'yuhads')).toMatchObject({ status: 'live', path: '/ads' });
  });
  it('asks the API only for words, a real country code and a date to go on from', () => {
    expect(libraryQuery({})).toBe('');
    expect(libraryQuery({ q: '  Kente  shop ', country: 'GH' })).toBe('?q=Kente++shop&country=GH');
    expect(libraryQuery({ country: 'gh; drop', cursor: 'yesterday' })).toBe('');
    expect(libraryQuery({ cursor: '2026-12-24T10:00:00.000Z' })).toBe('?cursor=2026-12-24T10%3A00%3A00.000Z');
    expect(libraryQuery({ q: 'x'.repeat(200) }).length).toBeLessThan(90);
  });
  it('passes pictures through only for real ad ids', () => {
    expect(isAdId('adv_01JDX4Q2M8N5P6R7S8T9V0W1Y2')).toBe(true);
    expect(isAdId('../../v1/me')).toBe(false);
  });
  it('names every kind of ad and place in words', () => {
    expect(formatWord('carousel')).toBe('Carousel');
    expect(formatWord('unknown')).toBe('Ad');
    expect(placeWords(['yarns', 'instream', 'nowhere'])).toEqual(['Between YuhYarns', 'Inside long videos']);
  });
  it('never shows a number, a price or who saw an ad', () => {
    const src = readFileSync(resolve(__dirname, '..', 'app/[lang]/ads/page.tsx'), 'utf8');
    expect(src).not.toMatch(/views|clicks|spent|budget|cents|\.results/);
  });
});
