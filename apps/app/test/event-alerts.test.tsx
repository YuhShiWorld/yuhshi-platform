/** Reminders for a YuhEvent, its calendar file, and the calm week (Keep up settings, improvements 10, 24, 29 and 31). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { eventStart } from '@yuhshi/registers/push';
import { App } from '../src/App';
import { openEventAlerts } from '../src/components/EventAlerts';
import { settingOf } from '../src/components/KeepUp';
import { eventCalendar } from '../src/event-calendar';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const FACTS = { title: 'Drawing together', about: null, startsAt: '2099-01-04T22:30:00.000Z', minutes: 60, link: 'https://app.yuhshi.com/world/events/yev_1', recorded: true, spaceId: null, ticket: false, quiet: true, host: { userId: 'usr_k', displayName: 'Kwame', username: 'kwame' }, keepsUp: false };
function open(path: string, facts: object = {}) {
  const api = fakeApi();
  api.signedIn = true;
  api.keeping = [];
  const device = fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const json = (d: object) => new Response(JSON.stringify({ ok: true, ...d }), { status: 200, headers: { 'content-type': 'application/json' } });
  let prefs: Record<string, unknown> = { quiet: null, names: true, sounds: true, roundUpHour: 18, start: null, saverRoundUps: false, week: 'off', holidayUntil: null };
  const was = device.fetch;
  device.fetch = ((url: string, init?: RequestInit) => {
    const p = String(url).replace('https://app.yuhshi.com', '');
    if (p === '/v1/me/keep-up-settings') return Promise.resolve(json({ settings: [] }));
    if (p.startsWith('/v1/me/event-alerts/')) return Promise.resolve(json({ ...FACTS, ...facts }));
    if (p === '/v1/me/push' || p === '/v1/me/push/prefs') {
      if (init?.body) prefs = { ...prefs, ...JSON.parse(String(init.body)) };
      return Promise.resolve(json({ key: 'BA', shared: false, prefs, letter: 'off', devices: [] }));
    }
    return was(url, init);
  }) as unknown as typeof fetch;
  render(<App platform={device} />);
  return { prefs: () => prefs };
}
const ticked = (k: string) => screen.getByTestId(`event-alert-${k}`).getAttribute('aria-checked');

describe('YuhEvent reminders', () => {
  it('start with the day before, starting, changes and the recording; quiet hours offer the recording instead', async () => {
    open('/settings/notifications/keep-ups');
    await screen.findByTestId('keep-all-nobody');
    openEventAlerts('yev_1', 'Drawing together');
    await screen.findByTestId('event-alerts-quiet');
    expect(['day-before', 'hour-before', 'starting', 'changes', 'recordings'].map(ticked)).toEqual(['true', 'false', 'true', 'true', 'true']);
    fireEvent.click(screen.getByTestId('event-alerts-later'));
    await screen.findByTestId('event-alerts-later-on');
    expect(ticked('starting')).toBe('false');
    fireEvent.click(screen.getByTestId('event-alert-hour-before'));
    await waitFor(() => expect(settingOf('event', 'yev_1')).toMatchObject({ kinds: { 'hour-before': 'now', starting: 'off', recordings: 'now' } }));
    expect(screen.getByTestId('event-alerts-keep-up').textContent).toContain('Keep up with Kwame');
  });
  it('a ticket keeps changes on, and an event nobody records offers no recording to wait for', async () => {
    open('/settings/notifications/keep-ups', { ticket: true, recorded: false });
    await screen.findByTestId('keep-all-nobody');
    openEventAlerts('yev_2', 'Drawing together');
    await screen.findByTestId('event-alerts-ticket');
    expect(screen.queryByTestId('event-alert-changes')).toBeNull();
    expect(screen.queryByTestId('event-alerts-later')).toBeNull();
  });
  it('the calendar file has the time in UTC, safe words and short lines, and nothing about the reader', () => {
    const file = eventCalendar({ id: 'yev_1', ...FACTS, title: 'Draw, paint; sing', about: 'رسم معًا '.repeat(20) }, new Date('2026-12-24T10:00:00Z'));
    expect(file).toContain('DTSTART:20990104T223000Z\r\nDTEND:20990104T233000Z');
    expect(file).toContain('SUMMARY:Draw\\, paint\\; sing');
    expect(Math.max(...file.split('\r\n').map((l) => new TextEncoder().encode(l).length))).toBeLessThanOrEqual(75);
    expect(file).not.toMatch(/ATTENDEE|ORGANIZER/);
    expect(eventStart().kinds['hour-before']).toBe('off');
  });
});
describe('the calm week', () => {
  it('is off until chosen, and says honestly when emails about keep ups are off', async () => {
    const t = open('/settings/notifications/keep-ups');
    fireEvent.click(await screen.findByTestId('keep-all-week-menu'));
    expect(t.prefs().week).toBe('off');
    fireEvent.click(await screen.findByTestId('keep-all-week-letter'));
    await waitFor(() => expect(t.prefs().week).toBe('letter'));
    expect(await screen.findByTestId('letter-note-off')).toBeTruthy();
  });
});
