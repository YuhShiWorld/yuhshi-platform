import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { borderWidth, control, radius, space, touchTarget, typography } from '@yuhshi/tokens';
import { USERNAME_MAX, normaliseUsername } from '@yuhshi/contracts';
import { useTheme } from '../theme';
import { fontFamilyFor } from '../fonts';
import { maxFontSizeMultiplier } from '../logic';
import { Text } from './Text';
import { Icon } from './Icon';
import { useFieldGroup, useFieldReveal } from '../keyboard';
import { useFocuser, useNeeded } from '../needs';

export type HandleStatus =
  | { state: 'idle' }
  | { state: 'checking'; message: string }
  | { state: 'free'; message: string }
  | { state: 'problem'; message: string; suggestions?: readonly string[] };

export interface HandleFieldProps {
  label: string;
  hint?: string;
  value: string;
  onChangeText: (value: string) => void;
  status: HandleStatus;
  /** Words for "Try one of these" above the suggestions. */
  suggestionsLabel?: string;
  onSubmitEditing?: () => void;
  testID?: string;
}

/**
 * The one handle box (Username and Handle Framework): a fixed "@" that cannot be typed over or deleted, small
 * letters as you type, one reason when a name can't be used, and up to three suggestions to tap. Every screen
 * that asks for a username or handle uses this box; none draws its own.
 */
export function HandleField({ label, hint, value, onChangeText, status, suggestionsLabel, onSubmitEditing, testID = 'handle' }: HandleFieldProps) {
  const { colors, rtl } = useTheme();
  const [focused, setFocused] = useState(false);
  // The box stays above the keyboard while it is typed in (rule "keyboard").
  const reveal = useFieldReveal();
  const group = useFieldGroup();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const name = useRef<ComponentRef<typeof View>>(null);
  const t = typography['body.primary'];
  const note = useRef<ComponentRef<typeof View>>(null);
  // What a button said is still needed here (rule "before-sending"); its own reason comes first.
  const needed = useNeeded(testID);
  useFocuser(testID, () => box.current?.focus());
  const own = status.state === 'problem';
  const problem = own || (!!needed && status.state !== 'free');
  const borderColor = problem ? colors.state.error.text : focused ? colors.brand.text : colors.border.control;
  const message = problem && !own ? needed : status.state === 'idle' ? hint : status.message;
  const tone = status.state === 'free' ? colors.state.success.text : problem ? colors.state.error.text : colors.text.secondary;
  return (
    <View style={{ gap: control.fieldGap }}>
      <View ref={name} collapsable={false} testID={testID ? `${testID}-label` : undefined}>
        <Text variant={control.label} tone="primary">{label}</Text>
      </View>
      <View
        // A username reads left to right in every language, so the "@" always sits on its left.
        style={{
          flexDirection: rtl ? 'row-reverse' : 'row',
          alignItems: 'center',
          minHeight: control.height,
          borderRadius: control.radius,
          borderWidth: focused || problem ? borderWidth.focus : control.borderWidth,
          borderColor,
          backgroundColor: colors.background.card,
          paddingHorizontal: control.paddingInline,
          gap: space.xxs,
        }}
      >
        <Text variant="body.primary" tone="secondary" accessibilityElementsHidden importantForAccessibility="no">
          @
        </Text>
        <TextInput
          testID={testID}
          accessibilityLabel={label}
          accessibilityHint={message}
          aria-invalid={problem ? true : undefined}
          value={value}
          onChangeText={(v) => onChangeText(normaliseUsername(v).replace(/\s+/g, ''))}
          onSubmitEditing={onSubmitEditing}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          spellCheck={false}
          inputMode="text"
          maxLength={USERNAME_MAX}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          ref={box}
          onFocus={() => { setFocused(true); reveal.focus(box, group, name, note); }}
          onBlur={() => { setFocused(false); reveal.blur(box); }}
          {...({ dir: 'ltr' } as object)}
          style={{ flex: 1, minWidth: 0, paddingVertical: space.sm, color: colors.text.primary, fontFamily: fontFamilyFor(t.fontWeight), fontSize: t.fontSize, writingDirection: 'ltr', textAlign: 'left', ...({ outlineStyle: 'none' } as object) }}
        />
        {status.state === 'free' ? <Icon name="check" size={20} color={colors.state.success.text} label={status.message} /> : null}
      </View>
      {message ? (
        <View ref={problem ? note : undefined} collapsable={false} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs }} accessibilityLiveRegion="polite" accessible testID={`${testID}-status`}>
          {problem ? (
            // Beside the first line when the words run onto more lines, as in every field.
            <View style={{ marginTop: Math.max(0, (typography[control.hint].fontSize * typography[control.hint].lineHeight - 16) / 2) }}>
              <Icon name="failed" size={16} color={tone} />
            </View>
          ) : null}
          <Text variant={control.hint} color={tone} style={{ flexShrink: 1 }}>
            {message}
          </Text>
        </View>
      ) : null}
      {own && status.suggestions?.length ? (
        <View style={{ gap: space.xs }}>
          {suggestionsLabel ? <Text variant="meta.footnote" tone="secondary">{suggestionsLabel}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {status.suggestions.slice(0, 3).map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityLabel={`@${s}`}
                onPress={() => onChangeText(s)}
                testID={`${testID}-suggestion-${s}`}
                style={({ pressed }) => ({
                  minHeight: touchTarget.min,
                  justifyContent: 'center',
                  paddingHorizontal: space.md,
                  borderRadius: control.radius,
                  borderWidth: borderWidth.control,
                  borderColor: colors.border.control,
                  backgroundColor: pressed ? colors.background.secondary : colors.background.card,
                })}
              >
                <Text variant="label.buttonSmall" color={colors.brand.text} {...({ dir: 'ltr' } as object)}>
                  @{s}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
