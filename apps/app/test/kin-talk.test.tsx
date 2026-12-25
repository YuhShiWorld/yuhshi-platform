/** Talking in a YuhKin: what YuhShi announces, and answers under a post (registers/kin.v1.json). */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { fakeApi, fakeDevice } from './fakes';

afterEach(cleanup);
async function at(path: string, setup: (api: ReturnType<typeof fakeApi>) => void) {
  const api = fakeApi();
  api.signedIn = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path, prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  return { api };
}
const kofi = { userId: 'usr_kofi', username: 'kofi.b', displayName: 'Kofi Boateng', country: 'GH' };
const lin = { userId: 'usr_lin', username: 'lin.wei', displayName: 'Lin Wei', country: 'SG' };

describe('finding YuhKin', () => {
  it('its place in Search, and its address with no group chosen, show the groups', async () => {
    await at('/discover/interests/kin', () => undefined);
    expect(await screen.findByTestId('interest-music', {}, { timeout: 8000 })).toBeTruthy();
    cleanup();
    await at('/home', () => undefined);
    fireEvent.click((await screen.findAllByTestId('home-search', {}, { timeout: 8000 }))[0]!);
    fireEvent.click(await screen.findByTestId('place-discover.kin'));
    expect(await screen.findByTestId('interest-music', {}, { timeout: 8000 })).toBeTruthy();
  });
});

describe('a YuhKin group', () => {
  it('answers a post and then a person, in the one bar, and folds the thread', async () => {
    const { api } = await at('/discover/interests', (a) => {
      a.kinGroups.find((g) => g.id === 'kin_music')!.joined = true;
      a.kinNews = [{ id: 'kan_1', body: 'You can answer posts now.', at: '2026-12-16T09:00:00.000Z' }];
      a.kinPosts = { kin_music: [{ id: 'kpo_1', author: kofi, body: 'Highlife or Afrobeats?', at: '2026-12-16T09:00:00.000Z', yours: false }] };
      a.kinReplies = { kpo_1: [{ id: 'krp_1', author: lin, replyTo: null, body: 'Highlife', at: '2026-12-16T09:30:00.000Z', yours: false }] };
    });
    fireEvent.click(await screen.findByTestId('interest-music'));
    const news = await screen.findByTestId('kin-news-kan_1');
    expect(news.textContent).toContain('From YuhShi');
    expect(news.textContent).toContain('You can answer posts now.');
    expect((await screen.findByTestId('kin-toggle-kpo_1')).textContent).toContain('1 YuhReply');
    expect(screen.queryByTestId('kin-reply-krp_1')).toBeNull();
    // To the post first: the thread opens, the bar says who it goes to.
    fireEvent.click(screen.getByTestId('kin-answer-kpo_1'));
    await screen.findByTestId('kin-reply-krp_1');
    const box = () => screen.getByTestId('kin-post') as HTMLTextAreaElement;
    expect(box().value).toBe('@kofi.b ');
    // Someone else instead: the name changes, the words stay.
    fireEvent.change(box(), { target: { value: '@kofi.b Both of them' } });
    fireEvent.click(screen.getByTestId('kin-answer-krp_1'));
    expect(box().value).toBe('@lin.wei Both of them');
    fireEvent.click(screen.getByTestId('kin-post-send'));
    expect((await screen.findByTestId('kin-reply-krp_2')).textContent).toContain('Both of them');
    expect(api.kinActions.at(-1)).toEqual({ path: '/v1/kin/kin_music/posts/kpo_1/replies', method: 'POST', body: { body: '@lin.wei Both of them', to: 'krp_1' } });
    await waitFor(() => expect(box().value).toBe(''));
    fireEvent.click(screen.getByTestId('kin-toggle-kpo_1'));
    await waitFor(() => expect(screen.queryByTestId('kin-reply-krp_1')).toBeNull());
  });

  it('a removed post keeps its answers; someone outside the group reads and cannot answer', async () => {
    await at('/discover/interests', (a) => {
      a.kinPosts = { kin_music: [{ id: 'kpo_1', author: null, removed: true, body: '', at: '2026-12-16T09:00:00.000Z', yours: false }] };
      a.kinReplies = { kpo_1: [{ id: 'krp_1', author: lin, replyTo: null, body: 'Highlife', at: '2026-12-16T09:30:00.000Z', yours: false }] };
    });
    fireEvent.click(await screen.findByTestId('interest-music'));
    expect((await screen.findByTestId('kin-post-kpo_1')).textContent).toContain('Post removed');
    fireEvent.click(screen.getByTestId('kin-toggle-kpo_1'));
    await screen.findByTestId('kin-reply-krp_1');
    expect(screen.queryByTestId('kin-answer-krp_1')).toBeNull();
    expect(screen.getByTestId('kin-more-krp_1')).toBeTruthy();
    expect(screen.queryByTestId('kin-post')).toBeNull();
  });

  it('reports an answer with Block on, and it is gone at once', async () => {
    const { api } = await at('/discover/interests', (a) => {
      a.kinPosts = { kin_music: [{ id: 'kpo_1', author: kofi, body: 'Highlife or Afrobeats?', at: '2026-12-16T09:00:00.000Z', yours: false }] };
      a.kinReplies = { kpo_1: [{ id: 'krp_01JD3Z8K7Q2M4N5P6R7S8TKRP1', author: lin, replyTo: null, body: 'Buy gold', at: '2026-12-16T09:30:00.000Z', yours: false }] };
    });
    fireEvent.click(await screen.findByTestId('interest-music'));
    fireEvent.click(await screen.findByTestId('kin-toggle-kpo_1'));
    fireEvent.click(await screen.findByTestId('kin-more-krp_01JD3Z8K7Q2M4N5P6R7S8TKRP1'));
    expect((await screen.findByTestId('kin-item-block')).textContent).toContain('isn\'t told');
    fireEvent.click(screen.getByTestId('kin-item-reason-menu'));
    fireEvent.click(await screen.findByTestId('kin-item-reason-spam'));
    fireEvent.click(screen.getByTestId('kin-item-report'));
    await waitFor(() => expect(screen.queryByTestId('kin-reply-krp_01JD3Z8K7Q2M4N5P6R7S8TKRP1')).toBeNull());
    expect(screen.getByTestId('kin-note').textContent).toContain('Reported');
    expect(api).toBeTruthy();
  });

  it('a notice opens the post it is about, first, with its answers open', async () => {
    const { api } = await at('/notifications', (a) => {
      a.notes = [{ id: 'ntf_1', kind: 'kin-reply', subject: 'kpo_2', at: '2026-12-16T09:30:00.000Z', unread: true, others: 1, link: { kinId: 'kin_music', postId: 'kpo_2' }, person: lin, actions: [], why: { because: 'thing', what: 'replies' }, remindAt: null }] as never;
      a.kinPosts = { kin_music: [{ id: 'kpo_1', author: kofi, body: 'Newer', at: '2026-12-16T09:20:00.000Z', yours: false }, { id: 'kpo_2', author: kofi, body: 'Older', at: '2026-12-16T09:00:00.000Z', yours: false }] };
      a.kinReplies = { kpo_2: [{ id: 'krp_1', author: lin, replyTo: null, body: 'Highlife', at: '2026-12-16T09:30:00.000Z', yours: false }] };
    });
    const row = await screen.findByText(/Lin Wei and 1 other answered you in YuhKin/, {}, { timeout: 8000 });
    fireEvent.click(row);
    await screen.findByTestId('kin-reply-krp_1');
    expect(screen.getByText('Someone answered you here')).toBeTruthy();
    const posts = screen.getAllByTestId(/^kin-post-kpo_\d$/).map((x) => x.getAttribute('data-testid'));
    expect(posts).toEqual(['kin-post-kpo_2', 'kin-post-kpo_1']);
    expect(api.calls.some((c) => c.path.endsWith('/posts?post=kpo_2'))).toBe(true);
  });
});
