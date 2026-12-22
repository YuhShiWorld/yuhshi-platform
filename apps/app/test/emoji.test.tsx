import { parts } from '@yuhshi/tokens';
/**
 * The one emoji, sticker and GIF picker (owner, 2026-12-11: "Every single emoji ... should be available"; 2026-12-17:
 * Facebook's picker everywhere, every emoji family in full, YuhShi's own GIFs and free partner GIFs, no ads).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

// The emoji list can be held back, to prove what shows before it arrives.
const gate = vi.hoisted(() => ({ hold: false }));
vi.mock('../src/components/EmojiPicker', async (orig) => {
  const real = await orig<typeof import('../src/components/EmojiPicker')>();
  return { ...real, loadEmoji: () => (gate.hold ? new Promise<never>(() => {}) : real.loadEmoji()) };
});
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@yuhshi/ui';
import { emoji } from '@yuhshi/registers/emoji';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { addRecent } from '../src/components/EmojiPicker';
import { Picker, MOODS, STICKER_GROUP_IDS, searchStickers, type PartnerGif } from '../src/components/Picker';
import { quickRow } from '../src/components/Comments';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

vi.mock('@yuhshi/i18n/emoji-words', () => ({
  loadEmojiWords: () => Promise.resolve({ 'emoji.1f600': 'وجه مبتسم ابتسامة' }),
}));

async function show(o: { prefs?: Record<string, string>; stickers?: boolean; gifs?: boolean; attach?: (id: string) => void } = {}) {
  const api = fakeApi();
  api.signedIn = true;
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG', ...o.prefs } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  const picked: string[] = [];
  const stickers: string[] = [];
  const gifs: PartnerGif[] = [];
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">
          <Picker
            onEmoji={(e) => void picked.push(e)}
            {...(o.stickers === false ? {} : { onSticker: (id: string) => void stickers.push(id) })}
            {...(o.gifs ? { onGif: (g: PartnerGif) => void gifs.push(g) } : {})}
            {...(o.attach ? { attach: ['camera', 'video', 'voice', 'sound'].map((id) => ({ id, label: id, icon: 'camera' as const, onPress: () => o.attach!(id) })) } : {})}
            testID="pk"
          />
        </ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
  await screen.findByTestId('pk-tab-emoji');
  return { picked, stickers, gifs, device, api };
}

describe('Recent and the quick row', () => {
  it('keeps the newest first, once each, up to the limit', () => {
    expect(addRecent(undefined, '😀')).toEqual(['😀']);
    expect(addRecent(['😂', '😀'], '😀')).toEqual(['😀', '😂']);
    expect(addRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
  it('starts the quick row with your recent emoji, then the classics and the video country flag', () => {
    expect(quickRow([], 'GH')).toEqual(['❤️', '😂', '🎉', '😢', '😮', '🙏', '🇬🇭']);
    expect(quickRow(['🔥', '😂'], null)).toEqual(['🔥', '😂', '❤️', '🎉', '😢', '😮']);
  });
});

describe('every emoji family, in full', () => {
  it('holds every emoji up to the newest release, and marks the ones only newer phones draw', () => {
    expect(emoji.maxVersion).toBeGreaterThan(15.1);
    expect(emoji.groups.map((g) => g.id)).toEqual(['smileys', 'animals', 'food', 'activity', 'travel', 'objects', 'symbols', 'flags']);
    expect(Object.values(emoji.newer).every((v) => v > emoji.drawnByAll)).toBe(true);
    expect(emoji.groups.flatMap((g) => g.emoji).length).toBeGreaterThan(1900);
  });
});

describe('the picker', () => {
  it('shows the first sticker group at once, without waiting for the emoji list to load', async () => {
    gate.hold = true;
    try {
      const { stickers } = await show();
      fireEvent.click(await screen.findByTestId('pk-passport-stamp'));
      expect(stickers).toEqual(['passport-stamp']);
    } finally {
      gate.hold = false;
    }
  });

  it('opens on the first sticker group with Search, Recent, Emoji, GIFs and a tab per group, and sends a sticker on a tap', async () => {
    const { stickers, device } = await show();
    for (const t of ['search', 'recent', 'emoji', 'gifs', ...STICKER_GROUP_IDS]) expect(screen.getByTestId(`pk-tab-${t}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('pk-passport-stamp'));
    expect(stickers).toEqual(['passport-stamp']);
    await waitFor(() => expect(device.prefsMap.get('yuh_prefs') ?? '').toContain('"stickerRecent":["passport-stamp"]'));
    expect(screen.queryByTestId('pk-add-yours')).toBeNull();
  });

  it('holds the other attachments behind its own tab, so ＋ opens everything in one place (Facebook\'s, owner 2026-12-18)', async () => {
    const tapped: string[] = [];
    await show({ attach: (id) => void tapped.push(id) });
    fireEvent.click(screen.getByTestId('pk-tab-attach'));
    for (const id of ['camera', 'video', 'voice', 'sound']) expect(screen.getByTestId(`pk-attach-${id}`)).toBeTruthy();
    fireEvent.click(screen.getByTestId('pk-attach-voice'));
    expect(tapped).toEqual(['voice']);
  });

  it('no writing bar has an emoji button of its own: its camera opens the gallery and ＋ opens the picker', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { readdirSync } = await import('node:fs');
    const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []));
    // Every writing bar in the app, now and later (YuhPub's chat included).
    const bars = all(join(__dirname, '..', 'src')).filter((f) => readFileSync(f, 'utf8').includes('<Composer'));
    expect(bars.length).toBeGreaterThanOrEqual(5);
    for (const f of bars) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/icon="emoji"/);
      expect(text, f).not.toMatch(/'keyboard' : 'emoji'/);
    }
  });

  it('mood chips open their group', async () => {
    await show();
    fireEvent.click(screen.getByTestId('pk-chip-mood-inLove'));
    expect(screen.getByTestId('pk-tab-love').getAttribute('aria-selected')).toBe('true');
    expect(MOODS.every(([, g]) => STICKER_GROUP_IDS.includes(g))).toBe(true);
  });

  it("draws emoji at WhatsApp's size (owner, 2026-12-22): 32 points in cells at least 44 wide, 8 across on phones", async () => {
    expect(parts.picker.emoji).toBe(32);
    expect(parts.picker.emojiCell).toBe(44);
    expect(parts.picker.emojiPerRow).toBe(8);
    await show({ stickers: false });
    fireEvent.click(screen.getByTestId('pk-tab-emoji'));
    const tile = await screen.findByTestId('pk-e-😂');
    expect((tile.querySelector('div[dir], div') as HTMLElement | null) ?? tile).toBeTruthy();
    expect(getComputedStyle(tile.firstElementChild as HTMLElement).fontSize).toBe('32px');
    // Every group in one scrolling grid, under a row of group icons.
    expect(screen.getByTestId('pk-group-smileys')).toBeTruthy();
  });

  it('shows emoji by group, jumping from the group icons, in the skin tone chosen', async () => {
    const { picked, device } = await show({ stickers: false });
    fireEvent.click(screen.getByTestId('pk-tab-emoji'));
    fireEvent.click(await screen.findByTestId('pk-e-😂'));
    expect(picked).toEqual(['😂']);
    fireEvent.click(screen.getByTestId('pk-chip-section-flags'));
    expect(screen.getByTestId('pk-e-🇨🇲')).toBeTruthy();
    fireEvent.click(screen.getByTestId('pk-chip-tone'));
    await waitFor(() => expect(device.prefsMap.get('yuh_prefs') ?? '').toContain('"emojiTone":1'));
  });

  it('search folds the tabs away and finds stickers and emoji from the start of words', async () => {
    await show();
    fireEvent.click(screen.getByTestId('pk-tab-search'));
    expect(screen.queryByTestId('pk-tab-emoji')).toBeNull();
    fireEvent.change(screen.getByTestId('pk-search'), { target: { value: 'hel' } });
    await waitFor(() => expect(screen.getByTestId('pk-hello')).toBeTruthy());
    fireEvent.click(screen.getByTestId('pk-search-back'));
    expect(screen.getByTestId('pk-tab-emoji')).toBeTruthy();
    expect(searchStickers('lo', (id) => id, (id) => id, () => [])).not.toContain('hello');
  });

  it('plays YuhShi GIFs by family and shows free partner GIFs with their credit', async () => {
    const { gifs, api } = await show({ gifs: true });
    api.gifs = [{ key: 'test:0', title: 'Happy dance', preview: { url: 'https://gifs.test.yuhshi.com/0-sm.webp', width: 200, height: 150 }, full: { url: 'https://gifs.test.yuhshi.com/0.webp', width: 480, height: 360 } }];
    fireEvent.click(screen.getByTestId('pk-tab-gifs'));
    expect(await screen.findByTestId('pk-gif-own-passport-stamp')).toBeTruthy();
    fireEvent.click(await screen.findByTestId('pk-gif-test:0'));
    expect(gifs.map((g) => g.key)).toEqual(['test:0']);
    expect(screen.getByTestId('pk-gif-credit').textContent).toBe('Powered by TEST');
  });
});
