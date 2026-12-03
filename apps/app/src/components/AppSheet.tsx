import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Sheet } from '@yuhshi/ui';
import { useApp } from '../context';

/** The shared pull-up sheet with the app's words and the phone's safe areas. */
export function AppSheet(props: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; testID?: string }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  return <Sheet {...props} closeLabel={w.t('common.close')} insets={{ top: insets.top, bottom: insets.bottom }} />;
}
