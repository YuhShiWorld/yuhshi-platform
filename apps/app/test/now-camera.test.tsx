/**
 * Your small picture in a YuhHop call when the camera is not on (owner, 2026-12-11, "Ok" to: say the camera was
 * blocked and offer Try again, like the ＋ camera does). It says why (no camera, or blocked) and always offers a way back.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice, CALL_WAIT } from './fakes';

const realMedia = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
afterEach(() => {
  cleanup();
  if (realMedia) Object.defineProperty(navigator, 'mediaDevices', realMedia);
  else delete (navigator as unknown as Record<string, unknown>).mediaDevices;
});

async function inCall() {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  api.nowOpen = true;
  api.nowMatch = true;
  const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar', undefined, CALL_WAIT);
  fireEvent.click(screen.getByTestId('tab-create'));
  await screen.findByTestId('create', undefined, CALL_WAIT);
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: '4' })));
  await screen.findByTestId('create-live-now-choices', undefined, CALL_WAIT);
  fireEvent.click(screen.getByTestId('create-live-now'));
  await screen.findByTestId('now-call', undefined, CALL_WAIT);
}

describe('the camera tile in a call', () => {
  it('says no camera was found and offers Try again, then says blocked when the camera is refused', async () => {
    await inCall();
    const none = await screen.findByTestId('now-camera-none', undefined, CALL_WAIT);
    expect(none.textContent).toContain('No camera found');
    let asked = 0;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: () => { asked += 1; return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })); } },
    });
    fireEvent.click(screen.getByTestId('now-camera-retry'));
    // YuhShi says why before the browser asks (rule "permissions").
    fireEvent.click(await screen.findByTestId('permission-continue', undefined, CALL_WAIT));
    const blocked = await screen.findByTestId('now-camera-off', undefined, CALL_WAIT);
    expect(asked).toBe(1);
    // The call goes on, and the steps for this browser are there.
    expect((await screen.findByTestId('permission-blocked')).textContent).toContain('Your camera is off for YuhShi');
    expect(blocked.textContent).toContain('Camera blocked');
    expect(screen.getByTestId('now-camera-retry').textContent).toBe('Try again');
    expect(blocked.querySelector('[aria-label*="Allow the camera and microphone"]')).toBeTruthy();
  });
});
