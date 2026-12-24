import { useEffect, useRef } from 'react';
import { Platform, Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { borderWidth, parts, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';

export type ChipTab<T extends string> = { value: T; label: string };

/**
 * A row of tabs drawn as chips (YuhMarket's groups and their categories, approved 2026-12-09): one row that scrolls
 * sideways on phones, keeping the chosen one in view, and wraps where the page is wide (`wrap`), so a mouse never has to
 * scroll it. `quiet` is the second row under it: smaller, in a tint of Spirit; choosing its chosen chip again clears it.
 */
export function ChipTabs<T extends string>({ label, tabs, value, onChange, wrap = false, quiet = false, testID }: { label: string; tabs: ReadonlyArray<ChipTab<T>>; value: T | null; onChange: (v: T | null) => void; wrap?: boolean; quiet?: boolean; testID: string }) {
  const { colors } = useTheme();
  const { edge } = useSpacing();
  const row = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null);
  const spots = useRef(new Map<string, number>());
  const nodes = useRef(new Map<string, unknown>());
  const { rtl } = useTheme();
  useEffect(() => {
    if (wrap) return;
    const view = (row.current as unknown as { getScrollableNode?: () => HTMLElement } | null)?.getScrollableNode?.();
    const chip = value === null ? null : (nodes.current.get(value) as HTMLElement | undefined);
    if (Platform.OS === 'web' && view && typeof chip?.getBoundingClientRect === 'function') {
      // Browsers count sideways scrolling from the start of the line, which is the right in right-to-left languages:
      // moving by what is seen on the screen is right in both.
      const v = view.getBoundingClientRect();
      const c = chip.getBoundingClientRect();
      view.scrollLeft += rtl ? c.right - v.right + space.xl : c.left - v.left - space.xl;
      return;
    }
    const x = value === null ? 0 : spots.current.get(value);
    if (x !== undefined) row.current?.scrollTo({ x: Math.max(0, x - space.xl), animated: false });
  }, [value, wrap, rtl]);
  const height = quiet ? parts.optionRow.chipMinHeight - space.xs : parts.optionRow.chipMinHeight;
  const reach = Math.max(0, (touchTarget.min - height) / 2);
  const chips = tabs.map((t) => {
    const on = t.value === value;
    return (
      <Pressable
        key={t.value}
        ref={(n: unknown) => void (n ? nodes.current.set(t.value, n) : nodes.current.delete(t.value))}
        onLayout={(e: LayoutChangeEvent) => spots.current.set(t.value, e.nativeEvent.layout.x)}
        accessibilityRole="button"
        accessibilityLabel={t.label}
        accessibilityState={{ selected: on }}
        aria-pressed={on}
        hitSlop={{ top: reach, bottom: reach }}
        onPress={() => onChange(quiet && on ? null : t.value)}
        testID={`${testID}-${t.value}`}
        style={({ pressed }) => ({
          minHeight: height,
          paddingHorizontal: parts.chip.paddingInline + space.xxs,
          borderRadius: parts.chip.radius,
          justifyContent: 'center',
          borderWidth: borderWidth.hairline * 2,
          borderColor: on ? (quiet ? colors.brand.text : colors.brand.fill) : quiet ? 'transparent' : colors.border.control,
          backgroundColor: quiet ? colors.selected.fill : on ? colors.brand.fill : pressed ? colors.background.secondary : colors.background.card,
        })}
      >
        <Text variant="label.control" color={quiet ? colors.brand.text : on ? colors.brand.onFill : colors.text.primary} style={{ fontWeight: on ? '700' : '500' }}>
          {t.label}
        </Text>
      </Pressable>
    );
  });
  if (wrap)
    return (
      <View accessibilityRole="toolbar" accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID={testID}>
        {chips}
      </View>
    );
  return (
    <ScrollView ref={row as never} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="toolbar" accessibilityLabel={label} {...({ dataSet: { part: 'scroll-row' } } as object)} style={{ flexGrow: 0, marginHorizontal: -edge }} contentContainerStyle={{ gap: space.sm, paddingHorizontal: edge }} testID={testID}>
      {chips}
    </ScrollView>
  );
}
