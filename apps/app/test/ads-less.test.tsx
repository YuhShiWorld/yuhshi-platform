/** See less of this (registers/ads.v1.json less): on the person's device alone, never sent. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';
import { resetVisit } from '../src/ads';
import { canSeeLess, lessAllows, readLess } from '@yuhshi/registers/ads';

afterEach(() => {
  cleanup();
  resetVisit();
});

const AD = { show: 'ash_1', id: 'adv_1', format: 'search', by: 'Okafor Textiles', lang: 'en', headline: 'Weave your own scarf', words: 'A two-hour workshop.', thing: { kind: 'link', id: null }, host: 'okafor.example', why: { country: true, language: false, topic: null, search: false } };

function start(path: string, answers: Record<string, unknown>, prefs: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ path: string; method: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const url = new URL(input, 'https://api.test');
    const key = `${init?.method ?? 'GET'} ${url.pathname}`;
    asked.push({ path: url.pathname, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = answers[key];
    if (hit) return new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } });
    return real(input, init);
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', ...prefs } as never });
  render(<App platform={device} />);
  return { api, asked, device };
}
const EVENTS = { 'GET /v1/events': { events: [{ id: 'yev_1', title: 'Drum night', about: null, topic: 'music', place: null, language: 'en', startsAt: '2026-12-27T18:00:00.000Z', minutes: 60, audience: 'public', spaceId: null, host: null, youAreHost: false, youAreGoing: false, full: false, live: false, canOpen: false, cancelled: false, ended: false, removed: false, counts: null }] }, 'POST /v1/ads/one': { ad: AD }, 'POST /v1/ads/adv_1/hide': {} };

const DAY = 86_400_000;
const WITH = { ...EVENTS, 'POST /v1/ads/one': { ad: { ...AD, format: 'photo', subject: 'clothes', why: { ...AD.why, topic: 'music' } } } };

describe('the sums, by hand', () => {
  it('lets one ad about it through in 7 days, whatever is kept and whatever the clock says', () => {
    const less = { clothes: 100 * DAY };
    expect([lessAllows(less, 'clothes', 100 * DAY + 1), lessAllows(less, 'clothes', 107 * DAY - 1), lessAllows(less, 'clothes', 107 * DAY), lessAllows(less, 'food', 100 * DAY), lessAllows(less, null, 100 * DAY)]).toEqual([false, false, true, true, true]);
    // A clock set back by a year doesn't hold it for a year.
    expect(lessAllows({ clothes: 465 * DAY }, 'clothes', 100 * DAY)).toBe(true);
    expect([readLess(null), readLess('no'), readLess('[1]'), readLess('{"clothes":5,"other":5,"faith":5,"food":"x"}')]).toEqual([{}, {}, {}, { clothes: 5 }]);
    expect([canSeeLess('clothes'), canSeeLess('other'), canSeeLess(undefined)]).toEqual([true, false, false]);
  });
});

describe('see less of this', () => {
  it('takes the ad away and keeps the next ones out, on this device, telling nobody', async () => {
    const { asked, device } = start('/world/events', WITH);
    await screen.findByTestId('ad-events');
    fireEvent.click(screen.getByTestId('ad-mark'));
    expect((await screen.findByTestId('ad-why-words')).textContent).toContain('This page is about Music, a topic the business chose.');
    fireEvent.click(screen.getByTestId('ad-less'));
    expect((await screen.findByTestId('ad-less-says')).textContent).toContain('Clothes and textiles: at most one ad in 7 days');
    fireEvent.click(screen.getByTestId('ad-why-close'));
    await waitFor(() => expect(screen.queryByTestId('ad-events')).toBeNull());
    expect(Object.keys(JSON.parse(device.prefs.get('yuh_ads_less')!))).toEqual(['clothes']);
    // The place asks as before and is given the same ad: it never shows, and is never counted as seen.
    resetVisit();
    fireEvent.click(screen.getByTestId('events-view-going'));
    fireEvent.click(screen.getByTestId('events-view-upcoming'));
    await waitFor(() => expect(asked.filter((a) => a.path === '/v1/ads/one').length).toBeGreaterThan(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('ad-events')).toBeNull();
    // Nothing that left the device says so.
    expect(asked.some((a) => /hide|shows/.test(a.path))).toBe(false);
    for (const a of asked) expect(JSON.stringify(a.body)).not.toMatch(/less|clothes/);
  });
  it('is undone at once, and an ad comes again after its days', async () => {
    const { device } = start('/world/events', WITH);
    await screen.findByTestId('ad-events');
    fireEvent.click(screen.getByTestId('ad-mark'));
    fireEvent.click(await screen.findByTestId('ad-less'));
    fireEvent.click(await screen.findByTestId('ad-less-undo'));
    expect(await screen.findByTestId('ad-why-words')).toBeTruthy();
    expect(device.prefs.get('yuh_ads_less')).toBeNull();
    cleanup();
    resetVisit();
    const again = start('/world/events', WITH, { yuh_ads_less: JSON.stringify({ clothes: Date.now() - 8 * DAY }) });
    await screen.findByTestId('ad-events');
    // This one was the one of the week.
    expect(Date.now() - (JSON.parse(again.device.prefs.get('yuh_ads_less')!) as { clothes: number }).clothes).toBeLessThan(60_000);
  });
  it('is not offered for an ad about something else', async () => {
    start('/world/events', { ...WITH, 'POST /v1/ads/one': { ad: { ...AD, subject: 'other' } } });
    await screen.findByTestId('ad-events');
    fireEvent.click(screen.getByTestId('ad-mark'));
    await screen.findByTestId('ad-hide');
    expect(screen.queryByTestId('ad-less')).toBeNull();
  });
  it('stands in Ads and you, where it is shown again with one tap', async () => {
    const { device } = start('/profile/ads', { 'GET /v1/me/saved-ads': { ads: [] }, 'GET /v1/me/ad-forms': { forms: [] }, 'GET /v1/me/ad-talks': { talks: [] } }, { yuh_ads_less: JSON.stringify({ clothes: Date.now(), food: Date.now() }) });
    fireEvent.click(await screen.findByTestId('ads-mine-tabs-less'));
    fireEvent.click(await screen.findByTestId('ads-less-clothes'));
    fireEvent.click(await screen.findByTestId('ads-less-food'));
    expect((await screen.findByTestId('ads-mine-empty')).textContent).toContain('again');
    expect(device.prefs.get('yuh_ads_less')).toBeNull();
  });
});
