import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, TextInput, View, type TextInputProps } from 'react-native';
import { borderWidth, control, parts, space, typography } from '@yuhshi/tokens';
import { useSpacing } from '../spacing';
import { useTheme } from '../theme';
import { fontFamilyFor } from '../fonts';
import { maxFontSizeMultiplier } from '../logic';
import { Text } from './Text';
import { Icon } from './Icon';
import { EyeButton, HIDDEN_DOTS, useCopyIcon, useShown, type CopyAction } from './ShowHide';
import { SpeakButton, SpeakNote, speakable, useSpeakInto } from './Speak';
import { useFocuser, useNeeded } from '../needs';
import { useFieldGroup, useFieldReveal } from '../keyboard';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholderTextColor'> {
  /** Visible label, always shown (placeholders are not labels). */
  label: string;
  hint?: string;
  /** Error message: shown with an icon and text, never colour alone. */
  error?: string;
  /** Shows how many of the allowed characters are used ("66/100") beside the hint; needs maxLength. */
  counter?: boolean;
  /**
   * A private detail that isn't a password (every password has the eye by itself, with `secureTextEntry`). `typed`: dots
   * while it is typed, such as an account number. `kept`: something YuhShi already has, such as the real name; until
   * the eye is tapped the box holds only dots and can't be changed. An error shows it, so it can be put right.
   */
  secret?: 'typed' | 'kept';
  /** The copy icon beside the eye, for a key shown once. */
  copy?: CopyAction;
}

export function TextField({ label, hint, error: given, counter = false, secret, copy, onFocus, onBlur, secureTextEntry, ...rest }: TextFieldProps) {
  const needed = useNeeded(rest.testID);
  const error = given ?? needed;
  const c = useCopyIcon(copy);
  const { compact } = useSpacing();
  const { colors, hideWords } = useTheme();
  const [shown, setShown] = useShown();
  const eye = secureTextEntry || !!secret;
  // Someone who starts with an empty box is typing something new; there is nothing to hide yet.
  const covered = secret === 'kept' && !shown && !error && !!rest.value;
  const dotted = eye && secret !== 'kept' && !shown;
  const [focused, setFocused] = useState(false);
  // The microphone (rule "speak") shows while the box is in use, and stays a moment so it can be reached with Tab.
  const [near, setNear] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const come = () => { if (leaving.current) clearTimeout(leaving.current); setNear(true); };
  const go = () => { if (leaving.current) clearTimeout(leaving.current); leaving.current = setTimeout(() => setNear(false), 200); };
  useEffect(() => () => { if (leaving.current) clearTimeout(leaving.current); }, []);
  const speaking = useSpeakInto({ value: rest.value ?? '', onChangeText: rest.onChangeText, maxLength: rest.maxLength, off: eye || rest.value === undefined || !speakable({ secureTextEntry, ...rest }) });
  const mic = speaking.can && (near || speaking.state !== 'off');
  // The field stays above the keyboard while it is typed in (rule "keyboard").
  const reveal = useFieldReveal();
  useFocuser(rest.testID, () => box.current?.focus());
  const group = useFieldGroup();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const name = useRef<ComponentRef<typeof View>>(null);
  const note = useRef<ComponentRef<typeof View>>(null);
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
      {/* Where a box is too narrow for two icons, copy stands at the end of the label's line. */}
      <View style={copy && compact ? { flexDirection: 'row', alignItems: 'center', gap: space.sm } : undefined}>
        <View ref={name} collapsable={false} style={copy && compact ? { flex: 1, minWidth: 0 } : undefined} testID={rest.testID ? `${rest.testID}-label` : undefined}>
          <Text variant={control.label} tone="primary">{label}</Text>
        </View>
        {compact ? c.button : null}
      </View>
      {/* Over the box: under it, the keyboard would hide that it listens. */}
      {speaking.can ? <SpeakNote speaking={speaking} testID={rest.testID ? `${rest.testID}-speak-note` : undefined} /> : null}
      <View>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={describedBy}
        aria-invalid={error ? true : undefined}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        placeholderTextColor={colors.text.muted}
        ref={box}
        onFocus={(e) => { setFocused(true); come(); reveal.focus(box, group, name, note); onFocus?.(e); }}
        onBlur={(e) => { setFocused(false); go(); reveal.blur(box); onBlur?.(e); }}
        // A box for longer words shows a few lines at once, starting at the top, so what is typed is never a sliver.
        {...(rest.multiline && !covered ? { numberOfLines: rest.numberOfLines ?? control.multilineLines, textAlignVertical: 'top' as const } : null)}
        style={{
          minHeight: control.height,
          paddingStart: control.paddingInline,
          paddingEnd: eye || speaking.can ? parts.showHide.touch * (eye && copy && !compact ? 2 : 1) + space.xs : control.paddingInline,
          paddingVertical: space.sm,
          borderRadius: control.radius,
          borderWidth: focused || error ? borderWidth.focus : control.borderWidth,
          borderColor,
          backgroundColor: colors.background.card,
          color: colors.text.primary,
          fontFamily: fontFamilyFor(t.fontWeight),
          fontSize: t.fontSize,
          writingDirection: 'auto',
          ...(rest.multiline && !covered ? { minHeight: Math.max(control.height, Math.ceil(t.fontSize * t.lineHeight * (rest.numberOfLines ?? control.multilineLines) + 2 * space.sm)) } : null),
          // On the web only a password is a password box, or browsers would offer to keep an account number as one.
          ...(dotted && !secureTextEntry && Platform.OS === 'web' ? ({ WebkitTextSecurity: 'disc' } as object) : null),
        }}
        {...rest}
        {...(speaking.can ? { onChangeText: (t: string) => { speaking.stop(); rest.onChangeText?.(t); } } : null)}
        {...(secret === 'kept' ? { onChangeText: (t: string) => { setShown(true); rest.onChangeText?.(t); } } : null)}
        {...(dotted && (secureTextEntry || Platform.OS !== 'web') ? { secureTextEntry: true } : null)}
        {...(covered ? { value: HIDDEN_DOTS, editable: false, multiline: false, numberOfLines: 1, accessibilityLabel: `${label}: ${hideWords?.hidden ?? 'Hidden'}` } : null)}
      />
      {eye ? (
        <View style={{ position: 'absolute', top: 0, end: 0, flexDirection: 'row' }}>
          {compact ? null : c.button}
          <EyeButton shown={!dotted && !covered} onPress={() => setShown(!shown)} what={label} testID={rest.testID ? `${rest.testID}-eye` : undefined} />
        </View>
      ) : mic ? (
        <View style={{ position: 'absolute', top: 0, end: 0 }} onFocus={come} onBlur={go}>
          <SpeakButton speaking={speaking} what={label} testID={rest.testID ? `${rest.testID}-speak` : undefined} />
        </View>
      ) : null}
      </View>
      {c.note}
      {error || hint || count ? (
        <View ref={error ? note : undefined} collapsable={false} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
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
