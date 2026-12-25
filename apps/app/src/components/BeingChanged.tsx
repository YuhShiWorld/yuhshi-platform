/** The form of something being changed: with the thing itself when it was opened from it, or loaded again after a refresh (thing-address.ts changes). */
import { useCallback, useState, type ReactNode } from 'react';
import { Skeleton } from '@yuhshi/ui';
import { useApp } from '../context';
import { Padded, Page } from './Chrome';
import { CouldntLoad, useLoaded } from './CouldntLoad';

export function BeingChanged<T extends { id: string }>({ what, path, pick, children }: { what: { now: () => T | null; id: () => string | null }; path: (id: string) => string; pick: (d: never) => T; children: (was: T | null) => ReactNode }) {
  const { session } = useApp();
  const [[was, id]] = useState(() => [what.now(), what.id()] as const);
  const missing = id !== null && !was;
  const ask = useCallback(() => session.api.get<never>(path(id!)), [session, id]);
  const { data, failed, again } = useLoaded(missing ? ask : null, pick);
  if (missing && !data)
    return (
      <Page testID="being-changed">
        <Padded>{failed ? <CouldntLoad onRetry={again} testID="being-changed-problem" /> : <Skeleton shape="record" />}</Padded>
      </Page>
    );
  return <>{children(was ?? data)}</>;
}
