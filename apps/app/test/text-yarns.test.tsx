/**
 * Text YuhYarns (MVP2 decision 5, owner 2026-12-16: "keep video and add text yarns (words on a colour card), so both are
 * YuhYarns"): written from ＋ in Yarn mode, posted from the post screen like any YuhYarn, drawn the same everywhere.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { video } from '@yuhshi/registers/video';
import { textCards, typography } from '@yuhshi/tokens';
import { App } from '../src/App';
import { breakable, directionOf } from '../src/text-breaks';
import { fitWords, wordsHeight } from '../src/components/TextCard';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const TEXT = (video.formats.find((f) => f.id === 'yarns') as unknown as { text: { cards: string[]; maxChars: number; defaultCard: string } }).text;
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k })));

describe('text YuhYarn cards', () => {
  it('offer exactly the colours the register lists, each from the tokens', () => {
    expect(Object.keys(textCards).sort()).toEqual([...TEXT.cards].sort());
    expect(TEXT.cards).toContain(TEXT.defaultCard);
  });

  it('make a short line big and still fit 500 characters, also at 200% text', () => {
    expect(fitWords('Good morning, Lagos!', 320, 360, 1).step).toBe('display.hero');
    const long = 'word '.repeat(100).trim();
    const fit = fitWords(long, 320, 360, 1);
    expect(fit.step).not.toBe('display.hero');
    const t = typography[fit.step];
    expect(wordsHeight(long, 320, t.fontSize, t.lineHeight)).toBeLessThanOrEqual(360);
    // At 200% text, words that can't grow all the way grow only as far as they still fit.
    const most = 'kosai '.repeat(84).slice(0, TEXT.maxChars).trim();
    const big = fitWords(most, 320, 360, 2);
    const r = typography[big.step];
    expect(wordsHeight(most, 320, r.fontSize * big.maxScale, r.lineHeight)).toBeLessThanOrEqual(360 + r.fontSize * r.lineHeight);
    // A word is never broken in the middle: a size where the longest word can't fit is not chosen.
    expect(wordsHeight('internationalisation', 100, 44, 1.15)).toBe(Infinity);
  });
});

describe('writing and posting a text YuhYarn', () => {
  it('opens from Yarn mode without a camera, shows the card as it will look, and posts it as a YuhYarn', { timeout: 30000 }, async () => {
    const api = fakeApi();
    api.signedIn = true;
    api.ageChecked = true;
    render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
    await screen.findByTestId('tab-bar');
    fireEvent.click(screen.getByTestId('tab-create'));
    await screen.findByTestId('create');
    key('2');
    fireEvent.click(await screen.findByTestId('create-text-nocamera'));
    const next = await screen.findByTestId('create-text-next');
    // Nothing written yet: Next waits.
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(next);
    expect(await screen.findByTestId('create-text-next-needs')).toBeTruthy();
    const words = 'Harmattan morning: the street smells of fresh kosai.';
    fireEvent.change(screen.getByTestId('text-yarn-words'), { target: { value: words } });
    fireEvent.click(screen.getByTestId('text-yarn-colour-human'));
    expect(screen.getByTestId('text-yarn-colour-human').getAttribute('aria-checked')).toBe('true');
    expect((await screen.findByTestId('text-yarn-preview-words')).textContent).toBe(words);
    fireEvent.click(screen.getByTestId('create-text-next'));
    // The post screen: the card, then who sees it (Keep ups only by default); no video, captions or music.
    // Opening a screen can take a few seconds while every package's tests run at once (as in CI).
    const SCREEN = { timeout: 8000 };
    expect((await screen.findByTestId('post-text-card-words', undefined, SCREEN)).textContent).toBe(words);
    expect(screen.queryByTestId('post-choose')).toBeNull();
    expect(screen.queryByTestId('post-captions')).toBeNull();
    expect(screen.queryByTestId('post-music')).toBeNull();
    fireEvent.click(screen.getByTestId('post-send'));
    await screen.findByTestId('video-posted', undefined, SCREEN);
    await waitFor(() => expect(api.ops.find((o) => o.type === 'video.submitted')).toMatchObject({ payload: { format: 'yarns', card: { words, card: 'human' }, visibility: 'connected' } }));
  });
  it('breaks long names only at full stops and underscores, and reads words in their own direction', () => {
    expect(directionOf('Who is up early?')).toBe('ltr');
    expect(directionOf('«مرحبا» hi')).toBe('rtl');
    expect(breakable('@some.one_x hi. Ok')).toBe('@some.\u200Bone_\u200Bx hi. Ok');
    expect(wordsHeight(breakable('@amara.ngozi.ada.okafor.eze'), 120, 16, 1.4)).toBeLessThan(Infinity);
  });
});
