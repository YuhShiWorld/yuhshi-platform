/** The Lenses tile, its row in More and its sheet, the same in every call and live (registers/lenses.v1.json; rule 28). */
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { KeyboardScroll, PassThroughTile, Row, Text } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { LensPanel } from '../components/LensPanel';
import { useApp } from '../context';
import type { CallLens } from './call-lens';

export function LensTile({ lens, onPress }: { lens: CallLens; onPress: () => void }) {
  const { w } = useApp();
  return lens.can ? <PassThroughTile icon="fusion" label={w.t('lens.title')} accessibilityLabel={w.t('lens.call.label')} onPress={onPress} compactIcon testID="call-lens" /> : null;
}

export function LensRow({ lens, onPress }: { lens: CallLens; onPress: () => void }) {
  const { w } = useApp();
  return lens.can ? <Row icon="fusion" title={w.t('lens.title')} detail={w.t('lens.call.label')} onPress={onPress} testID="call-lens" /> : null;
}

export function LensSheet({ lens, open, onClose }: { lens: CallLens; open: boolean; onClose: () => void }) {
  const { w } = useApp();
  return (
    <AppSheet open={open} title={w.t('lens.title')} onClose={onClose} testID="call-lens-sheet">
      <KeyboardScroll contentContainerStyle={{ gap: space.md }}>
        <Text variant="body.secondary" tone="secondary">{w.t('lens.call.hint')}</Text>
        <LensPanel value={lens.pick} onChange={lens.choose} testPrefix="call" />
        {lens.trouble ? <View accessibilityLiveRegion="polite"><Text variant="body.secondary" tone="primary" testID="call-lens-trouble">{w.t(`lens.call.${lens.trouble}`)}</Text></View> : null}
        {lens.pick?.back ? <Text variant="meta.footnote" tone="secondary">{w.t('lens.call.back')}</Text> : null}
      </KeyboardScroll>
    </AppSheet>
  );
}
