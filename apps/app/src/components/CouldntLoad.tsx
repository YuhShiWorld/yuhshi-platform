/**
 * Something that couldn't be loaded says so, with Try again. A list that failed is never shown as an empty one: "You have
 * none" is only said when YuhShi answered that there are none.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Banner } from '@yuhshi/ui';
import { useApp } from '../context';

type Answer<T> = { ok: true; data: T } | { ok: false; kind?: string; message?: string | null };
/** `ask` must be kept with useCallback: another one asks again. Null asks nothing yet. */
export function useLoaded<A, T>(ask: (() => Promise<Answer<A>>) | null, pick: (d: A) => T): { data: T | null; failed: boolean; again: () => void; set: (f: (was: T | null) => T | null) => void } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const picking = useRef(pick);
  picking.current = pick;
  const turn = useRef(0);
  const again = useCallback(() => {
    const mine = ++turn.current;
    setFailed(false);
    if (!ask) return;
    void ask().then((r) => {
      if (mine !== turn.current) return;
      if (r.ok) setData(picking.current(r.data));
      setFailed(!r.ok);
    });
  }, [ask]);
  useEffect(() => {
    setData(null);
    again();
    return () => void turn.current++;
  }, [again]);
  return { data, failed: failed && data === null, again, set: setData };
}

export function CouldntLoad({ onRetry, message, testID }: { onRetry: () => void; message?: string | null; testID?: string }) {
  const { w } = useApp();
  return <Banner tone="info" icon="offline" message={message ?? w.t('thing.noLoad')} action={{ label: w.t('common.tryAgain'), onPress: onRetry }} testID={testID} />;
}
