import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet } from '@yuhshi/ui';
import { useApp } from '../context';

/** The shared pull-up sheet with the app's words and the phone's safe areas. */
export function AppSheet(props: { open: boolean; title: string; titleAside?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; layer?: 'modal' | 'overlay'; side?: boolean; sideWidth?: number; topLine?: number; testID?: string }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  return <Sheet {...props} closeLabel={w.t('common.close')} words={{ handle: w.t('sheet.handle') }} insets={{ top: insets.top, bottom: insets.bottom }} />;
}
