import { Pressable, ScrollView, View } from 'react-native';
import { borderWidth, iconSize, parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Icon } from './Icon';
import { Text } from './Text';

export type SearchChip = { id: string; label: string; spoken: string; onPress: () => void };

/**
 * One row of search chips (owner, 2026-12-17: "Same like the one we added at the bottom of video, add same like this in
 * comment of video and where else applicable ... That is for the creator"; Facebook's row at the top of a Reel's
 * comments): the creator's own videos, one tap away, by topic and by kind. The first chip carries the search glass. One
 * row that scrolls sideways (never wraps, so it never takes more than one line), edge to edge, outlined like every chip,
 * the words never cut. No numbers. Right to left follows the language.
 */
export function SearchChips({ chips, label, testID = 'search-chips' }: { chips: readonly SearchChip[]; label: string; testID?: string }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  if (!chips.length) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="list"
      accessibilityLabel={label}
      {...({ dataSet: { part: 'scroll-row' } } as object)}
      style={{ flexGrow: 0, marginHorizontal: -edge }}
      contentContainerStyle={{ gap: space.sm, paddingHorizontal: edge }}
      testID={testID}
    >
      {chips.map((c, i) => (
        <Pressable
          key={c.id}
          accessibilityRole="link"
          accessibilityLabel={c.spoken}
          onPress={c.onPress}
          testID={`${testID}-${c.id}`}
          style={({ pressed }) => ({
            minHeight: parts.optionRow.chipMinHeight,
            paddingHorizontal: parts.chip.paddingInline + space.xxs,
            borderRadius: parts.chip.radius,
            flexDirection: 'row',
            alignItems: 'center',
            gap: parts.chip.gap,
            borderWidth: borderWidth.hairline * 2,
            borderColor: colors.border.control,
            backgroundColor: pressed ? colors.background.secondary : colors.background.card,
            transform: [{ scale: pressed ? parts.press.scale : 1 }],
          })}
        >
          {i === 0 ? <Icon name="search" size={iconSize.sm} color={colors.text.primary} /> : null}
          <View>
            <Text variant="label.control">{c.label}</Text>
          </View>
        </Pressable>
      ))}
    </ScrollView>
  );
}
