/** Android's block on screenshots of a preview not paid for (registers/market.v1.json previews.screenshots), and what the virus check says. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { market } from '@yuhshi/registers/market';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

vi.mock('../src/no-screenshots', () => ({ NoScreenshots: () => <i data-testid="no-screenshots" /> }));
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const seller = { userId: 'usr_seller', username: 'kofi.sounds', displayName: 'Kofi', country: 'GH' };
const card = { id: 'lst_1', code: 'k7m2p9q1', category: 'ebooks', title: 'Lagos nights', from: 499, currency: 'USD', licence: false, monthly: false, preview: 'pages', picture: null, seller };
const item = (clean: boolean) => ({ ...card, about: 'A novella about one night market.', languages: ['en'], offline: true, sample: 'It was late.', free: false, onSale: true, ways: [], pictures: [], clip: null, files: { count: 1, bytes: 9, types: ['pdf'] }, updates: [], mine: false, has: clean, clean, saved: [] });

async function open(path: string, answers: Record<string, object>) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const plain = api.handle.bind(api);
  api.handle = async (url, init) => {
    const said = answers[new URL(url).pathname];
    return said ? new Response(JSON.stringify({ ok: true, ...said }), { status: 200, headers: { 'content-type': 'application/json' } }) : plain(url, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
}

describe('screenshots of a preview', () => {
  for (const clean of [false, true])
    it(clean ? 'are allowed once it is theirs' : 'are blocked until it is paid for', async () => {
      await open('/market', { '/v1/market': { items: [card], more: false, elsewhere: null }, '/v1/market/items/lst_1': { item: item(clean) } });
      (await screen.findByTestId('market-item-lst_1', {}, { timeout: 5000 })).click();
      await screen.findByTestId('market-status', {}, { timeout: 5000 });
      expect(screen.queryAllByTestId('no-screenshots')).toHaveLength(clean ? 0 : 1);
    }, 15000);

  it('come from YuhShi’s own module, which asks for no permission and never learns that anyone tried', () => {
    expect(market.previews.screenshots).toMatch(/^Android blocks screenshots/);
    const at = join(__dirname, '../modules/yuh-no-screenshots');
    const files = (readdirSync(at, { recursive: true }) as string[]).filter((f) => /\.\w+$/.test(f));
    expect(files.filter((f) => /AndroidManifest/.test(f))).toEqual([]);
    const code = readFileSync(join(at, files.find((f) => f.endsWith('.kt'))!), 'utf8');
    expect(code).toContain('FLAG_SECURE');
    expect(code).not.toMatch(/ScreenCaptureCallback|Permission|Events\(/);
    expect(JSON.parse(readFileSync(join(at, 'expo-module.config.json'), 'utf8')).platforms).toEqual(['android']);
    expect(readFileSync(join(__dirname, '../src/no-screenshots.native.tsx'), 'utf8')).toContain(/Name\("(\w+)"\)/.exec(code)![1]);
  });
});

describe('what the virus check says', () => {
  it('a file still being checked says so, and the page asks again without touching what was typed', async () => {
    const listing = (check: string) => ({ id: 'lst_9', code: 'k7m2p9q9', category: 'ebooks', title: 'Lagos nights', about: 'A novella.', languages: ['en'], offline: true, prices: { free: true }, sample: null, culture: null, whatsNew: null, state: 'draft', reason: null, onSale: false, paused: false, takenDown: false, hasLive: false, changed: true, files: [{ id: 'f1', name: 'Lagos.pdf', bytes: 9, ext: 'pdf', check, clip: null }], clip: null, pictures: [], keeps: {}, missing: [] });
    const answers = { '/v1/market/selling': { seller: { ageChecked: true, rulesRead: true, asked: false, identity: false, payout: false, approved: false, paused: null }, listings: [listing('checking')] } };
    await open('/market/selling', answers);
    (await screen.findByTestId('market-listing-lst_9', {}, { timeout: 8000 })).click();
    expect((await screen.findByTestId('file-check-f1', {}, { timeout: 8000 })).textContent).toBe('YuhCheck is looking for viruses');
    fireEvent.change(screen.getByTestId('market-edit-title'), { target: { value: 'Lagos nights, second try' } });
    answers['/v1/market/selling'].listings = [listing('harmful')];
    await waitFor(() => expect(screen.getByTestId('file-check-f1').textContent).toMatch(/add a clean one/), { timeout: 18000 });
    expect((screen.getByTestId('market-edit-title') as HTMLInputElement).value).toBe('Lagos nights, second try');
  }, 40000);

  it('a harmful file in the library has no Download and says what to do; a clean one says that nothing harmful was found', async () => {
    const file = (id: string, check: string) => ({ id, name: `${id}.pdf`, bytes: 9, ext: 'pdf', check });
    await open('/market/library', { '/v1/market/library': { items: [{ ...card, way: 'once', gotAt: '2026-12-20T10:00:00.000Z', until: null, orderId: null, whatsNew: null, files: [file('bad', 'harmful'), file('good', 'clean'), file('new', 'none')] }] } });
    await waitFor(() => expect(screen.getByTestId('file-check-bad').textContent).toMatch(/delete it without opening it/), { timeout: 8000 });
    expect(screen.queryByTestId('market-file-bad')).toBeNull();
    expect(screen.getByTestId('market-file-good')).toBeTruthy();
    expect(screen.getByTestId('file-check-good').textContent).toBe('YuhCheck found nothing harmful.');
    expect(screen.getByTestId('file-check-new').textContent).toBe('Not checked by YuhCheck yet');
  }, 15000);
});
