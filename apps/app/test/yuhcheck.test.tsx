/** YuhCheck in the app: every way out goes through the notice, and what it remembers (registers/yuhcheck.v1.json; Master Blueprint L38). */
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { yuhcheck } from '@yuhshi/registers/yuhcheck';
import { App } from '../src/App';
import { openOutside, remember, remembered, REMEMBER_DAYS } from '../src/outside';
import { fakeApi, fakeDevice } from './fakes';

const DAY = 86_400_000;
const slow = { timeout: 8000 };
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(says: object | null, path = '/settings/yuhcheck') {
  const api = fakeApi();
  api.signedIn = true;
  const plain = api.handle.bind(api);
  const seen: string[] = [];
  api.handle = async (url, init) => {
    const at = new URL(url).pathname;
    if (at.startsWith('/v1/yuhcheck')) {
      seen.push(`${init?.method ?? 'GET'} ${at}`);
      const body = at === '/v1/yuhcheck' ? { ok: true, running: Object.fromEntries(yuhcheck.checks.map((c) => [c.id, c.id !== 'files'])), mine: [{ kind: 'video', id: 'v1', name: 'Market day', state: 'stopped' }] } : says ? { ok: true, ours: false, check: says } : { ok: false, code: 'unavailable', message: 'No' };
      return new Response(JSON.stringify(body), { status: body.ok ? 200 : 503, headers: { 'content-type': 'application/json' } });
    }
    return plain(url, init);
  };
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('yuhcheck-page', undefined, slow);
  return { win: vi.spyOn(window, 'open').mockReturnValue(null), seen };
}

describe('leaving YuhShi', () => {
  it('asks before an address opens, and opens it without telling the site where the person was', async () => {
    const { win } = await open({ result: 'unknown', host: 'example.com', because: null, notes: [], to: null });
    openOutside('https://example.com/a', 'person');
    await screen.findByTestId('leaving-says-unknown', undefined, slow);
    expect(win).not.toHaveBeenCalled();
    // Another person's link is asked about every time.
    expect(screen.queryByTestId('leaving-dont-ask')).toBeNull();
    fireEvent.click(screen.getByTestId('leaving-open'));
    expect(win).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
  });
  it('a stopped site has no way on; YuhShi’s own opens at once', async () => {
    const { win } = await open({ result: 'blocked', host: 'yuhshi-login.com', because: 'look-alike', notes: [], to: null });
    openOutside('https://yuhshi-login.com', 'page');
    await screen.findByTestId('leaving-says-blocked', undefined, slow);
    expect(screen.queryByTestId('leaving-open')).toBeNull();
    expect(screen.queryByTestId('leaving-dont-ask')).toBeNull();
    fireEvent.click(screen.getByTestId('leaving-stay'));
    await waitFor(() => expect(screen.queryByTestId('leaving-says-blocked')).toBeNull());
    openOutside('https://yuhshi.com/en/blog');
    expect(win).toHaveBeenCalledTimes(1);
  });
  it('when the check can’t answer it says so, and the person decides', async () => {
    const { win } = await open(null);
    openOutside('example.org', 'page');
    await screen.findByTestId('leaving-failed', undefined, slow);
    fireEvent.click(screen.getByTestId('leaving-dont-ask'));
    fireEvent.click(screen.getByTestId('leaving-open'));
    expect(win).toHaveBeenCalledTimes(1);
    // Asked not to: the next time it opens by itself.
    await waitFor(() => { openOutside('example.org/b', 'page'); expect(win.mock.calls.length).toBeGreaterThan(1); });
  });
  it('remembers a site for 30 days, never one from a person', () => {
    const ok = remember({ 'old.example': 5 }, 'https://www.example.com/x', 10);
    expect(ok).toEqual({ 'example.com': 10 + REMEMBER_DAYS * DAY });
    expect(remembered(ok, { url: 'https://example.com/y', from: 'page' }, 10 + 29 * DAY)).toBe(true);
    expect(remembered(ok, { url: 'https://example.com/y', from: 'person' }, 10)).toBe(false);
    expect(remembered(ok, { url: 'https://example.com/y', from: 'page' }, 10 + 31 * DAY)).toBe(false);
  });
  it('no other part of the app opens an outside address by itself', () => {
    const src = `${process.cwd()}/src/`;
    // YuhShi's own site, the phones' platform.location.open (addresses the server checked), mail to YuhShi, the sign-in window of a platform someone connects, the payment partner's page and help in danger never wait behind the notice.
    const may = ['outside.ts', 'blog-link.ts', 'components/Footer.tsx', 'components/FromYuhShi.tsx', 'components/Checkout.tsx', 'screens/Assist.tsx', 'screens/Storage.tsx', 'screens/Help.tsx', 'screens/BusinessTeam.tsx', 'screens/GettingPaid.tsx', 'screens/CampaignBrand.tsx', 'share-direct.ts', 'platform.native.ts'];
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && /Linking\.openURL|window\.open\(/.test(readFileSync(src + f, 'utf8')));
    expect(files.sort()).toEqual(may.sort());
  });
});

describe('YuhCheck’s page', () => {
  it('shows what waits, what is yours, and what each check does', async () => {
    await open({ result: 'checked', host: 'example.com', because: null, notes: ['not-private'], to: null });
    expect((await screen.findByTestId('yuhcheck-mine-video-v1', undefined, slow)).textContent).toContain('Stopped');
    expect(screen.getByTestId('yuhcheck-files').textContent).toContain('Not running yet');
    expect(screen.queryByTestId('yuhcheck-file')).toBeNull();
    for (const c of yuhcheck.checks) expect(screen.getByTestId(`yuhcheck-${c.id}`)).toBeTruthy();
    fireEvent.change(screen.getByTestId('yuhcheck-address'), { target: { value: 'example.com' } });
    fireEvent.click(screen.getByTestId('yuhcheck-look'));
    expect((await screen.findByTestId('yuhcheck-says', undefined, slow)).textContent).toMatch(/nothing harmful.*Don’t enter anything private/);
    expect(screen.getByTestId('yuhcheck-promise').textContent).toContain('never everything');
  });
});
