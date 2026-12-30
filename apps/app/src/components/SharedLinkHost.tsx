/** Opens what a shared address names (../shared-link.ts): the video, the YuhYarn, the person or their list. Mounted once in the shell. */
import { useCallback, useEffect, useState } from 'react';
import { Skeleton, Text } from '@yuhshi/ui';
import { useApp } from '../context';
import { onShared, sharedDone, sharedWaiting, type SharedLink } from '../shared-link';
import { requestWatch } from '../viewer-bus';
import { openYarns } from '../yarns';
import { watchPub } from '../calls/pub';
import { openDrop } from '../drops';
import { CouldntLoad } from './CouldntLoad';
import { openPerson } from '../person';
import { AppSheet } from './AppSheet';

export function SharedLinkHost() {
  const { w, session } = useApp();
  const [link, setLink] = useState<SharedLink | null>(sharedWaiting);
  const [state, setState] = useState<'opening' | 'gone' | 'failed'>('opening');
  useEffect(() => {
    // One handed over between the first drawing and now is not missed.
    setLink(sharedWaiting());
    return onShared(() => setLink(sharedWaiting()));
  }, []);
  const close = useCallback(() => {
    sharedDone();
    setLink(null);
  }, []);
  const open = useCallback(() => {
    if (!link || link.kind === 'person') return undefined;
    let live = true;
    setState('opening');
    void session.api.get<{ id: string; yours?: boolean; what?: 'drop'; ownerId?: string }>(`/v1/shared/${link.kind}/${link.code}`).then((r) => {
      if (!live) return;
      if (!r.ok) return setState(r.status === 404 ? 'gone' : 'failed');
      close();
      if (link.kind === 'list') requestWatch({ kind: 'list', userId: r.data.ownerId!, list: r.data.id });
      else if (r.data.what === 'drop') openDrop(r.data.id);
      else if (link.kind === 'live') watchPub(r.data.id);
      else if (link.kind === 'yarn') openYarns({ one: r.data.id });
      else requestWatch({ kind: r.data.yours ? 'mine' : 'video', id: r.data.id });
    });
    return () => void (live = false);
  }, [link, session, close]);
  useEffect(open, [open]);
  // A person's address is their profile page.
  useEffect(() => {
    if (link?.kind !== 'person') return;
    const { username } = link;
    close();
    openPerson({ username });
  }, [link, close]);
  if (!link || link.kind === 'person') return null;
  return (
    <AppSheet open title={w.t(state === 'gone' ? 'shared.gone' : state === 'failed' ? 'home.couldntLoad' : 'shared.opening')} onClose={close} testID="shared-link">
      {state === 'gone' ? (
        <Text variant="body.primary" testID="shared-gone">{w.t('shared.goneBody')}</Text>
      ) : state === 'failed' ? (
        <CouldntLoad onRetry={() => void open()} testID="shared-failed" />
      ) : (
        <Skeleton shape="record" />
      )}
    </AppSheet>
  );
}
