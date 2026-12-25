import { useCallback, useRef } from 'react';

/**
 * One press, one time. While the work of a press is still going, another press of the same thing does nothing; the moment
 * it has ended the next press counts. Read at the press itself, never from a drawing, so nothing is sent twice and no
 * press after the answer is lost. `key` names the thing pressed: two different comments never wait for each other.
 */
export function useOnce(): (key: string, work: () => Promise<unknown>) => Promise<void> {
  const going = useRef(new Set<string>());
  return useCallback(async (key, work) => {
    if (going.current.has(key)) return;
    going.current.add(key);
    try {
      await work();
    } finally {
      going.current.delete(key);
    }
  }, []);
}
