/**
 * Trim on a strip of frames (owner, 2026-12-09: "drag the start and end handles straight on the strip; a playing line
 * moves along it with the exact time shown, to aim precisely"). The strip shows the whole original video; the kept
 * parts sit on it as outlined blocks. Tap a block to choose it; drag its handles to trim, to a tenth of a second, and
 * the playing line jumps to the handle so its frame shows; tap or drag the strip to move the playing line. Split at
 * the playing line, move a part earlier or later, or delete it. Each handle is also a slider for keys and screen
 * readers (arrows a tenth, Page Up and Page Down a second).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, type LayoutChangeEvent } from 'react-native';
import { create } from '@yuhshi/registers';
import { cinemaDark, neutral, radius, space } from '@yuhshi/tokens';
import { Button, Text, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { movePart, preciseClock, removePart, splitAt, trimTo, type VideoEdit } from './timeline';

const T = create.editor.video.trim;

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

export function TrimPanel({ edit, set, seconds, at, url, onSeek }: { edit: VideoEdit; set: (e: VideoEdit) => void; seconds: number; at: number; url: string; onSeek: (t: number) => void }) {
  const { w } = useApp();
  const { colors, rtl } = useTheme();
  const frames = useFrames(url, seconds, 8);
  const [width, setWidth] = useState(0);
  const [chosen, setChosen] = useState<string | null>(edit.parts[0]?.id ?? null);
  const [dragging, setDragging] = useState<'start' | 'end' | 'line' | null>(null);
  const part = edit.parts.find((p) => p.id === chosen) ?? edit.parts[0]!;
  const i = edit.parts.findIndex((p) => p.id === part.id);
  const span = Math.max(0.01, seconds);
  const x = (t: number) => (t / span) * width;
  const latest = useRef({ edit, part, width, seconds, rtl, set, onSeek });
  latest.current = { edit, part, width, seconds, rtl, set, onSeek };

  // A handle: drag it, and the part's end follows to a tenth of a second while the playing line shows its frame.
  const handle = (side: 'start' | 'end') => {
    let base = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        base = latest.current.part[side];
        setDragging(side);
      },
      onPanResponderMove: (_e, g) => {
        const L = latest.current;
        const to = base + ((L.rtl ? -g.dx : g.dx) / Math.max(1, L.width)) * L.seconds;
        const next = trimTo(L.edit, L.part.id, side, to, L.seconds);
        if (next !== L.edit) L.set(next);
        const p = next.parts.find((q) => q.id === L.part.id)!;
        L.onSeek(side === 'start' ? p.start : Math.max(p.start, p.end - 0.05));
      },
      onPanResponderRelease: () => setDragging(null),
      onPanResponderTerminate: () => setDragging(null),
    });
  };
  const starts = useMemo(() => handle('start'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const ends = useMemo(() => handle('end'), []); // eslint-disable-line react-hooks/exhaustive-deps

  // The strip: a tap chooses the part under the finger and moves the playing line there; a drag scrubs.
  const strip = useMemo(() => {
    let from = 0;
    const at = (px: number) => {
      const L = latest.current;
      return Math.min(L.seconds, Math.max(0, ((L.rtl ? L.width - px : px) / Math.max(1, L.width)) * L.seconds));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        from = e.nativeEvent.locationX;
        const t = at(from);
        const hit = latest.current.edit.parts.find((p) => t >= p.start && t <= p.end);
        if (hit) setChosen(hit.id);
        latest.current.onSeek(t);
        setDragging('line');
      },
      onPanResponderMove: (_e, g) => latest.current.onSeek(at(from + g.dx)),
      onPanResponderRelease: () => setDragging(null),
      onPanResponderTerminate: () => setDragging(null),
    });
  }, []);

  // Keys on a handle (web): arrows a tenth of a second, Page Up and Page Down a second.
  const keysFor = (side: 'start' | 'end') => (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    const k = e.nativeEvent.key;
    const fwd = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const by = k === fwd || k === 'ArrowUp' ? T.stepSeconds : k === back || k === 'ArrowDown' ? -T.stepSeconds : k === 'PageUp' ? T.bigStepSeconds : k === 'PageDown' ? -T.bigStepSeconds : 0;
    if (!by) return;
    e.preventDefault?.();
    nudge(side, by);
  };
  const nudge = (side: 'start' | 'end', by: number) => {
    const next = trimTo(edit, part.id, side, part[side] + by, seconds);
    set(next);
    const p = next.parts.find((q) => q.id === part.id)!;
    onSeek(side === 'start' ? p.start : Math.max(p.start, p.end - 0.05));
  };

  const side = (t: number) => (rtl ? { right: x(t) } : { left: x(t) });
  const hit = T.handleHitPx;
  const grip = 12;
  const line = Math.min(width, Math.max(0, x(at)));
  const shownAt = dragging === 'start' ? part.start : dragging === 'end' ? part.end : at;
  const labelWidth = 64;
  const labelLeft = Math.min(Math.max(0, x(shownAt) - labelWidth / 2), Math.max(0, width - labelWidth));
  const handleView = (s: 'start' | 'end') => {
    const t = part[s];
    const label = w.t(s === 'start' ? 'videoEditor.partStart' : 'videoEditor.partEnd', { n: i + 1 });
    const value = preciseClock(t);
    return (
      <View
        key={s}
        {...(s === 'start' ? starts : ends).panHandlers}
        accessible
        focusable
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: 0, max: seconds, now: t, text: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(ev) => nudge(s, ev.nativeEvent.actionName === 'increment' ? T.stepSeconds : -T.stepSeconds)}
        {...(Platform.OS === 'web' ? ({ role: 'slider', 'aria-valuemin': 0, 'aria-valuemax': seconds, 'aria-valuenow': t, 'aria-valuetext': value, tabIndex: 0, onKeyDown: keysFor(s) } as object) : {})}
        testID={`video-trim-${s}`}
        style={{ position: 'absolute', top: -space.xs, bottom: -space.xs, width: hit, alignItems: 'center', justifyContent: 'center', ...(rtl ? { right: x(t) - hit / 2 } : { left: x(t) - hit / 2 }), cursor: 'ew-resize', touchAction: 'none' } as object}
      >
        <View pointerEvents="none" style={{ width: grip, alignSelf: 'stretch', marginVertical: space.xs, borderRadius: radius.sm, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 2, height: 18, borderRadius: 1, backgroundColor: neutral.white }} />
        </View>
      </View>
    );
  };
  return (
    <View style={{ gap: space.xs }}>
      {/* The exact time over the playing line (or the handle being dragged). */}
      <View style={{ height: 22 }} pointerEvents="none">
        {width ? (
          <View style={{ position: 'absolute', width: labelWidth, alignItems: 'center', ...(rtl ? { right: labelLeft } : { left: labelLeft }) }}>
            <Text variant="data.value" tone={dragging ? 'primary' : 'secondary'} accessibilityLiveRegion={dragging ? 'polite' : 'none'} testID="video-trim-time">{preciseClock(shownAt)}</Text>
          </View>
        ) : null}
      </View>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: 64, marginHorizontal: hit / 2 }}
      >
        <View
          {...strip.panHandlers}
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, flexDirection: rtl ? 'row-reverse' : 'row', touchAction: 'none' } as object}
          testID="video-trim-strip"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {frames.map((f, k) => (Platform.OS === 'web' && f ? <img key={k} src={f} alt="" draggable={false} style={{ flex: 1, minWidth: 0, height: '100%', objectFit: 'cover', opacity: 0.55, pointerEvents: 'none' }} /> : <View key={k} pointerEvents="none" style={{ flex: 1 }} />))}
          {width
            ? edit.parts.map((p) => {
                const on = p.id === part.id;
                return (
                  <View
                    key={p.id}
                    pointerEvents="none"
                    testID={`video-trim-part-${edit.parts.indexOf(p)}`}
                    style={{ position: 'absolute', top: 0, bottom: 0, ...side(p.start), width: Math.max(4, x(p.end) - x(p.start)), borderWidth: on ? 3 : 2, borderColor: on ? colors.brand.fill : colors.text.secondary, borderRadius: radius.sm }}
                  />
                );
              })
            : null}
        </View>
        {width ? (
          <>
            {/* The playing line, with a soft edge so it shows on any frame. */}
            <View pointerEvents="none" testID="video-trim-line" style={{ position: 'absolute', top: -space.xs, bottom: -space.xs, width: 2, borderRadius: 1, backgroundColor: neutral.white, ...(rtl ? { right: line - 1 } : { left: line - 1 }), borderColor: cinemaDark.glassStrong, borderWidth: 0.5 }} />
            {handleView('start')}
            {handleView('end')}
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" icon="split" label={w.t('videoEditor.splitShort')} accessibilityLabel={w.t('videoEditor.split')} onPress={() => set(splitAt(edit, at))} testID="video-editor-split" />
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
