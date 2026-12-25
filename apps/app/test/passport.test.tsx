/** YuhPassport's page (registers/passport.v1.json): private words, the Fusion moment's card with both people's yes, and the passport without a connection. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { placesMet } from '../src/screens/Passport';
import '../src/passport-bus';
import { chooseFromAddress } from '../src/thing-address';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const at = '2026-12-03T10:00:00.000Z';
const prefs = { yuh_lang: 'en', yuh_country: 'NG' };

describe('YuhPassport', () => {
  it('shows each place once, the newest first, with every way it was met', () => {
    const met = placesMet([{ country: 'BR', kind: 'yuhhop', awardedAt: '2026-12-17T10:00:00.000Z' }, { country: 'GH', kind: 'yuhgo', awardedAt: '2026-12-16T10:00:00.000Z' }, { country: 'BR', kind: 'cultural-exchange', awardedAt: at }]);
    expect(met.map((m) => m.country)).toEqual(['GH', 'BR']);
    expect(met[1]!.stamps.map((s) => s.kind)).toEqual(['cultural-exchange', 'yuhhop']);
  });

  it('opens an address naming a Fusion moment, and its card has no Share before both said yes', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    api.stamps = [{ country: 'BR', kind: 'cultural-exchange', awardedAt: at }];
    api.moments = [{ id: 'xch_a1', at, hues: [0, 1], countries: ['NG', 'BR'], name: 'Ana Souza', card: { possible: true, word: 'Saudade', chosenBy: 'them', mine: false, both: false } }];
    expect(chooseFromAddress('world.passport', '?id=usr_a1')).toBe(false);
    expect(chooseFromAddress('world.passport', '?id=xch_a1')).toBe(true);
    render(<App platform={fakeDevice(api, { path: '/world/passport', prefs })} />);
    expect(await screen.findByTestId('card-yes')).toBeTruthy();
    expect(screen.queryByTestId('card-share')).toBeNull();
    expect(screen.getByTestId('fusion-card').textContent).not.toContain('Ana');
  });

  it('keeps private words through the outbox, so it works offline too', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    api.stamps = [{ country: 'BR', kind: 'cultural-exchange', awardedAt: at }];
    render(<App platform={fakeDevice(api, { path: '/world/passport', prefs })} />);
    fireEvent.click(await screen.findByTestId('stamp-BR'));
    fireEvent.change(await screen.findByTestId('passport-memory'), { target: { value: 'Ana taught me to say saudade.' } });
    fireEvent.click(screen.getByTestId('passport-memory-keep'));
    expect((await screen.findByTestId('passport-memory-note')).textContent).toBe('Kept in your passport.');
  });
});
