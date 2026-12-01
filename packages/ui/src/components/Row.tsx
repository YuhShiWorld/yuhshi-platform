import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { borderWidth, iconSize, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export interface RowProps {
  title: string;
  detail?: string;
  icon?: IconName;
  /** Opens another screen: shows a forward arrow (mirrored right to left). */
  onPress?: () => void;
  /** Extra content on the trailing side, e.g. a status. */
  trailing?: ReactNode;
  accessibilityHint?: string;
  testID?: string;
}

/** A list row for settings and lists: whole row is the touch target (≥ 48), with words never cut off. */
export function Row({ title, detail, icon, onPress, trailing, accessibilityHint, testID }: RowProps) {
  const { colors } = useTheme();
  const body = (
    <>
      {icon ? <Icon name={icon} size={iconSize.md} color={colors.text.secondary} /> : null}
      {/* The text keeps at least half the row; at large text a trailing button moves under it instead of squeezing it. */}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, gap: space.xxs }}>
        <Text variant="body.primary">{title}</Text>
        {detail ? <Text variant="body.secondary" tone="secondary">{detail}</Text> : null}
      </View>
      {trailing}
      {onPress ? <Icon name="forward" size={iconSize.sm} color={colors.text.muted} /> : null}
    </>
  );
  const style = {
    minHeight: parts.row.minHeight,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: parts.row.gap,
    paddingVertical: parts.row.paddingBlock,
    paddingHorizontal: parts.row.paddingInline,
    borderBottomWidth: borderWidth.hairline,
    borderBottomColor: colors.border.subtle,
  };
  if (!onPress) return <View testID={testID} style={style}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [style, pressed ? { backgroundColor: colors.background.secondary } : null]}
    >
      {body}
    </Pressable>
  );
}
