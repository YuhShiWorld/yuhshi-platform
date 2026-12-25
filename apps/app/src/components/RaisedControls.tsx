/**
 * Sound and Play/Pause beside a video raised above a sheet (owner, 2026-12-25): sound on one side, Play/Pause on the
 * other, low beside the picture. Each stands in YuhShi's own orbit: round Sound it shows how loud it is, round
 * Play/Pause how far the video is, with the Orbit spark at its end. Sound off: the orbit empties. They keep their
 * sides in every language, like the controls circle.
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cinemaDark, iconSize, neutral, parts, radius, space } from '@yuhshi/tokens';
import { announcePlayback, Icon, move, OrbitRing, pressStyle, ProgressSpark, useReducedMotion, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { buzz } from '../haptics';
import { allowSound } from '../sound-first';
import { levelOf, usePlayerState, type Handle } from '../screens/watch-tools';

const SIZE = parts.controlsCircle.button;
const RING = parts.volume.ring - 1;
const TURN = 2 * Math.PI;

/** One round button in its orbit; `share` (0 to 1) is how much of the orbit is lit. */
function OrbitButton({ icon, label, share, moving = false, on, onPressIn, onPress, testID }: { icon: IconName; label: string; share: number; moving?: boolean; on: boolean; onPressIn?: () => void; onPress: () => void; testID: string }) {
  const reduced = useReducedMotion();
  const lit = useRef(new Animated.Value(share)).current;
  useEffect(() => {
    if (reduced) lit.setValue(share);
    else Animated.timing(lit, { toValue: share, ...move('in'), useNativeDriver: false }).start();
  }, [share, reduced, lit]);
  const r = SIZE / 2 - RING;
  const at = -Math.PI / 2 + TURN * share;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPressIn={onPressIn}
      onPress={onPress}
      testID={testID}
      {...({ dataSet: { on: on ? 'yes' : 'no' } } as object)}
      {...(Platform.OS === 'web' ? ({ title: label } as object) : {})}
      style={({ pressed }) => ({ width: SIZE, height: SIZE, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? cinemaDark.glassStrong : cinemaDark.glass, ...pressStyle(pressed, reduced) })}
    >
      <View pointerEvents="none" style={{ position: 'absolute', left: RING / 2, top: RING / 2, width: SIZE - RING, height: SIZE - RING, borderRadius: radius.full, borderWidth: RING, borderColor: cinemaDark.glassBorder }} />
      {share > 0 ? <OrbitRing size={SIZE} progress={lit} width={RING} /> : null}
      <Icon name={icon} color={neutral.white} size={iconSize.md} bold />
      {/* The spark rides the end of the orbit; none on an empty one. */}
      {share > 0 ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: SIZE / 2 + r * Math.cos(at), top: SIZE / 2 + r * Math.sin(at), width: 0, height: 0 }}>
          <ProgressSpark moving={moving} style={{ position: 'absolute', left: 0, top: 0, marginLeft: -parts.scrub.knob / 2, marginTop: -parts.scrub.knob / 2 }} />
        </View>
      ) : null}
    </Pressable>
  );
}

/** `centre`: the middle of the raised picture; `half`: half its width; `foot`: where the sheet starts; `width`: the screen. */
export function RaisedControls({ handle, centre, half, foot, width }: { handle: Handle; centre: number; half: number; foot: number; width: number }) {
  const { w, setPrefs } = useApp();
  const s = usePlayerState(handle);
  const p = handle.player;
  // The first tap of a visit gives a blocked video its sound by itself: what the finger saw decides, so it never goes off again.
  // A screen reader presses without a finger: then what is so now decides.
  const wasMuted = useRef<boolean | null>(null);
  const [, redraw] = useState(0);
  // Beside the picture, in the middle of a narrow side, never far from the picture on a wide one.
  const side = Math.min(centre - half, width - centre - half);
  const gap = Math.max(space.xs, Math.min(space.xl, (side - SIZE) / 2));
  // Low beside the picture; in the little room left while typing or choosing emoji, in the middle, below the clock.
  const over = useSafeAreaInsets().top;
  const top = foot - SIZE - Math.max(space.xs, Math.min(space.md, (foot - over - SIZE) / 2));
  const sound = () => {
    const on = wasMuted.current ?? s.muted;
    wasMuted.current = null;
    allowSound();
    // Back at the person's own level, as with M.
    p.muted = !on;
    void setPrefs({ videoMuted: !on });
    buzz(8);
    announcePlayback(w.t(on ? 'video.controls.soundOn' : 'video.controls.soundOff'));
    redraw((n) => n + 1);
  };
  const play = () => {
    if (s.playing) p.pause();
    else p.play();
    buzz(8);
    announcePlayback(w.t(s.playing ? 'video.announce.paused' : 'video.announce.playing'));
  };
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: foot, direction: 'ltr' }} testID="raised-controls">
      <View style={{ position: 'absolute', top, left: centre - half - gap - SIZE }}>
        <OrbitButton icon={s.playing ? 'pause' : 'play'} label={w.t(s.playing ? 'video.controls.pause' : 'video.controls.play')} share={s.length > 0 ? Math.min(1, s.time / s.length) : 0} moving={s.playing} on={s.playing} onPress={play} testID="raised-play" />
      </View>
      <View style={{ position: 'absolute', top, left: centre + half + gap }}>
        <OrbitButton icon={s.muted ? 'sound-off' : 'sound'} label={w.t(s.muted ? 'video.controls.turnSoundOn' : 'video.controls.turnSoundOff')} share={s.muted ? 0 : levelOf(p)} on={!s.muted} onPressIn={() => { wasMuted.current = s.muted; }} onPress={sound} testID="raised-sound" />
      </View>
    </View>
  );
}
