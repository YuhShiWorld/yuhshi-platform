/** Bring it to people (owner, 2026-12-25; registers/ads.v1.json bring): one button, one sheet, one ad. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ads as R } from '@yuhshi/registers/ads';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
type Answer = object | ((body: Record<string, unknown>) => object);
const EVENT = { id: 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2', title: 'Drum night', about: null, topic: 'music', place: null, language: 'en', startsAt: '2099-12-27T18:00:00.000Z', minutes: 60, audience: 'public', spaceId: null, host: { userId: 'usr_1', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' }, youAreHost: true, youAreGoing: false, full: false, live: false, canOpen: false, cancelled: false, ended: false, removed: false, counts: { going: 1, attended: 0, capacity: 100 }, cover: false };
const PLAN = { title: 'Drum night', headline: 'Drum night', own: { formats: ['event'], areas: ['events', 'home'] }, photo: { formats: ['photo'], areas: ['watch'] }, areas: { events: 48000, home: null }, amounts: [500, 1000, 2000], leastDaily: 500, mostDaily: 500000, tap: { low: 30, high: 60 }, leftCents: 9000, going: null, test: true };
const BRING = { id: 'acm_1', orgId: 'org_1', title: 'Drum night', thing: { kind: 'event', id: 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2' }, dailyCents: 1000, paused: false, state: 'draft', endsOn: null, formats: [{ id: 'adv_1', format: 'event', state: 'draft', shapes: [], areas: ['events', 'home'] }], results: { views: 0, clicks: 0, reached: null, spentCents: 0, todayCents: 0, byPlace: [] } };
const SECOND = { fromCents: null, limitCents: null, totalCents: 1000, over: false, mayChoose: true, others: true, ask: null };
const ORGS = { orgs: [{ id: 'org_1', name: 'Okafor Textiles', role: 'owner', asked: false, owner: EVENT.host }] };

function start(answers: Record<string, Answer | null>, event: object = EVENT) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const all: Record<string, Answer | null> = { 'GET /v1/events/yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2': { event }, 'GET /v1/events': { events: [event] }, 'GET /v1/orgs': ORGS, 'GET /v1/ads/bring': PLAN, 'POST /v1/ads/bring': { bring: BRING }, 'DELETE /v1/ads/bring/acm_1': {}, 'POST /v1/ads/bring/acm_1/send': { bring: { ...BRING, state: 'team' }, second: SECOND }, ...answers };
  const asked: Array<{ what: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const what = `${init?.method ?? 'GET'} ${new URL(input, 'https://api.test').pathname}`;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    asked.push({ what, body });
    const json = (d: object, status: number) => new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
    if (all[what] === null) return json({ ok: false, code: 'conflict', message: 'Something is still missing in this ad.' }, 409);
    const hit = all[what];
    return hit ? json({ ok: true, ...(typeof hit === 'function' ? hit(body) : hit) }, 200) : real(input, init);
  };
  render(<App platform={fakeDevice(api, { path: '/world/events', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  return asked;
}

const open = async () => fireEvent.click(await screen.findByTestId('event-yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2'));
const press = async () => {
  await open();
  fireEvent.click(await screen.findByTestId('bring'));
};

describe('bring it to people', () => {
  it('says what it may cost before anything is made, and makes one ad with one amount', async () => {
    const asked = start({});
    await press();
    fireEvent.click(await screen.findByTestId('bring-amount-1000'));
    fireEvent.click(screen.getByTestId('bring-days-14'));
    expect(screen.getByTestId('bring-cost').textContent).toContain('$140.00');
    expect(screen.getByTestId('bring-areas').textContent).toContain('48,000');
    expect(asked.some((a) => a.what.startsWith('POST /v1/ads/bring'))).toBe(false);
    fireEvent.click(screen.getByTestId('bring-send'));
    expect(await screen.findByTestId('bring-done')).toBeTruthy();
    expect(asked.filter((a) => a.what === 'POST /v1/ads/bring').map((a) => a.body)).toEqual([{ org: 'org_1', thing: { kind: 'event', id: 'yev_01JDX4Q2M8N5P6R7S8T9V0W1Y2' }, dailyCents: 1000, days: 14, where: 'everywhere', lang: 'en' }]);
  });
  it('leaves nothing half made behind when it can’t be sent, and keeps what was chosen', async () => {
    const asked = start({ 'POST /v1/ads/bring/acm_1/send': null });
    await press();
    fireEvent.click(await screen.findByTestId('bring-amount-2000'));
    fireEvent.click(screen.getByTestId('bring-send'));
    expect(await screen.findByTestId('bring-problem')).toBeTruthy();
    expect(asked.some((a) => a.what === 'DELETE /v1/ads/bring/acm_1')).toBe(true);
    expect(screen.getByTestId('bring-cost').textContent).toContain('$140.00');
  });
  it('asks for a business first, and never makes a second ad of the same thing', async () => {
    start({ 'GET /v1/orgs': { orgs: [] } });
    await press();
    expect(await screen.findByTestId('bring-business-make')).toBeTruthy();
    cleanup();
    start({ 'GET /v1/ads/bring': { ...PLAN, going: { ...BRING, state: 'running' } } });
    await press();
    expect(await screen.findByTestId('bring-going')).toBeTruthy();
    expect(screen.queryByTestId('bring-send')).toBeNull();
  });
  it('shows the button only on what is your own and open to everyone', async () => {
    start({}, { ...EVENT, audience: 'connected' });
    await open();
    expect(await screen.findByTestId('event-change')).toBeTruthy();
    expect(screen.queryByTestId('bring')).toBeNull();
    // Every kind the register allows has its button, through the one part.
    const from = { listing: 'components/MarketItemSheet', app: 'screens/StoreApp', service: 'screens/WorkService', lesson: 'screens/Learn', course: 'screens/Learn', experience: 'screens/Explore', event: 'screens/Events', shop: 'screens/Shop', video: 'screens/Discover' };
    expect(Object.keys(from).sort()).toEqual(Object.keys(R.bring.own).sort());
    for (const [kind, file] of Object.entries(from)) expect(readFileSync(`src/${file}.tsx`, 'utf8')).toMatch(new RegExp(`<BringButton kind="${kind}"|bringToPeople\\(\\{ kind: '${kind}'`));
  });
  it('sends the amount a second person read with their answer', async () => {
    const h = { orgId: 'org_1', name: 'Okafor Textiles', totals: { spentCents: 0, reached: null, clicks: 0, costPerResultCents: null }, money: { leftCents: 100, backCents: 100 }, leastDaily: 500, test: true, ads: [], campaigns: [] };
    const asks = { ...SECOND, fromCents: 3000, limitCents: 3000, totalCents: 3500, over: true, ask: { cents: 3500, by: 'Kofi', mine: false, mayAnswer: true } };
    const asked = start({ 'GET /v1/ads/bring': { ...PLAN, going: BRING }, 'GET /v1/ads': h, 'GET /v1/ads/second': { second: asks }, 'POST /v1/ads/second/answer': { second: { ...asks, limitCents: 3500, over: false, ask: null } } });
    await press();
    fireEvent.click(await screen.findByTestId('bring-open'));
    fireEvent.click(await screen.findByTestId('ads-second-yes'));
    await waitFor(() => expect(screen.queryByTestId('ads-second-now')).toBeNull());
    expect(asked.find((a) => a.what === 'POST /v1/ads/second/answer')!.body).toEqual({ org: 'org_1', yes: true, cents: 3500 });
  });
});
