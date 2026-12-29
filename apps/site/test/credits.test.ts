import { describe, expect, it } from 'vitest';
import { credits, licenceTexts, works } from '../lib/credits';
import { dayScript } from '../components/DayBanner';

describe('yuhshi.com/open-source', () => {
  it('names every package with its licence, links only to web addresses, and gives the licences in full', () => {
    const all = credits();
    expect(all.length).toBeGreaterThan(400);
    for (const c of all) expect(c.licence && c.version, c.name).toBeTruthy();
    expect(all.some((c) => c.name === 'react')).toBe(true);
    for (const c of all) if (c.url) expect(c.url).toMatch(/^https:\/\//);
    const text = licenceTexts();
    for (const c of all) expect(text, c.name).toContain(c.name);
    expect(text).toContain('Permission is hereby granted, free of charge');
    expect(text).not.toContain('/home/');
    const { made, servers } = works();
    expect(made.map((w) => w.name)).toEqual(['Figtree', 'flag-icons', 'emojibase', 'TinyCLIP', 'MediaPipe Selfie Segmentation']);
    expect(new Set(servers.map((s) => s.name)).size).toBe(servers.length);
  });
});

describe('YuhShi Day’s line on yuhshi.com', () => {
  const on = (now: string) => {
    let said: string | null = null;
    class Fixed extends Date {
      constructor() {
        super(now);
      }
    }
    Object.assign(Fixed, { UTC: Date.UTC, parse: Date.parse });
    new Function('Date', 'document', dayScript)(Fixed, { documentElement: { setAttribute: (_: string, v: string) => (said = v) } });
    return said;
  };
  it('shows from 30 days before, changes on the day, and is gone the next', () => {
    expect([on('2027-09-08T12:00:00'), on('2027-09-09T00:01:00'), on('2027-10-08T23:59:00'), on('2027-10-09T00:01:00'), on('2027-10-09T23:59:00'), on('2027-10-10T00:01:00')]).toEqual([null, 'soon', 'soon', 'on', 'on', null]);
  });
});
