/** Culture days on a place's YuhAtlas page and in YuhRoots (registers/culture-days.v1.json). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LANGUAGES, words } from '@yuhshi/i18n';
import { cultureDays, type CultureDay } from '@yuhshi/registers/culture-days';
import { App } from '../src/App';
import { choosePlace } from '../src/world-bus';
import { fakeApi, fakeDevice } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
const open = (path: string) => {
  const api = fakeApi();
  api.signedIn = true;
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
};

describe('culture days', () => {
  it('every day has its words in every language that has YuhShi’s words', () => {
    for (const l of LANGUAGES.filter((x) => x.code === 'en' || x.code === 'ar')) {
      const w = words(l.code);
      for (const d of cultureDays.days as CultureDay[]) for (const k of [`cultureDays.${d.words}`, `cultureDays.${d.words}.about`]) {
        const said = w.t(k as never, { country: 'X' } as never) as string;
        expect(said && said !== k, `${l.code} ${k}`).toBe(true);
      }
    }
  });
  it('a place shows its days, what each means and what people say, and never how many keep it', async () => {
    choosePlace('KR');
    open('/world/country');
    await screen.findByTestId('country-name', {}, { timeout: 4000 });
    fireEvent.click(await screen.findByTestId('culture-day-seollal'));
    expect((await screen.findByTestId('culture-day-about')).textContent).toContain('tteokguk');
    expect(screen.getByTestId('culture-day-say').textContent).toBe('새해 복 많이 받으세요');
    expect(screen.getByTestId('culture-day-sheet').textContent).not.toMatch(/\d+ (people|places|members)/);
  });
  it('a place with nothing written yet shows no empty section', async () => {
    choosePlace('TW');
    open('/world/country');
    await screen.findByTestId('country-name', {}, { timeout: 4000 });
    expect(screen.queryByText('Culture days')).toBeNull();
  });
});
