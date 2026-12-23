// YuhChat on the phone (registers/chat.v1.json): Undo send, waiting offline, never doubled, never another account's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadOutgoing, outgoing, sendChat, sendWaiting, shownInChat, takeBack, tryAgain, UNDO_MS } from '../src/chat-store';
import type { AppSession } from '../src/session';

type Answer = { ok: true; data: unknown } | { ok: false; kind: string; code?: string; message?: string };
function fake(me: string) {
  const kept = new Map<string, Record<string, unknown>>();
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  const s = {
    me, posts, kept, answer: { ok: true, data: {} } as Answer,
    getSnapshot: () => ({ me: { userId: s.me } }),
    api: { post: async (url: string, body: Record<string, unknown>) => { posts.push({ url, body }); return s.answer; } },
    saveDraft: async (id: string, _k: string, body: Record<string, unknown>) => { kept.set(id, body); return true; },
    removeDraft: async (id: string) => void kept.delete(id),
    drafts: async () => [...kept].map(([id, body]) => ({ id, body, updatedAt: '' })),
  };
  return s as typeof s & AppSession;
}
let n = 0;
beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z') }));
afterEach(() => vi.useRealTimers());

describe('messages waiting on this phone', () => {
  it('wait 5 seconds, when Undo gives the words back and nothing is sent', async () => {
    const s = fake(`usr_${++n}`);
    const id = sendChat(s, 'usr_kwame', { words: 'Good morning' });
    expect(outgoing()).toMatchObject([{ id, state: 'holding' }]);
    await vi.advanceTimersByTimeAsync(UNDO_MS - 500);
    expect(s.posts).toEqual([]);
    expect(takeBack(s, id)?.body.words).toBe('Good morning');
    await vi.advanceTimersByTimeAsync(UNDO_MS * 2);
    expect(s.posts).toEqual([]);
    expect(s.kept.size).toBe(0);
  });

  it('then go once, with the ID made here, and leave when the chat shows them', async () => {
    const s = fake(`usr_${++n}`);
    const id = sendChat(s, 'usr_kwame', { words: 'One', attachment: { kind: 'sticker', id: 'hello', title: 'x' } });
    await vi.advanceTimersByTimeAsync(UNDO_MS + 100);
    expect(s.posts).toEqual([{ url: '/v1/chat/with/usr_kwame/messages', body: { id, words: 'One', attachment: { kind: 'sticker', id: 'hello' } } }]);
    expect(takeBack(s, id)).toBeNull();
    expect(outgoing()[0]!.state).toBe('sent');
    shownInChat(new Set([id]));
    expect(outgoing()).toEqual([]);
  });

  it('wait with no connection, stay on the phone when the app closes, and go later in order', async () => {
    const s = fake(`usr_${++n}`);
    s.answer = { ok: false, kind: 'offline' };
    const a = sendChat(s, 'usr_kwame', { words: 'First' });
    await vi.advanceTimersByTimeAsync(10);
    const b = sendChat(s, 'usr_kwame', { words: 'Second' });
    await vi.advanceTimersByTimeAsync(UNDO_MS + 100);
    expect(outgoing().find((o) => o.id === a)!.state).toBe('waiting');
    // The app is opened again: another account sees nothing, the same one finds both.
    const other = fake(`usr_${++n}`);
    await loadOutgoing(other);
    expect(outgoing()).toEqual([]);
    s.answer = { ok: true, data: {} };
    s.posts.length = 0;
    await loadOutgoing(s);
    await vi.advanceTimersByTimeAsync(100);
    expect(s.posts.map((p) => p.body.id)).toEqual([a, b]);
    expect(s.kept.size).toBe(0);
  });

  it('say why when YuhShi refuses, and can be tried again or taken back', async () => {
    const s = fake(`usr_${++n}`);
    s.answer = { ok: false, kind: 'refused', code: 'invalid', message: 'YuhChat can’t share phone numbers.' };
    const id = sendChat(s, 'usr_kwame', { words: 'Call me' });
    await vi.advanceTimersByTimeAsync(UNDO_MS + 100);
    expect(outgoing()).toMatchObject([{ state: 'refused', problem: 'YuhChat can’t share phone numbers.' }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.posts).toHaveLength(1);
    s.answer = { ok: true, data: {} };
    tryAgain(s, id);
    await vi.advanceTimersByTimeAsync(50);
    expect(s.posts).toHaveLength(2);
    await sendWaiting(s);
  });
});
