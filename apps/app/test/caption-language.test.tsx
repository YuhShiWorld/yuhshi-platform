/**
 * Caption language (owner, 2026-12-11: "Should have the option to change to any of the 122 languages still to be
 * build"): Automatic, the video's own words or any language of the shared list; the video's own languages come first;
 * a language the video has no captions in yet shows its own words and says so.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { languages } from '@yuhshi/registers';
import { captionTrackFor, type Captions } from '@yuhshi/registers/video';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { languageOptions } from '../src/lists';
import { CaptionLanguageChoice } from '../src/screens/captions';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const cue = { s: 1, e: 3, t: 'Hello there' };
const CAPTIONS: Captions = { tracks: [{ lang: 'en', made: 'machine', cues: [cue] }, { lang: 'fr', made: 'creator', cues: [{ ...cue, t: 'Bonjour' }] }] };

async function show(prefs: Record<string, unknown>, captions: Captions | null = CAPTIONS) {
  const api = fakeApi();
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG', yuh_prefs: JSON.stringify(prefs) } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">
          <CaptionLanguageChoice captions={captions} testID="cl" />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
}

describe('caption language', () => {
  it('offers every language of the shared list (the 122, Norwegian served by Bokmål)', () => {
    expect(languageOptions('en').map((o) => o.value).sort()).toEqual(languages.map((l) => l.code).sort());
  });

  it('shows the chosen language when the video has it, otherwise the video’s own words', () => {
    expect(captionTrackFor(CAPTIONS, 'fr')?.lang).toBe('fr');
    expect(captionTrackFor(CAPTIONS, 'fr-CA')?.lang).toBe('fr');
    expect(captionTrackFor(CAPTIONS, 'yo')?.lang).toBe('en');
    expect(captionTrackFor(CAPTIONS, 'fr', true)?.lang).toBe('en');
  });

  it('says so when the video has no captions in the chosen language yet', async () => {
    await show({ captionLanguage: 'yo' });
    expect(screen.getByTestId('cl-not-yet').textContent).toContain('Yoruba');
  });

  it('says nothing more when the video has the chosen language, or on Automatic', async () => {
    await show({ captionLanguage: 'fr' });
    expect(screen.queryByTestId('cl-not-yet')).toBeNull();
    cleanup();
    await show({});
    expect(screen.queryByTestId('cl-not-yet')).toBeNull();
  });
});
