/**
 * YuhSupport's profile picture (owner, 2026-12-24: "YuhSupport is name when live person connects with the YuhShi emblem
 * as profile picture"): the official emblem, unchanged, at 58% of the circle (logo rules), for a person from YuhShi.
 */
import { View } from 'react-native';
import { aspects } from '@yuhshi/brand';
import { borderWidth, radius } from '@yuhshi/tokens';
import { Logo, useTheme } from '@yuhshi/ui';

export function SupportFace({ size = 40 }: { size?: number }) {
  const { colors } = useTheme();
  const height = Math.round((size * 0.58) / aspects['emblem-light']);
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{ width: size, height: size, borderRadius: radius.full, borderWidth: borderWidth.hairline, borderColor: colors.border.default, backgroundColor: colors.background.card, alignItems: 'center', justifyContent: 'center' }} testID="support-face">
      <View style={{ marginTop: -Math.round(height * 0.06) }}><Logo surface="app-header" height={height} emblemOnly label="" /></View>
    </View>
  );
}
