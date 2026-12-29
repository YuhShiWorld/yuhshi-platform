/** Settings › This device (NOTICE 124 and 125): each state with its button; one kind removed, the rest left alone. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { icons } from '@yuhshi/icons';
import { HELD_KINDS, STAYS } from '@yuhshi/registers/this-device';
import { en } from '@yuhshi/i18n';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

async function open(prefs: Record<string, string> = {}) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/settings/this-device', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...prefs } });
  const store = await device.openStore();
  device.openStore = () => Promise.resolve(store);
  const me = ((await (await device.fetch('https://app.yuhshi.com/v1/me')).json()) as { userId: string }).userId;
  const at = new Date().toISOString();
  const draft = (id: string, kind: string) => store.put('drafts', id, { id, ownerId: me, kind, body: { text: 'Half a letter' }, updatedAt: at, bytes: 120 });
  await draft('dr_1', 'portfolio');
  await draft('msg_1', 'chat-out');
  await store.put('data', `${me}:passport`, { stamps: ['GH'] });
  await store.put('data', `${me}:learn-progress`, { les_1: { at: 4, watched: [] } });
  await store.put('data', `${me}:cart`, { changedAt: Date.now(), view: null, changes: [] });
  render(<App platform={device} />);
  await screen.findByTestId('this-device');
  return { device, store, me };
}
const removeOne = async (id: string) => {
  fireEvent.click(await screen.findByTestId(`held-${id}`));
  expect((await screen.findByTestId('held-lose')).textContent).toContain(en[`here.${id}.lose` as keyof typeof en]);
  fireEvent.click(screen.getByTestId('held-remove'));
  await waitFor(() => expect(screen.queryByTestId(`held-${id}`)).toBeNull());
};

describe('This device', () => {
  it('has words and a picture for every kind', () => {
    for (const k of HELD_KINDS) {
      for (const part of ['', '.what', '.lose']) expect(en, k.id + part).toHaveProperty([`here.${k.id}${part}`]);
      expect(icons, k.icon).toHaveProperty([k.icon]);
    }
    for (const s of STAYS) expect(en, s.id).toHaveProperty([`here.stays.${s.id}.line`]);
  });

  it('shows each state with one button that says what it is for', async () => {
    await open();
    for (const id of ['alerts', 'sounds', 'camera', 'microphone', 'app', 'lite']) expect(await screen.findByTestId(`here-${id}`)).toBeTruthy();
    expect(screen.getByTestId('here-do-sounds').getAttribute('aria-label')).toBe('Sounds: Change');
    fireEvent.click(screen.getByTestId('here-do-sounds'));
    await waitFor(() => expect(screen.queryByTestId('this-device')).toBeNull());
  });

  it('removes one kind only, says first what is lost, and leaves what waits to be sent', async () => {
    const t = await open({ yuh_resume: '{"vid_1":{"at":80,"seen":1}}', yuh_trusted_device: 'abc' });
    await screen.findByTestId('held-drafts');
    expect(screen.getByTestId('stays-waiting').textContent).toContain('2 changes waiting');
    expect(screen.getByTestId('stays-cart')).toBeTruthy();
    await removeOne('drafts');
    expect((await t.store.all('drafts')).map((d) => d.key)).toEqual(['msg_1']);
    expect(screen.getByTestId('here-said').textContent).toContain('Removed: Unfinished drafts');
    expect(t.device.prefsMap.get('yuh_resume')).toBeTruthy();
    await removeOne('copies');
    const kept = (await t.store.all('data')).map((d) => d.key);
    expect(kept).toEqual(expect.arrayContaining([`${t.me}:learn-progress`, `${t.me}:cart`]));
    expect(kept).not.toContain(`${t.me}:passport`);
    await removeOne('resume');
    expect(t.device.prefsMap.get('yuh_resume')).toBeUndefined();
    expect(t.device.prefsMap.get('yuh_trusted_device')).toBe('abc');
    await removeOne('trusted');
    expect(t.device.prefsMap.get('yuh_trusted_device')).toBeUndefined();
  });

  it('puts settings back without losing discreet mode, unsent words, language or country', async () => {
    const t = await open({ yuh_prefs: JSON.stringify({ theme: 'dark', roomy: true, discreet: true, commentDrafts: { vid_1: 'So lovely' }, emojiRecent: ['😀'] }) });
    await screen.findByTestId('held-recent');
    await removeOne('settings');
    await waitFor(() => expect(JSON.parse(t.device.prefsMap.get('yuh_prefs')!)).toMatchObject({ theme: 'system', discreet: true, commentDrafts: { vid_1: 'So lovely' }, emojiRecent: ['😀'] }));
    expect(JSON.parse(t.device.prefsMap.get('yuh_prefs')!).roomy).toBeUndefined();
    expect(t.device.prefsMap.get('yuh_lang')).toBe('en');
    expect(t.device.prefsMap.get('yuh_country')).toBe('NG');
    await removeOne('recent');
    await waitFor(() => expect(JSON.parse(t.device.prefsMap.get('yuh_prefs')!).emojiRecent).toEqual([]));
  });
});
