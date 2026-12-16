/**
 * YuhCheck (MVP2 6.6, owner 2026-12-16; registers/calls.v1.json): the small check-in pill of a live conversation.
 * It names the stage ("Warming up"), asks whether it is still going well, and takes Yes or No; No shows that
 * checkpoint's choices in place. The conversation goes on behind it. It never makes a sound, leaves by itself after
 * `seconds` (a thin line along its foot shows the time left, still with reduced motion) and is read out politely once.
 * Screens place it between the top bar and the bottom tools, never over Leave, Mute, Camera, Mic, Block or Report.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import { parts, space, touchTarget } from '@yuhshi/tokens';
import { useCinema, useTheme } from '../theme';
import { pressStyle, useReducedMotion } from '../motion';
import { Text } from './Text';

const P = parts.yuhCheck;

export type YuhCheckChoice = { id: string; label: string };

export type YuhCheckPillProps = {
  /** The stage's name, shown small above the question ("Warming up"). */
  stage: string;
  question: string;
  yes: string;
  no: string;
  /** What No offers at this checkpoint; tapping one closes the pill. */
  choices: readonly YuhCheckChoice[];
  /** Seconds to answer before the pill goes by itself (and again after No, to choose). */
  seconds: number;
  onYes: () => void;
  onChoice: (id: string) => void;
  /** Unanswered: gone, nothing happens. */
  onTimeout: () => void;
  testID?: string;
};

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

export function YuhCheckPill({ stage, question, yes, no, choices, seconds, onYes, onChoice, onTimeout, testID = 'yuhcheck' }: YuhCheckPillProps) {
  const cinema = useCinema();
  const { rtl } = useTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const left = useRef(new Animated.Value(1)).current;
  const gone = useRef(onTimeout);
  gone.current = onTimeout;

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

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      aria-live="polite"
      accessibilityLabel={`${stage}. ${question}`}
      style={[
        { alignSelf: 'center', width: '100%', maxWidth: P.maxWidth, borderRadius: P.radius, overflow: 'hidden', backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder },
        Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null,
      ]}
      testID={testID}
    >
      <View style={{ paddingVertical: P.paddingBlock, paddingHorizontal: P.paddingInline, gap: P.gap }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.sm, rowGap: P.gap }}>
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: P.wordsMin, gap: space.xxs }}>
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
      {/* The time left to answer, as a line along the foot; still (full) with reduced motion. */}
      <View style={{ height: P.timeLine, backgroundColor: cinema.glassBorder }} aria-hidden>
        <Animated.View style={{ height: P.timeLine, width: '100%', backgroundColor: cinema.inkSoft, transformOrigin: rtl ? 'right' : 'left', transform: [{ scaleX: left }] }} />
      </View>
    </View>
  );
}
