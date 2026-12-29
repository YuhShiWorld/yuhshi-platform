/** In the place of a part of YuhShi that couldn't come (part.tsx): what happened and the way on, never an empty page. */
import { useState } from 'react';
import { Platform } from 'react-native';
import { Banner } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';
import { Padded, Page } from './Chrome';

export function PartMissing({ over, twice, onAgain, onClose }: { over: boolean; twice: boolean; onAgain: () => void; onClose?: (() => void) | undefined }) {
  const { w, snap } = useApp();
  const [closed, setClosed] = useState(false);
  const offline = snap.connection === 'offline';
  const reopen = twice && !offline && Platform.OS === 'web';
  const said = (
    <Banner
      tone="warning"
      icon={offline ? 'offline' : 'failed'}
      message={w.t(offline ? 'part.offline' : reopen ? 'part.updated' : 'part.failed')}
      action={reopen ? { label: w.t('part.openAgain'), onPress: () => window.location.reload() } : { label: w.t('common.tryAgain'), onPress: onAgain }}
      testID="part-missing"
    />
  );
  const close = () => {
    setClosed(true);
    onClose?.();
  };
  if (over) return <AppSheet open={!closed} onClose={close} title={w.t('part.title')}>{said}</AppSheet>;
  // A page like any other, so it scrolls clear of the bottom bar at large text.
  return <Page><Padded>{said}</Padded></Page>;
}
