/**
 * A video's title and details (owner, 2026-12-11: "Use same Title minimalistic style ... which gets expanded when
 * clicked ... YuhLike YuhViews YuhDate ... Full description showing too"), and at most 5 hashtags in their own section
 * (owner, 2026-12-11: "only at most 5 hashtags are to be used for input areas and ... do not mix with the text").
 */
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { names } from '@yuhshi/registers';
import { HASHTAG_LIMIT, topics } from '@yuhshi/registers/topics';
import { video } from '@yuhshi/registers/video';
import { ThemeProvider } from '@yuhshi/ui';
import { AppProvider } from '../src/context';
import { AppSession } from '../src/session';
import { readSettings } from '../src/settings';
import { HashtagsField, withTopic, type Tag } from '../src/components/Hashtags';
import { shortLine, TitleLine, VideoDetails, type VideoDetailsProps } from '../src/components/VideoDetails';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);

const TAGS = ['womenempowerment', 'strongwomen', 'womenofpower', 'womeninspiringwomen', 'beautyandstrength'];

async function mount(node: ReactNode) {
  const api = fakeApi();
  const device = fakeDevice(api, { path: '/discover', prefs: { yuh_lang: 'en', yuh_country: 'NG' } });
  const session = new AppSession(device, { lite: () => false, mediaOnWeak: () => false });
  await session.start();
  render(
    <SafeAreaProvider>
      <AppProvider platform={device} session={session} initial={readSettings(device)}>
        <ThemeProvider preference="light" direction="ltr">{node}</ThemeProvider>
      </AppProvider>
    </SafeAreaProvider>,
  );
}

const base: VideoDetailsProps = {
  title: 'The Power of Women',
  description: 'Every woman in this video built something from nothing. Thank you @ama for filming.',
  hashtags: TAGS,
  topic: null,
  creator: { userId: 'usr_c', name: 'Ama Mensah', username: 'ama', country: 'GH' },
  own: false,
  keeping: false,
  onKeeping: () => {},
  country: 'GH',
  language: 'en',
  captions: null,
  format: 'YuhGlints (Short Videos)',
  seconds: 42,
  source: null,
  postedAt: '2026-10-05T10:00:00.000Z',
  reaction: null,
  onReact: () => {},
};

describe('the register', () => {
  it('sets the details, one minimal row and at most 5 hashtags', () => {
    // Like YouTube: Like, Views and Date in the details, YuhComment at the YuhComments panel (owner, 2026-12-11).
    expect(video.details.stats).toEqual(['YuhLike', 'YuhViews', 'YuhDate']);
    expect(video.details.statsStyle).toContain('minimal like YouTube');
    expect(video.details.order).toEqual(['title', 'hashtags', 'creator', 'stats', 'description', 'about']);
    expect(video.details.countsShownTo).toBe('creator');
    expect(HASHTAG_LIMIT).toBe(5);
    expect(topics.hashtags.onVideo.details).toContain('at most 5');
    // YuhLike, YuhViews and YuhDate are names (L1), never translated.
    for (const n of ['YuhLike', 'YuhViews', 'YuhComment', 'YuhDate']) expect(names.names.some((x) => x.name === n)).toBe(true);
  });
});

describe('the title line over the video', () => {
  it('shortens at whole words with …, never mid-word', () => {
    const words = 'The Power of Women'.split(' ');
    expect(shortLine(words, 4)).toBe('The Power of Women');
    expect(shortLine(words, 2)).toBe('The Power …');
    // At least the first word, even when nothing fits.
    expect(shortLine(words, 0)).toBe('The …');
  });

  it('is one button that reads the whole title and opens the details', async () => {
    const open = vi.fn();
    await mount(<TitleLine text="The Power of Women" color="#fff" onPress={open} />);
    const line = screen.getByTestId('video-title');
    expect(line.getAttribute('role')).toBe('button');
    expect(line.getAttribute('aria-label')).toBe('The Power of Women');
    expect(screen.getByTestId('video-title-text').textContent).toBe('The Power of Women');
    fireEvent.click(line);
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('the details', () => {
  it('shows the whole title, the hashtags in their own section, the creator, YuhDate and the full description', async () => {
    await mount(<VideoDetails {...base} />);
    expect(screen.getByTestId('details-title').textContent).toBe('The Power of Women');
    const tags = screen.getByTestId('details-hashtags');
    for (const t of TAGS) expect(tags.textContent).toContain(`#${t}`);
    // Hashtags sit just above the title, like YouTube's (owner, 2026-12-22).
    expect(tags.compareDocumentPosition(screen.getByTestId('details-title')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The title never carries the hashtags.
    expect(screen.getByTestId('details-title').textContent).not.toContain('#');
    // Minimal like YouTube: one line of tags, no heading or chips (owner, 2026-12-11), still read as a list.
    expect(tags.textContent).not.toContain('Hashtags');
    expect(tags.textContent).toBe(TAGS.map((t) => `#${t}`).join(''));
    expect(tags.getAttribute('aria-label')).toBe('Hashtags');
    expect(topics.hashtags.onVideo.details).toContain('minimal');
    expect(screen.getByTestId('details-creator').textContent).toContain('Ama Mensah');
    expect(screen.getByTestId('details-yuhdate').textContent).toContain('2026');
    expect(screen.getByTestId('details-yuhdate').getAttribute('aria-label')).toContain('YuhDate');
    expect(screen.getByTestId('details-description-text').textContent).toContain('Thank you @ama for filming.');
    expect(screen.getByTestId('details-format').textContent).toContain('42 s');
  });

  it('keeps YuhLike and YuhViews numbers from everyone but the creator', async () => {
    const react = vi.fn();
    await mount(<VideoDetails {...base} totals={{ reactions: 120, views: 900 }} onReact={react} />);
    expect(screen.getByTestId('details-yuhlike').textContent).not.toContain('120');
    expect(screen.getByTestId('details-yuhviews').textContent).not.toContain('900');
    // Everyone sees words and a mineral, never a number (owner, 2026-12-11).
    expect(screen.getByTestId('details-yuhviews').textContent).toContain('Just starting');
    // YuhLike is the way to react.
    fireEvent.click(screen.getByTestId('details-yuhlike'));
    expect(react).toHaveBeenCalledTimes(1);
  });

  it('shows the creator their own totals, from 5', async () => {
    await mount(<VideoDetails {...base} own totals={{ reactions: 1200, views: 3, comments: 1900, commentPeople: 640 }} />);
    expect(screen.getByTestId('details-yuhlike-value').textContent).toBe('1.2K');
    expect(screen.getByTestId('details-yuhviews-value').textContent).toBe('Under 5');
    // YuhComment is not in the details row; its count is the YuhComments panel's title.
    expect(screen.queryByTestId('details-yuhcomment')).toBeNull();
    expect(screen.queryByTestId('details-keep-up')).toBeNull();
  });

  it('shows everyone the words and the mineral, and says them aloud (owner, 2026-12-11)', async () => {
    await mount(<VideoDetails {...base} engagement={{ like: 'much-loved', comment: 'lively', date: 'lasting', mineral: 'gold' }} />);
    expect(screen.getByTestId('details-yuhlike-word').textContent).toBe('Much loved');
    expect(screen.getByTestId('details-yuhdate-word').textContent).toBe('Lasting');
    expect(screen.getByTestId('details-yuhviews-level').textContent).toBe('Gold');
    expect(screen.getByTestId('details-yuhviews-level-mineral')).toBeTruthy();
    expect(screen.getByTestId('details-yuhviews').getAttribute('aria-label')).toBe('YuhViews: Gold');
    // The date of the post stays in YuhDate, with its word (owner, 2026-12-11).
    expect(screen.getByTestId('details-yuhdate').textContent).toContain('Oct 5');
    expect(screen.getByTestId('details-yuhdate-sub').textContent).toBe('Oct 5, 2026 · Lasting');
  });

  it('is one minimal row of three, with no tiles or YuhComment (owner, 2026-12-11)', async () => {
    await mount(<VideoDetails {...base} engagement={{ like: 'treasured', comment: 'vibrant', date: 'fresh', mineral: 'diamond' }} />);
    const row = screen.getByTestId('details-stats');
    expect(Array.from(row.children).map((c) => c.getAttribute('data-testid'))).toEqual(['details-yuhlike', 'details-yuhviews', 'details-yuhdate']);
    expect(screen.queryByTestId('details-yuhcomment')).toBeNull();
    expect(row.textContent).not.toContain('Vibrant');
    // The icon and the Yuh name are the main line, the level under it, smaller (owner, 2026-12-22).
    expect(screen.getByTestId('details-yuhlike').textContent).toBe('YuhLikeTreasured');
    expect(screen.getByTestId('details-yuhviews').textContent).toBe('YuhViewsDiamond');
    expect(screen.getByTestId('details-yuhdate').textContent).toMatch(/^YuhDate/);
  });

  it("leads each column with its YuhShi icon and name: YuhLike's heart, YuhViews' eye, YuhDate's tag (owner, 2026-12-11)", async () => {
    await mount(<VideoDetails {...base} engagement={{ like: 'treasured', comment: 'vibrant', date: 'fresh', mineral: 'diamond' }} />);
    const icon = (caption: string, name: string) => screen.getByTestId(caption).querySelector(`[data-testid="icon-${name}"]`);
    expect(icon('details-yuhlike-caption', 'rail-react')).not.toBeNull();
    expect(icon('details-yuhviews-caption', 'yuh-views')).not.toBeNull();
    expect(icon('details-yuhdate-caption', 'yuh-date')).not.toBeNull();
    // Decorative: each column still says its own name aloud.
    expect(icon('details-yuhviews-caption', 'yuh-views')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('reads a YuhTopic tag by its name', async () => {
    await mount(<VideoDetails {...base} hashtags={['streetfood', 'lagos']} topic="Street food" />);
    expect(screen.getByTestId('details-hashtag-streetfood').getAttribute('aria-label')).toBe('hashtag Street food');
    expect(screen.getByTestId('details-topic').textContent).toContain('Street food');
  });
});

describe('the Hashtags field', () => {
  function Field() {
    const [tags, setTags] = useState<Tag[]>([]);
    return <HashtagsField value={tags} onChange={setTags} />;
  }

  it('takes at most 5, says which did not fit, and closes when full', async () => {
    await mount(<Field />);
    fireEvent.change(screen.getByTestId('hashtags-input'), { target: { value: 'one two three four five six seven ' } });
    expect(screen.getByTestId('hashtags-list').textContent).toContain('#five');
    expect(screen.getByTestId('hashtags-list').textContent).not.toContain('#six');
    expect(screen.getByTestId('hashtags-left').textContent).toContain('#six #seven');
    expect(screen.getByTestId('hashtags-input').hasAttribute('readonly')).toBe(true);
  });

  it("keeps a YuhTopic's tag first and within the 5", () => {
    const five = TAGS.map((tag) => ({ tag, topic: null }));
    const out = withTopic(five, 'Street food');
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ tag: 'streetfood', topic: 'Street food' });
  });
});
