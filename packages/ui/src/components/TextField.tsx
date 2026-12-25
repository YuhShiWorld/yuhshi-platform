import { useRef, useState, type ComponentRef } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { borderWidth, control, space, typography } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { fontFamilyFor } from '../fonts';
import { maxFontSizeMultiplier } from '../logic';
import { Text } from './Text';
import { Icon } from './Icon';
import { useFieldGroup, useFieldReveal } from '../keyboard';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholderTextColor'> {
  /** Visible label, always shown (placeholders are not labels). */
  label: string;
  hint?: string;
  /** Error message: shown with an icon and text, never colour alone. */
  error?: string;
  /** Shows how many of the allowed characters are used ("66/100") beside the hint; needs maxLength. */
  counter?: boolean;
}

export function TextField({ label, hint, error, counter = false, onFocus, onBlur, ...rest }: TextFieldProps) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  // The field stays above the keyboard while it is typed in (rule "keyboard").
  const reveal = useFieldReveal();
  const group = useFieldGroup();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const name = useRef<ComponentRef<typeof View>>(null);
  const t = typography['body.primary'];
  // Centres a 16-point icon on the first line of the hint or error.
  const hintIconTop = Math.max(0, (typography[control.hint].fontSize * typography[control.hint].lineHeight - 16) / 2);
  const borderColor = error ? colors.state.error.text : focused ? colors.brand.text : colors.border.control;
  // Characters as people count them (an emoji is one), the same way the server counts them.
  const used = [...(rest.value ?? '')].length;
  const count = counter && rest.maxLength ? `${used}/${rest.maxLength}` : null;
  const describedBy = [error ?? hint, count].filter(Boolean).join(' ') || undefined;
  return (
    // Label, box and hint from the one control definition, so every field in YuhShi looks and spaces the same.
    <View style={{ gap: control.fieldGap }}>
      <View ref={name} collapsable={false} testID={rest.testID ? `${rest.testID}-label` : undefined}>
        <Text variant={control.label} tone="primary">{label}</Text>
      </View>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={describedBy}
        aria-invalid={error ? true : undefined}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        placeholderTextColor={colors.text.muted}
        ref={box}
        onFocus={(e) => { setFocused(true); reveal.focus(box, group, name); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); reveal.blur(box); onBlur?.(e); }}
        // A box for longer words shows a few lines at once, starting at the top, so what is typed is never a sliver.
        {...(rest.multiline ? { numberOfLines: rest.numberOfLines ?? control.multilineLines, textAlignVertical: 'top' as const } : null)}
        style={{
          minHeight: control.height,
          paddingHorizontal: control.paddingInline,
          paddingVertical: space.sm,
          borderRadius: control.radius,
          borderWidth: focused || error ? borderWidth.focus : control.borderWidth,
          borderColor,
          backgroundColor: colors.background.card,
          color: colors.text.primary,
          fontFamily: fontFamilyFor(t.fontWeight),
          fontSize: t.fontSize,
          writingDirection: 'auto',
          ...(rest.multiline ? { minHeight: Math.max(control.height, Math.ceil(t.fontSize * t.lineHeight * (rest.numberOfLines ?? control.multilineLines) + 2 * space.sm)) } : null),
        }}
        {...rest}
      />
      {error || hint || count ? (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            {error ? (
              // The icon stays beside the first line when the words run onto more lines.
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs }} accessibilityLiveRegion="polite" accessible>
                <View style={{ marginTop: hintIconTop }}>
                  <Icon name="failed" size={16} color={colors.state.error.text} />
                </View>
                <Text variant={control.hint} color={colors.state.error.text} style={{ flexShrink: 1 }} testID={rest.testID ? `${rest.testID}-error` : undefined}>{error}</Text>
              </View>
            ) : hint ? (
              <Text variant={control.hint} tone="secondary">{hint}</Text>
            ) : null}
          </View>
          {count ? (
            <Text variant={control.hint} tone={used >= (rest.maxLength ?? 0) ? 'primary' : 'secondary'} style={{ fontVariant: ['tabular-nums'] }} testID={rest.testID ? `${rest.testID}-count` : undefined}>{count}</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
