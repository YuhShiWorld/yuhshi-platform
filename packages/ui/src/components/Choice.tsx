import { Pressable, View } from 'react-native';
import { borderWidth, iconSize, space, touchTarget } from '@yuhshi/tokens';
import { useTheme } from '../theme';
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
}

/** One choice from a short list (radio group): words and a tick, never colour alone. */
export function Choice<T extends string>({ label, options, value, onChange, testID }: ChoiceProps<T>) {
  const { colors } = useTheme();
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
              minHeight: touchTarget.comfortable,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.md,
              paddingVertical: space.md,
              paddingHorizontal: space.lg,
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
            <View style={{ flex: 1, gap: space.xxs }}>
              <Text variant="body.primary">{o.label}</Text>
              {o.hint ? <Text variant="body.secondary" tone="secondary">{o.hint}</Text> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
