/**
 * The maintenance page in the app, the same design as yuhshi.com's (apps/edge/src/closed.ts): the logo, YuhShi's bridge being
 * crossed, why, about when it is back, and that what someone made is safe. Get help now works here without a connection.
 */
import { part } from '../part';
import { Suspense, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import type { WordKey } from '@yuhshi/i18n';
import { backState, type Maintenance } from '@yuhshi/registers/maintenance';
import { fusion, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Card, KeyboardScroll, Logo, ProgressSpark, Text, useReducedMotion, useSpacing, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { askClosed, isClosed, noticeOf, putAway, useClosed, useMinute } from '../maintenance';
import { openOutside } from '../outside';

const GetHelp = part('Help.GetHelpContent', () => import('../screens/Help').then((m) => m.GetHelpContent));
const ARC = 'M30 92C70 10 210 10 250 92';
const STAR = 'M0-11C1.6-3.4 3.4-1.6 11 0C3.4 1.6 1.6 3.4 0 11C-1.6 3.4-3.4 1.6-11 0C-3.4-1.6-1.6-3.4 0-11Z';
/** A point on the bridge, 0 to 1 across. */
const on = (t: number) => {
  const b = (a: number, c: number, d: number, e: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * c + 3 * (1 - t) * t * t * d + t ** 3 * e;
  return [b(30, 70, 210, 250), b(92, 10, 10, 92)] as const;
};

function Crossing() {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const [t, setT] = useState(0.6);
  useEffect(() => {
    if (still) return setT(0.6);
    const v = new Animated.Value(0);
    const id = v.addListener(({ value }) => setT(value));
    const walk = Animated.loop(Animated.sequence([0, 1].map((from) => Animated.timing(v, { toValue: 1 - from, duration: parts.maintenance.crossMs, easing: Easing.inOut(Easing.ease), useNativeDriver: false }))));
    walk.start();
    return () => {
      walk.stop();
      v.removeListener(id);
    };
  }, [still]);
  const [x, y] = on(t);
  const many = Math.max(2, Math.ceil(t * 40));
  const done = Array.from({ length: many }, (_, i) => on((t * i) / (many - 1)));
  return (
    <View style={{ width: '100%', maxWidth: parts.maintenance.art, aspectRatio: 280 / 120, direction: 'ltr' }} accessible={false} aria-hidden>
      <Svg width="100%" height="100%" viewBox="0 0 280 120">
        <Defs><LinearGradient id="bridge" x1="30" y1="0" x2="250" y2="0" gradientUnits="userSpaceOnUse"><Stop offset="0" stopColor={fusion.indigo} /><Stop offset="0.5" stopColor={fusion.violet} /><Stop offset="1" stopColor={fusion.teal} /></LinearGradient></Defs>
        <Path d={ARC} stroke={colors.border.subtle} strokeWidth={5} strokeLinecap="round" strokeDasharray="1 11" fill="none" />
        <Path d={`M${done.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}`} stroke="url(#bridge)" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <Circle cx={30} cy={96} r={13} fill={fusion.indigo} />
        <Circle cx={250} cy={96} r={13} fill={fusion.teal} />
        <Path d={STAR} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} fill={fusion.teal} stroke={colors.background.canvas} strokeWidth={2} />
      </Svg>
    </View>
  );
}

/** How far along it is, on the one line and spark every player has. */
function Way({ m, now }: { m: Maintenance; now: number }) {
  const { colors } = useTheme();
  const { w } = useApp();
  const share = Math.max(0.02, Math.min(0.98, (now - Date.parse(m.startsAt)) / (Date.parse(m.backAt!) - Date.parse(m.startsAt))));
  const at = w.dir === 'rtl' ? 1 - share : share;
  return (
    <View aria-hidden style={{ height: parts.scrub.knob, justifyContent: 'center', marginHorizontal: parts.scrub.knob / 2, direction: 'ltr' }}>
      <View style={{ height: 4, borderRadius: 4, backgroundColor: colors.border.subtle }}>
        <View style={{ position: 'absolute', top: 0, bottom: 0, ...(w.dir === 'rtl' ? { right: 0 } : { left: 0 }), width: `${share * 100}%`, borderRadius: 4, backgroundColor: colors.brand.fill }} />
      </View>
      <ProgressSpark style={{ left: `${at * 100}%` }} />
    </View>
  );
}

export function ClosedPage({ m, onStay }: { m: Maintenance; onStay: (() => void) | null }) {
  const { w, session, lite, snap } = useApp();
  const { colors } = useTheme();
  const { edge, compact } = useSpacing();
  const now = useMinute(true);
  const [helping, setHelping] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const top = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (Platform.OS === 'web') (top.current as unknown as HTMLElement | null)?.focus?.({ preventScroll: true });
  }, []);
  const back = backState(m, new Date(now));
  const day = m.backAt ? new Date(m.backAt) : null;
  const time = day ? w.date(day, { hour: '2-digit', minute: '2-digit', ...(day.toDateString() === new Date(now).toDateString() ? {} : { day: 'numeric', month: 'short' }) }) : '';
  return (
    <View ref={top} accessibilityViewIsModal {...({ role: 'dialog', 'aria-modal': true, 'aria-label': w.t('maintenance.title'), tabIndex: -1 } as object)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 200, backgroundColor: colors.background.canvas, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null) }} testID="closed">
      <KeyboardScroll contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: edge, paddingVertical: space.xxl }}>
        <View style={{ width: '100%', maxWidth: parts.maintenance.width, alignItems: 'center', gap: space.lg }}>
          <Logo surface="splash" height={compact ? 32 : 44} lite={lite} />
          {helping ? (
            <View style={{ width: '100%', gap: space.lg }} testID="closed-help">
              <Button size="sm" variant="ghost" icon="back" label={w.t('common.back')} onPress={() => setHelping(false)} testID="closed-help-back" />
              <Suspense fallback={null}><GetHelp /></Suspense>
            </View>
          ) : (
            <>
              <Crossing />
              <View style={{ gap: space.sm, alignItems: 'center' }}>
                <Text variant="heading.section" align="center" accessibilityRole="header">{w.t('maintenance.title')}</Text>
                <Text variant="body.primary" align="center">{w.t(`maintenance.reason.${m.reason}` as WordKey)}{m.words ? ` ${m.words}` : ''}</Text>
              </View>
              <View style={{ width: '100%' }}>
                <Card>
                  <View style={{ gap: space.md, alignItems: 'stretch' }}>
                    {back === 'none' ? null : <Text variant="heading.card" align="center" testID="closed-back">{w.t(back === 'about' ? 'maintenance.about' : 'maintenance.longer', { time })}</Text>}
                    {back === 'about' ? <Way m={m} now={now} /> : null}
                    <Text variant="body.secondary" tone="secondary" align="center">{`${w.t('maintenance.safe')} ${snap.status === 'signed-in' ? w.t('maintenance.waiting') : ''} ${w.t('maintenance.itself')}`.replace(/ +/g, ' ')}</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
                      <Button label={w.t('maintenance.look')} onPress={() => void askClosed(session.api).then(() => setSaid(w.t('maintenance.looked')))} testID="closed-look" />
                    </View>
                    {said ? <Text variant="meta.footnote" tone="secondary" align="center" accessibilityLiveRegion="polite" testID="closed-said">{said}</Text> : null}
                  </View>
                </Card>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: space.xs }}>
                <Button size="sm" variant="ghost" icon="safety" label={w.t('maintenance.help')} onPress={() => setHelping(true)} testID="closed-get-help" />
                {onStay ? <Button size="sm" variant="ghost" icon="offline" label={w.t('maintenance.offline')} onPress={onStay} testID="closed-stay" /> : null}
                <Button size="sm" variant="ghost" icon="forward" label={w.t('maintenance.status')} onPress={() => openOutside('https://yuhshi.com/status')} testID="closed-status" />
              </View>
            </>
          )}
        </View>
      </KeyboardScroll>
    </View>
  );
}

/** The page, or nothing. Over everything but a call or a payment under way; staff walk past it. */
export function ClosedHost({ busy }: { busy: boolean }) {
  const { snap } = useApp();
  const { m, staff } = useClosed();
  const [stayed, setStayed] = useState<string | null>(null);
  const at = useMinute(m !== null, 1000 * 5);
  if (!m || staff || busy || !isClosed(m, at) || stayed === m.startsAt) return null;
  return <ClosedPage m={m} onStay={snap.status === 'signed-in' ? () => setStayed(m.startsAt) : null} />;
}

/** One line above everything: soon, in the last minutes, or that it is closed while someone uses what is on their device. */
export function ClosedNotice() {
  const { w } = useApp();
  const { edge } = useSpacing();
  const { m, staff, away } = useClosed();
  const at = useMinute(m !== null);
  if (!m) return null;
  const shut = isClosed(m, at);
  const how = noticeOf(m, new Date(at));
  if (!shut && (how === 'none' || (how === 'quiet' && away === m.startsAt))) return null;
  const minutes = Math.max(1, Math.ceil((Date.parse(m.startsAt) - at) / 60_000));
  return (
    <View style={{ paddingHorizontal: edge, paddingTop: space.sm }}>
      {shut ? (
        <Banner tone="info" icon="timer" message={staff ? w.t('maintenance.staff') : `${w.t('maintenance.title')}. ${w.t('maintenance.waiting')}`} testID="closed-line" />
      ) : how === 'last' ? (
        <Banner tone="warning" icon="timer" message={w.t('maintenance.last', { time: w.number(minutes, { style: 'unit', unit: 'minute', unitDisplay: 'long' }) })} testID="closing-last" />
      ) : (
        <Banner tone="info" icon="timer" message={w.t('maintenance.soon', { when: w.when(m.startsAt) })} action={{ label: w.t('common.close'), onPress: putAway }} testID="closing-soon" />
      )}
    </View>
  );
}
