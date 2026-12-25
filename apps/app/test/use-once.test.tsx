import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useOnce } from '../src/use-once';

const held = () => {
  let end!: () => void;
  const wait = new Promise<void>((r) => { end = r; });
  return { wait, end: () => end() };
};

describe('one press, one time', () => {
  it('a second quick press sends nothing; the next one after the answer counts', async () => {
    const { result } = renderHook(() => useOnce());
    let sent = 0;
    const a = held();
    const first = result.current('send', async () => { sent += 1; await a.wait; });
    await result.current('send', async () => { sent += 1; });
    expect(sent).toBe(1);
    a.end();
    await act(() => first);
    await result.current('send', async () => { sent += 1; });
    expect(sent).toBe(2);
  });

  it('two different things never wait for each other', async () => {
    const { result } = renderHook(() => useOnce());
    const a = held();
    const sent: string[] = [];
    const first = result.current('act one', async () => { sent.push('one'); await a.wait; });
    await result.current('act two', async () => { sent.push('two'); });
    expect(sent).toEqual(['one', 'two']);
    a.end();
    await first;
  });

  it('work that fails lets go', async () => {
    const { result } = renderHook(() => useOnce());
    await expect(result.current('send', async () => { throw new Error('no'); })).rejects.toThrow('no');
    let again = false;
    await result.current('send', async () => { again = true; });
    expect(again).toBe(true);
  });
});
