// Message signs (registers/chat.v1.json signs; owner approved, 2026-12-23): read aloud in words, a different shape for
// each state, never a number, and never what someone is writing.
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chat as C, signOf } from '@yuhshi/registers/chat';
import { Bridge, NewSpark, ThemeProvider } from '@yuhshi/ui';

const post = vi.fn(async () => ({ ok: true, data: {} }));
vi.mock('../src/context', () => ({ useApp: () => ({ session: { api: { post } }, snap: { connection: 'good' } }) }));
import { useTellDoing } from '../src/chat-signs';

const src = (...p: string[]) => readFileSync(join(__dirname, '..', 'src', ...p), 'utf8');
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  post.mockClear();
});

describe('message signs', () => {
  it('have a shape of their own for every state, and say it in words', () => {
    const shapes = (C.signs.states as Array<'waiting' | 'sent' | 'received' | 'read' | 'failed'>).map((s) => {
      const r = render(<ThemeProvider lang="en"><Bridge state={s} label={s} /></ThemeProvider>);
      expect(r.getByLabelText(s)).toBeTruthy();
      const shape = [...r.container.querySelectorAll('path')].map((p) => p.getAttribute('d')).join('|') + [...r.container.querySelectorAll('circle')].map((c) => `${c.getAttribute('r')}${c.getAttribute('fill') === 'none'}`).join('|');
      cleanup();
      return shape;
    });
    expect(new Set(shapes).size).toBe(shapes.length);
    expect(render(<ThemeProvider lang="en"><NewSpark label="New" /></ThemeProvider>).container.textContent).toBe('');
  });
  it('show Read only when both people share it', () => {
    const read = { received_at: 'x', seen_at: 'x', read_shared: true };
    expect([signOf(read, true), signOf(read, false), signOf({ ...read, read_shared: false }, true), signOf({ received_at: null, seen_at: null, read_shared: false }, true)]).toEqual(['read', 'received', 'received', 'sent']);
  });
  it('tell only the kind, again while it lasts, and end by themselves', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useTellDoing('usr_1', true));
    act(() => result.current('writing'));
    act(() => result.current('writing'));
    expect(post.mock.calls).toEqual([['/v1/chat/with/usr_1/doing', { doing: 'writing' }]]);
    act(() => void vi.advanceTimersByTime(C.signs.writingEndsMs + 100));
    expect(post).toHaveBeenLastCalledWith('/v1/chat/with/usr_1/doing', { doing: null });
    const n = post.mock.calls.length;
    act(() => void vi.advanceTimersByTime(20_000));
    expect(post.mock.calls.length).toBe(n);
  });
  it('tell nobody from YuhAssist, and a public YuhComment never shows Received or Read', () => {
    const { result } = renderHook(() => useTellDoing('usr_1', false));
    act(() => result.current('writing'));
    expect(post).not.toHaveBeenCalled();
    expect(src('screens', 'Assist.tsx')).toMatch(/person=\{false\}/);
    expect(src('components', 'Comments.tsx')).not.toMatch(/state="(received|read)"|useTellDoing/);
  });
});
