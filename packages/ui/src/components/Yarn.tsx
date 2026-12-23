/**
 * The YuhYarn player's own parts (owner, 2026-12-23: "It should play with the progress line showing as stories do play
 * ... a unique style for YuhShi"), from `parts.yarn` only:
 *
 * - `YarnProgress`: one segment per YuhYarn of the person, filling in white, with YuhShi's four-point Orbit spark
 *   (`ProgressSpark`, the one playhead of every player) on the front edge of the playing one. A tap or a drag along
 *   it seeks.
 * - `YarnRing`: the ring round a person's picture: Fusion for a new YuhYarn, grey once all are watched, coral for Live.
 */
import { useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { PanResponder, Platform, View, type GestureResponderEvent } from 'react-native';
import { brand, fusion, neutral, parts, radius, touchTarget } from '@yuhshi/tokens';
import { ProgressSpark } from './ProgressSpark';

const Y = parts.yarn;
const S = parts.scrub;

export type YarnRingState = 'new' | 'watched' | 'live';

/** How far along (0 to 1) each segment is: watched ones full, the playing one its own share, the rest empty. */
export function yarnFill(k: number, at: number, share: number): number {
  return k < at ? 1 : k > at ? 0 : Math.max(0, Math.min(1, share));
}

/** Which segment a point along the row is in, and how far along that segment (0 to 1). */
export function yarnSpot(x: number, width: number, count: number): { k: number; share: number } {
  const n = Math.max(1, count);
  const seg = Math.max(1, (width - Y.segmentGap * (n - 1)) / n);
  const k = Math.max(0, Math.min(n - 1, Math.floor(Math.max(0, x) / (seg + Y.segmentGap))));
  return { k, share: Math.max(0, Math.min(1, (x - k * (seg + Y.segmentGap)) / seg)) };
}

export function YarnProgress({ count, at, share, paused = false, label, onSeek, onNudge, onScrub, testID = 'yarn-progress' }: {
  count: number;
  at: number;
  share: number;
  paused?: boolean;
  /** Said by screen readers ("YuhYarn 1 of 2 from Adaeze Okafor"). */
  label: string;
  /**
   * Seeking, YuhShi's own (owner, 2026-12-23: "you should be able to seek any point on your YuhYarn to watch by
   * directly tapping or manually dragging the knob"): a tap or a drag along the segments goes to that YuhYarn and
   * that moment in it. Without it the row only shows progress.
   */
  onSeek?: (k: number, share: number) => void;
  /** A screen reader's or a keyboard's step back (-1) or on (1) in the playing YuhYarn. */
  onNudge?: (way: 1 | -1) => void;
  /** A drag began or ended, so the player can wait while the finger chooses. */
  onScrub?: (on: boolean) => void;
  testID?: string;
}) {
  const [drag, setDrag] = useState<{ k: number; share: number } | null>(null);
  const dragRef = useRef<{ k: number; share: number } | null>(null);
  const [width, setWidth] = useState(0);
  const row = useRef<ComponentRef<typeof View>>(null);
  const live = useRef({ width, count, onSeek, onScrub });
  live.current = { width, count, onSeek, onScrub };
  const x0 = useRef(0);
  // Where the finger is along the row: on the web from the row's own place on the screen, so a finger that started
  // on the spark reads right.
  const along = (e: GestureResponderEvent, dx: number): number => {
    const el = row.current as unknown as HTMLElement | null;
    if (Platform.OS === 'web' && el?.getBoundingClientRect) return e.nativeEvent.pageX - window.scrollX - el.getBoundingClientRect().left;
    return x0.current + dx;
  };
  const point = (x: number) => {
    const c = live.current;
    const next = yarnSpot(x, c.width, c.count);
    dragRef.current = next;
    setDrag(next);
  };
  const end = (go: boolean) => {
    const v = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (go && v) live.current.onSeek?.(v.k, v.share);
    live.current.onScrub?.(false);
  };
  // One responder for the whole drag: the row redraws with the clock, and the drag must not start again with it.
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          x0.current = e.nativeEvent.locationX;
          live.current.onScrub?.(true);
          point(along(e, 0));
        },
        onPanResponderMove: (e, gs) => point(along(e, gs.dx)),
        onPanResponderRelease: () => end(true),
        onPanResponderTerminate: () => end(false),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const nowAt = drag ? drag.k : at;
  const nowShare = drag ? drag.share : share;
  const line = drag ? S.lineDragging : Y.segment;
  // A touch area a finger can find (44), without moving anything round it.
  const reach = onSeek ? touchTarget.min : S.knobDragging;
  return (
    <View
      ref={row}
      accessible
      accessibilityRole={onSeek ? 'adjustable' : 'progressbar'}
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: count, now: Math.min(count, at + 1) }}
      {...(onNudge ? { accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }], onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => onNudge(e.nativeEvent.actionName === 'increment' ? 1 : -1) } : {})}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[{ flexDirection: 'row', gap: Y.segmentGap, direction: 'ltr', height: reach, marginVertical: -(reach - S.knob) / 2, alignItems: 'center' }, onSeek && Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'pointer', userSelect: 'none' } as object) : null]}
      testID={testID}
      {...({ dataSet: { scrub: drag ? 'dragging' : 'resting' } } as object)}
      {...(onSeek ? responder.panHandlers : {})}
    >
      {Array.from({ length: count }, (_, k) => {
        const fill = yarnFill(k, nowAt, nowShare);
        return (
          <View key={k} pointerEvents="none" style={{ flex: 1, height: line, justifyContent: 'center' }} testID={`${testID}-${k + 1}`} {...({ dataSet: { fill: fill >= 1 ? 'full' : fill <= 0 ? 'empty' : 'playing' } } as object)}>
            <View style={{ height: line, borderRadius: radius.full, backgroundColor: `rgba(255,255,255,${Y.trackAlpha})`, overflow: 'hidden' }}>
              <View style={{ width: `${fill * 100}%`, height: line, borderRadius: radius.full, backgroundColor: neutral.white }} />
            </View>
            {k === nowAt ? <ProgressSpark dragging={drag !== null} moving={!paused} style={{ left: `${fill * 100}%` }} testID={`${testID}-spark`} /> : null}
          </View>
        );
      })}
    </View>
  );
}

/** The ring's colours: Fusion (indigo into teal) for new, grey for watched, coral for Live. */
export function yarnRingColors(state: YarnRingState): { top: string; bottom: string } {
  if (state === 'live') return { top: brand.pulse, bottom: brand.pulse };
  if (state === 'watched') return { top: neutral.borderGrey, bottom: neutral.borderGrey };
  return { top: fusion.indigo, bottom: fusion.teal };
}

export function YarnRing({ state, children, testID }: { state: YarnRingState; children: ReactNode; testID?: string }) {
  const c = yarnRingColors(state);
  return (
    <View
      style={{ borderRadius: radius.full, padding: Y.ringGap, borderWidth: Y.ring, borderTopColor: c.top, borderStartColor: c.top, borderBottomColor: c.bottom, borderEndColor: c.bottom }}
      testID={testID}
      {...({ dataSet: { ring: state } } as object)}
    >
      {children}
    </View>
  );
}
