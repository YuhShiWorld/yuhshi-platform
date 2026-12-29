/**
 * Show and hide (owner, 2026-12-25: "this eye hide feature should apply to all sensitive data and everything that is
 * applicable and not only for passwords"): one eye and one row of dots for every password, code, key and private detail
 * in YuhShi. What is hidden is never in the page, and the dots never say how long it is, except in a box being typed in.
 * Everything shown is hidden again with `hideShown()`, which the app calls on every new screen, on Quick hide and when
 * YuhShi leaves the screen.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { iconSize, parts, promptMs, radius, space, typography } from '@yuhshi/tokens';
import { pressStyle, useReducedMotion } from '../motion';
import { useSpacing } from '../spacing';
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

export interface CopyAction {
  /** What the icon does, read aloud ("Copy: Client ID"). */
  label: string;
  /** Copies; false when the device refuses. */
  run: () => Promise<boolean>;
  /** Said when it is done, and when it can't be. */
  copied: string;
  cant: string;
  testID?: string;
}

/**
 * Copying is YuhShi's own copy icon, never a word button (owner, 2026-12-26: "the copy should not be a botton but rather
 * the copy icon"): it stands beside the eye, or at the end of what it copies. It turns into a tick when done, and `note`
 * says what happened in words, for the line below. Copying never shows what is hidden.
 */
export function useCopyIcon(copy: CopyAction | undefined): { button: ReactNode; note: ReactNode } {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const [said, setSaid] = useState<boolean | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  if (!copy) return { button: null, note: null };
  const press = () => void copy.run().then((ok) => {
    if (timer.current) clearTimeout(timer.current);
    setSaid(ok);
    // How to copy by hand stays until the next try; the tick goes by itself.
    timer.current = ok ? setTimeout(() => setSaid(null), promptMs) : null;
  });
  return {
    button: (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={copy.label}
        onPress={press}
        testID={copy.testID}
        style={({ pressed }) => ({
          width: parts.showHide.touch,
          height: parts.showHide.touch,
          borderRadius: radius.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? colors.background.secondary : 'transparent',
          ...pressStyle(pressed, reduced, true),
        })}
      >
        <Icon name={said ? 'check' : 'copy'} size={iconSize.md} color={said ? colors.brand.text : colors.text.secondary} />
      </Pressable>
    ),
    note: (
      <View accessibilityLiveRegion="polite">
        {said === null ? null : <Text variant="meta.footnote" tone="secondary" testID={copy.testID ? `${copy.testID}-said` : undefined}>{said ? copy.copied : copy.cant}</Text>}
      </View>
    ),
  };
}

/** The copy icon alone, among other actions; `run` says what happened where the screen says such things. */
export function CopyIcon({ copy }: { copy: CopyAction }) {
  return useCopyIcon(copy).button;
}

/** The copy icon at the end of a row, with its words below: for a link, an ID or a record that isn't hidden. */
export function CopyLine({ copy, children, testID }: { copy: CopyAction; children: ReactNode; testID?: string }) {
  const c = useCopyIcon(copy);
  const { compact } = useSpacing();
  return (
    <View style={{ gap: space.xxs }} testID={testID}>
      {/* On small phones and with very large text the words keep the whole width and the icon stands under their end. */}
      <View style={compact ? { alignItems: 'flex-end' } : { flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={compact ? { width: '100%' } : { flex: 1, minWidth: 0 }}>{children}</View>
        {c.button}
      </View>
      {c.note}
    </View>
  );
}

export interface HiddenDetailsProps {
  /** What it all is, read aloud with the eye. */
  what: string;
  /** Each label with its values; one eye shows them all. */
  groups: Array<{ label?: string; values: string[]; testID?: string }>;
  variant?: keyof typeof typography;
  /** The copy icon beside the eye. */
  copy?: CopyAction;
  testID?: string;
}

/**
 * A code with dashes wraps only between its groups. Firefox never breaks after a dash with a number behind it, and broke
 * inside a group instead (CI, 2026-12-26). Nothing invisible is added, so what is copied by hand is the code itself.
 */
function codeGroups(value: string, variant: keyof typeof typography) {
  if (Platform.OS !== 'web' || !value.includes('-')) return value;
  return (value.match(/[^-]+-?/g) ?? [value]).map((part, i) => <Text key={i} variant={variant} {...({ dir: 'ltr' } as object)} style={{ display: 'inline-block', writingDirection: 'ltr' } as object}>{part}</Text>);
}

/** Codes and keys shown once: hidden until the eye is tapped, always read left to right. */
export function HiddenDetails({ what, groups, variant = 'data.value', copy, testID }: HiddenDetailsProps) {
  const c = useCopyIcon(copy);
  const { compact } = useSpacing();
  const { hideWords } = useTheme();
  const [shown, setShown] = useShown();
  return (
    <View style={{ gap: space.xxs }} testID={testID}>
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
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
      {/* Side by side; one above the other where the words need the width (small phones, very large text). */}
      <View style={{ flexDirection: compact ? 'column' : 'row' }}>
        {c.button}
        <EyeButton shown={shown} onPress={() => setShown(!shown)} what={what} testID={testID ? `${testID}-eye` : undefined} />
      </View>
    </View>
    {c.note}
    </View>
  );
}
