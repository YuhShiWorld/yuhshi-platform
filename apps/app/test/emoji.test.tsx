/**
 * The full emoji picker (owner, 2026-12-11: "Every single emoji ... should be available", in WhatsApp's groups,
 * "Applicable across all Applicable areas of Yuhshi"; "Phone's own emoji").
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { EmojiPicker, addRecent } from '../src/components/EmojiPicker';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

// A language's emoji search words, as the translation tool writes them (packages/i18n/emoji/<code>.json).
const asked: string[] = [];
vi.mock('@yuhshi/i18n/emoji-words', () => ({
  loadEmojiWords: (lang: string) => {
    asked.push(lang);
    return Promise.resolve({ 'emoji.1f600': 'وجه مبتسم ابتسامة' });
  },
}));

async function show(prefs: Record<string, string> = {}, fill = false) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...prefs } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  const picked: string[] = [];
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">
          <EmojiPicker onPick={(e) => void picked.push(e)} testID="emo" fill={fill} />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
  await screen.findByTestId('emo-search');
  return { picked, device };
}

describe('Recent', () => {
  it('keeps the newest first, once each, up to the limit', () => {
    expect(addRecent(undefined, '😀')).toEqual(['😀']);
    expect(addRecent(['😂', '😀'], '😀')).toEqual(['😀', '😂']);
    expect(addRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});

describe('the emoji picker', () => {
  it('opens on smileys the first time, with all nine tabs, and adds the emoji pressed to Recent', async () => {
    const { picked, device } = await show();
    for (const g of ['recent', 'smileys', 'animals', 'food', 'activity', 'travel', 'objects', 'symbols', 'flags']) expect(screen.getByTestId(`emo-group-${g}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('emo-e-😂'));
    expect(picked).toEqual(['😂']);
    await waitFor(() => expect(device.prefsMap.get('yuh_prefs') ?? '').toContain('"emojiRecent":["😂"]'));
    fireEvent.click(screen.getByTestId('emo-group-flags'));
    expect(screen.getByTestId('emo-e-🇨🇲')).toBeTruthy();
  });

  it('opens on Recent once something was used', async () => {
    await show({ yuh_prefs: JSON.stringify({ emojiRecent: ['🙏🏾', '🔥'] }) });
    expect(screen.getByTestId('emo-e-🙏🏾')).toBeTruthy();
    expect(screen.queryByTestId('emo-e-😀')).toBeNull();
  });

  it('shows people and hands in the skin tone chosen, and remembers it', async () => {
    const { device } = await show();
    fireEvent.click(screen.getByTestId('emo-tone-4'));
    expect(screen.getByTestId('emo-e-👋🏾')).toBeTruthy();
    expect(screen.getByTestId('emo-e-😀')).toBeTruthy();
    await waitFor(() => expect(device.prefsMap.get('yuh_prefs') ?? '').toContain('"emojiTone":4'));
  });

  it('searches from the start of words and says when nothing matches', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Search emoji'), { target: { value: 'pizz' } });
    expect(screen.getByTestId('emo-e-🍕')).toBeTruthy();
    expect(screen.queryByTestId('emo-group-food')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search emoji'), { target: { value: 'zzqq' } });
    expect(screen.getByText('No emoji match “zzqq”')).toBeTruthy();
  });
});

describe("search in the person's own language (owner: \"It should work for 122 languages\")", () => {
  it("finds emoji by the language's own words, and by English words too", async () => {
    await show();
    expect(asked).toContain('en');
    fireEvent.change(screen.getByTestId('emo-search'), { target: { value: 'ابتس' } });
    await waitFor(() => expect(screen.getByTestId('emo-e-😀')).toBeTruthy());
    expect(screen.queryByTestId('emo-e-😂')).toBeNull();
    fireEvent.change(screen.getByTestId('emo-search'), { target: { value: 'grinn' } });
    expect(await screen.findByTestId('emo-e-😀')).toBeTruthy();
  });

  it('in the writing bar, its search keeps to the field and one row of matches while the keyboard is up, so both show above it', async () => {
    // Owner's screenshot, 2026-12-11: "The input field is cut. Adjust it so the suggested emojis show". On a touch
    // screen the keyboard counts as up from the moment the search is focused, even where the page is never told.
    const media = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q === '(pointer: coarse)', media: q })) as unknown as typeof window.matchMedia;
    try {
      const { picked } = await show({}, true);
      expect(screen.getByTestId('emo-group-smileys')).toBeTruthy();
      expect(screen.getByTestId('emo-tone-0')).toBeTruthy();
      fireEvent.focus(screen.getByTestId('emo-search'));
      fireEvent.change(screen.getByTestId('emo-search'), { target: { value: 'laugh' } });
      await waitFor(() => expect(screen.queryByTestId('emo-tone-0')).toBeNull());
      expect(screen.queryByTestId('emo-group-smileys')).toBeNull();
      expect(screen.getByTestId('emo-search')).toBeTruthy();
      const row = screen.getByTestId('emo-grid');
      expect(row.getAttribute('data-part') ?? row.closest('[data-part]')?.getAttribute('data-part')).toBe('scroll-row');
      fireEvent.click(screen.getByTestId('emo-e-😆'));
      expect(picked).toEqual(['😆']);
      // The keyboard goes: the whole picker comes back.
      fireEvent.blur(screen.getByTestId('emo-search'));
      await waitFor(() => expect(screen.getByTestId('emo-tone-0')).toBeTruthy());
    } finally {
      window.matchMedia = media;
    }
  });
});
