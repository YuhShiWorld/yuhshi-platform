/** The pages about services for businesses and for people who earn: every one is open, leads into the app and beside, and promises nothing. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import addresses from '../../../registers/addresses.v1.json';
import navigation from '../../../registers/navigation.v1.json';
import { ecosystemPrices } from '@yuhshi/contracts';
import { services, type ServiceId } from '../lib/services';

describe('service pages', () => {
  const live = new Map(addresses.pages.filter((p) => p.status === 'live').map((p) => [p.id, p.path]));
  it('each is open at its address, and links only pages that are open', () => {
    for (const id of Object.keys(services) as ServiceId[]) {
      const path = live.get(id);
      expect(path, id).toBeTruthy();
      expect(readFileSync(join(import.meta.dirname, `../app/[lang]${path}/page.tsx`), 'utf8')).toContain(`id="${id}"`);
      for (const b of services[id].beside) expect(live.has(b.page), `${id} › ${b.page}`).toBe(true);
    }
  });
  it('its button opens a screen the app has', () => {
    const screens = navigation.screens.map((s) => ('path' in s ? s.path : null));
    for (const s of Object.values(services)) if (s.door) expect(screens).toContain(new URL(s.door.to).pathname);
  });
  it('says the prices of the price list', () => {
    const says = JSON.stringify(services);
    expect(says).toContain(`${ecosystemPrices.insights.feePercent.company}% for companies`);
    expect(says).toContain(`$${ecosystemPrices.insights.trendsMonthly / 100} a month`);
    expect(says).not.toMatch(/undefined|NaN/);
  });
});
