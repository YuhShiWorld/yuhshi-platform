import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { create, exchanges } from '@yuhshi/registers';
import { parts as P, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Text, useCinema, useTheme } from '@yuhshi/ui';
import { useApp } from '../../context';
import { CONTENT_MAX, Padded, TopBar, useWide } from '../../components/Chrome';
import type { FilterId, Light } from '../color';
import { clampSetting } from '../edits';
import { Stepper, TextTool } from '../controls';
import type { Problem } from './encode';
import type { FramePainter } from './paint';
import { enhanceFor } from './enhance';
import type { EditPreset } from './host';
import {
  changeVideo,
  fitToLimit,
  isUntouched,
  movePart,
  playLength,
  redoVideo,
  removePart,
  splitAt,
  startVideoEdit,
  trimPart,
  undoVideo,
  videoHistoryOf,
  type Speed,
  type VideoEdit,
  type VideoHistory,
} from './timeline';

/**
 * The video editor (L27, W6.4), web: parts (trim, split, remove, reorder), speed, the same light and YuhShi filters as
 * photos, text, and sound. Every control is a button, so it works by touch, keyboard and screen reader, at 200% text
 * and right to left. The preview is painted by the same painter as the result. Nothing is sent until Done.
 */
const V = create.editor.video;
type Tool = (typeof V.tools)[number];
const LIGHT_KEYS = Object.keys(create.editor.light) as (keyof Light)[];
const FILTERS = create.editor.filters as FilterId[];
const PREVIEW_SHORT = 360;

export type VideoResult = { blob: Blob; seconds: number } | 'as-chosen';

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

type Engine = typeof import('./encode');
type Read = Exclude<Awaited<ReturnType<Engine['readOriginal']>>, Problem>;

export function VideoEditor({ file, preset, onDone, onCancel }: { file: Blob; preset?: EditPreset; onDone: (r: VideoResult) => void; onCancel: () => void }) {
  const { w, lite } = useApp();
  const { colors } = useTheme();
  const cinema = useCinema();
  const wide = useWide();
  // The preview never takes more than half the screen's height, so the controls stay in reach at large text.
  const screenHeight = useWindowDimensions().height;
  const [read, setRead] = useState<Read | Problem | null>(null);
  const engine = useRef<Engine | null>(null);
  const [h, setH] = useState<VideoHistory | null>(null);
  const [tool, setTool] = useState<Tool>('parts');
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const [making, setMaking] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  // Enhance: measuring the frames, or the note when the video already looks its best.
  const [enhancing, setEnhancing] = useState(false);
  const [enhanceNote, setEnhanceNote] = useState<'good' | 'failed' | null>(null);
  // The painted preview canvas is placed inside this box (a plain element on the web).
  const host = useRef<unknown>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const painter = useRef<FramePainter | null>(null);
  const editRef = useRef<VideoEdit | null>(null);
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    let live = true;
    // The reader, painter and encoder load only now, as one piece.
    void import('./encode').then((m) => {
      engine.current = m;
      return m.readOriginal(file);
    }).then((r) => {
      if (!live) return;
      setRead(r);
      if (typeof r !== 'string') {
        const first = startVideoEdit(r.info.seconds);
        const speed = (create.editor.video.speeds as readonly Speed[]).find((x) => x === preset?.speed);
        setH(videoHistoryOf(fitToLimit(speed ? { ...first, speed } : first)));
      }
    });
    return () => {
      live = false;
    };
  }, [file]);

  const e = h?.now ?? null;
  editRef.current = e;
  const set = (patch: Partial<VideoEdit>) => setH((old) => (old ? changeVideo(old, { ...old.now, ...patch }) : old));
  const info = read && typeof read !== 'string' ? read.info : null;

  // The preview: a hidden player feeds the painter; the painted canvas is what the person sees.
  useEffect(() => {
    if (!info || !engine.current) return;
    const size = engine.current.outputSize(info.width, info.height, PREVIEW_SHORT);
    const p = new engine.current.FramePainter(size.width, size.height);
    painter.current = p;
    p.canvas.style.width = '100%';
    p.canvas.style.height = '100%';
    p.canvas.setAttribute('role', 'img');
    p.canvas.setAttribute('aria-label', w.t('videoEditor.previewLabel'));
    p.canvas.setAttribute('data-testid', 'video-editor-preview');
    const box = host.current as unknown as HTMLElement | null;
    box?.appendChild(p.canvas);
    const v = document.createElement('video');
    v.src = url;
    v.playsInline = true;
    v.preload = 'auto';
    video.current = v;
    let frame = 0;
    // HDR recordings are shown through YuhShi's own conversion, exactly as they will be saved.
    const hdr = info.hdr ? new engine.current.HdrToSdr() : null;
    let converting = false;
    const show = (ed: VideoEdit, out: number) => {
      if (!hdr) return p.paint(v, 0, ed, out);
      if (converting) return;
      let f: VideoFrame;
      try {
        f = new VideoFrame(v);
      } catch {
        return;
      }
      converting = true;
      // A frame taken from the player keeps the phone's turn as a note, not in its pixels.
      const turn = (f as VideoFrame & { rotation?: number }).rotation ?? info.rotation;
      void hdr
        .convert(f)
        .then((c) => (c ? p.paint(c, turn, ed, out) : p.paint(v, 0, ed, out)))
        .finally(() => {
          f.close();
          converting = false;
        });
    };
    const draw = () => {
      const ed = editRef.current;
      if (ed && v.readyState >= 2) {
        // Playing parts in order: at the end of one, go on to the next; after the last, stop at the start.
        const i = ed.parts.findIndex((q) => v.currentTime >= q.start - 0.02 && v.currentTime < q.end);
        if (i < 0 || v.currentTime >= ed.parts[i]!.end - 0.02) {
          const at = ed.parts.findIndex((q) => q.end > v.currentTime + 0.02 && q.start >= v.currentTime - 0.02);
          const nextPart = i >= 0 ? ed.parts[i + 1] : ed.parts[at] ?? null;
          if (nextPart && !v.paused) v.currentTime = nextPart.start;
          else if (!v.paused) {
            v.pause();
            v.currentTime = ed.parts[0]!.start;
            setPlaying(false);
          }
        }
        const index = Math.max(0, ed.parts.findIndex((q) => v.currentTime >= q.start - 0.02 && v.currentTime <= q.end));
        const before = ed.parts.slice(0, index).reduce((n, q) => n + (q.end - q.start), 0);
        const out = (before + Math.max(0, v.currentTime - (ed.parts[index]?.start ?? 0))) / ed.speed;
        // The browser turns phone videos upright itself when it shows them.
        show(ed, out);
        setNow(out);
      }
      frame = requestAnimationFrame(draw);
    };
    v.addEventListener('loadeddata', () => {
      v.currentTime = editRef.current?.parts[0]?.start ?? 0;
    });
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      v.pause();
      v.removeAttribute('src');
      v.load();
      p.canvas.remove();
    };
    // The preview is made once for the video; the edit is read on every frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, url]);

  useEffect(() => {
    if (!video.current || !e) return;
    video.current.playbackRate = e.speed;
    video.current.muted = !e.sound;
  }, [e]);

  const play = () => {
    const v = video.current;
    if (!v || !e) return;
    if (playing) {
      v.pause();
      setPlaying(false);
    } else {
      if (!e.parts.some((q) => v.currentTime >= q.start && v.currentTime < q.end - 0.05)) v.currentTime = e.parts[0]!.start;
      void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };
  const seek = (by: number) => {
    const v = video.current;
    if (!v || !e) return;
    const p = e.parts.find((q) => v.currentTime >= q.start - 0.02 && v.currentTime <= q.end) ?? e.parts[0]!;
    v.currentTime = Math.min(p.end - 0.05, Math.max(p.start, v.currentTime + by * e.speed));
  };

  /** Enhance on: measures a few frames across the kept parts and sets the light it suggests. Off: takes it away. */
  async function toggleEnhance() {
    if (!e || !info || !engine.current) return;
    setEnhanceNote(null);
    if (e.enhance) return set({ enhance: null });
    setEnhancing(true);
    const n = V.enhance.sampleFrames;
    const total = e.parts.reduce((s, q) => s + (q.end - q.start), 0);
    // Times spread evenly through what is kept, in the original's seconds.
    const times = Array.from({ length: n }, (_, i) => {
      let at = ((i + 0.5) / n) * total;
      for (const q of e.parts) {
        if (at <= q.end - q.start) return q.start + at;
        at -= q.end - q.start;
      }
      return e.parts[0]!.start;
    });
    const m = await engine.current.measureForEnhance(url, times, info.hdr, V.enhance.sampleShortSidePx);
    setEnhancing(false);
    if (!m) return setEnhanceNote('failed');
    const extra = enhanceFor(m);
    if (!Object.keys(extra).length) return setEnhanceNote('good');
    set({ enhance: extra });
  }

  async function done() {
    if (!e || !read || typeof read === 'string') return;
    const fitted = fitToLimit(e);
    // HDR is always made again in normal colour, so every phone shows the same colours (owner, 2026-12-08).
    if (!read.info.hdr && isUntouched(fitted, read.info.seconds) && file.size <= exchanges.video.maxBytes) return onDone('as-chosen');
    setFailed(false);
    setMaking(0);
    const out = await engine.current!.renderVideo(read, fitted, { lite, onProgress: (k) => setMaking(Math.round(k * 100)) });
    setMaking(null);
    if (typeof out === 'string') return setFailed(true);
    onDone(out);
  }

  const total = e ? playLength(e) : 0;
  const cut = info && e && playLength(fitToLimit(e)) < playLength(e);
  const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;

  return (
    <View role="dialog" aria-modal aria-label={w.t('videoEditor.title')} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 60, backgroundColor: cinema.background }} testID="video-editor">
      <TopBar title={w.t('videoEditor.title')} back={{ label: w.t('common.cancel'), onPress: onCancel }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: P.page.edge }}>
        <View style={{ width: '100%', maxWidth: wide ? CONTENT_MAX * 1.6 : CONTENT_MAX, alignSelf: 'center', gap: space.lg, paddingTop: space.md, flexDirection: wide ? 'row' : 'column', alignItems: 'flex-start' }}>
          {!read ? (
            <Padded>
              <Text variant="body.primary" accessibilityLiveRegion="polite">{w.t('videoEditor.loading')}</Text>
            </Padded>
          ) : typeof read === 'string' ? (
            <Padded>
              <View style={{ gap: space.md }}>
                <Text variant="body.primary">{w.t('videoEditor.cantEdit')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                  <Button label={w.t('videoEditor.sendAsIs')} onPress={() => onDone('as-chosen')} testID="video-editor-as-is" />
                  <Button variant="ghost" label={w.t('common.cancel')} onPress={onCancel} />
                </View>
              </View>
            </Padded>
          ) : e && info ? (
            <>
              <View style={{ width: wide ? '50%' : '100%', gap: space.md }}>
                <Padded>
                  <View
                    ref={host as never}
                    style={{ width: '100%', maxWidth: Math.round(Math.min(420, screenHeight * 0.5) * (info.width / info.height)), aspectRatio: info.width / info.height, alignSelf: 'center', borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }}
                  />
                </Padded>
                <Padded>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
                    <Button size="sm" variant="primary" label={w.t(playing ? 'videoEditor.pause' : 'videoEditor.play')} onPress={play} testID="video-editor-play" />
                    <Button size="sm" variant="secondary" label={w.t('videoEditor.backShort')} accessibilityLabel={w.t('videoEditor.back')} onPress={() => seek(-1)} testID="video-editor-back" />
                    <Button size="sm" variant="secondary" label={w.t('videoEditor.forwardShort')} accessibilityLabel={w.t('videoEditor.forward')} onPress={() => seek(1)} testID="video-editor-forward" />
                    <Text variant="body.secondary" tone="secondary">{w.t('videoEditor.time', { now: clock(now), total: clock(total) })}</Text>
                  </View>
                </Padded>
                <Padded>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    <Button size="sm" variant="ghost" label={w.t('editor.undo')} disabled={!h?.past.length} onPress={() => setH((o) => (o ? undoVideo(o) : o))} testID="video-editor-undo" />
                    <Button size="sm" variant="ghost" label={w.t('editor.redo')} disabled={!h?.future.length} onPress={() => setH((o) => (o ? redoVideo(o) : o))} testID="video-editor-redo" />
                  </View>
                </Padded>
                <Padded>
                  <View style={{ gap: space.xs }}>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button
                        size="sm"
                        variant={e.enhance ? 'primary' : 'secondary'}
                        selected={!!e.enhance}
                        label={w.t(e.enhance ? 'videoEditor.enhanced' : 'videoEditor.enhance')}
                        accessibilityLabel={w.t(e.enhance ? 'videoEditor.enhanceOff' : 'videoEditor.enhance')}
                        loading={enhancing}
                        onPress={() => void toggleEnhance()}
                        testID="video-editor-enhance"
                      />
                    </View>
                    <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="video-editor-enhance-note">
                      {w.t(e.enhance ? 'videoEditor.enhanceOn' : enhanceNote === 'good' ? 'videoEditor.enhanceGood' : enhanceNote === 'failed' ? 'videoEditor.enhanceFailed' : 'videoEditor.enhanceHint')}
                    </Text>
                    {info.hdr ? (
                      <Text variant="meta.footnote" tone="secondary" testID="video-editor-hdr">{w.t('videoEditor.hdr')}</Text>
                    ) : null}
                  </View>
                </Padded>
              </View>
              <View style={{ flex: 1, minWidth: 0, width: wide ? undefined : '100%', gap: space.lg }}>
                <Padded>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="tablist">
                    {V.tools.map((t) => (
                      <Button
                        key={t}
                        size="sm"
                        variant={tool === t ? 'primary' : 'secondary'}
                        selected={tool === t}
                        label={w.t((t === 'light' || t === 'filters' || t === 'text' ? `editor.tool.${t}` : `videoEditor.tool.${t}`) as WordKey)}
                        onPress={() => setTool(t)}
                        testID={`video-editor-tool-${t}`}
                      />
                    ))}
                  </View>
                </Padded>
                <Padded>
                  <View style={{ gap: space.sm }}>
                    {tool === 'parts' ? (
                      <>
                        <Text variant="body.secondary" tone="secondary">{w.t('videoEditor.partsHint')}</Text>
                        <Button size="sm" variant="secondary" label={w.t('videoEditor.split')} onPress={() => set(splitAt(e, video.current?.currentTime ?? 0))} testID="video-editor-split" />
                        {e.parts.map((p, i) => (
                          <View key={p.id} style={{ gap: space.xs, paddingVertical: space.sm, borderTopWidth: P.card.border, borderTopColor: colors.border.subtle }} testID={`video-part-${i}`}>
                            <Text variant="label.control">{w.t('videoEditor.part', { n: i + 1, from: clock(p.start), to: clock(p.end) })}</Text>
                            <Stepper label={w.t('videoEditor.start')} shown={clock(p.start)} onLess={() => set(trimPart(e, p.id, 'start', -0.5, info.seconds))} onMore={() => set(trimPart(e, p.id, 'start', 0.5, info.seconds))} testID={`video-part-${i}-start`} />
                            <Stepper label={w.t('videoEditor.end')} shown={clock(p.end)} onLess={() => set(trimPart(e, p.id, 'end', -0.5, info.seconds))} onMore={() => set(trimPart(e, p.id, 'end', 0.5, info.seconds))} testID={`video-part-${i}-end`} />
                            {e.parts.length > 1 ? (
                              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                                <Button size="sm" variant="secondary" label={w.t('videoEditor.earlier')} disabled={i === 0} onPress={() => set(movePart(e, p.id, -1))} testID={`video-part-${i}-earlier`} />
                                <Button size="sm" variant="secondary" label={w.t('videoEditor.later')} disabled={i === e.parts.length - 1} onPress={() => set(movePart(e, p.id, 1))} testID={`video-part-${i}-later`} />
                                <Button size="sm" variant="ghost" label={w.t('videoEditor.removePart')} onPress={() => set(removePart(e, p.id))} testID={`video-part-${i}-remove`} />
                              </View>
                            ) : null}
                          </View>
                        ))}
                      </>
                    ) : null}
                    {tool === 'speed' ? (
                      <>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={w.t('videoEditor.tool.speed')}>
                          {V.speeds.map((s) => (
                            <Button key={s} size="sm" variant={e.speed === s ? 'primary' : 'secondary'} selected={e.speed === s} label={`${s}×`} onPress={() => set({ speed: s as Speed })} testID={`video-speed-${s}`} />
                          ))}
                        </View>
                        <Text variant="meta.footnote" tone="secondary">{w.t('videoEditor.speedHint')}</Text>
                      </>
                    ) : null}
                    {tool === 'light'
                      ? LIGHT_KEYS.map((k) => {
                          const step = create.editor.light[k].step;
                          return (
                            <Stepper
                              key={k}
                              label={w.t(`editor.light.${k}` as WordKey)}
                              shown={pct(e.light[k])}
                              onLess={() => set({ light: { ...e.light, [k]: clampSetting(k, e.light[k] - step) } })}
                              onMore={() => set({ light: { ...e.light, [k]: clampSetting(k, e.light[k] + step) } })}
                              testID={`video-light-${k}`}
                            />
                          );
                        })
                      : null}
                    {tool === 'filters' ? (
                      <>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={w.t('editor.tool.filters')}>
                          {FILTERS.map((f) => (
                            <Button key={f} size="sm" variant={e.filter === f ? 'primary' : 'secondary'} selected={e.filter === f} label={w.t(`editor.filter.${f}` as WordKey)} onPress={() => set({ filter: f })} testID={`video-filter-${f}`} />
                          ))}
                        </View>
                        {e.filter !== 'original' ? (
                          <Stepper label={w.t('editor.strength')} shown={`${Math.round(e.strength * 100)}%`} onLess={() => set({ strength: Math.max(0, Number((e.strength - 0.1).toFixed(1))) })} onMore={() => set({ strength: Math.min(1, Number((e.strength + 0.1).toFixed(1))) })} testID="video-strength" />
                        ) : null}
                        <Text variant="meta.footnote" tone="secondary">{w.t('editor.fair')}</Text>
                      </>
                    ) : null}
                    {tool === 'text' ? <TextTool edit={e} set={set} /> : null}
                    {tool === 'sound' ? (
                      <>
                        <Check flush label={w.t('videoEditor.keepSound')} checked={e.sound} onChange={(on) => set({ sound: on })} testID="video-sound" />
                        <Text variant="meta.footnote" tone="secondary">{w.t('videoEditor.soundHint')}</Text>
                      </>
                    ) : null}
                  </View>
                </Padded>
                <Padded>
                  <View style={{ gap: space.sm }}>
                    <Text variant="body.secondary" tone="secondary">{w.t('videoEditor.length', { time: clock(playLength(fitToLimit(e))) })}</Text>
                    {cut ? <Text variant="meta.footnote" tone="secondary">{w.t('videoEditor.tooLong', { minutes: Math.round(V.maxSeconds / 60) })}</Text> : null}
                    {making !== null ? (
                      <Text variant="body.secondary" accessibilityLiveRegion="polite" testID="video-editor-making">{w.t('videoEditor.making', { percent: making })}</Text>
                    ) : null}
                    {failed ? <Banner tone="error" icon="failed" message={w.t('videoEditor.failed')} /> : null}
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                      <Button label={w.t('videoEditor.done')} loading={making !== null} onPress={() => void done()} testID="video-editor-done" />
                      {failed ? <Button variant="secondary" label={w.t('videoEditor.sendAsIs')} onPress={() => onDone('as-chosen')} /> : null}
                      <Button variant="ghost" label={w.t('common.cancel')} onPress={onCancel} />
                    </View>
                  </View>
                </Padded>
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}
