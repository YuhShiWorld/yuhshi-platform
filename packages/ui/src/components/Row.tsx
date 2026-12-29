import type { ReactNode } from 'react';
import { floatClearFor } from './FloatingPlayer';
import { PixelRatio, Pressable, useWindowDimensions, View } from 'react-native';
import { borderWidth, iconSize, radius, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';
import { MatchText } from './MatchText';

export interface RowProps {
  title: string;
  detail?: string;
  /** A state in the detail (Permissions: Allowed, Not allowed); the words always say it too. */
  detailTone?: 'success' | 'error';
  icon?: IconName;
  /** A picture at the start in place of the icon: an avatar or a flag (decorative; the title names it). */
  leading?: ReactNode;
  /** Opens another screen: shows a forward arrow (mirrored right to left). */
  onPress?: () => void;
  /** Extra content on the trailing side, e.g. a status. */
  trailing?: ReactNode;
  accessibilityHint?: string;
  /** What screen readers call the row when it differs from its title and detail (Stop downloading while a download runs). */
  accessibilityLabel?: string;
  /** A row you tick (choosing several): read as a checkbox, with a tick in place of the arrow. */
  checked?: boolean;
  /** One of several choices (Keep up alerts): a plain tick at the end of the one that is set, like a radio. */
  chosen?: boolean;
  /** A risky action (Report): title and icon in the error colour, always last in its group. */
  danger?: boolean;
  /** Leaving (Sign out, Leave): sits last in its menu group with the risky rows (rule "menu-order"); looks like any row. */
  leaving?: boolean;
  /** Does something here instead of opening a screen (Copy link, Not interested): no forward arrow, read as a button. */
  action?: boolean;
  /** What was typed in a search: the matching letters of the title show in bold (menu-order). */
  match?: string;
  /** Lined up with ticks and words that have no side space of their own, like `Check`. */
  flush?: boolean;
  testID?: string;
}

/** A list row for settings and lists: whole row is the touch target (≥ 48), with words never cut off. */
export function Row({ title, detail, detailTone, icon, leading, onPress, trailing, accessibilityHint, accessibilityLabel, checked, chosen, danger = false, action = false, match, flush = false, testID }: RowProps) {
  const ticking = checked !== undefined;
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  const { width } = useWindowDimensions();
  // Very large text or a very narrow screen (under 300 CSS px: small phones, browser zoom): the words get the room.
  const roomy = width >= 300 && PixelRatio.getFontScale() <= 1.6;
  const body = (
    <>
      {/* Where room is short the decorative icon steps aside so one long word never breaks; a flag or picture stays. */}
      {leading ?? (icon && roomy ? <Icon name={icon} size={iconSize.md} color={danger ? colors.state.error.text : colors.text.secondary} /> : null)}
      {/* The text keeps at least half the row; at large text a trailing button moves under it instead of squeezing it.
          The small arrow stays beside the text, never on a line of its own. */}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: space.giant * 2, flexDirection: 'row', alignItems: 'center', gap: parts.row.gap }}>
        <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
          <Text variant="body.primary" color={danger ? colors.state.error.text : undefined}>{match ? <MatchText text={title} query={match} /> : title}</Text>
          {detail ? <Text variant="body.secondary" tone="secondary" color={detailTone ? colors.state[detailTone].text : undefined}>{detail}</Text> : null}
        </View>
        {ticking ? (
          <View style={{ width: iconSize.md, height: iconSize.md, borderRadius: radius.sm, borderWidth: borderWidth.control, borderColor: checked ? colors.brand.fill : colors.border.control, backgroundColor: checked ? colors.brand.fill : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            {checked ? <Icon name="check" size={iconSize.sm} color={colors.brand.onFill} /> : null}
          </View>
        ) : chosen !== undefined ? (
          chosen ? <Icon name="check" size={iconSize.md} color={colors.brand.text} /> : <View style={{ width: iconSize.md }} />
        ) : onPress && !trailing && !action ? (
          <Icon name="forward" size={iconSize.sm} color={colors.text.muted} />
        ) : null}
      </View>
      {/* Never wider than the row: a pair of buttons wraps inside it on narrow screens and at large text. */}
      {trailing ? <View style={{ maxWidth: '100%', flexShrink: 1 }}>{trailing}</View> : null}
      {onPress && trailing && !ticking && !action ? <Icon name="forward" size={iconSize.sm} color={colors.text.muted} /> : null}
    </>
  );
  const style = {
    minHeight: parts.row.minHeight,
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    alignItems: 'center' as const,
    gap: parts.row.gap,
    paddingVertical: parts.row.paddingBlock,
    paddingHorizontal: flush ? 0 : rowInline,
    borderBottomWidth: borderWidth.hairline,
    borderBottomColor: colors.border.subtle,
  };
  if (!onPress) return <View testID={testID} style={style}>{body}</View>;
  return (
    <Pressable
      {...floatClearFor(typeof icon === 'string' ? icon : null)}
      accessibilityRole={chosen !== undefined ? 'radio' : ticking ? 'checkbox' : action ? 'button' : 'link'}
      {...(chosen !== undefined ? { accessibilityState: { checked: chosen }, 'aria-checked': chosen } : ticking ? { accessibilityState: { checked }, 'aria-checked': checked } : {})}
      accessibilityLabel={accessibilityLabel ?? (detail ? `${title}. ${detail}` : title)}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [style, pressed ? { backgroundColor: colors.background.secondary } : null]}
    >
      {body}
    </Pressable>
  );
}
