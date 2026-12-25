/** Missed YuhGo calls and passport stamps from calls (open build list B6, 2026-12-17; registers/calls.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => cleanup());

const kofi = { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b', country: 'GH' };

describe('missed YuhGo calls', () => {
  it('shows who called, and opens ＋ Live on the YuhGo list so Call is one tap away', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    api.goPeople = [kofi];
    api.notes = [{ id: 'evt_1', kind: 'missed-call', subject: 'nwc_go1', at: '2026-12-17T08:00:00.000Z', unread: true, others: 0, link: {}, person: kofi }];
    render(<App platform={fakeDevice(api, { path: '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    // The notifications screen loads on demand: it can take a few seconds while every package's tests run at once (CI).
    const row = await screen.findByTestId('note-evt_1');
    expect(row.textContent).toContain('Kofi Boateng called you on YuhGo');
    fireEvent.click(row);
    expect(await screen.findByTestId('go-call-usr_x1')).toBeTruthy();
  });
});

describe('passport stamps from calls', () => {
  it('one stamp per country, saying each way it was given', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.stamps = [
      { country: 'BR', kind: 'cultural-exchange', awardedAt: '2026-12-03T10:00:00.000Z' },
      { country: 'GH', kind: 'yuhgo', awardedAt: '2026-12-16T10:00:00.000Z' },
      { country: 'BR', kind: 'yuhhop', awardedAt: '2026-12-17T10:00:00.000Z' },
    ];
    render(<App platform={fakeDevice(api, { path: '/world/passport', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    const br = await screen.findByTestId('stamp-BR');
    expect(br.getAttribute('aria-label')).toMatch(/^Brazil\. Cultural exchange, YuhHop\. /);
    expect(screen.getByTestId('stamp-GH').getAttribute('aria-label')).toMatch(/^Ghana\. YuhGo\. /);
    // The place's own sheet: each stamp with its day.
    fireEvent.click(br);
    expect((await screen.findByTestId('stamp-BR-cultural-exchange')).textContent).toContain('Cultural exchange');
    expect(screen.getByTestId('stamp-BR-yuhhop').textContent).toContain('YuhHop');
    expect(br.textContent).toContain('Brazil');
    expect(screen.getAllByTestId(/^stamp-[A-Z]{2}$/)).toHaveLength(2);
  });
});
