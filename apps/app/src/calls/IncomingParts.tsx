/**
 * How a YuhGo or G-YuhGo comes in (owner, 2026-12-25; registers/calls.v1.json incoming; `parts.incoming`): the banner
 * over the page in use, and what the full screen (IncomingFull) shares with it. Answer and Decline are always
 * the same size, each with its icon and word; a caller is a name, an @username and a flag, never a phone number.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { calls as CALLS, type CallAbout } from '@yuhshi/registers/calls';
import { borderWidth, brand, callColors, control, iconSize, parts, radius, space, touchTarget } from '@yuhshi/tokens';
import { Avatar, Button, Flag, Icon, KeyboardScroll, move, Text, threadHue, useReducedMotion, useSpacing, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';

const P = parts.incoming;
const fixed = { position: Platform.OS === 'web' ? ('fixed' as 'absolute') : ('absolute' as const), zIndex: 1100 };

/** Everything both looks show about the call that rings. */
export interface Coming {
  id: string;
  group: boolean;
  name: string;
  userId: string | null;
  username: string | null;
  country: string | null;
  /** What the caller speaks, in the reader's words; empty when they didn't say. */
  languages: string;
  /** In a G-YuhGo: with how many others. */
  line: string | null;
  about: CallAbout | null;
  weak: boolean;
  quiet: boolean;
  /** Another call is on: Answer ends it first. */
  ends: boolean;
}
export interface Doing {
  /** `camera`: with your picture, or with sound only. */
  onAnswer: (camera: boolean) => void;
  onDecline: () => void;
  onReply: () => void;
  onQuiet: () => void;
  busy: boolean;
}

/** Answer or Decline as a pill: the one control shape, in its own colour, the word always whole. */
function CallButton({ kind, label, onPress, disabled, testID }: { kind: 'answer' | 'decline'; label: string; onPress: () => void; disabled: boolean; testID: string }) {
  const { fontScale } = useWindowDimensions();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({ flexGrow: 1, flexShrink: 1, flexBasis: P.buttonMin * fontScale, minHeight: control.height, borderRadius: control.radius, backgroundColor: callColors[kind], flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.xs, opacity: disabled ? 0.6 : pressed ? 0.9 : 1 })}
    >
      <Icon name={kind === 'answer' ? 'call' : 'call-end'} size={iconSize.sm} color={callColors.ink} />
      <View style={{ flexShrink: 1 }}><Text variant="label.button" color={callColors.ink} align="center">{label}</Text></View>
    </Pressable>
  );
}
export function Notes({ c, center = false }: { c: Coming; center?: boolean }) {
  const { w } = useApp();
  const { colors } = useTheme();
  if (!c.about && !c.weak && !c.quiet) return null;
  const line = (icon: IconName, words: string, testID: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, justifyContent: center ? 'center' : 'flex-start' }} testID={testID}>
      <Icon name={icon} size={iconSize.sm} color={colors.text.secondary} />
      <Text variant="meta.footnote" tone="secondary" style={{ flexShrink: 1 }}>{words}</Text>
    </View>
  );
  return (
    <View style={{ gap: space.sm, alignItems: center ? 'center' : 'flex-start' }}>
      {c.about ? (
        <View style={{ borderRadius: parts.chip.radius, backgroundColor: colors.background.canvas, borderWidth: borderWidth.control, borderColor: colors.border.subtle, paddingHorizontal: space.md, paddingVertical: space.xxs }} testID="go-about">
          <Text variant="label.control">{w.t(`ring.about.${c.about}`)}</Text>
        </View>
      ) : null}
      {c.weak ? line('weak-connection', w.t('ring.weak'), 'go-weak') : null}
      {c.quiet ? line('sound-off', w.t('ring.silenced'), 'go-quiet') : null}
    </View>
  );
}

/** Over the page in use, which stays usable: it takes neither the keyboard's focus nor any touch beside it. */
export function BannerFrame({ children, foot, inCall, label, testID }: { children: ReactNode; /** The buttons: always whole on the screen, however long the words above are. */ foot?: ReactNode; inCall: boolean; label: string; testID: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const drop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return drop.setValue(1);
    Animated.timing(drop, { toValue: 1, ...move('in'), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [drop, reduced]);
  const desk = width >= P.deskFrom;
  const max = desk ? P.bannerDesk : P.banner;
  return (
    <View pointerEvents="box-none" style={{ ...(inCall ? { position: 'absolute', zIndex: 1100 } : fixed), top: 0, start: 0, end: 0, paddingTop: insets.top + space.sm, paddingHorizontal: Math.min(edge, space.md), alignItems: desk ? 'flex-end' : 'center' }}>
      <Animated.View
        role="alertdialog"
        aria-label={label}
        accessibilityLiveRegion="assertive"
        testID={testID}
        style={{ width: '100%', maxWidth: max, maxHeight: height - insets.top - insets.bottom - space.lg - (inCall ? 0 : parts.navBar.minHeight + space.lg), overflow: 'hidden', borderRadius: P.radius, borderWidth: borderWidth.control, borderColor: colors.border.control, backgroundColor: colors.background.card, boxShadow: '0px 12px 36px rgba(23, 25, 42, 0.28)', transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-space.xxxl * 2, 0] }) }], opacity: drop }}
      >
        <KeyboardScroll style={{ flexShrink: 1 }} contentContainerStyle={{ padding: space.md, gap: space.md }} showsVerticalScrollIndicator={false}>{children}</KeyboardScroll>
        {foot ? <View style={{ paddingHorizontal: space.md, paddingBottom: space.md, gap: space.md }}>{foot}</View> : null}
      </Animated.View>
    </View>
  );
}

export function IncomingBanner({ c, d, inCall, onFull }: { c: Coming; d: Doing; inCall: boolean; onFull: () => void }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const { compact } = useSpacing();
  const [more, setMore] = useState(c.weak);
  useEffect(() => {
    if (c.weak) setMore(true);
  }, [c.weak]);
  const said = w.t(c.group ? 'group.incoming' : 'go.incoming', { name: c.name });
  // With little room they go up with the words, which scroll, so Decline and Answer keep their place.
  const choices = more ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID="go-choices">
      <Button size="sm" variant="secondary" icon="yuh-chat" label={w.t('ring.reply')} onPress={d.onReply} disabled={d.busy} testID="go-reply" />
      <Button size="sm" variant="secondary" icon={c.weak ? 'video' : 'camera-off'} label={w.t(c.weak ? 'call.camera' : 'ring.soundOnly')} onPress={() => d.onAnswer(c.weak)} disabled={d.busy} testID="go-other-way" />
      {c.quiet ? null : <Button size="sm" variant="secondary" icon="sound-off" label={w.t('ring.silence')} onPress={d.onQuiet} testID="go-silence" />}
    </View>
  ) : null;
  return (
    <BannerFrame inCall={inCall} label={said} testID="go-incoming" foot={(
      <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <CallButton kind="decline" label={w.t('go.decline')} onPress={d.onDecline} disabled={d.busy} testID="go-decline" />
          <CallButton kind="answer" label={w.t(c.ends ? 'ring.endAnswer' : c.weak ? 'ring.answerSound' : 'go.answer')} onPress={() => d.onAnswer(!c.weak)} disabled={d.busy} testID="go-answer" />
        </View>
        {compact ? null : choices}
      </>
    )}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${said}. ${w.t('ring.open')}`} onPress={onFull} testID="go-full" style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touchTarget.min }}>
          {compact ? null : <View aria-hidden>
            <Avatar name={c.name} size={56} hue={threadHue(c.userId ?? undefined)} />
            <View style={{ position: 'absolute', end: -space.xs, bottom: -space.xs, borderRadius: radius.full, backgroundColor: colors.background.card, padding: space.xxs }}><Icon name={c.group ? 'g-yuh-go' : 'yuh-go'} size={iconSize.sm} color={colors.text.primary} /></View>
          </View>}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Text variant="heading.card" style={{ flexShrink: 1 }} numberOfLines={3} testID="go-name">{c.name}</Text>
              {c.country ? <Flag code={c.country} size={iconSize.sm} /> : null}
            </View>
            <Text variant="body.secondary" tone="secondary">{c.line ?? w.t('ring.video')}</Text>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={w.t('ring.more')} aria-expanded={more} accessibilityState={{ expanded: more }} onPress={() => setMore((v) => !v)} testID="go-more" style={{ width: touchTarget.min, height: touchTarget.min, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={more ? 'collapse' : 'expand'} color={colors.text.primary} />
        </Pressable>
      </View>
      <Notes c={c} />
      {compact ? choices : null}
    </BannerFrame>
  );
}

/** Easier to notice: a slow light round the edge, never faster than once in `glowMs`; a still edge with reduced motion. */
export function Glow() {
  const reduced = useReducedMotion();
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const half = { duration: CALLS.incoming.notice.glowMs / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== 'web' };
    const loop = Animated.loop(Animated.sequence([Animated.timing(a, { toValue: 0.25, ...half }), Animated.timing(a, { toValue: 1, ...half })]));
    loop.start();
    return () => loop.stop();
  }, [a, reduced]);
  return <Animated.View aria-hidden pointerEvents="none" testID="go-glow" style={{ ...fixed, zIndex: 1099, top: 0, bottom: 0, left: 0, right: 0, borderWidth: P.glow, borderColor: brand.horizon, opacity: a }} />;
}
