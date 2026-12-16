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
import { Button, Text, useInputKind, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { tick } from '../../haptics';
import { FRAME_SECONDS, movePart, preciseClock, removePart, snapTime, splitAt, stripWindow, trimStep, trimTo, type VideoEdit } from './timeline';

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

/**
 * The sound as a wave along the strip (owner, 2026-12-15): the loudest moment in each of `bars` slices, 0 to 1. Web
 * decodes the video's own sound once; an empty list where there is no sound or no decoder, and the strip shows none.
 */
export function useWave(url: string, bars: number): number[] {
  const [wave, setWave] = useState<number[]>([]);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof fetch === 'undefined' || typeof OfflineAudioContext === 'undefined') return;
    let live = true;
    void fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => new OfflineAudioContext(1, 1, 48000).decodeAudioData(b))
      .then((audio) => {
        const ch = audio.getChannelData(0);
        const each = Math.max(1, Math.floor(ch.length / bars));
        const peaks: number[] = [];
        for (let i = 0; i < bars; i++) {
          let top = 0;
          for (let j = i * each, end = Math.min(ch.length, j + each); j < end; j += 16) top = Math.max(top, Math.abs(ch[j]!));
          peaks.push(top);
        }
        const most = Math.max(0.0001, ...peaks);
        if (live) setWave(most < 0.001 ? [] : peaks.map((v) => v / most));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [url, bars]);
  return wave;
}

export function TrimPanel({ edit, set, seconds, at, url, onSeek }: { edit: VideoEdit; set: (e: VideoEdit) => void; seconds: number; at: number; url: string; onSeek: (t: number) => void }) {
  const { w } = useApp();
  const { colors, rtl } = useTheme();
  const frames = useFrames(url, seconds, 8);
  const wave = useWave(url, T.waveBars);
  const buttons = useInputKind().buttons;
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  // The strip follows the playing line when zoomed, but holds still while something is being dragged.
  const held = useRef<number | null>(null);
  const [chosen, setChosen] = useState<string | null>(edit.parts[0]?.id ?? null);
  const [dragging, setDragging] = useState<'start' | 'end' | 'line' | null>(null);
  const part = edit.parts.find((p) => p.id === chosen) ?? edit.parts[0]!;
  const i = edit.parts.findIndex((p) => p.id === part.id);
  const view = stripWindow(seconds, zoom, held.current ?? at);
  const span = view.span;
  const x = (t: number) => ((t - view.from) / span) * width;
  const latest = useRef({ edit, part, width, seconds, rtl, set, onSeek, view, zoom, at });
  latest.current = { edit, part, width, seconds, rtl, set, onSeek, view, zoom, at };
  // Close to a whole step it settles on it, so Zoom out always comes back to the whole video.
  const zoomTo = (z: number) => {
    const near = Math.round(z);
    setZoom(Math.min(T.zoomMax, Math.max(1, Math.abs(z - near) < 0.1 ? near : Math.round(z * 100) / 100)));
  };
  // The buttons go a whole step in or out (1, 2, 4, 8), from wherever a pinch left it.
  const zoomBy = (up: boolean) => {
    const k = Math.log(zoom) / Math.log(T.zoomStep);
    zoomTo(T.zoomStep ** (up ? Math.floor(k + 0.05) + 1 : Math.ceil(k - 0.05) - 1));
  };

  // A handle: drag it, and the part's end follows to a tenth of a second while the playing line shows its frame.
  // It clicks onto the playing line and the other parts' edges (owner, 2026-12-15), with one light tap as it catches.
  const handle = (side: 'start' | 'end') => {
    let base = 0;
    let line = 0;
    let caught: number | null = null;
    const end = () => {
      held.current = null;
      setDragging(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const L = latest.current;
        base = L.part[side];
        line = L.at;
        caught = null;
        held.current = L.view.from + L.view.span / 2;
        setDragging(side);
      },
      onPanResponderMove: (_e, g) => {
        const L = latest.current;
        const raw = base + ((L.rtl ? -g.dx : g.dx) / Math.max(1, L.width)) * L.view.span;
        const targets = [line, ...L.edit.parts.filter((q) => q.id !== L.part.id).flatMap((q) => [q.start, q.end])];
        const snap = snapTime(raw, targets, (T.snapPx / Math.max(1, L.width)) * L.view.span);
        if (snap.caught !== null && snap.caught !== caught) tick();
        caught = snap.caught;
        const next = snap.caught !== null ? trimTo(L.edit, L.part.id, side, snap.t, L.seconds, 0.001) : trimTo(L.edit, L.part.id, side, raw, L.seconds, trimStep(L.zoom));
        if (next !== L.edit) L.set(next);
        const p = next.parts.find((q) => q.id === L.part.id)!;
        L.onSeek(side === 'start' ? p.start : Math.max(p.start, p.end - 0.05));
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  };
  const starts = useMemo(() => handle('start'), []); // eslint-disable-line react-hooks/exhaustive-deps
  const ends = useMemo(() => handle('end'), []); // eslint-disable-line react-hooks/exhaustive-deps

  // The strip: a tap chooses the part under the finger and moves the playing line there; a drag scrubs.
  // Two fingers pinch it to zoom around the playing line.
  const strip = useMemo(() => {
    let from = 0;
    let pinch: { gap: number; zoom: number } | null = null;
    let win = { from: 0, span: 1 };
    const at = (px: number) => {
      const L = latest.current;
      return Math.min(L.seconds, Math.max(0, win.from + ((L.rtl ? L.width - px : px) / Math.max(1, L.width)) * win.span));
    };
    const gapOf = (touches: readonly { pageX: number; pageY: number }[]) => Math.hypot(touches[0]!.pageX - touches[1]!.pageX, touches[0]!.pageY - touches[1]!.pageY);
    const end = () => {
      pinch = null;
      held.current = null;
      setDragging(null);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const L = latest.current;
        win = L.view;
        held.current = win.from + win.span / 2;
        from = e.nativeEvent.locationX;
        const t = at(from);
        const hit = L.edit.parts.find((p) => t >= p.start && t <= p.end);
        if (hit) setChosen(hit.id);
        L.onSeek(t);
        setDragging('line');
      },
      onPanResponderMove: (e, g) => {
        const touches = e.nativeEvent.touches ?? [];
        if (touches.length >= 2) {
          if (!pinch) pinch = { gap: Math.max(1, gapOf(touches)), zoom: latest.current.zoom };
          held.current = null;
          zoomTo(pinch.zoom * (gapOf(touches) / pinch.gap));
          return;
        }
        if (!pinch) latest.current.onSeek(at(from + g.dx));
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A trackpad pinch or Ctrl and the wheel zooms it on computers (the browser sends both as a wheel with Ctrl).
  // It listens itself, not passively, so the page doesn't zoom as well.
  const stripNode = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const node = stripNode.current;
    if (Platform.OS !== 'web' || !node?.addEventListener) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      zoomTo(latest.current.zoom * Math.exp(-e.deltaY / 200));
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keys on a handle (web): arrows a tenth of a second, Page Up and Page Down a second.
  const keysFor = (side: 'start' | 'end') => (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    const k = e.nativeEvent.key;
    const fwd = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    const one = (e.nativeEvent as { altKey?: boolean }).altKey ? FRAME_SECONDS : T.stepSeconds;
    const by = k === fwd || k === 'ArrowUp' ? one : k === back || k === 'ArrowDown' ? -one : k === 'PageUp' ? T.bigStepSeconds : k === 'PageDown' ? -T.bigStepSeconds : 0;
    if (!by) return;
    e.preventDefault?.();
    nudge(side, by);
  };
  const nudge = (side: 'start' | 'end', by: number) => {
    const next = trimTo(edit, part.id, side, part[side] + by, seconds, Math.abs(by) < T.stepSeconds ? FRAME_SECONDS : T.stepSeconds);
    set(next);
    const p = next.parts.find((q) => q.id === part.id)!;
    onSeek(side === 'start' ? p.start : Math.max(p.start, p.end - 0.05));
  };

  const side = (t: number) => (rtl ? { right: x(t) } : { left: x(t) });
  const hit = T.handleHitPx;
  const grip = 12;
  const line = Math.min(width, Math.max(0, x(at)));
  const shownAt = dragging === 'start' ? part.start : dragging === 'end' ? part.end : at;
  // Hundredths when zoomed in, or whenever a time sits between tenths (a frame step), so every step shows.
  const digits = (t: number): 1 | 2 => (zoom >= T.frameStepsFromZoom || Math.abs(t * 10 - Math.round(t * 10)) > 0.001 ? 2 : 1);
  const inView = (t: number) => t >= view.from - 0.001 && t <= view.from + span + 0.001;
  const labelWidth = 76;
  const labelLeft = Math.min(Math.max(0, x(shownAt) - labelWidth / 2), Math.max(0, width - labelWidth));
  const handleView = (s: 'start' | 'end') => {
    const t = part[s];
    const label = w.t(s === 'start' ? 'videoEditor.partStart' : 'videoEditor.partEnd', { n: i + 1 });
    const value = preciseClock(t, digits(t));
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
            <Text variant="data.value" tone={dragging ? 'primary' : 'secondary'} accessibilityLiveRegion={dragging ? 'polite' : 'none'} testID="video-trim-time">{preciseClock(shownAt, digits(shownAt))}</Text>
          </View>
        ) : null}
      </View>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: 64, marginHorizontal: hit / 2 }}
      >
        <View
          {...strip.panHandlers}
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.background.secondary, touchAction: 'none' } as object}
          ref={(n: unknown) => {
            stripNode.current = n as HTMLElement | null;
          }}
          testID="video-trim-strip"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {width && Platform.OS === 'web'
            ? frames.map((f, k) => {
                const a = (k / 8) * seconds;
                const b2 = ((k + 1) / 8) * seconds;
                return f ? <img key={k} src={f} alt="" draggable={false} style={{ position: 'absolute', top: 0, height: '100%', ...(rtl ? { right: x(a) } : { left: x(a) }), width: Math.max(0, x(b2) - x(a)), objectFit: 'cover', opacity: 0.55, pointerEvents: 'none' }} /> : null;
              })
            : null}
          {/* The sound, as a wave along the bottom of the strip. */}
          {width && wave.length
            ? wave.map((v, k) => {
                const a = (k / wave.length) * seconds;
                if (a + seconds / wave.length < view.from || a > view.from + span) return null;
                const bw = Math.max(1, x(a + seconds / wave.length) - x(a) - 1);
                return <View key={`w${k}`} pointerEvents="none" style={{ position: 'absolute', bottom: 2, height: Math.max(1, Math.round(v * 18)), width: bw, ...(rtl ? { right: x(a) } : { left: x(a) }), borderRadius: 1, backgroundColor: neutral.white, opacity: 0.7 }} />;
              })
            : null}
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
            {inView(part.start) ? handleView('start') : null}
            {inView(part.end) ? handleView('end') : null}
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" variant="secondary" label={w.t('videoEditor.frameBackShort')} accessibilityLabel={w.t('videoEditor.frameBack')} disabled={at <= 0} onPress={() => onSeek(Math.max(0, Math.round((at - FRAME_SECONDS) * 1000) / 1000))} testID="video-frame-back" />
        <Button size="sm" variant="secondary" label={w.t('videoEditor.frameForwardShort')} accessibilityLabel={w.t('videoEditor.frameForward')} disabled={at >= seconds - FRAME_SECONDS / 2} onPress={() => onSeek(Math.min(seconds, Math.round((at + FRAME_SECONDS) * 1000) / 1000))} testID="video-frame-forward" />
        {buttons ? (
          <>
            <Button size="sm" variant="secondary" label={w.t('videoEditor.zoomOut')} disabled={zoom <= 1} onPress={() => zoomBy(false)} testID="video-trim-zoom-out" />
            <Button size="sm" variant="secondary" label={w.t('videoEditor.zoomIn')} disabled={zoom >= T.zoomMax} onPress={() => zoomBy(true)} testID="video-trim-zoom-in" />
          </>
        ) : null}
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
