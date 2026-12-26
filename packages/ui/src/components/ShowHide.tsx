/**
 * Show and hide (owner, 2026-12-25: "this eye hide feature should apply to all sensitive data and everything that is
 * applicable and not only for passwords"): one eye and one row of dots for every password, code, key and private detail
 * in YuhShi. What is hidden is never in the page, and the dots never say how long it is, except in a box being typed in.
 * Everything shown is hidden again with `hideShown()`, which the app calls on every new screen, on Quick hide and when
 * YuhShi leaves the screen.
 */
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { iconSize, parts, radius, space, typography } from '@yuhshi/tokens';
import { pressStyle, useReducedMotion } from '../motion';
import { useTheme } from '../theme';
import { Icon } from './Icon';
import { Text } from './Text';

/** What stands in for a hidden detail: always the same dots, whatever its length. */
export const HIDDEN_DOTS = '•'.repeat(parts.showHide.dots);

const watching = new Set<() => void>();
/** Hides everything that was shown. */
export function hideShown(): void {
  for (const hide of [...watching]) hide();
}

/** One hidden detail: hidden at first, shown by its eye, hidden again by itself. */
export function useShown(): [boolean, (on: boolean) => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const hide = () => setShown(false);
    watching.add(hide);
    return () => void watching.delete(hide);
  }, [shown]);
  return [shown, useCallback((on: boolean) => setShown(on), [])];
}

export interface EyeButtonProps {
  shown: boolean;
  onPress: () => void;
  /** What it shows, read aloud after Show or Hide ("Password"). */
  what: string;
  disabled?: boolean;
  testID?: string;
}

/** The eye: open to show, crossed to hide. */
export function EyeButton({ shown, onPress, what, disabled = false, testID }: EyeButtonProps) {
  const { colors, hideWords } = useTheme();
  const reduced = useReducedMotion();
  const label = `${shown ? (hideWords?.hide ?? 'Hide') : (hideWords?.show ?? 'Show')}: ${what}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      // The box being typed in keeps its cursor and the keyboard stays up.
      {...(Platform.OS === 'web' ? ({ onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() } as object) : null)}
      style={({ pressed }) => ({
        width: parts.showHide.touch,
        height: parts.showHide.touch,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.background.secondary : 'transparent',
        opacity: disabled ? 0.45 : 1,
        ...pressStyle(pressed, reduced, !disabled),
      })}
    >
      <Icon name={shown ? 'hide' : 'show'} size={iconSize.md} color={shown ? colors.brand.text : colors.text.secondary} />
    </Pressable>
  );
}

export interface HiddenDetailsProps {
  /** What it all is, read aloud with the eye. */
  what: string;
  /** Each label with its values; one eye shows them all. */
  groups: Array<{ label?: string; values: string[]; testID?: string }>;
  variant?: keyof typeof typography;
  testID?: string;
}

/**
 * A code with dashes wraps only between its groups. Firefox never breaks after a dash with a number behind it, and broke
 * inside a group instead (CI, 2026-12-26). Nothing invisible is added, so what is copied by hand is the code itself.
 */
function codeGroups(value: string, variant: keyof typeof typography) {
  if (Platform.OS !== 'web' || !value.includes('-')) return value;
  return (value.match(/[^-]+-?/g) ?? [value]).map((part, i) => <Text key={i} variant={variant} style={{ display: 'inline-block' } as object}>{part}</Text>);
}

/** Codes and keys shown once: hidden until the eye is tapped, always read left to right. */
export function HiddenDetails({ what, groups, variant = 'data.value', testID }: HiddenDetailsProps) {
  const { hideWords } = useTheme();
  const [shown, setShown] = useShown();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }} testID={testID}>
      <View style={{ flex: 1, minWidth: 0, minHeight: parts.showHide.touch, justifyContent: 'center', gap: space.md }}>
        {groups.map((g, i) => (
          <View key={g.label ?? i} style={{ gap: space.xs }}>
            {g.label ? <Text variant="label.control">{g.label}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
              {shown ? (
                g.values.map((v) => (
                  <Text key={v} variant={variant} selectable style={{ writingDirection: 'ltr', textAlign: 'left', maxWidth: '100%' }} testID={g.testID} {...({ dir: 'ltr' } as object)}>
                    {codeGroups(v, variant)}
                  </Text>
                ))
              ) : (
                <Text variant={variant} accessibilityLabel={hideWords?.hidden ?? 'Hidden'} testID={g.testID}>{HIDDEN_DOTS}</Text>
              )}
            </View>
          </View>
        ))}
      </View>
      <EyeButton shown={shown} onPress={() => setShown(!shown)} what={what} testID={testID ? `${testID}-eye` : undefined} />
    </View>
  );
}
