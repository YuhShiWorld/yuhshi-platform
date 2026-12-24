/**
 * The check-in pill of a live call or room, with the YuhCheck improvements (owner, 2026-12-23;
 * claude/patches/build-brief-2026-12-23-yuhcheck-improvements.md). The locked YuhCheck design (owner, 2026-12-16): it
 * names the stage, asks whether it is still going well and takes Yes or No; No shows that checkpoint's choices in place.
 * It leaves by itself after `seconds`, a thin line along its foot showing the time left. Screens place it between the
 * top bar and the bottom tools, never over Leave, Mute, Camera, Mic, Block or Report. With the improvements:
 * - read out once, politely, as "Check-in: Still going well?", without taking the focus from what the person was doing;
 *   the time line is never read;
 * - Y and N answer it on computers while the call has the focus (never while typing), and Tab reaches its buttons;
 * - with reduced motion the time line stays still and the pill fades in; otherwise it fades and rises a little, at
 *   YuhShi's pace (`move`, rule 35);
 * - `seconds` is longer while a screen reader is on (the caller passes `answerSeconds(screenReader)`).
 * It never makes a sound and is never a system notification.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { useCinema, useTheme } from '../theme';
import { move, pressStyle, useReducedMotion } from '../motion';
import { Text } from './Text';

const P = parts.yuhCheck;

export type CheckInChoice = { id: string; label: string };

export type CheckInPillProps = {
  /** What a screen reader hears first ("Check-in"), before the question. */
  title: string;
  /** The stage's name, shown small above the question ("Warming up · 2 min"). */
  stage: string;
  question: string;
  yes: string;
  no: string;
  /** What No offers at this checkpoint; tapping one closes the pill. Report comes last. */
  choices: readonly CheckInChoice[];
  /** Seconds to answer before the pill goes by itself (and again after No, to choose). */
  seconds: number;
  onYes: () => void;
  onChoice: (id: string) => void;
  /** Unanswered: gone, nothing happens, never asked again early. */
  onTimeout: () => void;
  /** Y and N answer it (computers); off while something else has the keys. */
  keys?: boolean;
  testID?: string;
};

/** Whether a key press belongs to a box being typed in (never an answer). */
function typing(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable === true || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

function Answer({ label, onPress, strong = false, testID }: { label: string; onPress: () => void; strong?: boolean; testID?: string }) {
  const cinema = useCinema();
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: touchTarget.min,
        minWidth: touchTarget.min,
        paddingHorizontal: parts.passThrough.pillPaddingInline,
        borderRadius: parts.passThrough.pillRadius,
        borderWidth: 1,
        borderColor: cinema.glassBorder,
        backgroundColor: cinema.glass,
        alignItems: 'center',
        justifyContent: 'center',
        maxWidth: '100%',
        opacity: pressed ? 0.8 : 1,
        ...pressStyle(pressed, reduced),
      })}
    >
      <Text variant="label.control" color={cinema.ink} style={{ fontWeight: strong ? parts.mainAction.weight : '600', textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

export function CheckInPill({ title, stage, question, yes, no, choices, seconds, onYes, onChoice, onTimeout, keys = true, testID = 'yuhcheck' }: CheckInPillProps) {
  const cinema = useCinema();
  const { rtl } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const left = useRef(new Animated.Value(1)).current;
  const shown = useRef(new Animated.Value(0)).current;
  const gone = useRef(onTimeout);
  gone.current = onTimeout;
  const yesRef = useRef(onYes);
  yesRef.current = onYes;

  // In: a fade (reduced motion) or a fade with a small rise, at the panel pace.
  useEffect(() => {
    const m = move('in');
    const run = Animated.timing(shown, { toValue: 1, duration: m.duration, easing: m.easing, useNativeDriver: Platform.OS !== 'web' });
    run.start();
    return () => run.stop();
  }, [shown]);

  // The time to answer, started again when No opens the choices.
  useEffect(() => {
    left.setValue(1);
    const run = Animated.timing(left, { toValue: 0, duration: seconds * 1000, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' });
    if (!reduced) run.start();
    const t = setTimeout(() => gone.current(), seconds * 1000);
    return () => {
      run.stop();
      clearTimeout(t);
    };
  }, [open, seconds, reduced, left]);

  // Y and N on computers, while the call has the focus and nobody is typing.
  useEffect(() => {
    if (!keys || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'y' && !open) {
        e.preventDefault();
        yesRef.current();
      } else if (k === 'n' && !open) {
        e.preventDefault();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [keys, open]);

  const rise = reduced ? 0 : shown.interpolate({ inputRange: [0, 1], outputRange: [space.xs, 0] });
  return (
    <Animated.View
      accessibilityLiveRegion="polite"
      aria-live="polite"
      accessibilityLabel={`${title}: ${question}`}
      style={[
        { alignSelf: 'center', width: '100%', maxWidth: P.maxWidth, borderRadius: P.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, opacity: shown, transform: [{ translateY: rise }] },
        Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null,
      ]}
      testID={testID}
    >
      <View style={{ paddingVertical: P.paddingBlock, paddingHorizontal: P.paddingInline, gap: P.gap }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: P.gap }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: P.wordsMin, gap: space.xxs }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text variant="meta.footnote" color={cinema.inkSoft} style={{ fontWeight: '600' }} testID={`${testID}-stage`}>{stage}</Text>
            <Text variant="body.secondary" color={cinema.ink} style={{ fontWeight: '600' }}>{question}</Text>
          </View>
          {open ? null : (
            <View style={{ flexDirection: 'row', gap: space.xs, marginStart: 'auto' }}>
              <Answer label={yes} strong onPress={onYes} testID={`${testID}-yes`} />
              <Answer label={no} onPress={() => setOpen(true)} testID={`${testID}-no`} />
            </View>
          )}
        </View>
        {open ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} testID={`${testID}-choices`}>
            {choices.map((c) => (
              <Answer key={c.id} label={c.label} onPress={() => onChoice(c.id)} testID={`${testID}-${c.id}`} />
            ))}
          </View>
        ) : null}
      </View>
      {/* The time left to answer, as a line along the foot; still (full) with reduced motion; never read out. */}
      <View style={{ height: P.timeLine, backgroundColor: cinema.glassBorder }} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Animated.View style={{ height: P.timeLine, width: '100%', backgroundColor: cinema.inkSoft, transformOrigin: rtl ? 'right' : 'left', transform: [{ scaleX: left }] }} />
      </View>
    </Animated.View>
  );
}
