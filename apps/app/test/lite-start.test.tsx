/** YuhShi Lite for Android opens the app at ?lite=1 (apps/lite-android): Lite is on there, and a person's own choice always wins. */
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
const open = async (address: string, prefs?: object) => {
  window.history.replaceState(null, '', address);
  const platform = fakeDevice(fakeApi(), prefs ? { prefs: { yuh_prefs: JSON.stringify(prefs) } } : {});
  render(<App platform={platform} />);
  await waitFor(() => expect(document.querySelector('[data-testid]')).toBeTruthy());
  return JSON.parse(platform.prefsMap.get('yuh_prefs') ?? '{}').lite;
};
it('switches Lite on, only there', async () => {
  expect(await open('/?lite=1')).toBe('on');
});
it('leaves it alone at the ordinary address', async () => {
  expect(await open('/')).toBeUndefined();
});
it('never against the person’s own choice', async () => {
  expect(await open('/?lite=1', { lite: 'off' })).toBe('off');
});
