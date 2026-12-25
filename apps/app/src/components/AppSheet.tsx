import type { ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCloseWithKeyboard, Sheet } from '@yuhshi/ui';
import { useApp } from '../context';

/** The shared pull-up sheet with the app's words and the phone's safe areas. */
/**
 * The app's sheet. `closesWithKeyboard`: a section opened to write in (YuhComments, a post, a chat, a new list) closes
 * with the keyboard as one unit when the person puts it away (NEW UPDATE, owner 2026-12-18); what was typed is kept.
 */
export function AppSheet({ closesWithKeyboard = false, ...props }: { open: boolean; title: string; titleAside?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; layer?: 'modal' | 'overlay'; side?: boolean; sideWidth?: number; topLine?: number; above?: ReactNode; testID?: string; closesWithKeyboard?: boolean }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  useCloseWithKeyboard(props.open && closesWithKeyboard, props.onClose);
  return <Sheet {...props} closeLabel={w.t('common.close')} words={{ handle: w.t('sheet.handle') }} insets={{ top: insets.top, bottom: insets.bottom }} />;
}
