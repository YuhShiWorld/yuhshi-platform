// The door to YuhChat (claude/build-split-m1-m5.md): only people who keep up with each other, and never the last account's.
import { describe, expect, it } from 'vitest';
import { canChat, chatPerson, loadChatPeople, onChatRequest, openChat, type ChatPerson } from '../src/chat';
import type { AppSession } from '../src/session';

const ama: ChatPerson = { userId: 'usr_ama', username: 'ama.mensah', displayName: 'Ama Mensah', country: 'GH' };
function fake(me: string, people: ChatPerson[] | 'offline', kept: ChatPerson[] | null = null) {
  return { getSnapshot: () => ({ me: { userId: me } }), api: { get: async () => (people === 'offline' ? { ok: false, kind: 'offline' } : { ok: true, data: { people } }) }, keep: async () => undefined, kept: async () => kept } as unknown as AppSession;
}

describe('the door to YuhChat', () => {
  it('is open only for people who keep up with each other', async () => {
    await loadChatPeople(fake('usr_one', [ama]), true);
    expect(canChat('usr_ama')).toBe(true);
    expect(canChat('usr_stranger')).toBe(false);
    expect(canChat('usr_one')).toBe(false);
    expect(canChat(null)).toBe(false);
    expect(chatPerson('usr_ama')?.displayName).toBe('Ama Mensah');
  });
  it('forgets them for another account on the same phone', async () => {
    await loadChatPeople(fake('usr_two', []), true);
    expect(canChat('usr_ama')).toBe(false);
  });
  it('works offline from what this phone kept', async () => {
    await loadChatPeople(fake('usr_three', 'offline', [ama]), true);
    expect(canChat('usr_ama')).toBe(true);
  });
  it('keeps a request made before the app is ready', () => {
    openChat({ with: 'usr_ama', about: { kind: 'video', id: 'vid_1', at: 7 } });
    const got: unknown[] = [];
    const off = onChatRequest((r) => got.push(r));
    expect(got).toEqual([{ with: 'usr_ama', about: { kind: 'video', id: 'vid_1', at: 7 } }]);
    off();
  });
});
