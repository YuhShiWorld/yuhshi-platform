/**
 * ＋ Create as a camera (owner, 2026-12-09): ＋ opens the camera over the whole app on YuhShi the first time, then on
 * the mode used last; the YuhShi panel asks with a YuhTopic and the camera off; without a camera Upload still works;
 * Lessons wait for teachers without a dead end; Esc closes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

async function open(ageChecked = true) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = ageChecked;
  const device = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  render(<App platform={device} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-create'));
  await screen.findByTestId('create');
  return { api, device };
}
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k })));
const modeNow = () => screen.getByTestId('create-modes').textContent;

describe('＋ Create', () => {
  it('opens on YuhShi over the whole app, the tab bar stepping aside, and Esc closes it', async () => {
    await open();
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.getByTestId('create-yuhshi')).toBeTruthy();
    expect(modeNow()).toContain('YuhShi');
    // No camera is asked about here: it isn't needed to swap with a country.
    expect(screen.queryByTestId('create-camera-off')).toBeNull();
    key('Escape');
    expect(screen.queryByTestId('create')).toBeNull();
    expect(screen.getByTestId('tab-bar')).toBeTruthy();
  });

  it('asks for a YuhShi with a YuhTopic and the camera off', async () => {
    const { api } = await open();
    fireEvent.click(screen.getByTestId('create-yuhshi-topic-street-food'));
    expect(screen.getByTestId('create-yuhshi-tag').textContent).toContain('#streetfood');
    fireEvent.click(screen.getByTestId('create-yuhshi-camera-off'));
    fireEvent.click(screen.getByTestId('create-yuhshi-find'));
    await screen.findByTestId('create-yuhshi-asked');
    await waitFor(() => expect(api.ops.find((o) => o.type === 'exchange.requested')).toMatchObject({ payload: { matching: 'surprise-me', topic: 'Street Food', cameraOff: true } }));
  });

  it('remembers the mode, keeps Upload when there is no camera, and holds Lessons for teachers', async () => {
    await open();
    key('1');
    expect(modeNow()).toContain('Glint');
    expect(await screen.findByTestId('create-camera-off')).toBeTruthy();
    expect(screen.getByTestId('create-upload-open')).toBeTruthy();
    // Without a camera the record line steps aside for the reason; Upload stays.
    expect(screen.queryByTestId('create-posts-line')).toBeNull();
    key('5');
    expect(screen.getByTestId('create-lesson-locked')).toBeTruthy();
    fireEvent.click(screen.getByTestId('create-lesson-glint'));
    expect(modeNow()).toContain('Glint');
    fireEvent.click(screen.getByTestId('create-close'));
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    expect(modeNow()).toContain('Glint');
  });
});
