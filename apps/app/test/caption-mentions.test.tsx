/** @mentions in a video's own words (2026-12-17; registers/video.v1.json comments.mentions). */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => cleanup());

const SCREEN = { timeout: 20000 };

describe('@mentions in a video', () => {
  it("says under the box when an @name can't be used, and waits until it is changed", { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    await screen.findByTestId('tab-bar', undefined, SCREEN);
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create', undefined, SCREEN);
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '2' })));
    fireEvent.click(await screen.findByTestId('create-text-nocamera', undefined, SCREEN));
    const box = screen.getByTestId('text-yarn-words');
    fireEvent.change(box, { target: { value: 'Morning with @lin.wei and @kofi.b' } });
    expect((await screen.findByTestId('text-yarn-words-error', undefined, SCREEN)).textContent?.replace(/[\u2068\u2069]/g, '')).toBe('You can mention @lin.wei only if one of you keeps up with the other.');
    fireEvent.click(screen.getByTestId('create-text-next'));
    // Still there, and the box is where the person is taken.
    expect(screen.getByTestId('create-text-next')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(box));
    // Names that find nobody, or people you keep up with, are fine.
    fireEvent.change(box, { target: { value: 'Morning with @kofi.b and @nobody.here' } });
    await waitFor(() => expect(screen.queryByText(/only if one of you keeps up/)).toBeNull(), SCREEN);
    expect(screen.queryByTestId('text-yarn-words-error')).toBeNull();
  });

  it('a mention in a video opens that video, and says it was in a video', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.notes = [{ id: 'evt_m', kind: 'mention', subject: 'vid_M1', at: '2026-12-17T08:00:00.000Z', unread: true, others: 0, link: { videoId: 'vid_M1' }, person: { userId: 'usr_x1', displayName: 'Kofi Boateng', username: 'kofi.b' } }];
    const device = fakeDevice(api, { path: '/notifications', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
    render(<App platform={device} />);
    const row = await screen.findByTestId('note-evt_m', undefined, SCREEN);
    expect(row.textContent).toContain('Kofi Boateng mentioned you in a video');
    fireEvent.click(row);
    await waitFor(() => expect(api.calls.some((c) => c.path.startsWith('/v1/videos/sets') && c.path.includes('kind=one') && c.path.includes('video=vid_M1'))).toBe(true), SCREEN);
    expect(device.pathNow).toBe('/discover');
  });
});
