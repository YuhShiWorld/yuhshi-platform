import { useEffect, useState } from 'react';

/**
 * Something one screen leaves for the next to pick up once (words for YuhSupport, a filter, a kind of app). It is only
 * read while the screen is drawn, and used up when the screen really stands: on a busy phone React can throw a first
 * drawing away and start again, and what was left must still be there.
 */
export function useTaken<T>(read: () => T, take: () => unknown): T {
  const [left] = useState(read);
  useEffect(() => void take(), []);
  return left;
}
