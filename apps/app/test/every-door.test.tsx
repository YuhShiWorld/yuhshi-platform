/** Every door leads to the thing itself (thing-address.ts), and what couldn't be loaded is never shown as "you have none". */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { sharedLink } from '../src/shared-link';
import { addressOf, addressToPutRight, chooseFromAddress } from '../src/thing-address';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const prefs = { yuh_lang: 'en', yuh_country: 'NG' };
type Said = [number, Record<string, unknown>] | null;
function start(path: string, say: (m: string, p: string) => Said, more: Record<string, string> = {}, down: RegExp | null = null) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.down = down;
  const plain = api.m4;
  api.m4 = (m, p, b) => say(m, p) ?? plain(m, p, b);
  const device = fakeDevice(api, { path, prefs: { ...prefs, ...more } });
  render(<App platform={device} />);
  return { api, device };
}

describe('the open thing is in the address', () => {
  it('reads only an ID of the right kind, and says which address is right', () => {
    expect(chooseFromAddress('learn.lesson', '?id=crs_other')).toBe(false);
    expect(chooseFromAddress('learn.lesson', '?id=vid_a1')).toBe(true);
    expect(chooseFromAddress('learn.lesson', '?id=vid_a1')).toBe(false);
    expect(addressOf('learn.lesson')).toMatch(/\?id=vid_a1$/);
    expect(addressToPutRight('learn.lesson', '?id=vid_a1&by=code1')).toBeNull();
    expect(addressToPutRight('learn.lesson', '')).toMatch(/\?id=vid_a1$/);
    expect(addressOf('home.live')).not.toContain('?');
    // Nothing of a person's own goes into an address, only the thing.
    expect([...new URLSearchParams(addressOf('learn.lesson').split('?')[1])].map(([k]) => k)).toEqual(['id']);
  });

  it('opening one, and then the next, keeps the address and the place to come back to in step', async () => {
    const { device } = start('/home/lessons', () => null);
    await screen.findByTestId('learn-view', {}, { timeout: 5000 });
    chooseFromAddress('learn.lesson', '?id=vid_l1');
    expect(device.pathNow).toBe('/home/lessons');
    cleanup();
    const { device: again } = start(addressOf('learn.lesson'), () => null);
    await waitFor(() => expect(JSON.parse(again.prefsMap.get('yuh_last_place') ?? '{}').path).toMatch(/\?id=vid_l1$/), { timeout: 5000 });
    expect(again.searchNow).toBe('?id=vid_l1');
  });

  it('coming back within half an hour opens the same thing again', async () => {
    const path = addressOf('learn.lesson').replace(/id=.*/, 'id=vid_back');
    const { device } = start('/', () => null, { yuh_last_place: JSON.stringify({ path, at: Date.now() - 60_000 }) });
    await waitFor(() => expect(device.pathNow + device.searchNow).toBe(path), { timeout: 5000 });
  });
});

describe('a failure is said, never shown as an empty list', () => {
  const doors: [string, RegExp, string, string][] = [
    ['/world/events', /^\/v1\/events/, 'events-problem', 'events-none'],
    ['/world/spaces', /^\/v1\/spaces/, 'spaces-problem', 'spaces-none'],
    ['/phrasebook', /^\/v1\/me\/phrases/, 'my-phrases-problem', 'my-phrases-empty'],
    ['/home/live', /^\/v1\/(events|pub\/live)/, 'live-problem', 'live-none'],
  ];
  for (const [path, which, problem, none] of doors) {
    it(`${path}: Try again brings it back`, async () => {
      const { api } = start(path, () => null, {}, which);
      const said = await screen.findByTestId(problem, {}, { timeout: 5000 });
      expect(screen.queryByTestId(none)).toBeNull();
      api.down = null;
      await act(async () => void fireEvent.click(said.querySelector('[role=button],button')!));
      await waitFor(() => expect(screen.queryByTestId(problem)).toBeNull());
    });
  }
});

describe('shared addresses open in the app', () => {
  it('reads videos, YuhYarns, people and lists, and nothing else', () => {
    expect(sharedLink('/glint/abcd2345')).toEqual({ kind: 'glint', code: 'abcd2345' });
    expect(sharedLink('/yarn/ABCD2345/')).toEqual({ kind: 'yarn', code: 'abcd2345' });
    expect(sharedLink('/@Kofi.Boateng')).toEqual({ kind: 'person', username: 'kofi.boateng' });
    expect(sharedLink('/@kofi/lists/abcd2345')).toEqual({ kind: 'list', code: 'abcd2345' });
    for (const p of ['/', '/home', '/market/abcd2345', '/fr/glint/abcd2345', '/glint/short', '/@', '/@a b', '/settings/emails']) expect(sharedLink(p), p).toBeNull();
  });
  it('someone shared opens over YuhHome, never "not found"', async () => {
    const { device } = start('/@kofi.boateng', () => null);
    expect(await screen.findByTestId('person-sheet', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId('not-found')).toBeNull();
    await waitFor(() => expect(device.pathNow).toBe('/home'));
  });
  it('one that is gone says so, and one that could not be reached offers Try again', async () => {
    start('/glint/abcd2345', () => null);
    expect(await screen.findByTestId('shared-gone', {}, { timeout: 5000 })).toBeTruthy();
    cleanup();
    start('/yarn/abcd2345', () => null, {}, /^\/v1\/shared/);
    expect(await screen.findByTestId('shared-failed', {}, { timeout: 5000 })).toBeTruthy();
  });
});

describe('a form that changes something', () => {
  it('comes back to the same course after a refresh, never as an empty new one', async () => {
    const course = { id: 'crs_9', title: 'Twi in a week', about: null, subject: 'languages', level: 'any', language: 'en', outcomes: [], audience: 'everyone', priceCents: null, lessons: [], previewId: null, youTeach: true, status: 'draft' };
    chooseFromAddress('learn.course-edit', '?id=crs_9');
    start('/home/lessons/course/details?id=crs_9', (m, p) => (m === 'GET' && p === '/v1/learn/courses/crs_9' ? [200, { course }] : null));
    const title = await screen.findByTestId('course-title-field', {}, { timeout: 5000 });
    expect((title.matches('input,textarea') ? title : title.querySelector('input,textarea')!) as HTMLInputElement).toHaveProperty('value', 'Twi in a week');
    cleanup();
    start('/home/lessons/course/details?id=crs_9', () => null, {}, /^\/v1\/learn\/courses\/crs_9/);
    expect(await screen.findByTestId('being-changed-problem', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByTestId('course-save')).toBeNull();
  });
});
