/**
 * Hashtags over a video (owner, 2026-12-11: "Let caption, title, hashtags take their place"): under the name and the
 * title, lower case, the first few in full then +N; a tap shows them all and folds them again; nothing is ever cut.
 * Captions draw nothing under their line: a machine-made track says so in More, beside Captions.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { topics } from '@yuhshi/registers/topics';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { VideoHashtags } from '../src/components/Hashtags';
import { captionsMadeByMachine } from '../src/screens/captions';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const TAGS = ['womenempowerment', 'strongwomen', 'womenofpower', 'womeninspiringwomen', 'beautyandstrength'];

async function show(tags: string[], topic: string | null = null) {
  const api = fakeApi();
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">
          <VideoHashtags tags={tags} topic={topic} />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
}

describe('hashtags over a video', () => {
  it('shows the first few whole, then how many more, and all of them on a tap', async () => {
    await show(TAGS);
    const first = topics.hashtags.onVideo.shown;
    const box = screen.getByTestId('video-hashtags');
    for (const t of TAGS.slice(0, first)) expect(box.textContent).toContain(`#${t}`);
    expect(box.textContent).not.toContain(`#${TAGS[first]}`);
    expect(screen.getByTestId('video-hashtags-more').textContent).toBe(`+${TAGS.length - first}`);
    // Screen readers hear every tag, whether folded or not.
    expect(box.getAttribute('aria-label')).toContain('hashtag beautyandstrength');
    fireEvent.click(box);
    for (const t of TAGS) expect(box.textContent).toContain(`#${t}`);
    expect(screen.queryByTestId('video-hashtags-more')).toBeNull();
    fireEvent.click(box);
    expect(box.textContent).not.toContain(`#${TAGS[first]}`);
  });

  it('shows a short list whole with nothing to tap, and reads a YuhTopic tag by its name', async () => {
    await show(['streetfood', 'lagos'], 'Street Food');
    const box = screen.getByTestId('video-hashtags');
    expect(box.textContent).toBe('#streetfood#lagos');
    expect(screen.queryByTestId('video-hashtags-more')).toBeNull();
    expect(box.getAttribute('aria-label')).toBe('Hashtags: hashtag Street Food, hashtag lagos');
  });

  it('draws nothing when there are no hashtags', async () => {
    await show([]);
    expect(screen.queryByTestId('video-hashtags')).toBeNull();
  });

  it('knows when the captions a viewer sees were made by a machine', () => {
    const cue = { s: 1, e: 3, t: 'Hello there' };
    const captions = { tracks: [{ lang: 'en', made: 'machine' as const, cues: [cue] }, { lang: 'fr', made: 'creator' as const, cues: [{ ...cue, t: 'Bonjour' }] }] };
    expect(captionsMadeByMachine(captions, 'en', false)).toBe(true);
    expect(captionsMadeByMachine(captions, 'fr', false)).toBe(false);
    expect(captionsMadeByMachine(null, 'en', false)).toBe(false);
  });
});
