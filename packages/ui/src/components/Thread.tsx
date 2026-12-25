/**
 * One thread design wherever people write to people (owner, 2026-12-17: "The overall look should be that of YouTube
 * ... the comments connected lines ... This should be applicable throughout the entire YuhShi ecosystem. Remember you
 * are changing design not names of things"). YuhComments, YuhLesson questions and YuhMarket reviews draw their threads
 * from these parts only (`parts.thread`):
 *
 *   (A)  @ama.mensah · 2d  [Creator]
 *    │   Words, four lines, then Read more
 *    │   ♡   ↩                       …
 *    ╰── 2 replies ⌄
 *        ╰ (k) @kofi.b · 1d
 *
 * The line runs down from the top comment's picture in the writer's hue at `lineOpacity`, with curved elbows into
 * "N replies" and each opened reply; it mirrors in right-to-left (start and end sides). The lines and the Creator chip
 * are decorative for screen readers; everything they show is also said in words.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Svg, { Path } from 'react-native-svg';
import { Animated, PanResponder, Platform, Pressable, View, type GestureResponderEvent, type LayoutChangeEvent, type PanResponderGestureState } from 'react-native';
import { brand, gradients, parts, space, toCssGradient, typography } from '@yuhshi/tokens';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Icon } from './Icon';
import { gestureEnd, gestureStarts, useInputKind } from '../gesture';
import { move, useReducedMotion } from '../motion';

const T = parts.thread;

/** The hues a thread's line can take, from the brand family; one person always gets the same one. */
export const HUES = [brand.spirit, brand.human, brand.pulse, brand.orbit, brand.horizon, '#7860E8'] as const;

/** A person's thread hue (their own avatar hue when they have one, else one from the brand family by their id). */
export function threadHue(id: string | null | undefined, own?: string | null): string {
  if (own) return own;
  let h = 0;
  for (const ch of id ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length]!;
}

/** Where the line sits: the middle of the top comment's picture, on the start side. */
export const threadLineAt = T.avatar / 2 - T.line / 2;

function Line({ color, top, bottom = 0 }: { color: string; top: number; bottom?: number }) {
  return <View aria-hidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ position: 'absolute', start: threadLineAt, top, bottom, width: T.line, borderRadius: T.line / 2, backgroundColor: color, opacity: T.lineOpacity }} />;
}

/** A curved elbow from the line into something `reach` points further along, landing `drop` points down. */
function Elbow({ color, drop, reach, top = 0 }: { color: string; drop: number; reach: number; top?: number }) {
  return (
    <View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{ position: 'absolute', start: threadLineAt, top, width: reach, height: drop, borderStartWidth: T.line, borderBottomWidth: T.line, borderBottomStartRadius: T.elbowRadius, borderColor: color, opacity: T.lineOpacity }}
    />
  );
}

/**
 * The Orbit spark where a reply joins its thread (owner, 2026-12-17: option C with B's spark; "the spark maintains the
 * color of the line that carries"; then "It should flashes for some seconds ... when a new reply arrives while you're
 * reading and then stays plus have same color as its line"): the four-point spark in the elbow's own colour, the
 * replier's, at the elbow's end, on every reply. A reply that arrives while you read twinkles there for about two
 * seconds (`parts.thread.sparkMs`: three swells with a small turn), then rests; with reduced motion it simply rests.
 */
const SPARK = 'M5 0 L6.5 3.5 L10 5 L6.5 6.5 L5 10 L3.5 6.5 L0 5 L3.5 3.5 Z';

function JoinSpark({ color, halo, x, y, fresh }: { color: string; halo: string; x: number; y: number; fresh: boolean }) {
  const reduced = useReducedMotion();
  const twinkle = fresh && !reduced;
  const k = useRef(new Animated.Value(twinkle ? 0 : 1)).current;
  const [resting, setResting] = useState(!twinkle);
  useEffect(() => {
    if (!twinkle) return;
    const one = T.sparkMs / T.sparkTwinkles / 2;
    const native = Platform.OS !== 'web';
    const a = Animated.sequence([
      ...Array.from({ length: T.sparkTwinkles }, () =>
        Animated.sequence([Animated.timing(k, { toValue: 2, duration: one, useNativeDriver: native }), Animated.timing(k, { toValue: 1, duration: one, useNativeDriver: native })]),
      ),
    ]);
    a.start();
    // Rests on the clock, not on the animation's end, so it settles even where animations are cut short.
    const t = setTimeout(() => setResting(true), T.sparkMs);
    return () => {
      a.stop();
      clearTimeout(t);
    };
  }, [k, twinkle]);
  const s = T.sparkSize;
  const motionStyle = resting
    ? null
    : {
        transform: [
          { scale: k.interpolate({ inputRange: [0, 1, 2], outputRange: [0.3, 1, T.sparkSwell] }) },
          { rotate: k.interpolate({ inputRange: [0, 1, 2], outputRange: ['0deg', '0deg', `${T.sparkTurn}deg`] }) },
        ],
        opacity: k.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 1] }),
      };
  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      testID="thread-join-spark"
      {...({ dataSet: { spark: resting ? 'resting' : 'twinkling' } } as object)}
      style={[{ position: 'absolute', start: x - s / 2, top: y - s / 2, width: s, height: s }, motionStyle]}
    >
      <Svg width={s} height={s} viewBox="-1.5 -1.5 13 13">
        {/* A thin ring of the sheet's own colour first, so the spark reads clearly where it sits on the line. */}
        <Path d={SPARK} fill={halo} stroke={halo} strokeWidth={T.sparkHalo * 2} strokeLinejoin="round" />
        <Path d={SPARK} fill={color} />
      </Svg>
    </Animated.View>
  );
}

export interface ThreadItemProps {
  /** The picture (an `Avatar` at `parts.thread.avatar`, or `replyAvatar` for replies). */
  avatar: ReactNode;
  /** The name line: "@username · 2d" and any chip. */
  meta: ReactNode;
  /** Words, attachments and notes. */
  children?: ReactNode;
  /** The action row (YuhLike, YuhReply, …). */
  actions?: ReactNode;
  /** Something under the whole row (a drop-down). */
  below?: ReactNode;
  reply?: boolean;
  /** The line's colour when the line runs on below this comment (it has replies, or more replies follow it). */
  lineBelow?: string | null;
  /** On a reply: the elbow's colour, joining the line from the top comment (the replier's colour, owner 2026-12-17). */
  elbow?: string | null;
  /** A reply that has just arrived: its spark twinkles for about two seconds before it rests like every other reply's. */
  spark?: boolean;
  /** A swipe toward the end side starts a reply (touch screens; owner 2026-12-17, improvement 3). */
  onSwipeReply?: () => void;
  testID?: string;
}

/**
 * The picture of a comment that was removed (owner, 2026-12-17: "Why is this cut half way?"): a plain grey circle with
 * an outline of a person, like YouTube's, so a removed comment that has replies still anchors the line that runs down
 * to them, instead of the line hanging from empty space.
 */
export function RemovedAvatar({ reply = false }: { reply?: boolean }) {
  const { colors } = useTheme();
  const size = reply ? T.replyAvatar : T.avatar;
  return (
    <View aria-hidden importantForAccessibility="no-hide-descendants" testID="thread-removed-avatar" style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.background.secondary, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="profile" size={Math.round(size * 0.5)} color={colors.text.secondary} />
    </View>
  );
}

/** One comment, reply, question or review in a thread. */
export function ThreadItem({ avatar, meta, children, actions, below, reply = false, lineBelow, elbow, spark = false, onSwipeReply, testID }: ThreadItemProps) {
  const size = reply ? T.replyAvatar : T.avatar;
  const input = useInputKind();
  const reduced = useReducedMotion();
  const shift = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const latest = useRef({ onSwipeReply, width });
  latest.current = { onSwipeReply, width };
  const { rtl, colors } = useTheme();
  const pan = useMemo(() => {
    const back = () => (reduced ? shift.setValue(0) : Animated.timing(shift, { toValue: 0, ...move('small'), useNativeDriver: Platform.OS !== 'web' }).start());
    const toward = (dx: number) => (rtl ? -dx : dx);
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_e: GestureResponderEvent, g: PanResponderGestureState) => !!latest.current.onSwipeReply && toward(g.dx) > 0 && gestureStarts(g.dx, g.dy),
      onPanResponderMove: (_e, g) => shift.setValue(Math.max(0, Math.min(parts.gesture.maxDistance, toward(g.dx))) * (rtl ? -1 : 1)),
      onPanResponderRelease: (_e, g) => {
        if (gestureEnd({ delta: toward(g.dx), velocity: toward(g.vx), size: latest.current.width || parts.gesture.maxDistance }) === 'complete') latest.current.onSwipeReply?.();
        back();
      },
      onPanResponderTerminate: back,
    });
  }, [shift, reduced, rtl]);
  const swipes = !!onSwipeReply && !input.buttons;
  return (
    <View testID={testID} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} {...({ dataSet: { part: 'thread-item' } } as object)}>
      {lineBelow ? <Line color={lineBelow} top={reply ? 0 : T.rowPaddingTop + size + space.xxs} /> : null}
      {elbow ? <Elbow color={elbow} drop={T.rowPaddingTop + size / 2} reach={T.replyIndent - threadLineAt - space.xxs} /> : null}
      {elbow ? <JoinSpark color={elbow} halo={colors.background.card} fresh={spark} x={threadLineAt + T.line / 2 + T.elbowRadius * (1 - Math.SQRT1_2)} y={T.rowPaddingTop + size / 2 - T.elbowRadius * (1 - Math.SQRT1_2)} /> : null}
      <Animated.View
        {...(swipes ? pan.panHandlers : {})}
        style={{ flexDirection: 'row', gap: T.gap, paddingTop: T.rowPaddingTop, paddingBottom: T.rowPaddingBottom, paddingStart: reply ? T.replyIndent : 0, transform: [{ translateX: shift }] }}
      >
        <View style={{ width: size, height: size }}>{avatar}</View>
        <View style={{ flex: 1, minWidth: 0, gap: space.xxs }}>
          {meta}
          {children}
          {actions}
        </View>
      </Animated.View>
      {below}
    </View>
  );
}

/** "N replies ⌄" under a top comment, joined to its line by an elbow; brand colour, bold. */
export function ThreadToggle({ label, open, color, onPress, accessibilityLabel, continues, testID }: { label: string; open: boolean; color: string; onPress: () => void; accessibilityLabel?: string; continues?: boolean; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ minHeight: T.toggleHeight, justifyContent: 'center' }}>
      <Line color={color} top={0} bottom={continues ? 0 : T.toggleHeight / 2} />
      <Elbow color={color} drop={T.toggleHeight / 2 + T.line / 2} reach={T.toggleIndent - threadLineAt - space.sm} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ expanded: open }}
        onPress={onPress}
        hitSlop={space.xs}
        style={{ marginStart: T.toggleIndent, flexDirection: 'row', alignItems: 'center', gap: space.xxs, minHeight: T.toggleHeight, alignSelf: 'flex-start' }}
        testID={testID}
      >
        <Text variant="body.secondary" style={{ color: colors.brand.text, fontWeight: '700' }}>{label}</Text>
        <Icon name={open ? 'collapse' : 'expand'} size={16} color={colors.brand.text} />
      </Pressable>
    </View>
  );
}

/** The thin line that carries on beside opened replies that follow. */
export function ThreadLine({ color, children }: { color: string; children: ReactNode }) {
  return (
    <View>
      <Line color={color} top={0} />
      {children}
    </View>
  );
}

/** The Creator chip on the creator's own comments (Fusion gradient, stamp icon). Decorative: the name says it too. */
export function CreatorChip({ label }: { label: string }) {
  const web = Platform.OS === 'web';
  return (
    <View
      accessibilityLabel={label}
      style={[
        { flexDirection: 'row', alignItems: 'center', gap: space.xxs, minHeight: T.chipHeight, paddingStart: T.chipPaddingInline - 2, paddingEnd: T.chipPaddingInline, borderRadius: 999, backgroundColor: brand.spirit },
        web ? ({ backgroundImage: toCssGradient(gradients.signature) } as object) : null,
      ]}
      {...({ dataSet: { part: 'creator-chip' } } as object)}
    >
      <Icon name="stamp" size={12} color="#FFFFFF" />
      <Text variant="meta.footnote" style={{ color: '#FFFFFF', fontWeight: '600', fontSize: typography['meta.footnote'].fontSize - 1 }}>{label}</Text>
    </View>
  );
}

/**
 * Words that stop at `parts.thread.clampLines` lines with Read more (and Show less). `render(lines)` draws the words with
 * that many lines, or all of them when `lines` is undefined; a hidden full copy (`measuring`: draw it plain, with no
 * links or test ids) measures whether they run longer.
 */
export function ReadMore({ render, moreLabel, lessLabel, testID }: { render: (lines?: number, measuring?: boolean) => ReactNode; moreLabel: string; lessLabel: string; testID?: string }) {
  const { colors } = useTheme();
  const [full, setFull] = useState(0);
  const [clamped, setClamped] = useState(0);
  const [open, setOpen] = useState(false);
  const longer = full > clamped + 1;
  return (
    <View>
      <View aria-hidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ position: 'absolute', opacity: 0, start: 0, end: 0 }} onLayout={(e) => setFull(e.nativeEvent.layout.height)}>
        {render(undefined, true)}
      </View>
      <View onLayout={(e) => setClamped(e.nativeEvent.layout.height)} {...({ dataSet: { part: open ? 'read-more-open' : 'read-more' } } as object)}>{render(open ? undefined : T.clampLines)}</View>
      {longer || open ? (
        <Pressable accessibilityRole="button" onPress={() => setOpen((o) => !o)} hitSlop={space.xs} style={{ alignSelf: 'flex-start' }} testID={testID}>
          <Text variant="body.secondary" style={{ color: colors.text.secondary, fontWeight: '600' }}>{open ? lessLabel : moreLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
