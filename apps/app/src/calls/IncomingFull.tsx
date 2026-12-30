/**
 * A call coming in on the whole screen (owner, 2026-12-25; registers/calls.v1.json incoming): opened from the banner,
 * and on a locked phone (`locked`, the phone builds), where it is answered by swiping up. It loads only when it shows.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Modal, PanResponder, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderWidth, brand, callColors, control, iconSize, neutral, parts, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Button, Flag, gestureEnd, handleText, Icon, KeyboardRoom, KeyboardScroll, move, Text, threadHue, useInputKind, useReducedMotion, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';
import { VideoTile } from './VideoTile';
import { Glow, Notes, type Coming, type Doing } from './IncomingParts';
import { useCallMedia } from './use-media';

const P = parts.incoming;
const corner = { width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center' } as const;

/** YuhShi's orbit round the picture: three rings, each with a spark in a colour of the logo; still with reduced motion, on Lite and once silenced. */
function Orbit({ still, short, children }: { still: boolean; short: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const a = Animated.loop(Animated.timing(turn, { toValue: 1, duration: P.turnMs, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [still, turn]);
  const rings = short ? [] : P.orbits;
  const size = short ? P.pictureShort : rings.at(-1)!;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', maxWidth: '100%' }}>
      {rings.map((r, i) => (
        <Animated.View key={r} aria-hidden pointerEvents="none" style={{ position: 'absolute', width: r, height: r, borderRadius: r / 2, borderWidth: 1.5, borderColor: colors.border.subtle, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: [`${i * 130}deg`, `${i * 130 + 360}deg`] }) }] }}>
          <View style={{ position: 'absolute', top: -P.spark / 2, left: r / 2 - P.spark / 2, width: P.spark, height: P.spark, borderRadius: P.spark / 2, backgroundColor: [brand.human, brand.horizon, brand.pulse][i] }} />
        </Animated.View>
      ))}
      {children}
    </View>
  );
}

/** Your own picture while you hold: the camera is on only then, and nothing of it is sent. */
function Myself({ width }: { width: number }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { local } = useCallMedia({ on: true, need: 'look', height: 360 });
  return (
    <View style={{ width, height: Math.round(width * 1.25), borderRadius: P.radius, overflow: 'hidden', backgroundColor: neutral.deepUniverse, borderWidth: borderWidth.control, borderColor: colors.border.control }} testID="go-myself">
      {local ? <VideoTile stream={local} muted mirror soft={false} label={w.t('now.yourPicture')} testID="go-myself-picture" /> : null}
    </View>
  );
}

/** The three round buttons fit side by side at any width and text size. */
function useActionSize(): number {
  return useSpacing().compact ? touchTarget.min : P.action;
}

function Round({ kind, label, hint, icon, onPress, disabled, testID, children }: { kind: 'answer' | 'decline' | 'plain'; label: string; hint?: string; icon: IconName; onPress: () => void; disabled: boolean; testID: string; children?: ReactNode }) {
  const { colors } = useTheme();
  const size = useActionSize();
  const plain = kind === 'plain';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} {...(hint ? { accessibilityHint: hint } : {})} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} testID={testID} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space.sm }}>
      {children ?? (
        <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.6 : 1, backgroundColor: plain ? colors.background.card : callColors[kind], borderWidth: plain ? borderWidth.control : 0, borderColor: colors.border.control }}>
          <Icon name={icon} size={iconSize.md} color={plain ? colors.text.primary : callColors.ink} />
        </View>
      )}
      <Text variant="label.control" align="center">{label}</Text>
    </Pressable>
  );
}

/**
 * Answer by swiping up: a pocket can't. A press does nothing by touch or mouse, but a keyboard and a screen reader
 * answer with one, since they mean it.
 */
function SwipeAnswer({ word, onAnswer, disabled, still }: { word: string; onAnswer: () => void; disabled: boolean; still: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const size = useActionSize();
  const y = useRef(new Animated.Value(0)).current;
  const [far, setFar] = useState(false);
  const go = useRef(onAnswer);
  go.current = onAnswer;
  const pan = useMemo(() => {
    const done = (dy: number, vy: number) => gestureEnd({ delta: -dy, velocity: -vy, size: P.swipe * 2 }) === 'complete' && -dy > 0;
    const back = () => {
      setFar(false);
      Animated.timing(y, { toValue: 0, ...move('out'), useNativeDriver: Platform.OS !== 'web' }).start();
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        y.setValue(Math.max(-P.swipe, Math.min(0, g.dy)));
        setFar(done(g.dy, 0));
      },
      onPanResponderRelease: (_e, g) => (done(g.dy, g.vy) ? go.current() : back()),
      onPanResponderTerminate: back,
    });
  }, [y]);
  const press = (e: unknown) => {
    // A key or a screen reader's own press: the browser counts no clicks for them.
    if (Platform.OS !== 'web' || (e as { nativeEvent?: { detail?: number } } | null)?.nativeEvent?.detail === 0) go.current();
  };
  return (
    <View style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: space.sm }}>
      <View aria-hidden pointerEvents="none" style={{ position: 'absolute', top: -iconSize.md - space.xs, transform: [{ rotate: '180deg' }], opacity: still ? 0.7 : 1 }}><Icon name="expand" color={colors.text.secondary} /></View>
      <Animated.View {...(disabled ? {} : pan.panHandlers)} style={[{ transform: [{ translateY: y }] }, Platform.OS === 'web' ? ({ touchAction: 'none', cursor: 'grab' } as object) : null]}>
        <View role="button" accessible tabIndex={0} aria-label={word} aria-disabled={disabled} accessibilityActions={[{ name: 'activate' }]} onAccessibilityAction={() => go.current()} {...({ onClick: press, onKeyDown: (e: { key?: string; preventDefault?: () => void }) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); go.current(); } } } as object)} testID="go-swipe" style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: callColors.answer }}>
          <Icon name="call" size={iconSize.md} color={callColors.ink} />
        </View>
      </Animated.View>
      <Text variant="label.control" align="center" aria-hidden>{w.t(far ? 'ring.let' : 'ring.swipe')}</Text>
    </View>
  );
}

/** The full screen. `locked`: over a locked phone (the phone builds), where names can be hidden and Answer is a swipe. */
export function IncomingFull({ c, d, glow = false, locked = false, names = true, onSmall }: { c: Coming; d: Doing; glow?: boolean; locked?: boolean; names?: boolean; onSmall?: () => void }) {
  const { w, lite } = useApp();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { edge, compact } = useSpacing();
  const { height, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [camera, setCamera] = useState(!c.weak);
  const [look, setLook] = useState(false);
  const { keyboard } = useInputKind();
  useEffect(() => {
    if (c.weak) setCamera(false);
  }, [c.weak]);
  // A long name takes up to three lines: the orbit gives way, so the buttons under it stay whole.
  const long = locked && c.name.length > 24 && height < P.shortBelow + 220;
  const short = long || height < P.shortBelow + (locked ? iconSize.md + space.lg : 0) || fontScale > 1.3 || compact;
  const still = reduced || lite || c.quiet;
  const word = w.t(c.ends ? 'ring.endAnswer' : camera ? 'go.answer' : 'ring.answerSound');
  const shown = names || !locked;
  const under = c.username ? handleText(c.username) : null;
  return (
    <Modal visible transparent={false} animationType={reduced ? 'none' : 'fade'} onRequestClose={onSmall ?? d.onDecline} statusBarTranslucent>
      <KeyboardRoom role="dialog" aria-modal aria-label={shown ? w.t(c.group ? 'group.incoming' : 'go.incoming', { name: c.name }) : w.t('notice.ring.someone')} testID="go-incoming-full" style={{ flex: 1, backgroundColor: colors.background.main, paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg, paddingHorizontal: edge }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: touchTarget.min }}>
          {onSmall ? <Pressable accessibilityRole="button" accessibilityLabel={w.t('ring.small')} onPress={onSmall} testID="go-small" style={corner}><Icon name="expand" color={colors.text.primary} /></Pressable> : <View />}
          {c.quiet ? null : <Pressable accessibilityRole="button" accessibilityLabel={w.t('ring.silence')} onPress={d.onQuiet} testID="go-full-silence" style={corner}><Icon name="sound-off" color={colors.text.primary} /></Pressable>}
        </View>
        <KeyboardScroll style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'space-evenly', gap: space.md, paddingBottom: space.md }} showsVerticalScrollIndicator={false}>
          <View style={{ alignItems: 'center', gap: space.sm, width: '100%', maxWidth: P.actionsMax }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Icon name={c.group ? 'g-yuh-go' : 'yuh-go'} size={iconSize.sm} color={colors.text.secondary} />
              <Text variant="label.control" tone="secondary">{c.group ? 'G-YuhGo' : 'YuhGo'}</Text>
            </View>
            <Text variant={compact ? 'heading.card' : 'heading.screen'} align="center" testID="go-full-name">{shown ? c.name : w.t('notice.ring.someone')}</Text>
            {shown ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  {c.country ? <Flag code={c.country} size={iconSize.sm} /> : null}
                  {under ? <Text variant="body.primary" tone="secondary" style={{ flexShrink: 1 }}>{under}</Text> : null}
                </View>
                {c.line ? <Text variant="body.secondary" tone="secondary" align="center">{c.line}</Text> : null}
                {c.languages ? <Text variant="body.secondary" tone="secondary" align="center" testID="go-languages">{w.t('ring.speaks', { languages: c.languages })}</Text> : null}
              </>
            ) : null}
            <Notes c={shown ? c : { ...c, about: null }} center />
          </View>
          <Orbit still={still} short={short}>
            {look ? <Myself width={short ? P.pictureShort : P.picture} /> : (
              <View aria-hidden style={{ transform: [{ scale: (short ? P.pictureShort : P.picture) / 128 }] }}><Avatar name={shown ? c.name : 'YuhShi'} size={128} hue={shown ? threadHue(c.userId ?? undefined) : brand.spirit} /></View>
            )}
          </Orbit>
          {look ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{w.t('ring.looking')}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.sm }}>
            <Button size="sm" variant="secondary" icon={camera ? 'video' : 'camera-off'} label={w.t(camera ? 'ring.cameraOn' : 'ring.cameraOff')} accessibilityHint={w.t('ring.cameraHint')} onPress={() => setCamera((v) => !v)} testID="go-camera" />
            <Hold label={w.t('ring.look')} on={look} set={setLook} press={keyboard} />
          </View>
        </KeyboardScroll>
        <View style={{ flexDirection: 'row', alignSelf: 'center', width: '100%', maxWidth: P.actionsMax, alignItems: 'flex-start', gap: space.sm, paddingTop: locked ? iconSize.md + space.sm : space.sm }} testID="go-actions">
          <Round kind="decline" icon="call-end" label={w.t('go.decline')} onPress={d.onDecline} disabled={d.busy} testID="go-full-decline" />
          {locked ? <SwipeAnswer word={word} onAnswer={() => d.onAnswer(camera)} disabled={d.busy} still={still} /> : <Round kind="answer" icon="call" label={word} onPress={() => d.onAnswer(camera)} disabled={d.busy} testID="go-full-answer" />}
          <Round kind="plain" icon="yuh-chat" label={w.t('ring.reply')} onPress={d.onReply} disabled={d.busy} testID="go-full-reply" />
        </View>
        {glow ? <Glow /> : null}
      </KeyboardRoom>
    </Modal>
  );
}

/** Held, it shows you your picture; with a keyboard or a screen reader a press turns it on and off. */
function Hold({ label, on, set, press }: { label: string; on: boolean; set: (v: boolean) => void; press: boolean }) {
  const held = useRef(false);
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      onPressIn={() => {
        if (press) return;
        held.current = true;
        set(true);
      }}
      onPressOut={() => {
        if (!held.current) return;
        held.current = false;
        set(false);
      }}
      delayLongPress={60_000}
      onLongPress={() => undefined}
      onPress={() => {
        if (press) set(!on);
      }}
      onAccessibilityTap={() => set(!on)}
      testID="go-look"
      style={[{ minHeight: control.heightSmall, borderRadius: control.radius, borderWidth: control.borderWidth, borderColor: colors.border.control, paddingHorizontal: control.buttonPaddingInlineSmall, flexDirection: 'row', alignItems: 'center', gap: space.xs }, Platform.OS === 'web' ? ({ userSelect: 'none', touchAction: 'none' } as object) : null]}
    >
      <Icon name="show" size={control.buttonIconSmall} color={colors.text.primary} />
      <Text variant="label.buttonSmall">{label}</Text>
    </Pressable>
  );
}
