import { View } from 'react-native';
import type { FixPicture } from '@yuhshi/registers/notice';
import { borderWidth, iconSize, radius } from '@yuhshi/tokens';
import { Icon, useTheme } from '@yuhshi/ui';

/** Where to look, as a small picture: the thing to touch is ringed. Beside words that say the same, so it isn't read out. */
export function StepPicture({ kind }: { kind: FixPicture }) {
  const { colors } = useTheme();
  const line = (w: number, on = false) => <View style={{ height: 4, width: w, borderRadius: 2, backgroundColor: on ? colors.brand.fill : colors.border.control }} />;
  const ring = { borderWidth: 2, borderColor: colors.brand.fill, borderRadius: radius.sm };
  return (
    <View aria-hidden testID={`step-${kind}`} style={{ width: 88, height: 60, borderRadius: radius.sm, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.card, overflow: 'hidden' }}>
      {kind === 'address' || kind === 'menu' ? (
        <View style={{ height: 20, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, borderBottomWidth: borderWidth.control, borderBottomColor: colors.border.control, direction: 'ltr' }}>
          <View style={[{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }, kind === 'address' ? ring : null]}><View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: kind === 'address' ? colors.brand.fill : colors.border.control }} /></View>
          <View style={{ flex: 1 }}>{line(36)}</View>
          <View style={[{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center', gap: 2 }, kind === 'menu' ? ring : null]}>{[0, 1, 2].map((i) => <View key={i} style={{ width: 6, height: 1, backgroundColor: kind === 'menu' ? colors.brand.fill : colors.border.control }} />)}</View>
        </View>
      ) : null}
      <View style={{ flex: 1, justifyContent: 'center', gap: 6, paddingHorizontal: 8 }}>
        {kind === 'address' || kind === 'menu' ? <>{line(52)}{line(34)}</> : kind === 'list' ? (
          <>
            {line(40)}
            <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 3 }, ring]}><Icon name="notifications" size={iconSize.xs - 4} color={colors.brand.fill} />{line(34, true)}</View>
            {line(48)}
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            {kind === 'switch' ? <Icon name="notifications" size={iconSize.xs} color={colors.brand.fill} /> : <View style={{ width: iconSize.xs, height: iconSize.xs, borderRadius: iconSize.xs / 2, borderWidth: 2, borderColor: colors.border.control, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 6, height: 2, backgroundColor: colors.border.control }} /></View>}
            <View style={{ width: 32, height: 18, borderRadius: 9, borderWidth: borderWidth.control, borderColor: kind === 'switch' ? colors.brand.fill : colors.border.control, backgroundColor: kind === 'switch' ? colors.brand.fill : colors.background.card, alignItems: kind === 'switch' ? 'flex-end' : 'flex-start', justifyContent: 'center', paddingHorizontal: 2 }}><View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: kind === 'switch' ? colors.brand.onFill : colors.border.control }} /></View>
          </View>
        )}
      </View>
    </View>
  );
}
