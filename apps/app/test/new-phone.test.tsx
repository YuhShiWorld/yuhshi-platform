/** New phone (NOTICE 67): every choice moves or stays with a reason; the code signs in and brings them; nothing without a yes. */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MOVES, newPhone } from '@yuhshi/registers/new-phone';
import { App } from '../src/App';
import { hold, openBag, packBag, sealBag, takeHeld, type Bag } from '../src/new-phone';
import { DEFAULT_PREFS } from '../src/settings';
import { keepChoices, keepFavourites, keepPeople, readChoices } from '../src/tones/store';
import { fakeApi, fakeDevice } from './fakes';

const SRC = join(process.cwd(), 'src');
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
/** The names in every `interface Prefs { … }`, wherever a part of the app adds its own. */
const names = () => files(SRC).flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/^( *)(?:export )?interface Prefs \{\n([\s\S]*?)\n\1\}/gm)].flatMap(([, pad, inside]) => [...inside!.matchAll(new RegExp(`^${pad}  (\\w+)\\??:`, 'gm'))].map((m) => m[1]!)));

const CODE = 'KMP7QXW4RT';
beforeEach(() => void takeHeld());
afterEach(cleanup);

describe('the register', () => {
  it('has a place for every choice, once', () => {
    const all = names();
    expect(all.length).toBeGreaterThan(50);
    const placed = [...MOVES, ...Object.keys(newPhone.stays)];
    for (const n of all) expect(placed, `${n} moves to a new phone, or stays with a reason, in registers/new-phone.v1.json`).toContain(n);
    for (const p of placed) expect(all, p).toContain(p);
    expect(new Set(placed).size).toBe(placed.length);
  });
  it('leaves behind what is never told or belongs to one device', () => {
    for (const n of ['calendar', 'discreet', 'alerts', 'permissions', 'commentDrafts', 'kindSteps', 'lite']) expect(MOVES, n).not.toContain(n);
  });
});

describe('what travels', () => {
  it('is only what may move, never a sound of their own, and only the key in the code opens it', async () => {
    await keepChoices('u1', { calls: { tone: 'own', own: 'snd_1' }, messages: { tone: 'bell' } });
    await keepPeople('u1', { u2: { tone: 'bell', name: 'Kofi' }, u3: { tone: 'own', own: 'snd_1', name: 'Ada' } });
    await keepFavourites('u1', ['bell', 'own:snd_1']);
    const bag = await packBag('u1', { prefs: { ...DEFAULT_PREFS, theme: 'dark', lite: 'on', calendar: 'hijri' as never, commentDrafts: { v: 'half a line' }, discreet: true }, lang: 'en', country: 'NG' });
    expect(bag.prefs).toMatchObject({ theme: 'dark' });
    for (const k of ['lite', 'calendar', 'commentDrafts', 'discreet']) expect(bag.prefs).not.toHaveProperty(k);
    expect(bag.sounds).toEqual({ choices: { messages: { tone: 'bell' } }, people: { u2: { tone: 'bell', name: 'Kofi' } }, favourites: ['bell'] });
    expect(bag).toMatchObject({ own: true, discreet: true });
    const { sealed, key } = await sealBag(bag);
    expect(sealed).not.toContain('Kofi');
    expect(await openBag(sealed, key)).toEqual(bag);
    expect(await openBag(sealed, `${key[0] === 'A' ? 'B' : 'A'}${key.slice(1)}`)).toBeNull();
  });
  it('is read on the new phone as if a stranger had written it', async () => {
    const { sealed, key } = await sealBag({ v: 1, prefs: { theme: 'dark', lite: 'on', permissions: {} }, lang: 5, country: 'zz', sounds: { choices: { calls: { tone: 'nonsense' }, nowhere: { tone: 'bell' }, messages: { tone: 'own', own: 'x' } }, people: { u2: { tone: 'bell' } }, favourites: [7, 'bell', 'own:x'] } } as unknown as Bag);
    expect(await openBag(sealed, key)).toEqual({ v: 1, prefs: { theme: 'dark' }, lang: '', country: null, sounds: { choices: {}, people: {}, favourites: ['bell'] }, own: false, discreet: false });
  });
  it('knows its own code from any other key in an address', () => {
    expect(hold({ code: CODE, key: 'a'.repeat(43) })).toBe(true);
    for (const h of [{}, { code: '123456', approve: 'x' }, { code: CODE }, { code: CODE, key: 'short' }]) expect(hold(h as Record<string, string>)).toBe(false);
  });
});

/** A device whose server answers the code as the real one does. */
async function start(o: { signedIn: boolean; hash?: Record<string, string>; bring?: string; prefs?: Record<string, string>; gone?: boolean }) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/settings/new-phone', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...o.prefs } });
  const me = (await (await device.fetch('https://x/v1/me')).json()) as { userId: string };
  api.signedIn = o.signedIn;
  let hash = o.hash ?? {};
  device.location.takeHash = () => {
    const h = hash;
    hash = {};
    return h;
  };
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  const say = (status: number, d: unknown) => Promise.resolve(new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } }));
  const was = device.fetch;
  device.fetch = ((url: string, init?: RequestInit) => {
    const path = new URL(String(url), 'https://x').pathname;
    if (init?.method === 'POST') sent.push({ path, body: JSON.parse(String(init.body ?? '{}')) });
    if (path === '/v1/me/home-code') return say(200, { ok: true, code: CODE, until: new Date(Date.now() + 600_000).toISOString(), url: 'https://app.yuhshi.com/settings/new-phone' });
    if (path === '/v1/me/new-phone' && init?.method === 'POST') return o.gone ? say(404, { ok: false, code: 'notFound', message: 'gone' }) : say(200, { ok: true, bring: o.bring });
    if (path === '/v1/me/new-phone') return say(200, { ok: true, state: 'there' });
    if (path === '/v1/auth/home-code') {
      if (o.gone) return say(422, { ok: false, code: 'invalid', field: 'code', message: 'no' });
      api.signedIn = true;
      return say(200, { ok: true, userId: me.userId, sessionToken: 'tok_new', signupComplete: true });
    }
    return was(url, init);
  }) as typeof device.fetch;
  render(<App platform={device} />);
  return { device, me: me.userId, sent };
}
const prefsOf = (device: ReturnType<typeof fakeDevice>) => JSON.parse(device.prefs.get('yuh_prefs') ?? '{}') as Record<string, unknown>;
const bagOf = async (o: Partial<Bag> = {}) => sealBag({ v: 1, prefs: { theme: 'dark', videoQuality: 'high' }, lang: 'en', country: 'GH', sounds: { choices: { messages: { tone: 'bell' } }, people: {}, favourites: [] }, own: true, discreet: true, ...o });

describe('on the old device', () => {
  it('says what stays, shows the code with its key, never sends the key, and tells when the new phone has it', async () => {
    const { sent } = await start({ signedIn: true, prefs: { yuh_prefs: JSON.stringify({ theme: 'dark' }) } });
    fireEvent.click(await screen.findByTestId('new-phone-show'));
    expect(await screen.findByTestId('qr-code')).toBeTruthy();
    expect(screen.getByTestId('new-phone-until').textContent).toContain('show it to nobody');
    const body = sent.find((s) => s.path === '/v1/me/home-code')!.body;
    expect(Object.keys(body)).toEqual(['bring']);
    expect(String(body.bring)).toMatch(/^s1\./);
    expect(await screen.findByTestId('new-phone-there', undefined, { timeout: 6000 })).toBeTruthy();
    expect(screen.queryByTestId('qr-code')).toBeNull();
    expect(screen.getByTestId('new-phone-sign-out')).toBeTruthy();
  });
});

describe('on the new phone', () => {
  it('signs in only after a yes, brings the choices, says what didn’t come, and can put everything back', async () => {
    const { sealed, key } = await bagOf();
    const { device, me, sent } = await start({ signedIn: false, hash: { code: CODE, key }, bring: sealed });
    expect(await screen.findByTestId('scanned-yours')).toBeTruthy();
    expect(sent.some((s) => s.path.includes('code'))).toBe(false);
    fireEvent.click(screen.getByTestId('scanned-go'));
    expect(await screen.findByTestId('new-phone-came')).toBeTruthy();
    expect(JSON.stringify(sent)).not.toContain(key);
    for (const id of ['new-phone-own', 'new-phone-discreet', 'new-phone-alerts']) expect(screen.getByTestId(id)).toBeTruthy();
    await waitFor(() => expect(prefsOf(device)).toMatchObject({ theme: 'dark', videoQuality: 'high' }));
    expect(device.prefs.get('yuh_country')).toBe('GH');
    expect(await readChoices(me)).toEqual({ messages: { tone: 'bell' } });
    fireEvent.click(screen.getByTestId('new-phone-back'));
    expect(await screen.findByTestId('new-phone-was-back')).toBeTruthy();
    await waitFor(() => expect(prefsOf(device)).toMatchObject({ theme: 'system', videoQuality: 'balanced' }));
    await waitFor(() => expect(device.prefs.get('yuh_country')).toBe('NG'));
    expect(await readChoices(me)).toEqual({});
  });
  it('asks first where someone is signed in already, and does nothing on Not now', async () => {
    const { sealed, key } = await bagOf();
    const { device, sent } = await start({ signedIn: true, hash: { code: CODE, key }, bring: sealed });
    await screen.findByTestId('new-phone-bring');
    fireEvent.click(screen.getByTestId('new-phone-no'));
    await waitFor(() => expect(screen.queryByTestId('new-phone-bring')).toBeNull());
    expect(sent.some((s) => s.path === '/v1/me/new-phone')).toBe(false);
    expect(prefsOf(device).theme).not.toBe('dark');
  });
  it('says so when the code has ended, signed out or in', async () => {
    const { key } = await bagOf();
    await start({ signedIn: false, hash: { code: CODE, key }, gone: true });
    fireEvent.click(await screen.findByTestId('scanned-go'));
    expect((await screen.findByTestId('signin-notice')).textContent).toContain('That code has ended');
    cleanup();
    await start({ signedIn: true, hash: { code: CODE, key }, gone: true });
    fireEvent.click(await screen.findByTestId('new-phone-bring'));
    expect((await screen.findByTestId('new-phone-problem')).textContent).toContain('That code has ended');
    // Nothing left to press that couldn't work.
    expect(screen.queryByTestId('new-phone-bring')).toBeNull();
  });
  it('changes nothing when the choices can’t be read', async () => {
    const { sealed } = await bagOf();
    const { device } = await start({ signedIn: true, hash: { code: CODE, key: 'a'.repeat(43) }, bring: sealed });
    fireEvent.click(await screen.findByTestId('new-phone-bring'));
    expect((await screen.findByTestId('new-phone-problem')).textContent).toContain('nothing was changed');
    expect(prefsOf(device).theme).not.toBe('dark');
  });
});
