import type { ComponentRef, ReactNode } from 'react';
import { floatClearFor } from './FloatingPlayer';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { control, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { buttonColors, buttonHeight, buttonReach, selectedColors, type ButtonSize, type ButtonVariant } from '../logic';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';
import { pressStyle, useReducedMotion } from '../motion';
import { useKeyboardAction } from '../keyboard';
import { NeedsNote, useNeeds, WarnNote, type Needs, type Warn } from '../needs';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  /** Drawn in place of the icon (the Orbit save ring round the Save icon); takes the text colour. */
  leading?: (color: string) => ReactNode;
  /** For a button that shows progress (screen readers hear the percent). */
  accessibilityValue?: { min: number; max: number; now: number };
  /** Only while there is nothing it could do (the end of a list, a call that is starting). Something missing goes in `needs`. */
  disabled?: boolean;
  /**
   * What still has to be there before it may go ahead (rule "ready-to-send"): the button looks and works as ever, and a
   * tap too early says what is missing and what to do.
   */
  needs?: Needs;
  /** Something to know before it goes ahead: the first tap says it, and the button then says `yes`. */
  warn?: Warn | false | null;
  /** Shows a spinner, keeps the label for screen readers and blocks repeat taps. */
  loading?: boolean;
  fullWidth?: boolean;
  /** Extra screen-reader context, e.g. what happens after the tap. */
  accessibilityHint?: string;
  /** What a screen reader says when the visible label is a symbol (for example "−"). */
  accessibilityLabel?: string;
  /** For buttons that act as a choice (tools, filters, shapes): read as selected or pressed. */
  selected?: boolean;
  /** Bold words (Keep up, NEW UPDATE 2026-12-18). */
  bold?: boolean;
  testID?: string;
}

export function Button({
  label, onPress, variant = 'primary', size = 'md', icon, leading, accessibilityValue, disabled = false, loading = false,
  fullWidth = false, accessibilityHint, accessibilityLabel, selected, bold = false, needs, warn, testID,
}: ButtonProps) {
  const { colors } = useTheme();
  // A main button switched on (Keep up → Keeping up) goes quiet grey, like YouTube's Subscribed.
  const c = selected && variant === 'primary' ? selectedColors(colors) : buttonColors(colors, variant);
  const inactive = disabled || loading;
  const reduced = useReducedMotion();
  // The button right after a field comes up above the keyboard with it (rule "keyboard").
  const keep = useKeyboardAction<ComponentRef<typeof View>>();
  const need = useNeeds(needs, onPress, warn);
  const button = (
    <Pressable
      ref={keep}
      {...floatClearFor(icon)}
      accessibilityRole="button"
      accessibilityLabel={need.warned?.yes ?? accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint ?? need.first}
      accessibilityState={{ disabled: inactive, busy: loading || accessibilityValue !== undefined, ...(selected === undefined ? {} : { selected }) }}
      {...(accessibilityValue ? { accessibilityValue } : {})}
      {...(selected === undefined ? {} : { 'aria-pressed': selected })}
      aria-busy={loading}
      aria-disabled={inactive}
      disabled={inactive}
      onPress={need.press}
      testID={testID}
      hitSlop={buttonReach[size]}
      style={({ pressed }) => ({
        minHeight: buttonHeight[size],
        paddingHorizontal: size === 'md' ? control.buttonPaddingInline : control.buttonPaddingInlineSmall,
        // The one control shape: same corners and edge as every text box beside it.
        borderRadius: control.radius,
        // A button that switches on (Keep up to Keeping up) keeps one edge in both states, so nothing shifts when it
        // changes: the fill's own colour while off, Spirit round the soft wash while on.
        borderWidth: variant === 'secondary' || (variant === 'primary' && selected !== undefined) ? control.borderWidth : 0,
        borderColor: c.border,
        backgroundColor: c.background,
        alignSelf: fullWidth ? 'stretch' : 'flex-start',
        maxWidth: '100%',
        paddingVertical: size === 'md' ? space.sm : space.xs,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: size === 'md' ? space.sm : space.xs,
        opacity: disabled ? 0.45 : pressed ? 0.9 : 1,
        ...pressStyle(pressed, reduced, !inactive),
      })}
    >
      {loading ? (
        <ActivityIndicator color={c.text} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      ) : leading ? (
        leading(c.text)
      ) : icon ? (
        <Icon name={icon} size={size === 'md' ? 20 : control.buttonIconSmall} color={c.text} />
      ) : null}
      <View style={{ flexShrink: 1 }}>
        <Text variant={size === 'md' ? 'label.button' : 'label.buttonSmall'} color={c.text} align="center" style={bold ? { fontWeight: '700' } : undefined}>
          {need.warned?.yes ?? label}
        </Text>
      </View>
    </Pressable>
  );
  if (!needs && !warn) return button;
  // Over a full-width button at the foot of a form or sheet, so the button itself stays where the finger is.
  return (
    <View style={{ gap: space.xs, alignSelf: fullWidth ? 'stretch' : 'flex-start', maxWidth: '100%' }}>
      {need.warned ? <WarnNote warn={need.warned} testID={testID} /> : null}
      {fullWidth ? <NeedsNote lines={need.lines} testID={testID} /> : null}
      {button}
      {fullWidth ? null : <NeedsNote lines={need.lines} testID={testID} />}
    </View>
  );
}
