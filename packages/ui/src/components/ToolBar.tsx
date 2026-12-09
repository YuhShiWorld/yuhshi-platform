/**
 * Tool bar (owner, 2026-12-09: one tool open at a time): a row of icons with short words. Tapping a tool opens its
 * small panel; tapping it again closes it. It scrolls sideways when the tools don't fit (small phones, large text).
 */
import { Pressable, ScrollView } from 'react-native';
import { parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export interface Tool<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  /** A small dot: this tool changed something. */
  marked?: boolean;
  disabled?: boolean;
}

export function ToolBar<T extends string>({ label, tools, active, onChoose, testID }: { label: string; tools: ReadonlyArray<Tool<T>>; active: T | null; onChoose: (t: T | null) => void; testID?: string }) {
  const { colors } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      // Marked for the screen checks: a row that scrolls sideways inside itself may run past the edge.
      {...({ dataSet: { part: 'scroll-row' } } as object)}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      testID={testID}
      contentContainerStyle={{ gap: parts.toolBar.gap, paddingHorizontal: space.xs, flexGrow: 1, justifyContent: 'center' }}
    >
      {tools.map((t) => {
        const on = t.id === active;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled: !!t.disabled }}
            aria-selected={on}
            accessibilityLabel={t.label}
            disabled={t.disabled}
            onPress={() => onChoose(on ? null : t.id)}
            testID={testID ? `${testID}-${t.id}` : undefined}
            style={({ pressed }) => ({
              minWidth: parts.toolBar.item,
              paddingVertical: space.xs,
              paddingHorizontal: space.xxs,
              borderRadius: parts.toolBar.radius,
              alignItems: 'center',
              gap: space.xxs,
              backgroundColor: on ? colors.background.secondary : pressed ? colors.background.secondary : 'transparent',
              opacity: t.disabled ? 0.45 : 1,
            })}
          >
            <Icon name={t.icon} size={parts.toolBar.icon} selected={on} color={on ? colors.brand.text : colors.text.primary} />
            <Text variant="meta.footnote" align="center" color={on ? colors.brand.text : colors.text.secondary} style={{ fontWeight: on ? '700' : '500' }}>
              {t.label}
            </Text>
            {t.marked ? <Text variant="meta.footnote" color={colors.brand.text} accessibilityElementsHidden importantForAccessibility="no" style={{ position: 'absolute', top: 0, end: space.sm }}>•</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
