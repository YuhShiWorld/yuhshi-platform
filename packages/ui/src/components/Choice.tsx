import { Pressable, View } from 'react-native';
import { borderWidth, iconSize, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Icon } from './Icon';

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  /** Language chooser: the option's own language, so screen readers say it correctly. */
  lang?: string;
}

export interface ChoiceProps<T extends string> {
  label: string;
  options: ReadonlyArray<ChoiceOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  testID?: string;
  /** Inside a padded form: the rows line up with the fields instead of adding their own side padding. */
  flush?: boolean;
}

/** One choice from a short list (radio group): words and a tick, never colour alone. */
export function Choice<T extends string>({ label, options, value, onChange, testID, flush = false }: ChoiceProps<T>) {
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={o.hint ? `${o.label}. ${o.hint}` : o.label}
            {...(o.lang ? { lang: o.lang } : {})}
            onPress={() => onChange(o.value)}
            testID={testID ? `${testID}-${o.value}` : undefined}
            style={({ pressed }) => ({
              minHeight: parts.row.minHeight,
              flexDirection: 'row',
              alignItems: 'center',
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
                width: iconSize.md,
                height: iconSize.md,
                borderRadius: iconSize.md / 2,
                borderWidth: borderWidth.control,
                borderColor: on ? colors.brand.fill : colors.border.control,
                backgroundColor: on ? colors.brand.fill : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {on ? <Icon name="check" size={iconSize.sm - space.xs} color={colors.brand.onFill} /> : null}
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
              <Text variant="body.primary">{o.label}</Text>
              {o.hint ? <Text variant="body.secondary" tone="secondary">{o.hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
