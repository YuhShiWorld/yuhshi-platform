/** Android's block on screenshots of a preview not paid for (registers/market.v1.json previews.screenshots), and what the virus check says. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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
  it('a harmful file in the library has no Download and says what to do; a clean one says nothing', async () => {
    const file = (id: string, check: string) => ({ id, name: `${id}.pdf`, bytes: 9, ext: 'pdf', check });
    await open('/market/library', { '/v1/market/library': { items: [{ ...card, way: 'once', gotAt: '2026-12-20T10:00:00.000Z', until: null, orderId: null, whatsNew: null, files: [file('bad', 'harmful'), file('good', 'clean'), file('new', 'none')] }] } });
    await waitFor(() => expect(screen.getByTestId('file-check-bad').textContent).toMatch(/delete it without opening it/), { timeout: 8000 });
    expect(screen.queryByTestId('market-file-bad')).toBeNull();
    expect(screen.getByTestId('market-file-good')).toBeTruthy();
    expect(screen.queryByTestId('file-check-good')).toBeNull();
    expect(screen.getByTestId('file-check-new').textContent).toBe('Not checked for viruses');
  }, 15000);
});
