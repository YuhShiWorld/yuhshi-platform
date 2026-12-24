/** The place a running mini app is drawn in: its sealed frame, its shape while it loads, or why it didn't open. */
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Banner, Skeleton, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import type { MiniApp } from '../mini-app';
import { MiniAppFrame } from './MiniAppFrame';

export function MiniAppView({ mini, onClose }: { mini: MiniApp; onClose: () => void }) {
  const { w } = useApp();
  const { edge } = useSpacing();
  if (mini.failed) return <View style={{ padding: edge }}><Banner tone="info" icon="offline" message={mini.failed} action={{ label: w.t('common.tryAgain'), onPress: mini.again }} testID="store-run-problem" /></View>;
  return (
    <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {mini.frame ? <MiniAppFrame key={mini.turn} {...mini.frame} onClose={onClose} /> : null}
      {mini.loading ? <View style={{ position: 'absolute', top: 0, start: 0, end: 0, padding: edge, gap: space.md }}><Skeleton shape="record" /></View> : null}
    </View>
  );
}
