/**
 * Preview only: YuhShi's message signs (owner, 2026-12-23: "Use a unique style to indicate message sent, received,
 * unread and read. Typing or recording"). The bridge: the left dot is you, the right dot is them. Each state has its own
 * shape as well as its colour, and is always read aloud in words.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { fusion, radius, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Icon, SPARK_PATH, Text, threadHue, useReducedMotion, useTheme, type IconName } from '@yuhshi/ui';
import { AppSheet } from '../components/AppSheet';
import { Section } from '../components/Chrome';

export type SignState = 'waiting' | 'sent' | 'received' | 'read' | 'failed';
export const SIGN_WORDS: Record<SignState, [string, string]> = {
  waiting: ['Waiting', 'On your phone. It goes when you’re online'],
  sent: ['Sent', 'It left your phone'],
  received: ['Received', 'It’s on their phone, not opened yet'],
  read: ['Read', 'You’ve met in the middle'],
  failed: ['Not sent', 'Tap to try again'],
};

function useLoop(on: boolean, ms: number) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!on) { v.setValue(0); return undefined; }
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }));
    a.start();
    return () => a.stop();
  }, [on, ms, v]);
  return v;
}

/** The bridge itself. */
export function Bridge({ state, hue, size = 30, silent = false }: { state: SignState; hue?: string; size?: number; silent?: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const wait = useLoop(state === 'waiting' && !reduced, 1400);
  const lit = useRef(new Animated.Value(1)).current;
  const was = useRef(state);
  useEffect(() => {
    if (was.current === state) return;
    was.current = state;
    if (reduced) return;
    lit.setValue(0.7);
    Animated.timing(lit, { toValue: 1, duration: 200, useNativeDriver: Platform.OS !== 'web' }).start();
  }, [state, reduced, lit]);
  const me = state === 'failed' ? colors.state.error.text : colors.brand.text;
  const quiet = colors.text.secondary;
  const id = useRef(`br${Math.random().toString(36).slice(2, 8)}`).current;
  const read = state === 'read';
  return (
    <Animated.View accessible={!silent} accessibilityRole="image" accessibilityLabel={SIGN_WORDS[state][0]} aria-hidden={silent} testID={`sign-${state}`} style={{ width: size, height: size * 0.7, opacity: state === 'waiting' ? wait.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.4, 1] }) : 1, transform: [{ scale: lit }] }}>
      <Svg width={size} height={size * 0.7} viewBox="0 -3 30 21">
        <Defs><LinearGradient id={id} x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={fusion.indigo} /><Stop offset="0.5" stopColor={fusion.violet} /><Stop offset="1" stopColor={fusion.teal} /></LinearGradient></Defs>
        {state === 'waiting' ? <Circle cx={5} cy={14} r={2.6} fill="none" stroke={quiet} strokeWidth={1.6} /> : <Circle cx={5} cy={14} r={3.4} fill={me} />}
        {state === 'sent' ? <Path d="M6.6 10.2 Q9 7 12 6" fill="none" stroke={me} strokeWidth={1.8} strokeLinecap="round" /> : null}
        {state === 'failed' ? <Path d="M6.6 10.2 Q9 7 12 6 M18 6 Q21 7 23.4 10.2" fill="none" stroke={me} strokeWidth={1.8} strokeLinecap="round" /> : null}
        {state === 'received' || read ? <Path d="M6.4 10.4 Q15 1.6 23.6 10.4" fill="none" stroke={read ? `url(#${id})` : me} strokeWidth={read ? 2.6 : 1.8} strokeLinecap="round" /> : null}
        {state === 'waiting' ? null : <Circle cx={25} cy={14} r={read ? 3.4 : 2.7} fill={read ? (hue ?? fusion.teal) : 'none'} stroke={read ? 'none' : quiet} strokeWidth={1.5} />}
        {read ? <Path d={SPARK_PATH} fill={hue ?? fusion.teal} stroke={colors.background.canvas} strokeWidth={0.8} transform="translate(8.4 -2.6) scale(1.32)" /> : null}
      </Svg>
    </Animated.View>
  );
}

/** Something new to read: YuhShi's spark, never a number. */
export function NewSpark({ size = 16, color }: { size?: number; color?: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const v = useLoop(!reduced, 2400);
  return (
    <Animated.View accessible accessibilityLabel="New" testID="sign-new" style={{ width: size, height: size, transform: [{ scale: v.interpolate({ inputRange: [0, 0.15, 0.3, 1], outputRange: [1, 1.22, 1, 1] }) }] }}>
      <Svg width={size} height={size} viewBox="0 0 10 10"><Path d={SPARK_PATH} fill={color ?? colors.brand.bright} /></Svg>
    </Animated.View>
  );
}

export type Doing = 'writing' | 'video' | 'sticker' | 'photo';
export const DOING: Record<Doing, { words: string; icon: IconName }> = {
  writing: { words: 'is writing', icon: 'edit' },
  video: { words: 'is recording a video', icon: 'video' },
  sticker: { words: 'is choosing a sticker', icon: 'emoji' },
  photo: { words: 'is adding a photo', icon: 'photo' },
};

/** What they are doing now: a spark travels round their picture (coral while they record), with the words beside it. */
export function DoingNow({ name, id, doing, small = false }: { name: string; id: string; doing: Doing; small?: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const turn = useLoop(!reduced, 1600);
  const color = doing === 'video' ? colors.pulse.bright : threadHue(id);
  const d = small ? 34 : 44;
  const first = name.split(' ')[0];
  if (small)
    return (
      <View accessible accessibilityLabel={`${first} ${DOING[doing].words}`} testID={`doing-${doing}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <NewSpark size={12} color={color} />
        <Text variant="body.secondary" numberOfLines={1} color={doing === 'video' ? colors.pulse.text : undefined} style={{ flexShrink: 1, fontWeight: '600' }}>{DOING[doing].words.replace('is ', '').replace(/^./, (x) => x.toUpperCase())}</Text>
      </View>
    );
  return (
    <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`${first} ${DOING[doing].words}`} testID={`doing-${doing}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <View style={{ width: d, height: d, alignItems: 'center', justifyContent: 'center' }}>
        <Avatar name={name} size={small ? 24 : 32} hue={threadHue(id)} />
        <Animated.View style={{ position: 'absolute', width: d, height: d, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }}>
          <Svg width={d} height={d} viewBox="0 0 44 44">
            <Path d="M22 3 A19 19 0 1 0 41 22" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" opacity={0.45} />
            <Path d={SPARK_PATH} fill={color} transform="translate(29 2.5) scale(1.2)" />
          </Svg>
        </Animated.View>
      </View>
      <Icon name={DOING[doing].icon} size={16} color={colors.text.secondary} />
      <Text variant="body.secondary" tone="secondary" style={{ flexShrink: 1 }}>{`${first} ${DOING[doing].words}`}</Text>
    </View>
  );
}

function Line({ left, title, detail }: { left: ReactNode; title: string; detail: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md }}>
      <View style={{ width: 48, alignItems: 'center' }}>{left}</View>
      <View style={{ flex: 1, minWidth: 0 }}><Text variant="body.primary" style={{ fontWeight: '600' }}>{title}</Text><Text variant="body.secondary" tone="secondary">{detail}</Text></View>
    </View>
  );
}

function Toggle({ on, set, title, detail, testID }: { on: boolean; set: (x: boolean) => void; title: string; detail: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="switch" aria-checked={on} accessibilityState={{ checked: on }} accessibilityLabel={title} onPress={() => set(!on)} testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, minHeight: touchTarget.comfortable }}>
      <View style={{ flex: 1, minWidth: 0 }}><Text variant="body.primary" style={{ fontWeight: '600' }}>{title}</Text><Text variant="body.secondary" tone="secondary">{detail}</Text></View>
      <View style={{ width: 48, height: 28, borderRadius: radius.full, padding: 3, backgroundColor: on ? colors.brand.fill : colors.border.control, alignItems: on ? 'flex-end' : 'flex-start' }}><View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF' }} /></View>
    </Pressable>
  );
}

/** What each sign means, and who sees yours. Opened by tapping any sign. */
export function SignsSheet({ open, onClose, name, id, share, setShare }: { open: boolean; onClose: () => void; name: string; id: string; share: { read: boolean; doing: boolean }; setShare: (s: { read: boolean; doing: boolean }) => void }) {
  return (
    <AppSheet open={open} title="Message signs" onClose={onClose} testID="signs-sheet">
      <Section title="You and them" hint="The left dot is you, the right dot is them">
        {(['waiting', 'sent', 'received', 'read', 'failed'] as const).map((s) => <Line key={s} left={<Bridge state={s} size={44} silent hue={threadHue(id)} />} title={SIGN_WORDS[s][0]} detail={SIGN_WORDS[s][1]} />)}
        <Line left={<NewSpark size={22} />} title="New" detail="Something you haven’t read" />
      </Section>
      <Section title="Right now">
        {(Object.keys(DOING) as Doing[]).map((k) => <View key={k} style={{ padding: space.md }}><DoingNow name={name} id={id} doing={k} /></View>)}
      </Section>
      <Section title="Your choice" hint="It works both ways: turn one off and you don’t see theirs">
        <Toggle on={share.read} set={(read) => setShare({ ...share, read })} title="Show when I’ve read" detail="Off: your messages stop at Received" testID="share-read" />
        <Toggle on={share.doing} set={(doing) => setShare({ ...share, doing })} title="Show when I’m writing or recording" detail="Never what you write, only that you are" testID="share-doing" />
      </Section>
    </AppSheet>
  );
}
