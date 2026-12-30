/**
 * The video of a watch party (registers/live-moments.v1.json `party`): everyone in a YuhEvent sees the same moment. The
 * server's clock says where it is; this phone plays the video itself and only moves when it has drifted. The host plays,
 * pauses and moves it for everyone; nobody else has controls that would do nothing.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { liveMoments as L, partyAt } from '@yuhshi/registers/live-moments';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Button, KeyboardScroll, RailButton, Text, useCinema, useSpacing, YarnProgress } from '@yuhshi/ui';
import { useApp } from '../context';
import { useEvenVolume } from '../even-volume';
import { CaptionLines } from '../screens/captions';
import { PREVIEW } from '../settings';
import { allowSound, onSoundAllowed, onSoundRefused, soundAllowed } from '../sound-first';
import { isolate } from '../text-breaks';
import { playPlan } from '../video-data';
import type { LiveMoments, PartyView } from './LiveMoments';

const STEP = L.party.stepSeconds;

/** From this width the video sits beside the people, not over them. */
export const besideStage = (width: number) => width >= parts.liveMoments.besideFrom;

export function WatchTogether({ m, host, soundOn }: { m: LiveMoments; host: string; soundOn: boolean }) {
  const { w, platform, prefs, lite } = useApp();
  const cinema = useCinema();
  const win = useWindowDimensions();
  const [width, setWidth] = useState(0);
  // Beside the people, the line and the title under the video always keep their room (`foot`).
  const [room, setRoom] = useState(0);
  const [foot, setFoot] = useState(0);
  const [joined, setJoined] = useState(false);
  const p = m.view?.party ?? null;
  if (!p) return null;
  const plan = playPlan(p.copies, { quality: prefs.videoQuality, metered: platform.meteredData(), lite, reduced: platform.reducedData() });
  const title = p.title ?? w.t('party.untitled');
  // The video keeps its shape and never takes the stage's room from the people.
  const beside = besideStage(win.width);
  const most = win.height * (beside ? parts.liveMoments.videoShareBeside : parts.liveMoments.videoShare);
  const left = beside && room && foot ? Math.max(parts.liveMoments.videoMin, room - foot - space.xxs) : most;
  const height = Math.min(((width || win.width) - 2 * space.sm) / p.aspect, most, left);
  const here = joined || !(plan.tapFirst || lite);
  return (
    <KeyboardScroll onLayout={(e: LayoutChangeEvent) => { setWidth(e.nativeEvent.layout.width); setRoom(e.nativeEvent.layout.height); }} style={beside ? { flex: 2, minWidth: 0 } : { flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ gap: space.xxs, paddingHorizontal: space.sm, ...(beside ? { flexGrow: 1, justifyContent: 'center' } : {}) }} showsVerticalScrollIndicator={false} testID="party">
      {!p.may ? (
        <Text variant="body.secondary" color={cinema.ink} align="center" testID="party-cannot">{w.t('party.cannot')}</Text>
      ) : here ? (
        <Playing key={`${p.id}-${plan.copy}`} {...{ m, p, title, host, soundOn, height }} onFoot={setFoot} copy={plan.copy} />
      ) : (
        <View style={{ minHeight: parts.liveMoments.videoMin, alignItems: 'center', justifyContent: 'center' }}>
          <Button size="sm" icon="play" label={w.t('party.join', { size: w.size(plan.bytes) })} onPress={() => { allowSound(); setJoined(true); }} testID="party-join" />
        </View>
      )}
    </KeyboardScroll>
  );
}

function Playing({ m, p, title, host, soundOn, height, copy, onFoot }: { m: LiveMoments; p: PartyView; title: string; host: string; soundOn: boolean; height: number; copy: 'main' | 'small'; onFoot: (h: number) => void }) {
  const { w, platform, prefs } = useApp();
  const cinema = useCinema();
  const isHost = Boolean(m.view?.youAreHost);
  const { compact } = useSpacing();
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind === 'native') void platform.session.get().then(setToken);
  }, [platform]);
  const source = useMemo(() => ({ uri: PREVIEW ? './demo-video.mp4' : `${platform.apiBase}/v1/videos/${p.id}/file?copy=${copy}`, ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}) }), [platform, p.id, copy, token]);
  const chosenMute = prefs.videoMuted === true || !soundOn;
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    // With sound, unless the person chose to start videos muted or turned this room's sound off (rule "autoplay-sound").
    p.muted = chosenMute;
  });
  useEvenVolume(player, p.loudness);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    player.muted = chosenMute || refused;
  }, [player, chosenMute, refused]);
  useEffect(() => {
    if (Platform.OS !== 'web' || soundAllowed()) return;
    // A browser may refuse sound before the first tap of a visit: muted then, with its sound back at the first tap.
    let cancel = () => undefined as void;
    const stop = onSoundRefused(() => {
      setRefused(true);
      cancel = onSoundAllowed(() => setRefused(false));
    });
    return () => {
      stop();
      cancel();
    };
  }, [player]);

  // Where the video is for everyone, by the server's clock; this phone moves only when it has drifted from it.
  const [t, setT] = useState(p.at);
  const latest = useRef({ p, since: m.since });
  latest.current = { p, since: m.since };
  useEffect(() => {
    const step = () => {
      const { p: now, since } = latest.current;
      const at = partyAt({ playing: now.playing, at: now.at, since }, Date.now(), now.seconds);
      setT(at);
      const over = at >= now.seconds;
      if (Math.abs(player.currentTime - at) > (now.playing ? L.party.driftSeconds : 0.25) && !over) player.currentTime = at;
      if (now.playing && !over) {
        if (!player.playing) player.play();
      } else if (player.playing) player.pause();
    };
    step();
    const timer = setInterval(step, 500);
    return () => clearInterval(timer);
  }, [player, p.playing, m.since]);

  const over = t >= p.seconds;
  const move = (body: { playing?: boolean; at?: number }) => void m.act('post', 'party', body);
  const seek = (at: number) => move({ at: Math.max(0, Math.min(p.seconds, at)) });
  const controls = isHost ? (
    <>
      <RailButton icon="skip-back" size={iconSize.md} accessibilityLabel={w.t('party.back', { n: w.number(STEP) })} onPress={() => seek(t - STEP)} testID="party-back" />
      <RailButton icon={p.playing && !over ? 'pause' : 'play'} size={iconSize.md} accessibilityLabel={w.t(over ? 'party.again' : p.playing ? 'party.pause' : 'party.resume')} onPress={() => move(over ? { playing: true, at: 0 } : { playing: !p.playing })} testID="party-play" />
      <RailButton icon="skip-forward" size={iconSize.md} accessibilityLabel={w.t('party.forward', { n: w.number(STEP) })} onPress={() => seek(t + STEP)} testID="party-forward" />
    </>
  ) : null;
  return (
    <>
      <View style={{ height, borderRadius: parts.card.radius, overflow: 'hidden', backgroundColor: cinema.background }}>
      <View style={{ width: '100%', height: '100%' }} accessible accessibilityRole="image" accessibilityLabel={w.t('party.said', { title })} testID="party-video">
        <VideoView playsInline player={player} nativeControls={false} contentFit="contain" style={{ width: '100%', height: '100%' }} />
        <View pointerEvents="none" style={{ position: 'absolute', start: space.sm, end: space.sm, bottom: space.sm, alignItems: 'center' }}><CaptionLines captions={p.captions} time={t} testID="party-captions" /></View>
      </View>
        {/* Where there is little room the host's buttons sit on the picture. */}
        {compact && controls ? <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' }}>{controls}</View> : null}
      </View>
      <View style={{ gap: space.xxs }} onLayout={(e: LayoutChangeEvent) => onFoot(e.nativeEvent.layout.height)}>
      <YarnProgress count={1} at={0} share={p.seconds ? t / p.seconds : 0} paused={!p.playing || over} label={w.t('party.line')} {...(isHost ? { onSeek: (_k: number, share: number) => seek(share * p.seconds), onNudge: (way: 1 | -1) => seek(t + way * STEP) } : {})} testID="party-line" />
      {compact && isHost ? null : (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
        <Text variant="meta.footnote" color={cinema.ink} numberOfLines={2} style={{ flex: 1, minWidth: 0, fontWeight: '600' }} testID="party-title">
          {!p.playing && !over && !isHost ? w.t('party.paused', { name: isolate(host) }) : p.by ? `${title} · ${w.t('party.by', { name: isolate(p.by) })}` : title}
        </Text>
        {compact ? null : controls}
      </View>
      )}
      </View>
    </>
  );
}
