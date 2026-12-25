/** Show it on yuhshi.com, and links from the site into the app (registers/market.v1.json publicPages). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fromLink } from '../src/market';
import { fakeApi, fakeDevice } from './fakes';

vi.mock('../src/screens/Home', async () => {
  const { OnSite } = await import('../src/components/OnSite');
  return { YuhHome: () => <OnSite kind="market" id="lst_1" /> };
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const box = () => screen.getByRole('checkbox');
const ticked = () => box().getAttribute('aria-checked') === 'true' || (box() as HTMLInputElement).checked === true;
async function open(put: { status: number; body: object }) {
  const api = fakeApi();
  api.signedIn = true;
  const plain = api.handle.bind(api);
  const sent: unknown[] = [];
  api.handle = async (url, init) => {
    if (!url.includes('/v1/shop/market/lst_1/on-site')) return plain(url, init);
    if (init?.method === 'PUT') sent.push(JSON.parse(String(init.body)));
    const { status, body } = init?.method === 'PUT' ? put : { status: 200, body: { on: false, link: 'https://yuhshi.com/market/a-story-k7fq2m9x' } };
    return new Response(JSON.stringify({ ok: status < 400, ...body }), { status, headers: { 'content-type': 'application/json' } });
  };
  render(<App platform={fakeDevice(api, { path: '/home', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('on-site-check', {}, { timeout: 5000 });
  return sent;
}

describe('Show it on yuhshi.com', () => {
  it('is off until its maker turns it on, and keeps it at once', async () => {
    const sent = await open({ status: 200, body: { on: true, link: 'https://yuhshi.com/market/a-story-k7fq2m9x' } });
    expect(ticked()).toBe(false);
    fireEvent.click(box());
    await waitFor(() => expect(sent).toEqual([{ on: true }]));
    expect(ticked()).toBe(true);
    expect(screen.getByTestId('on-site-link').textContent, 'copied by hand it is the link, with nothing invisible in it').toBe('yuhshi.com/market/a-story-k7fq2m9x');
  });
  it('goes back and says why when it could not be kept', async () => {
    await open({ status: 409, body: { message: 'Not now' } });
    fireEvent.click(box());
    await screen.findByTestId('on-site-note');
    expect(ticked()).toBe(false);
  });
});

describe('a link from the site', () => {
  it('opens the one thing it names, only at its own address', () => {
    window.history.replaceState(null, '', '/market?id=lst_a1B2');
    expect(fromLink('/market', 'lst')).toBe('lst_a1B2');
    expect(fromLink('/work/service', 'wsv')).toBeNull();
    window.history.replaceState(null, '', '/market?id=../me');
    expect(fromLink('/market', 'lst')).toBeNull();
  });
});
