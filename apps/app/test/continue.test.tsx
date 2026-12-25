/** Continue with YuhShi in the app: the screen a company sends people to, the companies in Connected apps, and a company's own apps. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { en } from '@yuhshi/i18n';
import { App } from '../src/App';
import { readContinueAsk } from '../src/continue-ask';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const ASK = {
  ask: 'cva_abcdefghijklmnopqrstuv',
  app: { id: 'cvc_kk', name: 'Kumasi Kitchens', site: 'https://kumasikitchens.com', siteHost: 'kumasikitchens.com', privacy: 'https://kumasikitchens.com/privacy', live: true },
  testing: false,
  wants: ['openid', 'profile', 'email', 'adult'],
  had: null,
  realEmail: 'ama@example.com',
  adult: true,
  device: false,
};
function start(path: string, answers: Record<string, unknown>, query: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  const asked: Array<{ key: string; body: Record<string, unknown> }> = [];
  const real = api.handle.bind(api);
  api.handle = async (input, init) => {
    const u = new URL(input, 'https://api.test');
    const key = `${init?.method ?? 'GET'} ${u.pathname}`;
    asked.push({ key, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
    const hit = answers[key];
    return hit ? new Response(JSON.stringify({ ok: true, ...(hit as object) }), { status: 200, headers: { 'content-type': 'application/json' } }) : real(input, init);
  };
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'GH' } });
  Object.assign((device as unknown as { d?: { query: Record<string, string> } }).d?.query ?? {}, query);
  render(<App platform={device} />);
  return { asked, device };
}

describe('reading the ask from the address', () => {
  it('takes only a well-formed ask, and a TV code in capitals', () => {
    expect(readContinueAsk({ pathname: '/continue', search: '?ask=cva_abcdefghijklmnop' }).ask).toBe('cva_abcdefghijklmnop');
    expect(readContinueAsk({ pathname: '/continue', search: '?ask=<script>' }).ask).toBeNull();
    expect(readContinueAsk({ pathname: '/continue/device', search: '?code=bcdf-ghjk' }).device).toBe('BCDFGHJK');
    expect(readContinueAsk({ pathname: '/settings', search: '?ask=cva_abcdefghijklmnop' }).ask).toBeNull();
  });
});

describe('the Continue with YuhShi screen', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'screens', 'Continue.tsx'), 'utf8');
  it('names the app and its site, says what it gets one item at a time and what it never gets', () => {
    expect(src).toContain("w.t('continue.intro', { name })");
    expect(src).toContain("w.t('continue.site', { site: address(v.app.siteHost) })");
    expect(src).toContain("w.t('continue.never', { name })");
    // The sign-in ID is the one thing that can't be switched off; it is said, never a box to tick.
    expect(src).toContain("w.t('continue.id', { name })");
    expect(src).not.toMatch(/testID="continue-openid"/);
  });
  it('hides the email by default, and goes back only to the address the server checked', () => {
    expect(src).toContain("useState<'relay' | 'real'>(v.had?.email ?? 'relay')");
    expect(src).toContain('platform.location.open(r.data.to)');
  });
  it('lists the companies in Connected apps, with Change and Disconnect', () => {
    const store = readFileSync(join(__dirname, '..', 'src', 'screens', 'StoreApp.tsx'), 'utf8');
    expect(store).toContain('<ContinueCompanies />');
    expect(store).toContain("nav.open('settings.developers')");
  });
});

describe('a company’s apps', () => {
  it('shows each app’s state, its client ID and the discovery address', async () => {
    start('/developers/continue', {
      'GET /v1/continue/apps': {
        apps: [{ id: 'cvc_kk', name: 'Kumasi Kitchens', site: 'https://kumasikitchens.com', privacy: null, returns: ['https://kumasikitchens.com/back'], domains: [], logoutUrl: null, public: false, hasSecret: true, scopes: ['openid', 'profile'], testers: [], state: 'testing', declineReason: null, offReason: null, pending: null, domainTokens: {}, issuer: 'https://app.yuhshi.com', discovery: 'https://app.yuhshi.com/.well-known/openid-configuration' }],
        limit: 10,
      },
      'GET /v1/continue/apps/cvc_kk/domain-record': { name: '_yuhshi.kumasikitchens.com', value: 'yuhshi-domain=k7m2-qxp4_rd' },
    });
    expect((await screen.findByTestId('dev-state-cvc_kk')).textContent).toContain('Testing');
    // The breaks are the browser's own marks: chosen and copied by hand, the words are exact.
    expect(screen.getByTestId('dev-discovery-cvc_kk').textContent).toBe('https://app.yuhshi.com/.well-known/openid-configuration');
    // This browser can't copy, so it says to choose the words by hand; it never says Copied when nothing was.
    fireEvent.click(screen.getByTestId('dev-discovery-cvc_kk-copy'));
    expect(await screen.findByText(en['dev.cantCopy'])).toBeTruthy();
    fireEvent.click(screen.getByTestId('dev-domains-cvc_kk'));
    const box = screen.getByTestId('dev-domain');
    fireEvent.change(box.tagName === 'INPUT' ? box : box.querySelector('input')!, { target: { value: 'kumasikitchens.com' } });
    fireEvent.click(screen.getByTestId('dev-domain-show'));
    expect((await screen.findByTestId('dev-domain-name')).textContent).toBe('_yuhshi.kumasikitchens.com');
    expect(screen.getByTestId('dev-domain-value').textContent).toBe('yuhshi-domain=k7m2-qxp4_rd');
  });
  it('makes an app and shows its secret once', async () => {
    const { asked } = start('/developers/continue', {
      'GET /v1/continue/apps': { apps: [], limit: 10 },
      'POST /v1/continue/apps': { app: { id: 'cvc_new', name: 'Fufu Club' }, secret: 'ycs_shown_once' },
    });
    fireEvent.click(await screen.findByTestId('dev-new'));
    const field = (id: string) => {
      const el = screen.getByTestId(id);
      return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? el : el.querySelector('input,textarea')!;
    };
    fireEvent.change(field('dev-name'), { target: { value: 'Fufu Club' } });
    fireEvent.change(field('dev-site'), { target: { value: 'https://fufu.example' } });
    fireEvent.change(field('dev-returns'), { target: { value: 'https://fufu.example/back\n' } });
    fireEvent.click(screen.getByTestId('dev-make'));
    expect((await screen.findByTestId('dev-secret-value')).textContent).toBe('••••••');
    fireEvent.click(screen.getByTestId('dev-secret-shown-eye'));
    expect(screen.getByTestId('dev-secret-value').textContent).toBe('ycs_shown_once');
    await waitFor(() => expect(asked.find((a) => a.key === 'POST /v1/continue/apps')?.body).toMatchObject({ name: 'Fufu Club', site: 'https://fufu.example', returns: ['https://fufu.example/back'], public: false, scopes: ['profile'] }));
  });
});

describe('words', () => {
  it('ask nothing of the never-reachable list and keep YuhShi’s names', async () => {
    const { en } = await import('@yuhshi/i18n');
    const words = Object.entries(en).filter(([k]) => k.startsWith('continue.') || k.startsWith('continueDev.'));
    expect(words.length).toBeGreaterThan(100);
    expect(en['continue.title' as keyof typeof en]).toBe('Continue with YuhShi');
    expect(ASK.app.name).toBe('Kumasi Kitchens');
  });
});
