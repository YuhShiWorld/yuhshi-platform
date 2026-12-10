import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { borderWidth, control, iconSize, space, touchTarget, parts } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { useSpacing } from '../spacing';
import { Text } from './Text';
import { Icon } from './Icon';
import { Segmented } from './Segmented';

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
  /**
   * How it shows (owner, 2026-12-09: "choices before lists"): 2 to 4 short options become one tab-style row with the
   * chosen option's hint under it; longer lists, and choices whose every hint must be read first (sign-out, recovery,
   * legal and safety forms), stay a list with `layout="list"`. Long lists (5 or more, no hints to read first) drop
   * down (owner, 2026-12-10); `layout="menu"` asks for the drop-down at any length, `layout="full"` keeps every row shown.
   */
  layout?: 'auto' | 'list' | 'menu' | 'full';
}

/** Whether a choice shows as one tab-style row: 2 to 4 options with short names. */
/** Whether a choice drops down: asked for, or 5 or more options with no hint that must be read first. */
export function choiceIsMenu(options: ReadonlyArray<{ label: string; hint?: string; lang?: string }>, layout: ChoiceProps<string>['layout'] = 'auto'): boolean {
  if (layout === 'menu') return true;
  if (layout === 'full' || choiceIsSegmented(options, layout)) return false;
  return options.length >= parts.choice.menuFrom && options.every((o) => !o.hint);
}

export function choiceIsSegmented(options: ReadonlyArray<{ label: string; lang?: string }>, layout: ChoiceProps<string>['layout'] = 'auto'): boolean {
  return layout === 'auto' && options.length >= 2 && options.length <= 4 && options.every((o) => [...o.label].length <= 20 && !o.lang);
}

/** One choice from a short list (radio group): words and a tick, never colour alone. */
export function Choice<T extends string>({ label, options, value, onChange, testID, flush = false, layout = 'auto' }: ChoiceProps<T>) {
  const { colors } = useTheme();
  const { rowInline } = useSpacing();
  const [open, setOpen] = useState(false);
  const menu = choiceIsMenu(options, layout);
  if (menu && !open) {
    // Closed: one field with the current choice and a chevron; tapping it opens the list in place.
    const chosen = options.find((o) => o.value === value);
    return (
      <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.xs }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: false }}
          aria-expanded={false}
          accessibilityLabel={`${label}: ${chosen?.label ?? ''}`}
          onPress={() => setOpen(true)}
          testID={testID ? `${testID}-menu` : undefined}
          style={({ pressed }) => ({
            minHeight: control.height,
            borderRadius: control.radius,
            borderWidth: control.borderWidth,
            borderColor: colors.border.control,
            paddingHorizontal: control.paddingInline,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: pressed ? colors.background.secondary : 'transparent',
          })}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="body.primary" {...(chosen?.lang ? { lang: chosen.lang } : {})}>{chosen?.label ?? label}</Text>
            {chosen?.hint ? <Text variant="body.secondary" tone="secondary">{chosen.hint}</Text> : null}
          </View>
          <Icon name="expand" size={iconSize.md} color={colors.text.secondary} />
        </Pressable>
      </View>
    );
  }
  const pick = (v: T) => {
    onChange(v);
    if (menu) setOpen(false);
  };
  if (!menu && choiceIsSegmented(options, layout)) {
    return (
      <View style={{ paddingHorizontal: flush ? 0 : rowInline, paddingVertical: space.xs }}>
        <Segmented label={label} showLabel={false} options={options} value={value} onChange={onChange} testID={testID} />
      </View>
    );
  }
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
            onPress={() => pick(o.value)}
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
