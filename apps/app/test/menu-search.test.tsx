/**
 * menu-order, improvements 2, 6 and 22 (owner, 2026-12-18, LOCKED): Search finds Yuh names by their plain words,
 * opens a place from a request in plain words, shows the matching letters in bold, and an empty search offers
 * "Hard to find something?", which opens YuhFeedback already filled in.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '../src/App';
import { requestWords } from '../src/components/JumpTo';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

async function openSearch() {
  const api = fakeApi();
  api.signedIn = true;
  render(<App platform={fakeDevice(api, { path: '/world', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  return screen.findByTestId('jump-query');
}

describe('All of YuhShi (owner, 2026-12-23)', () => {
  it('shows every place until someone types, then search takes over', async () => {
    const box = await openSearch();
    expect(screen.getByTestId('all-places')).toBeTruthy();
    expect(screen.getByTestId('place-world.countries').textContent).toContain('YuhAtlas');
    fireEvent.change(box, { target: { value: 'atlas' } });
    expect(screen.queryByTestId('all-places')).toBeNull();
    fireEvent.change(box, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('place-settings'));
    expect(screen.queryByTestId('jump')).toBeNull();
    expect((await screen.findAllByTestId('screen-title')).some((t) => t.textContent === 'Settings')).toBe(true);
  });
});

describe('Search in plain words', () => {
  it('sets the asking words aside', () => {
    const asking = 'open, go to, where do i change, my, settings, the';
    expect(requestWords('Open privacy settings', asking)).toEqual(['privacy']);
    expect(requestWords('Where do I change my language?', asking)).toEqual(['language']);
  });
  it('opens the right place from a request and shows the matching letters in bold', async () => {
    const box = await openSearch();
    fireEvent.change(box, { target: { value: 'Where do I change my language?' } });
    const first = screen.getByTestId('jump').querySelector('[data-testid^="jump-settings"]') as HTMLElement;
    expect(first).toBeTruthy();
    expect(first.querySelector('[data-match="on"]')?.textContent?.toLowerCase()).toBe('language');
  });
  it('an empty search offers Hard to find something?, which opens YuhFeedback filled in', async () => {
    const box = await openSearch();
    fireEvent.change(box, { target: { value: 'qqqzz' } });
    // "Nothing found" shows once the server has answered too (people, videos and apps are looked for there).
    fireEvent.click(await screen.findByTestId('jump-hard', undefined, { timeout: 4000 }));
    const sheet = await screen.findByTestId('feedback-kind-menu');
    expect(sheet.textContent).toContain('Hard to use');
    expect((screen.getAllByRole('textbox').find((t) => (t as HTMLTextAreaElement).value.includes('qqqzz')) as HTMLTextAreaElement)?.value).toContain('qqqzz');
    void within;
  });
});
