/**
 * Quick hide (YuhSafe; Cookies Framework section 6): covers YuhShi with a plain, neutral screen at once and never
 * clears anything, so nothing is lost in a hurry. Esc twice, or the eye button in the top bar. Continue brings the
 * app back exactly as it was.
 */
import { useEffect, useRef } from 'react';
import { Platform as RNPlatform, View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, useTheme } from '@yuhshi/ui';
import { notice } from '@yuhshi/registers/notice';
import { useApp } from '../context';

const NEUTRAL_TITLE = notice.discreet.tab;

export function NeutralScreen() {
  const { w, setHidden, platform } = useApp();
  const { colors } = useTheme();
  useEffect(() => platform.setTitle(NEUTRAL_TITLE), [platform]);
  return (
    <View testID="neutral-screen" style={{ flex: 1, backgroundColor: colors.background.main, justifyContent: 'flex-end', alignItems: 'center', padding: space.xxl }}>
      <Button label={w.t('quickHide.continue')} variant="ghost" size="sm" onPress={() => setHidden(false)} testID="quick-hide-continue" />
    </View>
  );
}

/** Esc pressed twice within a second hides YuhShi on the web and on keyboards. */
export function useQuickHideKeys() {
  const { setHidden } = useApp();
  const last = useRef(0);
  useEffect(() => {
    if (RNPlatform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const now = Date.now();
      if (now - last.current < 1000) setHidden(true);
      last.current = now;
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setHidden]);
}
