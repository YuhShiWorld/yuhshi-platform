/**
 * The sponsored YuhGlint (registers/ads.v1.json `glint`; every format from launch day, owner 2026-12-24): one between two
 * sets at most, never inside a set and never before the first. It fills the stage with its sound, says "Ad", and Skip is
 * there from the first moment; a swipe up skips too. It never replays. With no ad, or a slow answer, the next set starts.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, PixelRatio, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { WordKey } from '@yuhshi/i18n';
import { parts, space, stage } from '@yuhshi/tokens';
import { Button, gestureEnd, OnVideo, PassThroughPill, PassThroughScrims, PlayResting, Text, useCinema, useScreenReader, YarnProgress } from '@yuhshi/ui';
import { adAllowedNow, adAskNow, adShownNow, mayShowAd, withOf, type ShownAd } from '../ads';
import { useApp } from '../context';
import { StagePlayer, type Item } from '../screens/Discover';
import type { Navigate } from '../screens/Shell';
import { Timed, usePlayerState, type Handle } from '../screens/watch-tools';
import { allowSound } from '../sound-first';
import { isolate } from '../text-breaks';
import { playPlan } from '../video-data';
import { useCut, useWatched } from './ad-watched';
import { AdCreator } from './AdExtra';
import { MarkButton, useOpenAd, useSeen, WhySheet } from './AdSlot';
import { BarVideo, useBarOverVideo } from './Chrome';

/** The shade behind the words, as tall as they are. */
const FOOT: object = Platform.OS === 'web' ? { backgroundImage: parts.ads.footShade } : { backgroundColor: parts.ads.footTint };
const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

/** Asked once between two sets; resolves when there is an answer, or after a moment without one. */
export function useBreak(): { ad: ShownAd | null; ask: () => Promise<void>; done: () => void } {
  const { session, lite, platform, snap, w } = useApp();
  const [ad, setAd] = useState<ShownAd | null>(null);
  const quiet = lite || platform.reducedData?.() === true || snap.connection === 'offline';
  const ask = useCallback(async () => {
    if (quiet || !adAllowedNow('sets')) return;
    const slow = new Promise<null>((r) => setTimeout(() => r(null), parts.ads.breakWaitMs));
    // The same as in every other place: ads for some hours or one kind of device come here too.
    const now = adAskNow();
    const r = await Promise.race([session.api.post<{ ad: ShownAd | null }>('/v1/ads/one', { place: 'sets', lang: w.lang, ...now }), slow]);
    if (r?.ok && r.data.ad?.video && mayShowAd(platform, r.data.ad)) {
      adShownNow('sets');
      setAd(withOf(r.data.ad, { language: w.lang, topic: null, device: now.device, hour: now.hour }));
    }
  }, [session, quiet, w.lang, platform]);
  return { ad, ask, done: useCallback(() => setAd(null), []) };
}

export function AdGlint({ ad, nav, active, onDone }: { ad: ShownAd; nav: Navigate; active: boolean; onDone: () => void }) {
  const { w, prefs, lite, platform } = useApp();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const reader = useScreenReader();
  const [size, setSize] = useState({ width: win.width, height: win.height });
  const [handle, setHandle] = useState<Handle | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [why, setWhy] = useState(false);
  const seen = useSeen(ad);
  const openIt = useOpenAd(nav);
  const v = ad.video!;
  // The bottom bar lies over the picture, as over every video.
  const bar = useContext(BarVideo);
  const under = useBarOverVideo();
  useEffect(() => {
    bar(active);
    return () => bar(false);
  }, [bar, active]);
  const plan = useMemo(() => playPlan(v.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite }), [v, prefs.videoQuality, platform, lite]);
  const item = useMemo(() => ({ id: v.id, format: 'glints', seconds: v.seconds, aspect: v.aspect, title: ad.headline, copies: v.copies, still: { bytes: 1 }, loudness: null }) as unknown as Item, [v, ad.headline]);
  useCut(handle?.player ?? null, v, () => (reader ? setStopped(true) : done.current()));
  useWatched(handle?.player ?? null, ad.show, v);
  const state = usePlayerState(handle, { time: false });
  const done = useRef(onDone);
  done.current = onDone;
  // On a screen wider than the video, everything stands on the video itself.
  const side = size.width > size.height ? Math.max(0, Math.round((size.width - size.height * v.aspect) / 2)) : 0;
  const rest = why || stopped || !active;
  useEffect(() => {
    if (!handle) return;
    if (rest) handle.player.pause();
    else handle.player.play();
  }, [handle, rest]);
  // It moves on at its end; with a screen reader the person moves on, as in every player.
  useEffect(() => {
    const s = handle?.player.addListener('playToEnd', () => (reader ? setStopped(true) : done.current()));
    return () => s?.remove();
  }, [handle, reader]);
  const live = useRef({ height: size.height, reader });
  live.current = { height: size.height, reader };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_e, g) => {
      if (Math.abs(g.dx) + Math.abs(g.dy) < space.sm) {
        allowSound();
        return setStopped((s) => !s);
      }
      if (-g.dy > Math.abs(g.dx) && gestureEnd({ delta: -g.dy, velocity: -g.vy, size: live.current.height }) === 'complete') done.current();
    },
  }), []);
  // The same one step for a mouse, a keyboard or a TV remote: the arrows and Space.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !active || why) return;
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Escape') done.current();
      else if (e.key === ' ' && (e.target as HTMLElement | null)?.getAttribute('role') !== 'button') setStopped((s) => !s);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [active, why]);
  const label = w.t('ads.glintSaid', { business: ad.by, headline: ad.headline ?? '' });
  return (
    <View style={{ flex: 1, backgroundColor: stage.night }} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} accessibilityLabel={label} testID="ad-glint">
      <View ref={seen} collapsable={false} pointerEvents="none" style={fill} />
      <StagePlayer item={item} plan={plan} label={label} onBlocked={() => setBlocked(true)} onSound={() => setBlocked(false)} onHandle={setHandle} stage={size} />
      <OnVideo>
        <PassThroughScrims />
        <View style={fill} {...pan.panHandlers} accessible={false} testID="ad-glint-surface" {...(Platform.OS === 'web' ? ({ style: [fill, { touchAction: 'none', userSelect: 'none' }] } as object) : {})} />
        <PlayResting on={stopped && !why} />
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: side, right: side, paddingTop: insets.top + space.md, paddingHorizontal: space.md, gap: space.xs }}>
          <Timed handle={handle}>{(t) => <YarnProgress count={1} at={0} share={v.from !== undefined ? Math.max(0, Math.min(1, (t.time - v.from) / v.seconds)) : t.length > 0 ? Math.min(1, t.time / t.length) : 0} paused={rest || !state.playing} label={label} testID="ad-glint-progress" />}</Timed>
          <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
            <MarkButton onPress={() => setWhy(true)} />
            <PassThroughPill label={w.t('ads.skip')} onPress={onDone} testID="ad-glint-skip" />
          </View>
          {blocked ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="sound-off" label={w.t('viewer.tapForSound')} onPress={() => allowSound()} testID="ad-glint-sound" /></View> : null}
        </View>
        <View pointerEvents="box-none" style={{ position: 'absolute', bottom: 0, left: side, right: side, padding: space.lg, paddingTop: space.giant, paddingBottom: space.lg + under, gap: space.xs, ...FOOT }}>
          <Words ad={ad} short={PixelRatio.getFontScale() > 1.4 || size.width < 300} />
          <View style={{ alignItems: 'flex-start', paddingTop: space.xs }}><Button size="sm" label={w.t(`ads.open.${ad.thing.kind ?? 'link'}` as WordKey)} onPress={() => { setStopped(true); openIt(ad); }} testID="ad-glint-open" /></View>
        </View>
      </OnVideo>
      <WhySheet ad={ad} place="sets" country={null} open={why} onClose={() => setWhy(false)} onHide={onDone} />
    </View>
  );
}

/** Who pays, the headline and the text, white on the picture; two lines of text where room is little (all of it is read aloud). */
function Words({ ad, short }: { ad: ShownAd; short: boolean }) {
  const cinema = useCinema();
  const { w } = useApp();
  return (
    <View pointerEvents="none" style={{ gap: space.xxs }} testID="ad-glint-words">
      {/* The paid label under a creator's video already names the business. */}
      {ad.paidLabel ? null : <Text variant="body.secondary" color={cinema.ink} style={[{ fontWeight: '700' }, parts.rail.textShadow]} {...({ dir: 'auto' } as object)}>{isolate(ad.by)}</Text>}
      <Text variant="heading.card" color={cinema.ink} style={parts.rail.textShadow} accessibilityRole="header" {...({ dir: 'auto' } as object)}>{ad.headline}</Text>
      {short && ad.paidLabel ? null : <Text variant="body.secondary" color={cinema.ink} style={parts.rail.textShadow} accessibilityLabel={ad.words} {...({ dir: 'auto' } as object)}>{short && (ad.words ?? '').length > 40 ? `${(ad.words ?? '').slice(0, 40).replace(/\s+\S*$/, '')}…` : ad.words}</Text>}
      <AdCreator ad={ad} color={cinema.ink} style={parts.rail.textShadow} />
      {ad.ai ? <Text variant="meta.footnote" color={cinema.ink} style={parts.rail.textShadow} testID="ad-ai-mark">{w.t('ads.ai')}</Text> : null}
    </View>
  );
}
