/**
 * Premium Fusion player tools (owner, 2026-12-03): the expanded controls (play, ±10 s, a seek bar, speed, sound,
 * Even volume, picture in picture, lock), the radial quick actions with a list alternative, and the ambient glow
 * around the video. Every control is a labelled button; nothing is gesture-only.
 */
import { useEffect, useState, type ReactElement } from 'react';
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VideoPlayer, VideoView } from 'expo-video';
import { isPictureInPictureSupported } from 'expo-video';
import { brand, gradients, neutral, parts, radius, space, toCssGradient } from '@yuhshi/tokens';
import { Button, GlassButton, Icon, Text, useCinema, useSpacing, type IconName } from '@yuhshi/ui';
import { useApp } from '../context';

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

export type Handle = { player: VideoPlayer; view: VideoView | null };

/** Time, length, playing and muted, kept up to date from the player's own events. */
export function usePlayerState(handle: Handle | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!handle) return;
    const p = handle.player;
    // A quarter second keeps captions in step with the words.
    if (!p.timeUpdateEventInterval || p.timeUpdateEventInterval > 0.25) p.timeUpdateEventInterval = 0.25;
    const subs = [
      p.addListener?.('timeUpdate', () => tick((n) => n + 1)),
      p.addListener?.('playingChange', () => tick((n) => n + 1)),
      p.addListener?.('mutedChange', () => tick((n) => n + 1)),
    ];
    return () => subs.forEach((s) => s?.remove());
  }, [handle]);
  const p = handle?.player;
  return { time: p?.currentTime ?? 0, length: p?.duration ?? 0, playing: p?.playing ?? false, muted: p?.muted ?? true, rate: p?.playbackRate ?? 1 };
}

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/**
 * The expanded controls, over the paused or playing video: big play in the middle with ±10 s beside it, and a glass
 * panel with the time, the seek bar (also adjustable with a screen reader), speed, sound, Even volume, picture in
 * picture and lock.
 */
export function ControlsPanel({ handle, solid, onClose, onLock, captions = 'none' }: { handle: Handle; solid: boolean; onClose: () => void; onLock: () => void; captions?: 'none' | 'one' | 'two' }) {
  const cinema = useCinema();
  const { w, prefs, setPrefs } = useApp();
  const insets = useSafeAreaInsets();
  const { edge } = useSpacing();
  const s = usePlayerState(handle);
  const p = handle.player;
  const seek = (by: number) => p.seekBy(by);
  const pip = Platform.OS === 'web' ? typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true : isPictureInPictureSupported();
  const share = s.length > 0 ? Math.min(1, s.time / s.length) : 0;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-controls">
      <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: cinema.veil }} />
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md, paddingHorizontal: edge, gap: space.xl }}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <GlassButton icon="close" solid={solid} accessibilityLabel={w.t('video.controls.close')} onPress={onClose} testID="video-controls-close" />
        </View>
        {/* Tapping the open video above the controls also closes them. */}
        <Pressable accessible={false} onPress={onClose} style={{ flexGrow: 1, minHeight: space.xl }} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: space.xl, direction: 'ltr' }}>
          <GlassButton icon="skip-back" solid={solid} label={w.t('video.controls.back10')} accessibilityLabel={w.t('video.controls.back10Long')} onPress={() => seek(-10)} testID="video-back10" />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={s.playing ? w.t('video.controls.pause') : w.t('video.controls.play')}
            onPress={() => (s.playing ? p.pause() : p.play())}
            testID="video-playpause"
            style={[{ width: space.xxxl * 2, height: space.xxxl * 2, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.spirit }, Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature) } as object) : null]}
          >
            <GlyphIcon name={s.playing ? 'pause' : 'play'} />
          </Pressable>
          <GlassButton icon="skip-forward" solid={solid} label={w.t('video.controls.fwd10')} accessibilityLabel={w.t('video.controls.fwd10Long')} onPress={() => seek(10)} testID="video-fwd10" />
        </View>
        <View style={{ borderRadius: radius.xl, padding: parts.card.padding, gap: space.lg, backgroundColor: solid ? cinema.glassSolid : cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder }}>
          <View style={{ gap: space.sm }}>
            <View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={w.t('video.controls.position')}
              accessibilityValue={{ text: `${clock(s.time)} / ${clock(s.length)}` }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={(e) => seek(e.nativeEvent.actionName === 'increment' ? 10 : -10)}
              style={{ height: space.xl, justifyContent: 'center', direction: 'ltr' }}
              testID="video-seek"
            >
              <View style={{ height: space.xs + 2, borderRadius: radius.full, backgroundColor: cinema.glassBorder }}>
                <View style={[{ width: `${share * 100}%`, height: space.xs + 2, borderRadius: radius.full, backgroundColor: brand.human }, Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature) } as object) : null]} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', direction: 'ltr' }}>
              <Text variant="meta.footnote" color={cinema.inkSoft}>{clock(s.time)}</Text>
              <Text variant="meta.footnote" color={cinema.inkSoft}>{clock(s.length)}</Text>
            </View>
          </View>
          <View style={{ gap: space.sm }}>
            <Text variant="label.control" color={cinema.inkSoft}>{w.t('video.controls.speed')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }} accessibilityRole="radiogroup">
              {SPEEDS.map((r) => (
                <Button key={r} size="sm" variant={s.rate === r ? 'primary' : 'secondary'} selected={s.rate === r} label={`${r}×`} accessibilityLabel={w.t('video.controls.speedValue', { n: String(r) })} onPress={() => { p.preservesPitch = true; p.playbackRate = r; }} testID={`video-speed-${r}`} />
              ))}
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', gap: space.md }}>
            <GlassButton icon={s.muted ? 'sound-off' : 'sound'} solid={solid} selected={!s.muted} label={s.muted ? w.t('video.controls.soundOff') : w.t('video.controls.soundOn')} accessibilityLabel={s.muted ? w.t('video.controls.turnSoundOn') : w.t('video.controls.turnSoundOff')} onPress={() => { p.muted = !s.muted; }} testID="video-sound" />
            {captions !== 'none' ? <GlassButton icon="captions" solid={solid} selected={prefs.captions} label={w.t('captions.short')} accessibilityLabel={prefs.captions ? w.t('captions.turnOff') : w.t('captions.turnOn')} onPress={() => setPrefs({ captions: !prefs.captions })} testID="video-captions-switch" /> : null}
            {captions === 'two' && prefs.captions ? <GlassButton icon="translate" solid={solid} selected={prefs.dualCaptions} label={w.t('captions.dualShort')} accessibilityLabel={prefs.dualCaptions ? w.t('captions.dualOff') : w.t('captions.dualOn')} onPress={() => setPrefs({ dualCaptions: !prefs.dualCaptions })} testID="video-dual-switch" /> : null}
            <GlassButton icon="settings" solid={solid} selected={prefs.evenVolume} label={w.t('video.evenVolume')} accessibilityLabel={w.t('video.evenVolumeSwitch')} onPress={() => setPrefs({ evenVolume: !prefs.evenVolume })} testID="video-even" />
            {pip ? <GlassButton icon="picture-in-picture" solid={solid} label={w.t('video.controls.pip')} accessibilityLabel={w.t('video.controls.pipLong')} onPress={() => void handle.view?.startPictureInPicture().catch(() => undefined)} testID="video-pip" /> : null}
            <GlassButton icon="lock" solid={solid} label={w.t('video.controls.lock')} accessibilityLabel={w.t('video.controls.lockLong')} onPress={onLock} testID="video-lock" />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function GlyphIcon({ name }: { name: IconName }) {
  const cinema = useCinema();
  // The play and pause glyph on the gradient button: white in both themes (the gradient is the same), larger than a
  // rail icon.
  void cinema;
  return <Icon name={name} color={neutral.white} size={32} />;
}

/**
 * The controls circle (owner, 2026-12-03), opened by pressing and holding the middle of the video: pause or play in
 * the middle, −10 s on the left and +10 s on the right, and speed, sound, Even volume, captions, small player and
 * lock around it. Where a circle can't fit (small screens, large text) the same controls open as the panel list.
 */
export function ControlsCircle({ handle, solid, onClose, onLock, captions = 'none' }: { handle: Handle; solid: boolean; onClose: () => void; onLock: () => void; captions?: 'none' | 'one' | 'two' }) {
  const cinema = useCinema();
  const { w, prefs, setPrefs } = useApp();
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const s = usePlayerState(handle);
  const p = handle.player;
  if (box && !radialFits(box.width, box.height)) return <ControlsPanel handle={handle} solid={solid} onClose={onClose} onLock={onLock} captions={captions} />;
  const pip = Platform.OS === 'web' ? typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && (document as { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled === true : isPictureInPictureSupported();
  const nextSpeed = SPEEDS[(SPEEDS.indexOf(s.rate as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;
  type Item = { key: string; angle: number; el: ReactElement };
  const items: Item[] = [
    { key: 'back10', angle: 180, el: <GlassButton icon="skip-back" solid={solid} label={w.t('video.controls.back10')} accessibilityLabel={w.t('video.controls.back10Long')} onPress={() => p.seekBy(-10)} testID="video-back10" /> },
    { key: 'fwd10', angle: 0, el: <GlassButton icon="skip-forward" solid={solid} label={w.t('video.controls.fwd10')} accessibilityLabel={w.t('video.controls.fwd10Long')} onPress={() => p.seekBy(10)} testID="video-fwd10" /> },
    { key: 'speed', angle: -135, el: <GlassButton icon="speed" solid={solid} label={`${s.rate}×`} accessibilityLabel={w.t('video.controls.speedValue', { n: String(nextSpeed) })} onPress={() => { p.preservesPitch = true; p.playbackRate = nextSpeed; }} testID="video-speed-next" /> },
    { key: 'sound', angle: -90, el: <GlassButton icon={s.muted ? 'sound-off' : 'sound'} solid={solid} selected={!s.muted} label={s.muted ? w.t('video.controls.soundOff') : w.t('video.controls.soundOn')} accessibilityLabel={s.muted ? w.t('video.controls.turnSoundOn') : w.t('video.controls.turnSoundOff')} onPress={() => { p.muted = !s.muted; }} testID="video-sound" /> },
    { key: 'even', angle: -45, el: <GlassButton icon="settings" solid={solid} selected={prefs.evenVolume} label={w.t('video.evenVolume')} accessibilityLabel={w.t('video.evenVolumeSwitch')} onPress={() => setPrefs({ evenVolume: !prefs.evenVolume })} testID="video-even" /> },
    { key: 'lock', angle: 90, el: <GlassButton icon="lock" solid={solid} label={w.t('video.controls.lock')} accessibilityLabel={w.t('video.controls.lockLong')} onPress={onLock} testID="video-lock" /> },
    ...(captions !== 'none' ? [{ key: 'captions', angle: 135, el: <GlassButton icon="captions" solid={solid} selected={prefs.captions} label={w.t('captions.short')} accessibilityLabel={prefs.captions ? w.t('captions.turnOff') : w.t('captions.turnOn')} onPress={() => setPrefs({ captions: !prefs.captions })} testID="video-captions-switch" /> }] : []),
    ...(pip ? [{ key: 'pip', angle: 45, el: <GlassButton icon="picture-in-picture" solid={solid} label={w.t('video.controls.pip')} accessibilityLabel={w.t('video.controls.pipLong')} onPress={() => void handle.view?.startPictureInPicture().catch(() => undefined)} testID="video-pip" /> }] : []),
  ];
  const size = parts.rail.button;
  const cell = size * 2;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-controls" accessibilityViewIsModal onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Pressable accessibilityRole="button" accessibilityLabel={w.t('viewer.circleClose')} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: cinema.veil }} testID="video-controls-close" />
      {box ? (() => {
        const r = Math.max(112, Math.min(160, Math.min(box.width, box.height) * 0.34));
        const cx = box.width / 2;
        const cy = box.height / 2;
        return (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, direction: 'ltr' }} pointerEvents="box-none" accessibilityLabel={w.t('viewer.circle')}>
            <View pointerEvents="none" style={[{ position: 'absolute', left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: radius.full, borderWidth: 1, borderColor: cinema.glassBorder, backgroundColor: solid ? cinema.glassSolid : cinema.glass }, Platform.OS === 'web' ? ({ backdropFilter: `blur(${parts.glass.blur}px)` } as object) : null]} />
            {items.map((it) => {
              const a = (it.angle * Math.PI) / 180;
              return (
                <View key={it.key} style={{ position: 'absolute', left: cx + r * Math.cos(a) - cell / 2, top: cy + r * Math.sin(a) - size / 2 - space.sm, width: cell, alignItems: 'center' }}>
                  {it.el}
                </View>
              );
            })}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={s.playing ? w.t('video.controls.pause') : w.t('video.controls.play')}
              onPress={() => (s.playing ? p.pause() : p.play())}
              testID="video-playpause"
              style={[{ position: 'absolute', left: cx - space.xxxl, top: cy - space.xxxl, width: space.xxxl * 2, height: space.xxxl * 2, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: brand.spirit }, Platform.OS === 'web' ? ({ backgroundImage: toCssGradient(gradients.signature), boxShadow: `0 0 48px 8px ${cinema.glow}` } as object) : null]}
            >
              <GlyphIcon name={s.playing ? 'pause' : 'play'} />
            </Pressable>
          </View>
        );
      })() : null}
    </View>
  );
}

export type RadialAction = { key: string; icon: IconName; label: string; onPress: () => void; danger?: boolean };

/**
 * Radial quick actions, opened by pressing and holding the video. The same actions are always in More as a list, and
 * the radial gives way to that list where there is no room for a circle (small screens, large text).
 */
export function RadialMenu({ actions, solid, onList, onClose }: { actions: RadialAction[]; solid: boolean; onList: () => void; onClose: () => void }) {
  const cinema = useCinema();
  const { w } = useApp();
  const { width, height } = useWindowDimensions();
  const r = Math.max(104, Math.min(150, Math.min(width, height) * 0.32));
  const cx = width / 2;
  const cy = height * 0.45;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-radial" accessibilityViewIsModal>
      <Pressable accessibilityRole="button" accessibilityLabel={w.t('video.radial.close')} onPress={onClose} style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: cinema.scrimBottomTint }} />
      <View pointerEvents="none" style={[{ position: 'absolute', left: cx - space.xxxl, top: cy - space.xxxl, width: space.xxxl * 2, height: space.xxxl * 2, borderRadius: radius.full, backgroundColor: brand.spirit, opacity: 0.85 }, Platform.OS === 'web' ? ({ boxShadow: `0 0 60px 12px ${cinema.glow}` } as object) : null]} />
      {actions.map((a, k) => {
        const angle = -Math.PI / 2 + (k * 2 * Math.PI) / actions.length;
        const x = cx + r * Math.cos(angle);
        const y = cy + r * Math.sin(angle);
        return (
          <View key={a.key} style={{ position: 'absolute', left: x - parts.rail.button, top: y - parts.rail.button / 2 - space.sm, width: parts.rail.button * 2, alignItems: 'center' }}>
            <GlassButton icon={a.icon} solid={solid} size={parts.rail.button} label={a.label} accessibilityLabel={a.label} onPress={() => { onClose(); a.onPress(); }} testID={`radial-${a.key}`} />
          </View>
        );
      })}
      <View style={{ position: 'absolute', bottom: space.xxl, left: 0, right: 0, alignItems: 'center', paddingHorizontal: space.md, gap: space.sm }}>
        <Text variant="body.secondary" color={cinema.inkSoft} align="center">{w.t('video.radial.hint')}</Text>
        <Button variant="secondary" label={w.t('video.radial.list')} onPress={() => { onClose(); onList(); }} testID="radial-list" />
      </View>
    </View>
  );
}

/** Whether there is room for the radial circle; otherwise the list is used. */
export function radialFits(width: number, height: number): boolean {
  return width >= 320 && height >= 560;
}

/**
 * Ambient glow (web): the video's own colours, sampled on the device once a second from a tiny copy of the frame,
 * softened halfway toward Spirit, as a soft light behind the video. Nothing leaves the device and nothing is kept.
 * Off on Lite. If the frame cannot be read, there is simply no glow.
 */
export function AmbientGlow({ id, on }: { id: string; on: boolean }) {
  const [rgb, setRgb] = useState<[number, number, number] | null>(null);
  useEffect(() => {
    if (!on || Platform.OS !== 'web' || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const t = setInterval(() => {
      const video = document.querySelector(`[data-testid="video-player-${id}"] video, video[data-testid="video-player-${id}"]`) as HTMLVideoElement | null;
      if (!ctx || !video || video.readyState < 2) return;
      try {
        ctx.drawImage(video, 0, 0, 8, 8);
        const d = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) {
          r += d[i]!;
          g += d[i + 1]!;
          b += d[i + 2]!;
        }
        const n = d.length / 4;
        // Halfway toward Spirit (#5141D7), so the glow always stays within YuhShi's colours.
        setRgb([Math.round((r / n + 0x51) / 2), Math.round((g / n + 0x41) / 2), Math.round((b / n + 0xd7) / 2)]);
      } catch {
        clearInterval(t);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [id, on]);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  return (
    <View
      pointerEvents="none"
      testID="video-glow"
      style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundImage: `radial-gradient(60% 55% at 50% 45%, rgba(${r}, ${g}, ${b}, 0.55), rgba(${r}, ${g}, ${b}, 0) 72%)`, transitionProperty: 'background-image', transitionDuration: '1s' } as object}
    />
  );
}

/** While locked, only this shows: a single Unlock button, so pocket taps never act. */
export function Locked({ onUnlock }: { onUnlock: () => void }) {
  const { w } = useApp();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} testID="video-locked">
      <View style={{ position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 }} />
      <View style={{ position: 'absolute', bottom: insets.bottom + space.xl, left: 0, right: 0, alignItems: 'center' }}>
        <GlassButton icon="lock" label={w.t('video.controls.unlock')} accessibilityLabel={w.t('video.controls.unlockLong')} onPress={onUnlock} testID="video-unlock" />
      </View>
    </View>
  );
}

