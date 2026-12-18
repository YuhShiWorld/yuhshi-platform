/**
 * The volume ring (owner, 2026-12-11: "make the volume a circular ring round the middle enclosing the pause play
 * button, starting from bottom with 0 round to bottom again with 100"). A dial you drag directly, like a slider, so it
 * is not a swipe: the level follows the finger's angle round Play and Pause.
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, PanResponder, Platform, View } from 'react-native';
import { cinemaDark, neutral, parts, radius, space, stage } from '@yuhshi/tokens';
import { Icon, OrbitRing } from '@yuhshi/ui';
import { buzz } from '../haptics';

/** Where a point sits round the ring, from 0 at the bottom, clockwise, to 1 at the bottom again. */
export function ringLevel(dx: number, dy: number): number {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (((deg - 90) % 360) + 360) % 360 / 360;
}

/** A drag never jumps across the bottom: from near full it stays full, from near silent it stays silent. */
export function ringFollow(before: number, now: number): number {
  if (now - before > 0.5) return 0;
  if (before - now > 0.5) return 1;
  return now;
}

/** A level near a mark (25, 50, 75) settles on it, so the marks are easy to hit. */
export function ringSnap(v: number): number {
  const V = parts.volume;
  const near = (V.levels as readonly number[]).find((m) => Math.abs(m - v) <= V.snap);
  return near ?? v;
}

/** The next level up or down: 0, 25, 50, 75, 100 (keyboards, TVs and screen readers). */
export function ringStep(v: number, up: boolean): number {
  const all: number[] = [0, ...parts.volume.levels, 1];
  return up ? (all.find((m) => m > v + 0.001) ?? 1) : ([...all].reverse().find((m) => m < v - 0.001) ?? 0);
}

/** The ring's sizes round a centre button `centre` points across. */
export function ringSizes(centre: number) {
  const V = parts.volume;
  const mid = centre / 2 + V.gap + V.ring / 2;
  return { mid, touch: centre / 2 + V.reach, inner: centre / 2 };
}

/**
 * Touch or drag anywhere on the band round the centre button; the wheel over it and Up and Down while it has focus
 * also change it (computers and TVs); screen readers adjust it. `onSet` gets each new level and returns the level now;
 * `onEnd` gets the settled level once the finger lets go.
 */
export function VolumeRing({ centre, level, label, valueText, mark = false, onSet, onEnd, onUse, testID }: {
  centre: number;
  /** The speaker under the ring, where 0 and 100 meet, so it reads as volume at a glance. */
  mark?: boolean;
  level: number;
  label: string;
  valueText: string;
  onSet: (v: number) => number;
  onEnd: (v: number) => void;
  onUse?: () => void;
  testID: string;
}) {
  const V = parts.volume;
  const cinema = cinemaDark;
  const { mid, touch, inner } = ringSizes(centre);
  const box = touch * 2;
  const fill = useRef(new Animated.Value(level)).current;
  const [shown, setShown] = useState(level);
  // `ox`, `oy`: the ring's top-left on the page, taken when a touch starts (a drag can wander off the ring).
  const st = useRef({ last: level, on: false, ox: 0, oy: 0 });
  useEffect(() => {
    if (st.current.on) return;
    fill.setValue(level);
    setShown(level);
    st.current.last = level;
  }, [level, fill]);

  const put = (v: number) => {
    const before = st.current.last;
    const now = onSet(Math.max(0, Math.min(1, v)));
    // A light tick on reaching a mark.
    if (now !== before && (parts.volume.levels as readonly number[]).includes(now)) buzz(8);
    st.current.last = now;
    fill.setValue(now);
    setShown(now);
    onUse?.();
    return now;
  };
  const at = (x: number, y: number) => ({ dx: x - touch, dy: y - touch, d: Math.hypot(x - touch, y - touch) });
  const responder = PanResponder.create({
    // Only the band round the centre: Play and Pause keep their own tap, and the corners of the square do nothing.
    onStartShouldSetPanResponder: (e) => {
      const { d } = at(e.nativeEvent.locationX, e.nativeEvent.locationY);
      return d >= inner && d <= touch;
    },
    onMoveShouldSetPanResponder: () => false,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e) => {
      const n = e.nativeEvent;
      const { dx, dy } = at(n.locationX, n.locationY);
      st.current.ox = n.pageX - n.locationX;
      st.current.oy = n.pageY - n.locationY;
      st.current.on = true;
      put(ringSnap(ringLevel(dx, dy)));
    },
    onPanResponderMove: (e) => {
      const { dx, dy, d } = at(e.nativeEvent.pageX - st.current.ox, e.nativeEvent.pageY - st.current.oy);
      // Too near the middle the angle swings wildly; the level stays where it was.
      if (d < inner / 2) return;
      put(ringSnap(ringFollow(st.current.last, ringLevel(dx, dy))));
    },
    onPanResponderRelease: () => {
      st.current.on = false;
      onEnd(st.current.last);
    },
    onPanResponderTerminate: () => {
      st.current.on = false;
      onEnd(st.current.last);
    },
  });

  // Computers and TVs: the wheel over the ring, and Up and Down while it has focus.
  const ref = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      onEnd(put(st.current.last + (e.deltaY < 0 ? V.wheelStep : -V.wheelStep)));
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      e.stopPropagation();
      onEnd(put(ringStep(st.current.last, e.key === 'ArrowUp')));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('keydown', key);
    };
  });

  const angle = ((90 + shown * 360) * Math.PI) / 180;
  const kx = touch + mid * Math.cos(angle);
  const ky = touch + mid * Math.sin(angle);
  const orbit = (mid + V.ring / 2) * 2 + V.ring;
  const web = Platform.OS === 'web';
  const markY = touch + mid + V.knob / 2 + space.xxs;
  return (
    <View
      ref={ref}
      {...responder.panHandlers}
      focusable
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(shown * 100), text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onEnd(put(ringStep(st.current.last, e.nativeEvent.actionName === 'increment')))}
      testID={testID}
      style={[{ width: box, height: box, borderRadius: radius.full }, web ? ({ touchAction: 'none', cursor: 'pointer', outlineOffset: -(touch - mid - V.knob) } as object) : null]}
    >
      {/* The track: a faint full circle with a dark halo, so the ring reads on bright and dark pictures alike. */}
      <View
        pointerEvents="none"
        style={[
          { position: 'absolute', left: touch - mid - V.ring / 2, top: touch - mid - V.ring / 2, width: (mid + V.ring / 2) * 2, height: (mid + V.ring / 2) * 2, borderRadius: radius.full, borderWidth: V.ring, borderColor: cinema.glassBorder },
          web ? ({ boxShadow: `0 0 0 1px ${cinema.halo}, inset 0 0 0 1px ${cinema.halo}` } as object) : null,
        ]}
      />
      {/* The level: the YuhShi orbit, from the bottom, clockwise. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: touch - orbit / 2, top: touch - orbit / 2, width: orbit, height: orbit }} testID={`${testID}-level`}>
        <OrbitRing size={orbit} progress={fill} width={V.ring} from="bottom" />
      </View>
      {/* The levels 25, 50 and 75: small marks on the track, filled white once the level has passed them. */}
      {V.levels.map((m) => {
        const a = ((90 + m * 360) * Math.PI) / 180;
        return (
          <View
            key={m}
            pointerEvents="none"
            style={[
              { position: 'absolute', left: touch + mid * Math.cos(a) - V.tick / 2, top: touch + mid * Math.sin(a) - V.tick / 2, width: V.tick, height: V.tick, borderRadius: radius.full, backgroundColor: shown >= m ? neutral.white : cinema.glassBorder },
              web ? ({ boxShadow: `0 0 0 1px ${cinema.halo}` } as object) : null,
            ]}
            testID={`${testID}-level-${Math.round(m * 100)}`}
          />
        );
      })}
      {/* What the ring is (owner, 2026-12-11: "now it is just like a design"): the speaker where 0 and 100 meet. */}
      {mark ? (
        <View
          pointerEvents="none"
          style={[{ position: 'absolute', left: touch - V.mark / 2, top: markY, width: V.mark, height: V.mark }, web ? ({ filter: `drop-shadow(0 0 2px ${cinema.halo})` } as object) : null]}
          testID={`${testID}-mark`}
        >
          <Icon name={shown === 0 ? 'sound-off' : 'sound'} color={neutral.white} size={V.mark} />
        </View>
      ) : null}
      {/* The knob at the level. */}
      <View
        pointerEvents="none"
        style={[
          { position: 'absolute', left: kx - V.knob / 2, top: ky - V.knob / 2, width: V.knob, height: V.knob, borderRadius: radius.full, backgroundColor: neutral.white },
          web ? ({ boxShadow: `0 0 0 1px ${cinema.halo}, 0 1px 6px ${cinema.halo}` } as object) : { shadowColor: stage.night, shadowOpacity: 0.6, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 4 },
        ]}
      />
    </View>
  );
}
