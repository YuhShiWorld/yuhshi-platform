import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, EmptyState } from '@yuhshi/ui';
import { useApp } from '../context';

/** One "not found" screen with Back and Home, never a blank page (Navigation Framework). */
export function NotFound({ onHome, onBack }: { onHome: () => void; onBack: () => void }) {
  const { w } = useApp();
  return (
    <View style={{ flex: 1, justifyContent: 'center' }} testID="not-found">
      <EmptyState kind="not-found" icon="map" title={w.t('notFound.title')} body={w.t('notFound.body')} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.md, paddingHorizontal: space.lg }}>
        <Button label={w.t('common.back')} icon="back" variant="secondary" onPress={onBack} />
        <Button label={w.t('common.goHome')} onPress={onHome} />
      </View>
    </View>
  );
}
