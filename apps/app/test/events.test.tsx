/** YuhEvents in the app (MVP2, owner 2026-12-16: "Event room", "Free events first", "Any adult, 100; Extras 1,000"). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  // Each test starts at the app's front door, not at the address the last one left.
  window.history.replaceState(null, '', '/');
});

const ama = { userId: 'usr_x1', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' };
const soon = () => new Date(Date.now() + 2 * 86_400_000).toISOString();
function event(extra: Record<string, unknown> = {}) {
  return { id: 'yev_1', title: 'Kente weaving night', about: 'Learn the patterns with us.', topic: 'workshop', place: 'GH', language: 'en', startsAt: soon(), minutes: 60, audience: 'public', host: ama, youAreHost: false, youAreGoing: false, full: false, live: false, canOpen: false, cancelled: false, ended: false, removed: false, counts: null, ...extra };
}

async function openEvents(setup: (api: ReturnType<typeof fakeApi>) => void) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-world'));
  fireEvent.click(await screen.findByTestId('open-events'));
  await screen.findByTestId('events-host');
  return api;
}

/** Tomorrow in the open calendar, on the next page when the month ends today. */
async function tomorrow(id: string) {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const cell = `${id}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  fireEvent.click(screen.getByTestId(`${id}-menu`));
  if (!screen.queryByTestId(cell)) fireEvent.click(screen.getByTestId(`${id}-next`));
  fireEvent.click(await screen.findByTestId(cell));
}

describe('YuhEvents', () => {
  it('lists upcoming events in your own time, and Going reminds you a day and 10 minutes before', async () => {
    const api = await openEvents((a) => {
      a.events = [event()];
    });
    const row = await screen.findByTestId('event-yev_1');
    expect(row.textContent).toContain('Kente weaving night');
    expect(row.textContent).toContain('Ama Mensah');
    fireEvent.click(row);
    expect((await screen.findByTestId('event-zone')).textContent).toMatch(/^Your time \(.+\) · 60 min$/);
    // Nobody but the host sees numbers.
    expect(screen.queryByTestId('event-counts')).toBeNull();
    fireEvent.click(screen.getByTestId('event-going'));
    expect((await screen.findByTestId('event-alerts')).textContent).toBe('Reminders and calendar');
    expect(api.eventActions.at(-1)).toMatchObject({ path: '/v1/events/yev_1/going', body: { on: true } });
  });

  it('hosting: the form sends the time as an exact moment and opens the new event', async () => {
    const api = await openEvents(() => undefined);
    expect((await screen.findByTestId('events-none')).textContent).toContain('No upcoming events');
    fireEvent.click(screen.getByTestId('events-host'));
    await screen.findByTestId('host-title');
    fireEvent.change(screen.getByTestId('host-title'), { target: { value: 'Jollof cook-along' } });
    fireEvent.click(screen.getByTestId('host-topic-menu'));
    fireEvent.click(await screen.findByTestId('host-topic-food'));
    await tomorrow('host-day');
    fireEvent.click(screen.getByTestId('host-time-menu'));
    fireEvent.click(screen.getByTestId('host-time-h-19'));
    fireEvent.click(await screen.findByTestId('host-time-19:00'));
    fireEvent.click(screen.getByTestId('host-send'));
    await screen.findByTestId('event-zone');
    const sent = api.eventActions.find((a) => a.path === '/v1/events')!.body as { startsAt: string; audience: string; title: string };
    expect(sent.title).toBe('Jollof cook-along');
    expect(sent.audience).toBe('keep-ups');
    const at = new Date(sent.startsAt);
    expect([at.getHours(), at.getMinutes()]).toEqual([19, 0]);
    expect(at.getDate()).toBe(new Date(Date.now() + 86_400_000).getDate());
    expect(screen.getByTestId('event-counts').textContent).toContain('Only you see this');
  });

  it('the host can add a cover, and the page shows it once there is one (owner, 2026-12-19)', async () => {
    await openEvents((a) => {
      a.events = [event({ youAreHost: true, host: ama, counts: { going: 0, attended: 0, capacity: 100 } })];
    });
    fireEvent.click(await screen.findByTestId('event-yev_1'));
    expect((await screen.findByTestId('event-cover-choose')).textContent).toContain('Add a cover');
    expect(screen.queryByTestId('event-cover')).toBeNull();
    expect(screen.queryByTestId('event-cover-remove')).toBeNull();
    cleanup();
    window.history.replaceState(null, '', '/');
    await openEvents((a) => {
      a.events = [event({ youAreHost: true, cover: true, counts: { going: 0, attended: 0, capacity: 100 } })];
    });
    fireEvent.click(await screen.findByTestId('event-yev_1'));
    expect(await screen.findByTestId('event-cover')).toBeTruthy();
    expect(screen.getByTestId('event-cover-choose').textContent).toContain('Change cover');
    expect(screen.getByTestId('event-cover-remove')).toBeTruthy();
  });

  it('in the room the audience only listens; a raised hand and a yes put you on stage', async () => {
    const api = await openEvents((a) => {
      a.events = [event({ live: true, youAreGoing: true })];
      a.eventRoom = { eventId: 'yev_1', title: 'Kente weaving night', live: true, youAreHost: false, youInRoom: true, youOnStage: false, yourHand: false, youInvited: false, stage: [{ ...ama, isHost: true, isYou: false }], hands: [], inRoom: null };
    });
    fireEvent.click(await screen.findByTestId('event-yev_1'));
    fireEvent.click(await screen.findByTestId('event-join'));
    await screen.findByTestId('event-room');
    expect((await screen.findByTestId('event-listening')).textContent).toContain('Nobody can see or hear you');
    // The audience has no microphone or camera tiles; Leave, Sound, Report and Block are there.
    expect(screen.queryByTestId('call-mic')).toBeNull();
    for (const id of ['event-leave', 'call-sound', 'now-report', 'now-block', 'event-hand']) expect(screen.getByTestId(id)).toBeTruthy();
    fireEvent.click(screen.getByTestId('event-hand'));
    await waitFor(() => expect(screen.getByTestId('event-listening').textContent).toContain('Your hand is up'));
    api.eventRoom = { ...api.eventRoom!, youInvited: true };
    fireEvent.click(await screen.findByTestId('event-invited-yes'));
    await waitFor(() => expect(screen.getByTestId('call-mic')).toBeTruthy());
    expect(api.eventActions.at(-1)).toMatchObject({ path: '/v1/events/yev_1/stage/answer', body: { yes: true } });
  });
});
