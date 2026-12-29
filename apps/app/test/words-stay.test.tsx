/**
 * The words object is made again only for another language (2026-12-24). It was new at every change of the session, so
 * every list that loads "when the words change" emptied and loaded again: it blinked, and a tap in that moment was lost.
 */
import { useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { AppProvider, useApp } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

it('a list that loads with the words loads once, however often the session, the settings or Quick hide change', () => {
  const api = fakeApi();
  const platform = fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(platform, { lite: () => false, mediaOnWeak: () => false });
  let loads = 0;
  let app!: ReturnType<typeof useApp>;
  function List() {
    app = useApp();
    const { w } = app;
    useEffect(() => void loads++, [w]);
    return <span data-testid="word">{w.t('common.close')}</span>;
  }
  render(<AppProvider platform={platform} session={session} initial={readSettings(platform)}><List /></AppProvider>);
  expect(loads).toBe(1);
  // What every sync and every change of connection does: a new snapshot of the session.
  const before = app.snap;
  act(() => (session as unknown as { set: (p: object) => void }).set({ connection: 'offline' }));
  expect(app.snap).not.toBe(before);
  act(() => app.setPrefs({ captions: !app.prefs.captions }));
  act(() => app.setHidden(true));
  act(() => app.setCountry('GH'));
  expect(loads).toBe(1);
  // Another language is new words, and loads again.
  const was = screen.getByTestId('word').textContent;
  act(() => void app.setLang('ar'));
  expect(loads).toBe(2);
  expect(screen.getByTestId('word').textContent).not.toBe(was);
});
