/**
 * A call or a Live in the floating player (owner, 2026-12-23; rule "floating-player"): the call keeps going in the
 * small window while the person uses YuhShi. Its stage stays mounted, so the connection is never dropped; only the
 * picture is drawn here. The window carries what a call must always keep on screen: Mute, Leave and the time, and in
 * rooms who is speaking. Back to YuhShi opens the stage again where it was.
 */
import { useEffect, useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cinemaDark, iconSize, parts, space } from '@yuhshi/tokens';
import { FloatingPlayer, Icon, OnVideo, RailButton, Text, useKeyboardTop, useTheme, type FloatPlace } from '@yuhshi/ui';
import { useApp } from '../context';
import { useFloatFoot, useFloatPictureOk } from '../mini-player';
import { VideoTile } from '../screens/Now';

const F = parts.floating;
/** Calls are upright pictures. */
const CALL_ASPECT = 9 / 16;
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function CallWindow({ title, stream, src, soundOn, mirror = false, micOn, onMic, onLeave, onOpen, since, speaking = null, testID = 'call-window' }: {
  /** Read aloud for the window ("YuhGo with Ana"). */
  title: string;
  stream: MediaStream | null;
  /** The sample picture in the preview. */
  src?: string;
  soundOn: boolean;
  mirror?: boolean;
  /** Your microphone, where you send sound (not when you only watch a Live). */
  micOn?: boolean;
  onMic?: () => void;
  onLeave: () => void;
  onOpen: () => void;
  /** When the call started on this phone. */
  since: number;
  /** Who is speaking now, in rooms. */
  speaking?: string | null;
  testID?: string;
}) {
  const { w, prefs, setPrefs } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const keyboardTop = useKeyboardTop();
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const [shown, setShown] = useState(true);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    setShown(true);
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setShown(false), F.buttonsMs);
  };
  useEffect(() => {
    show();
    return () => void (hide.current && clearTimeout(hide.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const kept = prefs.floating?.upright;
  const place: FloatPlace = { side: kept?.side ?? 'end', down: kept?.down ?? 1 };
  const foot = useFloatFoot();
  // Over sign-in, money, PIN and security screens no picture floats: the call keeps its time, Mute and Leave only.
  const pictureOk = useFloatPictureOk();
  // The window's handle is on the side away from the screen's edge (`FloatingPlayer`); Leave takes the other.
  const handleRight = (place.side === 'start') !== (w.dir === 'rtl');
  const safe = { top: insets.top + space.xl, bottom: Math.max(foot, keyboardTop !== null ? screen.height - keyboardTop : 0, insets.bottom) };
  return (
    <FloatingPlayer
      aspect={CALL_ASPECT}
      screen={screen}
      safe={safe}
      width={kept?.width ?? null}
      place={place}
      rtl={w.dir === 'rtl'}
      shown={shown}
      onTap={show}
      // A call is never ended by a stray swipe: Leave is its own button, always on the window.
      onClose={show}
      onChange={(next) => void setPrefs({ floating: { ...(prefs.floating ?? {}), upright: { width: next.width, side: next.place.side, down: next.place.down } } })}
      label={title}
      handleLabel={w.t('float.handle')}
      biggerLabel={w.t('float.bigger')}
      smallerLabel={w.t('float.smaller')}
      testID={testID}
      buttons={
        <OnVideo>
          {/* The time, and who is speaking, always show. */}
          <View pointerEvents="none" style={{ position: 'absolute', top: space.xs, left: space.xs, right: space.xs, alignItems: 'center', gap: space.xxs }}>
            <View style={{ paddingHorizontal: space.sm, borderRadius: F.radius, backgroundColor: cinemaDark.glassStrong }}>
              <Text variant="meta.footnote" color={cinemaDark.ink} style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={w.t('float.callTime', { time: clock(Date.now() - since) })} testID={`${testID}-time`}>{clock(Date.now() - since)}</Text>
            </View>
            {speaking ? (
              <View style={{ paddingHorizontal: space.sm, borderRadius: F.radius, backgroundColor: cinemaDark.glassStrong, maxWidth: '100%' }}>
                <Text variant="meta.footnote" color={cinemaDark.ink} accessibilityLiveRegion="polite" testID={`${testID}-speaking`}>{w.t('float.speaking', { name: speaking })}</Text>
              </View>
            ) : null}
          </View>
          {/* Back to YuhShi and Mute come with a tap, in the middle. */}
          {shown ? (
            <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
              <RailButton icon="expand" size={iconSize.sm} accessibilityLabel={w.t('float.back')} onPress={onOpen} testID={`${testID}-open`} />
              {onMic ? <RailButton icon={micOn ? 'audio' : 'mic-off'} size={iconSize.sm} selected={!micOn} accessibilityLabel={w.t(micOn ? 'call.micOff' : 'call.micOn')} onPress={() => { show(); onMic(); }} testID={`${testID}-mic`} /> : null}
            </View>
          ) : null}
          {/* Leave never hides (a call's own rule): at the foot, on the side the resize handle is not. */}
          <View style={[{ position: 'absolute', bottom: space.xxs, borderRadius: F.radius, backgroundColor: colors.pulse.fill }, handleRight ? { left: space.xxs } : { right: space.xxs }]}>
            <RailButton icon="leave" size={iconSize.sm} accessibilityLabel={w.t('float.leave')} onPress={onLeave} testID={`${testID}-leave`} />
          </View>
        </OnVideo>
      }
    >
      {/* The sound carries on either way; only the picture is covered. */}
      <VideoTile stream={stream} src={src} muted={!soundOn} mirror={mirror} soft={false} label={title} testID={`${testID}-picture`} />
      {/* No picture yet, or a camera that is off: who it is, never a black window. */}
      {stream || src ? null : (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: space.xs, padding: space.sm, backgroundColor: cinemaDark.background }} testID={`${testID}-sound-only`}>
          {/* The buttons take the middle while they show. */}
          {shown ? null : <Icon name="audio" size={iconSize.md} color={cinemaDark.ink} />}
          {shown ? null : <Text variant="meta.footnote" color={cinemaDark.ink} style={{ textAlign: 'center' }}>{title}</Text>}
        </View>
      )}
      {pictureOk ? null : (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: cinemaDark.background }} accessibilityLabel={w.t('float.pictureHidden')} testID={`${testID}-covered`}>
          <Icon name="hide" size={iconSize.md} color={cinemaDark.ink} />
        </View>
      )}
    </FloatingPlayer>
  );
}
