/**
 * Segmented choice (owner, 2026-12-09: minimal controls): 2 to 4 options side by side in one pill, in place of a list
 * of radio rows. The chosen one is the brand button shade with white words; the hint of the chosen option shows once,
 * underneath. With little room (small phones, large text) the options wrap onto more lines instead of being cut.
 */
import { Pressable, View } from 'react-native';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string> {
  label: string;
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  /** Show the label above (off when a heading already says it; it is still read out). */
  showLabel?: boolean;
  testID?: string;
}

export function Segmented<T extends string>({ label, options, value, onChange, showLabel = true, testID }: SegmentedProps<T>) {
  const { colors } = useTheme();
  const chosen = options.find((o) => o.value === value);
  return (
    <View style={{ gap: space.xs }}>
      {showLabel ? <Text variant="label.control" tone="primary">{label}</Text> : null}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        testID={testID}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          padding: parts.segmented.pad,
          gap: parts.segmented.pad,
          borderRadius: parts.segmented.radius,
          backgroundColor: colors.background.secondary,
          borderWidth: borderWidth.hairline,
          borderColor: colors.border.subtle,
        }}
      >
        {options.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: !!o.disabled }}
              aria-checked={on}
              accessibilityLabel={o.hint ? `${o.label}. ${o.hint}` : o.label}
              disabled={o.disabled}
              onPress={() => onChange(o.value)}
              testID={testID ? `${testID}-${o.value}` : undefined}
              style={({ pressed }) => ({
                flexGrow: 1,
                flexBasis: 0,
                minWidth: 72,
                minHeight: parts.segmented.minHeight - parts.segmented.pad * 2,
                paddingHorizontal: space.sm,
                paddingVertical: space.xs,
                borderRadius: parts.segmented.radius,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: space.xs,
                backgroundColor: on ? colors.brand.fill : pressed ? colors.background.card : 'transparent',
                opacity: o.disabled ? 0.45 : 1,
              })}
            >
              {o.icon ? <Icon name={o.icon} size={18} color={on ? colors.brand.onFill : colors.text.secondary} /> : null}
              <Text variant="label.control" color={on ? colors.brand.onFill : colors.text.primary} align="center" style={{ flexShrink: 1, fontWeight: on ? '700' : '500' }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {chosen?.hint ? (
        <Text variant="meta.footnote" tone="secondary" testID={testID ? `${testID}-hint` : undefined}>{chosen.hint}</Text>
      ) : null}
    </View>
  );
}
