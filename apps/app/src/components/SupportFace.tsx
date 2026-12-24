/**
 * YuhSupport's profile picture (owner, 2026-12-24: "YuhSupport is name when live person connects with the YuhShi emblem
 * as profile picture"): the official emblem, unchanged, for a person from YuhShi. It fills the circle without being cut
 * (owner, 2026-12-24: "a little bigger to fill in without crop"): `parts.emblemFace`, placed by the middle of its own shape.
 */
import { View } from 'react-native';
import { aspects } from '@yuhshi/brand';
import { borderWidth, parts, radius } from '@yuhshi/tokens';
import { Logo, useTheme } from '@yuhshi/ui';

export function SupportFace({ size = 40 }: { size?: number }) {
  const { colors } = useTheme();
  const E = parts.emblemFace;
  const height = Math.round((size * E.share) / aspects['emblem-light']);
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" aria-hidden style={{ width: size, height: size, borderRadius: radius.full, borderWidth: borderWidth.hairline, borderColor: colors.border.default, backgroundColor: colors.background.card, alignItems: 'center', justifyContent: 'center' }} testID="support-face">
      <View style={{ transform: [{ translateY: Math.round(height * E.drop * 10) / 10 }] }}><Logo surface="app-header" height={height} emblemOnly label="" /></View>
    </View>
  );
}
