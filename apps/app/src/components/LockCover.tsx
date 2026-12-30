/**
 * Over a locked phone nothing of YuhShi shows but the call (registers/calls.v1.json incoming.locked): this covers the whole
 * app from its very first picture, under the call that rings or is on.
 */
import { useEffect } from 'react';
import { View } from 'react-native';
import { space } from '@yuhshi/tokens';
import { Button, Icon, Text, useTheme } from '@yuhshi/ui';
import { leaveLock, unlockPhone, usePhoneNow } from '../calls/phone';
import { useApp } from '../context';

export function LockCover() {
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const { locked, ringing } = usePhoneNow();
  // Signed in, the call itself gives the lock screen back (Incoming.tsx); otherwise nobody is there to do it.
  const nobody = locked && ringing === null && snap.status !== 'signed-in';
  useEffect(() => {
    if (!nobody) return;
    const t = setTimeout(leaveLock, 1000);
    return () => clearTimeout(t);
  }, [nobody]);
  if (!locked) return null;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, zIndex: 1200, alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.lg, backgroundColor: colors.background.main }} accessibilityViewIsModal testID="lock-cover">
      <Icon name="lock" color={colors.text.secondary} />
      <Text variant="body.primary" align="center">{w.t('phone.unlockLine')}</Text>
      <Button variant="secondary" label={w.t('phone.unlock')} onPress={() => unlockPhone()} testID="lock-cover-unlock" />
    </View>
  );
}
