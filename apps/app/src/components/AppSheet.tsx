import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet } from '@yuhshi/ui';
import { useApp } from '../context';

/** The shared pull-up sheet with the app's words and the phone's safe areas. */
export function AppSheet(props: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; layer?: 'modal' | 'overlay'; side?: boolean; sideWidth?: number; testID?: string }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  return <Sheet {...props} closeLabel={w.t('common.close')} words={{ handle: w.t('sheet.handle'), expand: w.t('sheet.expand'), shrink: w.t('sheet.shrink') }} insets={{ top: insets.top, bottom: insets.bottom }} />;
}
