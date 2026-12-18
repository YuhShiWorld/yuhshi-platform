/**
 * Discover's sections (MVP2, owner 2026-12-16): YuhExchanges in its five parts, YuhInvites and YuhConnect, reached from
 * the pills beside Drops · Glints; World keeps a short link to the exchanges.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { exchangeArea, invitesOf } from '../src/screens/DiscoverSections';
import type { ExchangeView } from '../src/screens/Yuhshi';
import { fakeApi, fakeDevice } from './fakes';

const person = (name: string, country: string) => ({ userId: `usr_${name}`, displayName: name, username: name.toLowerCase(), country });
const exchange = (id: string, over: Partial<ExchangeView>): ExchangeView => ({
  id, status: 'active', role: 'asker', length: 'mini', matching: 'surprise-me', prompt: null, dueAt: '2026-12-10T10:00:00.000Z',
  partner: null, turns: [], next: null, keepInTouch: { mine: false, mutual: false }, ...over,
});

afterEach(cleanup);

async function at(path: string, setup: (api: ReturnType<typeof fakeApi>) => void = () => undefined) {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  return { api, device };
}

describe('YuhExchanges parts', () => {
  it('puts each exchange where it belongs', () => {
    expect(exchangeArea(exchange('a', { next: 'try' }))).toBe('waiting');
    expect(exchangeArea(exchange('b', { status: 'asked', role: 'invited' }))).toBe('waiting');
    expect(exchangeArea(exchange('c', {}))).toBe('active');
    expect(exchangeArea(exchange('d', { status: 'matching' }))).toBe('pending');
    expect(exchangeArea(exchange('e', { status: 'asked' }))).toBe('pending');
    expect(exchangeArea(exchange('f', { status: 'completed' }))).toBe('completed');
    expect(exchangeArea(exchange('g', { status: 'expired' }))).toBe('history');
    expect(invitesOf([exchange('b', { status: 'asked', role: 'invited' }), exchange('e', { status: 'asked' })]).map((x) => x.id)).toEqual(['b']);
  });

  it('shows the parts in order, only those with something in them, with Start an exchange first', async () => {
    await at('/discover/exchanges', (api) => {
      api.exchanges = [exchange('done', { status: 'completed', partner: person('Ada', 'GH') }), exchange('turn', { next: 'share', partner: person('Tunde', 'NG') })];
    });
    await screen.findByTestId('exchanges-waiting');
    expect(screen.getByTestId('exchanges-completed')).toBeTruthy();
    expect(screen.queryByTestId('exchanges-pending')).toBeNull();
    const order = ['exchanges-start', 'exchanges-waiting', 'exchanges-completed'].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('YuhInvites and YuhConnect', () => {
  it('says what fills YuhInvites when nobody asked yet', async () => {
    await at('/discover/invites');
    expect((await screen.findByTestId('invites-none')).textContent).toContain('No invitations right now');
  });

  it('lists the people you are connected with, never anyone else', async () => {
    await at('/discover/connect', (api) => {
      api.friends = [person('Maria', 'PH')];
    });
    expect((await screen.findByTestId('connect-usr_Maria')).textContent).toContain('Maria');
    expect(screen.getByTestId('connect-usr_Maria').textContent).toContain('Philippines');
  });

  it('says how to get connected when the list is empty', async () => {
    await at('/discover/connect');
    expect((await screen.findByTestId('connect-none')).textContent).toContain('if you both say yes');
  });
});

describe('the section pills', () => {
  it('sit beside Drops · Glints and open their screens', async () => {
    const { device } = await at('/discover');
    fireEvent.click(await screen.findByTestId('section-exchanges'));
    await screen.findByTestId('exchanges');
    expect(device.pathNow).toBe('/discover/exchanges');
  });
});

describe('YuhMeet, YuhInterests, YuhMissions and YuhSpotlight (MVP2)', () => {
  it('lists people who chose to be shown, with what you share, and asks one for a YuhShi', async () => {
    const { api } = await at('/discover/meet', (a) => {
      a.meetSettings = { visible: true, interests: ['food'], intro: '' };
      a.meetPeople = [{ userId: 'usr_ana', displayName: 'Ana', username: 'ana.souza', country: 'BR', languages: ['pt'], interests: ['food', 'music'], intro: 'I cook moqueca.' }];
    });
    expect((await screen.findByTestId('meet-usr_ana')).textContent).toContain('I cook moqueca.');
    expect(screen.getByTestId('meet-shared-usr_ana').textContent).toBe('You both like Food');
    fireEvent.click(screen.getByTestId('meet-ask-usr_ana'));
    expect(await screen.findByTestId('meet-asked-usr_ana')).toBeTruthy();
    expect(api.calls.some((c) => c.path === '/v1/ops' && JSON.stringify(c.body).includes('"matching":"yuhmeet"'))).toBe(true);
  });

  it('reports someone from YuhMeet, with Block on by default', async () => {
    await at('/discover/meet', (a) => {
      a.meetPeople = [{ userId: 'usr_ana', displayName: 'Ana', username: 'ana.souza', country: 'BR', languages: ['pt'], interests: [], intro: null }];
    });
    fireEvent.click(await screen.findByTestId('meet-report-usr_ana'));
    expect(await screen.findByTestId('meet-report-sheet')).toBeTruthy();
    const named = (await screen.findByTestId('report-named')).textContent!.replace(/[\u200b\u2060]/g, '');
    expect(named).toContain('@ana.souza');
    expect(named).toContain('Shown in YuhMeet');
    const block = screen.getByTestId('report-block');
    expect(block.textContent).toContain('Also block them');
    expect((block.getAttribute('aria-checked') ?? block.querySelector('[aria-checked]')?.getAttribute('aria-checked'))).toBe('true');
  });

  it('keeps you hidden until you switch it on, and saves your interests', async () => {
    const { api } = await at('/discover/meet/profile');
    const visible = await screen.findByTestId('meet-visible');
    const box = screen.getByRole('checkbox', { name: /Show me in YuhMeet/ });
    expect(box.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(box);
    expect(visible).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Music/ }));
    fireEvent.click(screen.getByTestId('meet-save'));
    expect(await screen.findByTestId('meet-notice')).toBeTruthy();
    expect(api.meetSettings).toMatchObject({ visible: true, interests: ['music'] });
  });

  it('opens an interest’s YuhKin group, which plays its YuhTopics in Discover', async () => {
    const { api, device } = await at('/discover/interests');
    fireEvent.click(await screen.findByTestId('interest-food'));
    fireEvent.click(await screen.findByTestId('kin-watch'));
    await screen.findByTestId('discover');
    expect(device.pathNow).toBe('/discover');
    expect(api.calls.some((c) => c.path.includes('kind=topic') && c.path.includes('Street%20Food'))).toBe(true);
  });

  it('YuhKin: join an interest group, post in the docked bar, and propose a new group', async () => {
    const { api } = await at('/discover/interests');
    fireEvent.click(await screen.findByTestId('interest-music'));
    expect((await screen.findByTestId('kin-name')).textContent).toBe('Music');
    expect(screen.getByTestId('kin-join-note').textContent).toContain('nobody sees how many members');
    fireEvent.click(screen.getByTestId('kin-join'));
    await screen.findByTestId('kin-leave');
    fireEvent.change(await screen.findByTestId('kin-post'), { target: { value: 'Highlife or Afrobeats?' } });
    fireEvent.click(screen.getByTestId('kin-post-send'));
    expect((await screen.findByTestId('kin-post-kpo_1')).textContent).toContain('Highlife or Afrobeats?');
    expect(api.kinActions.map((a) => a.path)).toEqual(['/v1/kin/kin_music/join', '/v1/kin/kin_music/posts']);
    fireEvent.click(screen.getAllByTestId('back')[0]!);
    fireEvent.click(await screen.findByTestId('kin-propose'));
    fireEvent.click(await screen.findByTestId('kin-propose-interest-menu'));
    fireEvent.click(await screen.findByTestId('kin-propose-interest-hobbies'));
    fireEvent.change(screen.getByTestId('kin-propose-name'), { target: { value: 'Chess' } });
    fireEvent.click(screen.getByTestId('kin-propose-send'));
    expect((await screen.findByTestId('kin-proposed')).textContent).toContain('Proposal sent');
    expect((await screen.findByTestId('kin-mine-kin_p1')).textContent).toContain('Waiting for YuhShi');
  });

  it('lists the ten missions with no streaks, and plays what people shared', async () => {
    const { api } = await at('/discover/missions');
    expect((await screen.findByTestId('missions')).textContent).toContain('No streaks');
    expect(screen.getAllByTestId(/^mission-take-/)).toHaveLength(10);
    fireEvent.click(screen.getByTestId('mission-see-what-we-eat'));
    await screen.findByTestId('discover');
    expect(api.calls.some((c) => c.path.includes('kind=topic') && c.path.includes('What%20we%20eat'))).toBe(true);
  });

  it('says YuhSpotlight is empty until creators say yes, and plays it when there is something', async () => {
    await at('/discover/spotlight');
    expect((await screen.findByTestId('spotlight-none')).textContent).toContain('as creators say yes');
    cleanup();
    const { api } = await at('/discover/spotlight', (a) => {
      a.spotlight = true;
    });
    fireEvent.click(await screen.findByTestId('spotlight-play'));
    await screen.findByTestId('discover');
    expect(api.calls.some((c) => c.path.includes('kind=spotlight'))).toBe(true);
  });

  it('shows the section pills in the MVP2 order', async () => {
    await at('/discover');
    await screen.findByTestId('discover-sections');
    const ids = [...screen.getByTestId('discover-sections').querySelectorAll('[data-testid^="section-"]')].map((e) => e.getAttribute('data-testid'));
    expect(ids).toEqual(['section-meet', 'section-exchanges', 'section-invites', 'section-interests', 'section-missions', 'section-connect', 'section-spotlight']);
  });
});

describe('World sections (MVP2)', () => {
  it('plays a YuhRoots area from one chosen place', async () => {
    const { api, device } = await at('/world/roots');
    fireEvent.click(await screen.findByTestId('roots-music'));
    await screen.findByTestId('discover');
    expect(device.pathNow).toBe('/discover');
    expect(api.calls.some((c) => c.path.includes('kind=topic') && c.path.includes('Traditional%20Music'))).toBe(true);
  });

  it('plays a YuhDaily area', async () => {
    const { api } = await at('/world/daily');
    fireEvent.click(await screen.findByTestId('daily-mornings'));
    await screen.findByTestId('discover');
    expect(api.calls.some((c) => c.path.includes('kind=topic') && c.path.includes('Morning%20Rituals'))).toBe(true);
  });

  it('opens YuhLingo with your languages, each finding people in YuhMeet who speak it', async () => {
    const { api } = await at('/world/lingo', (a) => {
      a.user = { ...a.user, languages: ['en', 'yo'] } as typeof a.user;
    });
    expect(await screen.findByTestId('lingo-phrases')).toBeTruthy();
    fireEvent.click(await screen.findByTestId('lingo-language-yo'));
    await screen.findByTestId('meet');
    await waitFor(() => expect(api.calls.some((c) => c.path === '/v1/meet?language=yo')).toBe(true));
  });

  it('suggests places you have not discovered yet, opening their YuhAtlas page', async () => {
    await at('/world/discoveries');
    const cards = await screen.findAllByTestId(/^discovery-open-/);
    expect(cards).toHaveLength(6);
    fireEvent.click(cards[0]!);
    expect(await screen.findByTestId('country-name')).toBeTruthy();
    expect(screen.getByTestId('country-overview')).toBeTruthy();
  });
});
