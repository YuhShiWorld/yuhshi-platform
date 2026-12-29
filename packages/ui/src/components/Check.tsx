import { Pressable, View } from 'react-native';
import { borderWidth, iconSize, parts, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Icon } from './Icon';
import { useFieldNeed } from '../needs';

export interface CheckProps {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testID?: string;
  /** Inside a padded form: lines up with the fields. */
  flush?: boolean;
  /** Shown under the label when the box must be ticked. */
  error?: string;
}

/** A statement the person ticks (checkbox): a row like a choice, a square box with a tick, words never colour alone. */
export function Check({ label, hint, checked, onChange, testID, flush = false, error: told }: CheckProps) {
  const needed = useFieldNeed(testID);
  const error = told || (checked ? undefined : needed);
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      aria-checked={checked}
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityHint={error}
      onPress={() => onChange(!checked)}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: parts.row.minHeight,
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: parts.row.gap,
        paddingVertical: parts.row.paddingBlock,
        paddingHorizontal: flush ? 0 : rowInline,
        borderBottomWidth: borderWidth.hairline,
        borderBottomColor: colors.border.subtle,
        backgroundColor: pressed ? colors.background.secondary : 'transparent',
      })}
    >
      <View
        style={{
          width: parts.check.box,
          height: parts.check.box,
          borderRadius: parts.check.radius,
          borderWidth: borderWidth.control,
          borderColor: error ? colors.state.error.text : checked ? colors.brand.fill : colors.border.control,
          backgroundColor: checked ? colors.brand.fill : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? <Icon name="check" size={iconSize.sm - space.xs} color={colors.brand.onFill} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
        <Text variant="body.primary">{label}</Text>
        {hint ? <Text variant="body.secondary" tone="secondary">{hint}</Text> : null}
        {error ? <Text variant="body.secondary" color={colors.state.error.text}>{error}</Text> : null}
      </View>
    </Pressable>
  );
}
