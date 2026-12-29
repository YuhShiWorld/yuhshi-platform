/** YuhSpace part 1 in the app (MVP2 5.5, owner 2026-12-16: "Two parts", "Any adult, up to 5", "Age-checked adults", "No member limit"). */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { fakeApi, fakeDevice, CALL_WAIT } from './fakes';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const kofi = { userId: 'usr_k', username: 'kofi.boateng', displayName: 'Kofi Boateng', country: 'GH' };
const none = { read: false, post: false, reply: false, library: false, events: false, moderate: false, invite: false, manage: false, delete: false };
function space(extra: Record<string, unknown> = {}) {
  return { id: 'spc_1', name: 'Accra Weavers', about: 'Kente and more.', type: 'culture', access: 'open', places: ['GH'], languages: ['en'], rules: ['Be kind.'], createdAt: '2026-12-01T10:00:00.000Z', founder: kofi, yourRole: null, can: none, requested: false, invited: false, banned: false, notify: null, ...extra };
}

async function openSpaces(setup: (api: ReturnType<typeof fakeApi>) => void) {
  const api = fakeApi();
  api.signedIn = true;
  api.ageChecked = true;
  setup(api);
  render(<App platform={fakeDevice(api, { path: '/', prefs: { yuh_lang: 'en', yuh_country: 'NG' } })} />);
  await screen.findByTestId('tab-bar');
  fireEvent.click(screen.getByTestId('tab-world'));
  fireEvent.click(await screen.findByTestId('open-spaces'));
  await screen.findByTestId('spaces-create');
  return api;
}

describe('YuhSpace', () => {
  it('a space shows its kind and access with no numbers; joining asks to agree to the rules first, then the feed opens', async () => {
    const api = await openSpaces((a) => {
      a.spaces = [space()];
    });
    const row = await screen.findByTestId('space-spc_1');
    expect(row.textContent).toContain('Accra Weavers');
    expect(row.textContent).toContain('Culture and heritage · Open');
    expect(row.textContent).not.toMatch(/\d/);
    fireEvent.click(row);
    expect((await screen.findByTestId('space-members-only')).textContent).toContain('Join to see');
    fireEvent.click(screen.getByTestId('space-join'));
    // Too early, a tap says what is missing (rule "ready-to-send").
    fireEvent.click(await screen.findByTestId('space-join-yes'));
    expect(await screen.findByTestId('space-join-yes-needs')).toBeTruthy();
    fireEvent.click(screen.getByTestId('space-agree'));
    fireEvent.click(screen.getByTestId('space-join-yes'));
    expect((await screen.findByTestId('space-note')).textContent).toBe('Welcome to Accra Weavers.');
    expect(api.spaceActions.at(-1)).toMatchObject({ path: '/v1/spaces/spc_1/join', body: { acceptRules: true } });
    fireEvent.click(screen.getByTestId('space-section-menu'));
    fireEvent.click(await screen.findByTestId('space-section-feed'));
    expect((await screen.findByTestId('space-no-posts')).textContent).toBe('No posts yet.');
    // The docked writing bar takes the bottom bar's place (rule 24).
    await waitFor(() => expect(screen.queryByTestId('tab-bar')).toBeNull());
    fireEvent.change(screen.getByTestId('space-post'), { target: { value: 'Akwaaba, everyone!' } });
    fireEvent.click(screen.getByTestId('space-post-send'));
    expect((await screen.findByTestId('space-post-spp_1')).textContent).toContain('Akwaaba, everyone!');
  });

  it('an ask-to-join space sends a request and says a moderator will answer', async () => {
    await openSpaces((a) => {
      a.spaces = [space({ access: 'approval', rules: [] })];
    });
    fireEvent.click(await screen.findByTestId('space-spc_1'));
    fireEvent.click(await screen.findByTestId('space-join'));
    expect((await screen.findByTestId('space-requested')).textContent).toContain('A moderator will answer');
  });

  it('creating a space sends its places and rules and opens it; the founder sees every section', async () => {
    const api = await openSpaces(() => undefined);
    expect((await screen.findByTestId('spaces-none')).textContent).toContain('No spaces here yet');
    fireEvent.click(screen.getByTestId('spaces-create'));
    fireEvent.change(await screen.findByTestId('new-space-name'), { target: { value: 'Twi Learners' } });
    fireEvent.click(screen.getByTestId('new-space-type-menu'));
    fireEvent.click(await screen.findByTestId('new-space-type-language'));
    fireEvent.click(screen.getByTestId('new-space-access-approval'));
    fireEvent.click(screen.getByTestId('new-space-place-menu'));
    fireEvent.click(await screen.findByTestId('new-space-place-GH'));
    fireEvent.change(screen.getByTestId('new-space-rule-0'), { target: { value: 'Twi or English only.' } });
    fireEvent.click(screen.getByTestId('new-space-send'));
    expect((await screen.findByTestId('space-name')).textContent).toBe('Twi Learners');
    expect(api.spaceActions.find((a) => a.path === '/v1/spaces')!.body).toMatchObject({ name: 'Twi Learners', type: 'language', access: 'approval', places: ['GH'], rules: ['Twi or English only.'] });
    fireEvent.click(screen.getByTestId('space-section-menu'));
    for (const s of ['home', 'feed', 'discussions', 'events', 'library', 'members', 'about', 'rules', 'contact', 'notifications', 'help', 'privacy', 'report', 'settings', 'membership', 'moderation']) expect(await screen.findByTestId(`space-section-${s}`)).toBeTruthy();
  });

  it('discussions: start one, reply in the docked bar, and a moderator closes it to replies', async () => {
    const api = await openSpaces((a) => {
      a.spaces = [space({ yourRole: 'moderator', can: { ...none, read: true, post: true, reply: true, moderate: true, invite: true } })];
    });
    fireEvent.click(await screen.findByTestId('space-spc_1'));
    fireEvent.click(await screen.findByTestId('space-section-menu'));
    fireEvent.click(await screen.findByTestId('space-section-discussions'));
    fireEvent.click(await screen.findByTestId('space-discussion-new'));
    fireEvent.change(await screen.findByTestId('space-discussion-title'), { target: { value: 'Best thread for Adinkra?' } });
    fireEvent.change(screen.getByTestId('space-discussion-body'), { target: { value: 'Asking for a friend.' } });
    fireEvent.click(screen.getByTestId('space-discussion-send'));
    expect((await screen.findByTestId('thread-title')).textContent).toBe('Best thread for Adinkra?');
    fireEvent.change(screen.getByTestId('thread-reply'), { target: { value: 'Cotton from Bonwire.' } });
    fireEvent.click(screen.getByTestId('thread-reply-send'));
    expect((await screen.findByTestId('thread-reply-spr_1')).textContent).toContain('Cotton from Bonwire.');
    fireEvent.click(screen.getByTestId('thread-lock'));
    expect((await screen.findByTestId('thread-locked')).textContent).toContain('closed to new YuhReplies');
    expect(screen.queryByTestId('thread-reply')).toBeNull();
    expect(api.spaceActions.at(-1)).toMatchObject({ path: '/v1/spaces/spc_1/moderate', body: { kind: 'discussion', action: 'lock', on: true } });
  });
});

describe('YuhSpace chat and rooms', () => {
  const member = { ...none, read: true, post: true, reply: true, chat: true };
  it('chat: General first, messages newest at the bottom, written in the docked bar', async () => {
    const api = await openSpaces((a) => {
      a.spaces = [space({ yourRole: 'member', can: member })];
      a.spaceLive = { spc_1: { channels: [{ id: 'chn_gen', name: 'General', general: true }], messages: { chn_gen: [{ id: 'msg_1', author: kofi, body: 'Akwaaba!', at: '2026-12-16T09:00:00.000Z', hidden: false, yours: false }] }, rooms: [] } };
    });
    fireEvent.click(await screen.findByTestId('space-spc_1'));
    fireEvent.click(await screen.findByTestId('space-section-menu'));
    fireEvent.click(await screen.findByTestId('space-section-chat'));
    expect((await screen.findByTestId('space-message-msg_1')).textContent).toContain('Akwaaba!');
    expect(screen.queryByTestId('space-channels-manage')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('tab-bar')).toBeNull());
    fireEvent.change(screen.getByTestId('space-chat'), { target: { value: 'Medaase!' } });
    fireEvent.click(screen.getByTestId('space-chat-send'));
    expect((await screen.findByTestId('space-message-msg_2')).textContent).toContain('Medaase!');
    expect(api.spaceActions.at(-1)).toMatchObject({ path: '/v1/spaces/spc_1/channels/chn_gen/messages', body: { body: 'Medaase!' } });
  });

  it('rooms: a host opens one, goes on stage and closes it for everyone', async () => {
    const api = await openSpaces((a) => {
      a.spaces = [space({ yourRole: 'host', can: { ...member, events: true, rooms: true } })];
    });
    fireEvent.click(await screen.findByTestId('space-spc_1'));
    fireEvent.click(await screen.findByTestId('space-section-menu'));
    fireEvent.click(await screen.findByTestId('space-section-rooms'));
    expect((await screen.findByTestId('space-rooms-none')).textContent).toBe('No rooms open right now.');
    fireEvent.click(screen.getByTestId('space-room-new'));
    fireEvent.change(await screen.findByTestId('space-room-title'), { target: { value: 'Evening weaving chat' } });
    fireEvent.click(screen.getByTestId('space-room-open'));
    // The room screen loads on demand, like every call screen: wait as the call tests do (rule 32, flaky on CI).
    await screen.findByTestId('event-room', undefined, CALL_WAIT);
    await waitFor(() => expect(screen.getByTestId('call-mic')).toBeTruthy(), CALL_WAIT);
    expect(screen.getByTestId('event-end').getAttribute('aria-label')).toBe('Close the room for everyone');
    fireEvent.click(screen.getByTestId('event-end'));
    await waitFor(() => expect(screen.queryByTestId('event-room')).toBeNull(), CALL_WAIT);
    expect(api.spaceActions.at(-1)).toMatchObject({ path: '/v1/spaces/spc_1/rooms/srm_1/end' });
  });
});
