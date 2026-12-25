/**
 * The floating player inside YuhShi (owner, 2026-12-23; rule "floating-player"): the one app-level player in the shared
 * `FloatingPlayer` window. Its buttons sit on dark glass over the video in both themes: Back to YuhShi and Close at
 * the top, previous, play or pause and next in the middle, a thin Fusion line along the foot. The set plays on in the
 * window and ends where it ends. The lock screen, headphones and car buttons control it (Media Session).
 */
import { isDiscreet } from '../discreet';
import { useEffect, useRef, useState } from 'react';
import { Platform, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cinemaDark, fusion, iconSize, parts, space } from '@yuhshi/tokens';
import { announcePlayback, FloatingPlayer, floatShape, OnVideo, RailButton, useKeyboardTop, YarnProgress, type FloatPlace } from '@yuhshi/ui';
import { useApp } from '../context';
import { setMini, stepMini, updateMini, useMini } from '../mini-player';
import { Playing } from '../screens/Discover';
import { Timed, type Handle } from '../screens/watch-tools';
import { CaptionLines } from '../screens/captions';

const F = parts.floating;

export function FloatingWindow({ onOpen, bottom }: { onOpen: (kind: 'video' | 'yarns', id: string) => void; /** What sits at the foot of the screen now (the bottom bar, a writing bar). */ bottom: number }) {
  const m = useMini();
  const { w, prefs, setPrefs } = useApp();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const keyboardTop = useKeyboardTop();
  const [handle, setHandle] = useState<Handle | null>(null);
  const [playing, setPlaying] = useState(true);
  const [share, setShare] = useState(0);
  const [shown, setShown] = useState(false);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    setShown(true);
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setShown(false), F.buttonsMs);
  };
  useEffect(() => () => void (hide.current && clearTimeout(hide.current)), []);

  useEffect(() => {
    if (!handle || !m) return;
    handle.player.currentTime = m.at;
    if (!m.playing) handle.player.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, m?.id]);
  useEffect(() => {
    if (!handle) return;
    const t = setInterval(() => {
      const p = handle.player;
      updateMini(p.currentTime, p.playing);
      setPlaying(p.playing);
      setShare(p.duration > 0 ? Math.min(1, p.currentTime / p.duration) : 0);
    }, 250);
    // The set plays on in the window, and ends where it ends.
    const sub = handle.player.addListener?.('playToEnd', () => void stepMini(1));
    return () => {
      clearInterval(t);
      sub?.remove();
    };
  }, [handle]);

  const toggle = () => {
    if (!handle) return;
    if (handle.player.playing) handle.player.pause();
    else handle.player.play();
    setPlaying(!handle.player.playing);
    announcePlayback(w.t(handle.player.playing ? 'video.announce.playing' : 'video.announce.paused'));
  };
  const close = () => setMini(null);

  // Lock screen, notification shade, headphones and car buttons (Media Session on the web).
  const acts = useRef({ toggle, handle });
  acts.current = { toggle, handle };
  useEffect(() => {
    if (Platform.OS !== 'web' || !m || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata(isDiscreet() ? { title: w.t('discreet.playing') } : { title: m.title || w.t('mini.untitled'), artist: m.by, album: 'YuhShi' });
      const set = (name: MediaSessionAction, fn: (() => void) | null) => {
        try { ms.setActionHandler(name, fn); } catch { /* this browser has no such button */ }
      };
      set('play', () => acts.current.handle?.player.play());
      set('pause', () => acts.current.handle?.player.pause());
      set('previoustrack', m.index > 0 ? () => void stepMini(-1) : null);
      set('nexttrack', m.index < m.items.length - 1 ? () => void stepMini(1) : null);
      return () => {
        (['play', 'pause', 'previoustrack', 'nexttrack'] as MediaSessionAction[]).forEach((n) => set(n, null));
        ms.metadata = null;
      };
    } catch {
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, m?.index, m?.items.length]);

  if (!m) return null;
  const shape = floatShape(m.aspect);
  const kept = prefs.floating?.[shape];
  const place: FloatPlace = { side: kept?.side ?? 'end', down: kept?.down ?? 1 };
  // Clear of the top, and of whatever sits at the foot: the bottom bar, a writing bar, the keyboard.
  const safe = { top: insets.top + space.xl, bottom: Math.max(bottom, keyboardTop !== null ? screen.height - keyboardTop : 0, insets.bottom) };
  const rtl = w.dir === 'rtl';
  // Light on data and battery: the lighter copy with Data Saver or while the window is small.
  const small = m.small && (prefs.videoQuality === 'data-saver' || (kept?.width ?? F[shape].start) < F.smallBelow);
  const title = m.title || w.t('mini.untitled');
  return (
    <FloatingPlayer
      aspect={m.aspect}
      screen={screen}
      safe={safe}
      width={kept?.width ?? null}
      place={place}
      rtl={rtl}
      shown={shown}
      onTap={show}
      onClose={close}
      onChange={(next) => void setPrefs({ floating: { ...(prefs.floating ?? {}), [shape]: { width: next.width, side: next.place.side, down: next.place.down } } })}
      label={w.t('mini.label', { title })}
      handleLabel={w.t('float.handle')}
      biggerLabel={w.t('float.bigger')}
      smallerLabel={w.t('float.smaller')}
      testID="mini-player"
      buttons={
        <OnVideo>
          {m.kind === 'yarns' ? (
            <View pointerEvents="none" style={{ position: 'absolute', top: space.xs, left: space.xs, right: space.xs }}>
              <YarnProgress count={m.items.length} at={m.index} share={share} paused={!playing} label={w.t('yarn.segmentSaid', { n: m.index + 1, of: m.items.length, name: m.by })} testID="mini-player-yarns" />
            </View>
          ) : null}
          {/* Buttons on dark glass, shown by a tap and hidden again by themselves; always there for a keyboard or a screen reader. */}
          <View pointerEvents={shown ? 'box-none' : 'none'} style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'space-between', backgroundColor: shown ? cinemaDark.scrimTopTint : 'transparent', opacity: shown ? 1 : 0 }]} testID="mini-player-buttons">
            <View pointerEvents="box-none" style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <RailButton icon="expand" size={iconSize.sm} accessibilityLabel={w.t('float.back')} onPress={() => onOpen(m.kind, m.id)} testID="mini-player-open" />
              <RailButton icon="close" size={iconSize.sm} accessibilityLabel={w.t('mini.close')} onPress={close} testID="mini-player-close" />
            </View>
            <View pointerEvents="box-none" style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', direction: 'ltr' }}>
              <RailButton icon="back" size={iconSize.sm} disabled={m.index <= 0} accessibilityLabel={w.t('video.previous')} onPress={() => { show(); void stepMini(-1); }} testID="mini-player-previous" />
              <RailButton icon={playing ? 'pause' : 'play'} size={iconSize.md} accessibilityLabel={w.t(playing ? 'mini.pause' : 'mini.play')} onPress={() => { show(); toggle(); }} testID="mini-player-play" />
              <RailButton icon="forward" size={iconSize.sm} disabled={m.index >= m.items.length - 1} accessibilityLabel={w.t('video.next')} onPress={() => { show(); void stepMini(1); }} testID="mini-player-next" />
            </View>
            <View style={{ height: space.md }} />
          </View>
          {/* Captions stay on in the window when they are on, straight above the line. */}
          {prefs.captions && m.captions && handle ? <View pointerEvents="none" style={{ position: 'absolute', left: space.xs, right: space.xs, bottom: F.line + space.xxs }} testID="mini-player-captions"><Timed handle={handle}>{(t) => <CaptionLines captions={m.captions} time={t.time} />}</Timed></View> : null}
          {/* A thin progress line in the Fusion colours along the foot. */}
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: F.line, backgroundColor: cinemaDark.glassBorder, direction: 'ltr' }} testID="mini-player-line">
            <View style={[{ width: `${share * 100}%`, height: F.line, backgroundColor: fusion.teal }, Platform.OS === 'web' ? ({ backgroundImage: `linear-gradient(90deg, ${fusion.indigo}, ${fusion.violet}, ${fusion.teal})` } as object) : null]} />
          </View>
        </OnVideo>
      }
    >
      <Playing key={`${m.id}-${small ? 's' : 'm'}`} id={m.id} copy={small ? 'small' : m.copy} label={title} style={{ width: '100%', height: '100%' }} autoPlay={m.playing} loudness={null} fit="cover" onHandle={setHandle} />
    </FloatingPlayer>
  );
}
