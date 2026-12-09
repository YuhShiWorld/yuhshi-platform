/**
 * Swipeable option row (owner, 2026-12-09: "filter tabs, as big platforms do"): a row of chips, or of small previews
 * with their names under them, that scrolls sideways when it is wider than the screen. One is chosen (radio); the row
 * keeps the chosen one in view. Used for filters, light settings, text looks and any choice of more than 4 options.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, View, type LayoutChangeEvent } from 'react-native';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export interface RowOption<T extends string> {
  value: T;
  label: string;
  /** A small picture above the name (a filter on the person's own frame); chips without one. */
  preview?: ReactNode;
  icon?: IconName;
  /** A dot for "changed from the start" (light settings that are not 0). */
  marked?: boolean;
}

export interface OptionRowProps<T extends string> {
  label: string;
  options: ReadonlyArray<RowOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  testID?: string;
}

export function OptionRow<T extends string>({ label, options, value, onChange, testID }: OptionRowProps<T>) {
  const { colors } = useTheme();
  const scroll = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null);
  const spots = useRef(new Map<string, number>());
  useEffect(() => {
    const x = value === null ? undefined : spots.current.get(value);
    if (x !== undefined) scroll.current?.scrollTo({ x: Math.max(0, x - space.xl), animated: true });
  }, [value]);
  return (
    <ScrollView
      ref={scroll as never}
      horizontal
      showsHorizontalScrollIndicator={false}
      // Marked for the screen checks: a row that scrolls sideways inside itself may run past the edge.
      {...({ dataSet: { part: 'scroll-row' } } as object)}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      testID={testID}
      contentContainerStyle={{ gap: parts.optionRow.gap, paddingVertical: space.xxs, alignItems: 'flex-start' }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onLayout={(e: LayoutChangeEvent) => spots.current.set(o.value, e.nativeEvent.layout.x)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={o.marked ? `${o.label}, ${'•'}` : o.label}
            onPress={() => onChange(o.value)}
            testID={testID ? `${testID}-${o.value}` : undefined}
            style={({ pressed }) => (o.preview ? { alignItems: 'center', gap: space.xxs, opacity: pressed ? 0.85 : 1 } : {
              minHeight: parts.optionRow.chipMinHeight,
              paddingHorizontal: parts.chip.paddingInline + space.xxs,
              borderRadius: parts.chip.radius,
              flexDirection: 'row',
              alignItems: 'center',
              gap: parts.chip.gap,
              borderWidth: borderWidth.hairline * 2,
              borderColor: on ? colors.brand.fill : colors.border.control,
              backgroundColor: on ? colors.brand.fill : pressed ? colors.background.secondary : colors.background.card,
            })}
          >
            {o.preview ? (
              <>
                <View style={{ width: parts.optionRow.preview, height: parts.optionRow.preview, borderRadius: parts.optionRow.previewRadius, overflow: 'hidden', borderWidth: on ? 3 : borderWidth.hairline, borderColor: on ? colors.brand.fill : colors.border.subtle, backgroundColor: colors.background.secondary }}>
                  {o.preview}
                </View>
                <Text variant="meta.footnote" tone={on ? 'primary' : 'secondary'} align="center" style={{ fontWeight: on ? '700' : '500', maxWidth: parts.optionRow.preview + space.lg }}>
                  {o.label}
                </Text>
              </>
            ) : (
              <>
                {o.icon ? <Icon name={o.icon} size={18} color={on ? colors.brand.onFill : colors.text.secondary} /> : null}
                <Text variant="label.control" color={on ? colors.brand.onFill : colors.text.primary} style={{ fontWeight: on ? '700' : '500' }}>{o.label}</Text>
                {o.marked ? <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? colors.brand.onFill : colors.brand.text }} /> : null}
              </>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
