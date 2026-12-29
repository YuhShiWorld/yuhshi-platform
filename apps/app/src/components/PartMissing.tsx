/** In the place of a part of YuhShi that couldn't come (part.tsx): what happened and the way on, never an empty page. */
import { useState } from 'react';
import { Platform } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, KeyboardScroll } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from './AppSheet';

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
  // It scrolls: at very large text it is taller than a small phone, and Try again must stay within reach.
  return <KeyboardScroll style={{ flexGrow: 1, flexShrink: 1 }} contentContainerStyle={{ padding: space.lg }}>{said}</KeyboardScroll>;
}
