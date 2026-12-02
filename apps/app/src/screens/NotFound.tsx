import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, EmptyState, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import { Page } from '../components/Chrome';

/** One "not found" screen with Back and Home, never a blank page (Navigation Framework). */
export function NotFound({ onHome, onBack }: { onHome: () => void; onBack: () => void }) {
  const { edge } = useSpacing();
  const { w } = useApp();
  return (
    // Inside the scrolling page, so at large text it scrolls instead of spilling over the tab bar.
    <Page testID="not-found">
      <EmptyState kind="not-found" icon="map" title={w.t('notFound.title')} body={w.t('notFound.body')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md, paddingHorizontal: edge }}>
        <Button label={w.t('common.back')} icon="back" variant="secondary" onPress={onBack} />
        <Button label={w.t('common.goHome')} onPress={onHome} />
      </View>
    </Page>
  );
}
