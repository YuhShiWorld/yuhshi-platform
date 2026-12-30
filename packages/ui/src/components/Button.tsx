import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { goToField, markNeeds, type Need } from '../needs';
import { Needs } from './Needs';
import { floatClearFor } from './FloatingPlayer';
import { ActivityIndicator, Pressable, useWindowDimensions, View } from 'react-native';
import { control, space } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { buttonColors, buttonHeight, buttonReach, selectedColors, type ButtonSize, type ButtonVariant } from '../logic';
import { Text } from './Text';
import { Icon, type IconName } from './Icon';
import { pressStyle, useReducedMotion } from '../motion';
import { useKeyboardAction } from '../keyboard';
import { useSpacing } from '../spacing';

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
  disabled?: boolean;
  /**
   * What has to be true before it sends (rule "before-sending"). Use this rather than `disabled` for anything the person can
   * put right: pressed too early, the button says what is missing, marks the boxes and goes to the first.
   */
  needs?: ReadonlyArray<Need | null | false | undefined>;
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

export function Button({ needs, ...rest }: ButtonProps) {
  return needs ? <NeedingButton {...rest} needs={needs.filter((n): n is Need => !!n)} /> : <PlainButton {...rest} />;
}

/** The button that does what has to come first (Need `go`), inside the note. */
const GoButton = (go: { label: string; onPress: () => void; testID?: string }) => <PlainButton size="sm" variant="secondary" {...go} />;

function NeedingButton({ needs, onPress, ...rest }: Omit<ButtonProps, 'needs'> & { needs: Need[] }) {
  const owner = useRef({}).current;
  const [tried, setTried] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const unmet = needs.filter((n) => !n.ok);
  const stops = unmet.filter((n) => (n.level ?? 'error') === 'error' || (n.level === 'attention' && !seen.includes(n.words)));
  // Errors speak once someone has tried; what they can't see for themselves is said straight away.
  const shown = unmet.filter((n) => tried || (n.level ?? 'error') !== 'error');
  const marks = JSON.stringify(tried ? unmet.filter((n) => (n.level ?? 'error') === 'error').map((n) => [n.field, n.short ?? n.words]) : []);
  useEffect(() => {
    markNeeds(owner, (JSON.parse(marks) as [string | undefined, string][]).map(([field, words]) => ({ ok: false, words, ...(field ? { field } : {}) })));
  }, [owner, marks]);
  useEffect(() => () => markNeeds(owner, []), [owner]);
  const both = (
    <>
      <Needs needs={shown} button={GoButton} seen={seen} onSeen={setSeen} loud={tried} testID={rest.testID ? `${rest.testID}-needs` : undefined} />
      <PlainButton
        {...rest}
        onPress={() => {
          if (!stops.length) {
            setTried(false);
            return onPress();
          }
          setTried(true);
          const first = stops.find((n) => n.field);
          // After the boxes are marked, so what is wrong is there when the person arrives.
          if (first) setTimeout(() => goToField(first.field!), 0);
        }}
      />
    </>
  );
  // A button beside others keeps its own place in the row, with what it needs above it, never as one more thing in the row.
  return rest.fullWidth ? both : <View style={{ alignSelf: 'flex-start', maxWidth: '100%', gap: space.sm }}>{both}</View>;
}

function PlainButton({
  label, onPress, variant = 'primary', size = 'md', icon, leading, accessibilityValue, disabled = false, loading = false,
  fullWidth = false, accessibilityHint, accessibilityLabel, selected, bold = false, testID,
}: Omit<ButtonProps, 'needs'>) {
  const { colors } = useTheme();
  // A main button switched on (Keep up → Keeping up) goes quiet grey, like YouTube's Subscribed.
  const c = selected && variant === 'primary' ? selectedColors(colors) : buttonColors(colors, variant);
  const inactive = disabled || loading;
  const reduced = useReducedMotion();
  // The button right after a field comes up above the keyboard with it (rule "keyboard").
  const keep = useKeyboardAction<ComponentRef<typeof View>>();
  // On very small screens and at large text the icon goes above words that need the whole line, so no word breaks in two.
  const { compact } = useSpacing();
  const above = compact || useWindowDimensions().fontScale > 1.3;
  return (
    <Pressable
      ref={keep}
      {...floatClearFor(icon)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading || accessibilityValue !== undefined, ...(selected === undefined ? {} : { selected }) }}
      {...(accessibilityValue ? { accessibilityValue } : {})}
      {...(selected === undefined ? {} : { 'aria-pressed': selected })}
      aria-busy={loading}
      aria-disabled={inactive}
      disabled={inactive}
      onPress={onPress}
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
        flexWrap: above ? 'wrap' : 'nowrap',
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
          {label}
        </Text>
      </View>
    </Pressable>
  );
}
