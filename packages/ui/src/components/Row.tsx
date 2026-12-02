import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { borderWidth, iconSize, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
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
  const { rowInline } = useSpacing();
  const body = (
    <>
      {icon ? <Icon name={icon} size={iconSize.md} color={colors.text.secondary} /> : null}
      {/* The text keeps at least half the row; at large text a trailing button moves under it instead of squeezing it.
          The small arrow stays beside the text, never on a line of its own. */}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, flexDirection: 'row', alignItems: 'center', gap: parts.row.gap }}>
        <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
          <Text variant="body.primary">{title}</Text>
          {detail ? <Text variant="body.secondary" tone="secondary">{detail}</Text> : null}
        </View>
        {onPress && !trailing ? <Icon name="forward" size={iconSize.sm} color={colors.text.muted} /> : null}
      </View>
      {trailing}
      {onPress && trailing ? <Icon name="forward" size={iconSize.sm} color={colors.text.muted} /> : null}
    </>
  );
  const style = {
    minHeight: parts.row.minHeight,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: parts.row.gap,
    paddingVertical: parts.row.paddingBlock,
    paddingHorizontal: rowInline,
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
