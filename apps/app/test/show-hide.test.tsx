/** Show and hide in the app (rule "show-hide"; owner, 2026-12-25). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

async function open(path: string, setup: (api: ReturnType<typeof fakeApi>) => void = () => undefined, prefs: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  setup(api);
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG', ...prefs } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  return { api, device };
}

describe('the person\'s own money', () => {
  it('starts shown; one eye hides every amount in YuhWallet, and this device remembers', async () => {
    await open('/profile/wallet');
    expect((await screen.findByTestId('wallet-spending')).textContent).toBe('360');
    fireEvent.click(screen.getByTestId('wallet-eye'));
    expect(screen.getByTestId('wallet-spending').textContent).toBe('••••••');
    expect(screen.getByTestId('wallet-spending').getAttribute('aria-label')).toBe('Hidden');
    expect(screen.getByTestId('wallet-line-pts_1').textContent).not.toContain('200');
    // What can be earned is the same for everyone: never hidden.
    expect(screen.getByTestId('wallet-rules-note').textContent).toContain('1,000');
    cleanup();
    await open('/profile/wallet', undefined, { yuh_prefs: JSON.stringify({ moneyHidden: true }) });
    expect((await screen.findByTestId('wallet-spending')).textContent).toBe('••••••');
  });
});

describe('the email address and phone number in Security', () => {
  const page = () => document.body.textContent?.replace(/\u200B/g, '');
  it('are whole only after the eye and "Confirm it\'s you"', async () => {
    const { api } = await open('/settings/security', (a) => {
      a.confirmed = true;
      a.security = { ...a.security, email: { masked: 'a***@e***.com', confirmed: true } } as typeof a.security;
    });
    const eye = await screen.findByTestId('contact-email-eye');
    expect(page()).not.toContain('ama.mensah@example.com');
    fireEvent.click(eye);
    await waitFor(() => expect(page()).toContain('ama.mensah@example.com'));
    fireEvent.click(screen.getByTestId('contact-email-eye'));
    await waitFor(() => expect(page()).not.toContain('ama.mensah@example.com'));
    expect(api.confirmed).toBe(true);
  });
});

it('copying is always the shared copying and the icon, never a word button', () => {
  const src = join(process.cwd(), 'src');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx$/.test(f));
  const read = (f: string) => readFileSync(join(src, f), 'utf8');
  expect(files.filter((f) => /<Button[^>]*(?:copy|Copy)(?:Now|Link|Secret|Text)?\(|<Button[^>]*'(?:links\.copy|codes\.copy|dev\.copy|store\.secretCopy|continueDev\.copy)'/.test(read(f)))).toEqual([]);
});

it('no screen draws its own hiding: dots and eyes come only from the shared part', () => {
  const src = join(process.cwd(), 'src');
  const own = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && /['"`]•{3,}|textSecurity/i.test(readFileSync(join(src, f), 'utf8')));
  expect(own).toEqual([]);
});
