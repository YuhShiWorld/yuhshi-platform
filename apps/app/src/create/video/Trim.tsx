/**
 * Trim on a strip of frames (owner, 2026-12-09: minimal editors). The strip shows the whole original video; the kept
 * parts sit on it as outlined blocks. Tap a block to choose it, drag its ends to trim (snapping to half seconds),
 * Split at the playhead, move it earlier or later, or delete it. Every drag also has buttons and keys, so it works
 * with a keyboard and a screen reader.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, View, type LayoutChangeEvent } from 'react-native';
import { radius, space } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { movePart, removePart, splitAt, trimPart, type VideoEdit } from './timeline';

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

/** A few small frames across the video, for the strip (web: a hidden player seeks and draws each). */
export function useFrames(url: string, seconds: number, count: number): string[] {
  const [frames, setFrames] = useState<string[]>([]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !seconds || typeof document === 'undefined') return;
    let live = true;
    const v = document.createElement('video');
    v.src = url;
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    const c = document.createElement('canvas');
    const out: string[] = [];
    const next = (i: number) => {
      if (!live || i >= count) return;
      v.currentTime = Math.min(seconds - 0.05, ((i + 0.5) / count) * seconds);
    };
    v.addEventListener('seeked', () => {
      if (!live) return;
      const h = 72;
      c.height = h;
      c.width = Math.max(1, Math.round((v.videoWidth / Math.max(1, v.videoHeight)) * h));
      c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
      try {
        out.push(c.toDataURL('image/jpeg', 0.6));
      } catch {
        out.push('');
      }
      setFrames([...out]);
      next(out.length);
    });
    v.addEventListener('loadeddata', () => next(0));
    return () => {
      live = false;
      v.removeAttribute('src');
      v.load();
    };
  }, [url, seconds, count]);
  return frames;
}

export function TrimPanel({ edit, set, seconds, now, url, onSeek }: { edit: VideoEdit; set: (e: VideoEdit) => void; seconds: number; now: () => number; url: string; onSeek: (t: number) => void }) {
  const { w } = useApp();
  const { colors, rtl } = useTheme();
  const frames = useFrames(url, seconds, 8);
  const [width, setWidth] = useState(0);
  const [chosen, setChosen] = useState<string | null>(edit.parts[0]?.id ?? null);
  const part = edit.parts.find((p) => p.id === chosen) ?? edit.parts[0]!;
  const i = edit.parts.findIndex((p) => p.id === part.id);
  const x = (t: number) => (t / Math.max(0.01, seconds)) * width;
  const editRef = useRef(edit);
  editRef.current = edit;
  const handle = (side: 'start' | 'end') =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => undefined,
      onPanResponderMove: (_e, g) => {
        const steps = Math.round(((rtl ? -g.dx : g.dx) / Math.max(1, width)) * seconds * 2) / 2;
        const p = editRef.current.parts.find((q) => q.id === part.id);
        if (!p || !steps) return;
        const base = (handles.current.base ??= { start: p.start, end: p.end });
        const target = base[side] + steps;
        const delta = Math.round((target - p[side]) * 2) / 2;
        if (delta) set(trimPart(editRef.current, p.id, side, delta, seconds));
      },
      onPanResponderRelease: () => {
        handles.current.base = undefined;
        onSeek(side === 'start' ? (editRef.current.parts.find((q) => q.id === part.id)?.start ?? 0) : Math.max(0, (editRef.current.parts.find((q) => q.id === part.id)?.end ?? 0.1) - 0.1));
      },
    });
  const handles = useRef<{ base?: { start: number; end: number } }>({});
  const starts = useMemo(() => handle('start'), [part.id, width, seconds, rtl]); // eslint-disable-line react-hooks/exhaustive-deps
  const ends = useMemo(() => handle('end'), [part.id, width, seconds, rtl]); // eslint-disable-line react-hooks/exhaustive-deps
  const side = (t: number) => (rtl ? { right: x(t) } : { left: x(t) });
  const grip = 14;
  return (
    <View style={{ gap: space.sm }}>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: 64, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, flexDirection: rtl ? 'row-reverse' : 'row' }}
        testID="video-trim-strip"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {frames.map((f, k) => (Platform.OS === 'web' && f ? <img key={k} src={f} alt="" style={{ flex: 1, minWidth: 0, height: '100%', objectFit: 'cover', opacity: 0.55 }} /> : <View key={k} style={{ flex: 1 }} />))}
        {width
          ? edit.parts.map((p) => {
              const on = p.id === part.id;
              return (
                <Pressable
                  key={p.id}
                  onPress={() => {
                    setChosen(p.id);
                    onSeek(p.start);
                  }}
                  style={{ position: 'absolute', top: 0, bottom: 0, ...side(p.start), width: Math.max(4, x(p.end) - x(p.start)), borderWidth: on ? 3 : 2, borderColor: on ? colors.brand.fill : colors.text.secondary, borderRadius: radius.sm, backgroundColor: on ? 'rgba(81,65,215,0.12)' : 'transparent' }}
                />
              );
            })
          : null}
        {width ? (
          <>
            <View {...starts.panHandlers} style={{ position: 'absolute', top: 0, bottom: 0, ...(rtl ? { right: x(part.start) - grip / 2 } : { left: x(part.start) - grip / 2 }), width: grip, borderRadius: 4, backgroundColor: colors.brand.fill }} testID="video-trim-start" />
            <View {...ends.panHandlers} style={{ position: 'absolute', top: 0, bottom: 0, ...(rtl ? { right: x(part.end) - grip / 2 } : { left: x(part.end) - grip / 2 }), width: grip, borderRadius: 4, backgroundColor: colors.brand.fill }} testID="video-trim-end" />
          </>
        ) : null}
      </View>
      <Text variant="body.secondary" tone="secondary" testID="video-trim-chosen">
        {w.t('videoEditor.part', { n: i + 1, from: clock(part.start), to: clock(part.end) })}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" icon="split" label={w.t('videoEditor.splitShort')} accessibilityLabel={w.t('videoEditor.split')} onPress={() => set(splitAt(edit, now()))} testID="video-editor-split" />
        <Button size="sm" variant="secondary" label={w.t('videoEditor.trimStartHere')} onPress={() => set(trimPart(edit, part.id, 'start', Math.round((now() - part.start) * 2) / 2, seconds))} testID="video-trim-start-here" />
        <Button size="sm" variant="secondary" label={w.t('videoEditor.trimEndHere')} onPress={() => set(trimPart(edit, part.id, 'end', Math.round((now() - part.end) * 2) / 2, seconds))} testID="video-trim-end-here" />
        {edit.parts.length > 1 ? (
          <>
            <Button size="sm" variant="secondary" label={w.t('videoEditor.earlier')} disabled={i === 0} onPress={() => set(movePart(edit, part.id, -1))} testID={`video-part-${i}-earlier`} />
            <Button size="sm" variant="secondary" label={w.t('videoEditor.later')} disabled={i === edit.parts.length - 1} onPress={() => set(movePart(edit, part.id, 1))} testID={`video-part-${i}-later`} />
            <Button size="sm" variant="ghost" icon="delete" label={w.t('videoEditor.removePart')} onPress={() => set(removePart(edit, part.id))} testID={`video-part-${i}-remove`} />
          </>
        ) : null}
      </View>
    </View>
  );
}
