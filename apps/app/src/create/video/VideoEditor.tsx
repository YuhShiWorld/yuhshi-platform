import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { create, exchanges } from '@yuhshi/registers';
import { neutral, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Icon, Slider, Text, useTheme, type IconName } from '@yuhshi/ui';
import { useApp } from '../../context';
import type { FilterId, Light } from '../color';
import { EditorFrame, FiltersPanel, LightPanel } from '../frame';
import { DrawLayer } from '../DrawLayer';
import { DrawPanel, makeLine, usePen } from '../DrawTools';
import { isBlur, VideoBlurPanel } from '../BlurTools';
import { TemplatePanel } from '../TemplateTools';
import { templateOf, written } from '../templates';
import { TextLayer } from '../TextLayer';
import { TextPanel } from '../TextTools';
import { readyItems } from '../item-pictures';
import { readyDayFrame } from '../day-studio';
import { backOf } from '@yuhshi/registers/lenses';
import { Backdrop, readyPick } from '../backdrop';
import { loadFinder } from '../person';
import { LensPanel } from '../../components/LensPanel';
import { SoundCheck } from './SoundCheck';
import { TrimPanel } from './Trim';
import { CropOverlay, CropPanel, wholePicture } from './Crop';
import { SoundPanel, isTrack, libraryTrack, libraryUrl, partnerTrack, usePreviewMix } from './Sound';
import type { Problem } from './encode';
import type { FramePainter } from './paint';
import { enhanceFor } from './enhance';
import type { EditPreset } from './host';
import {
  changeVideo,
  cutRange,
  quietRange,
  croppedSize,
  fitToLimit,
  fitsVideo,
  turnBy,
  turnedView,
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

/** `music`: the video carries a track from YuhShi's music library, so the post is marked as music (Even volume). */
export type VideoResult = { blob: Blob; seconds: number; music?: boolean; musicTrack?: string } | 'as-chosen';

const clock = (s: number) => {
  const t = Math.max(0, Math.round(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

type Engine = typeof import('./encode');
type Read = Exclude<Awaited<ReturnType<Engine['readOriginal']>>, Problem>;

export function VideoEditor({ file, preset, onDone, onCancel }: { file: Blob; preset?: EditPreset; onDone: (r: VideoResult) => void; onCancel: () => void }) {
  const { w, lite } = useApp();
  const { colors } = useTheme();
  const [read, setRead] = useState<Read | Problem | null>(null);
  const engine = useRef<Engine | null>(null);
  const [h, setH] = useState<VideoHistory | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  // Text on the video (B11): the chosen item, and the words being typed straight onto the picture.
  const [chosen, setChosen] = useState<string | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [pen, setPen] = usePen();
  // Quick YuhStudio shows trim, crop and turn, filters and sound on or off; All tools opens the rest in place.
  const [full, setFull] = useState(!preset?.quick);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  // Seconds into the original: where the trim strip's playing line stands.
  const [at, setAt] = useState(0);
  // A voice-over being recorded: the video plays from the start without sound.
  const [voicing, setVoicing] = useState(false);
  // Added sounds' bytes by id (files from the phone and recordings); library tracks are read from their address.
  const sounds = useRef(new Map<string, Blob>());
  const [addedUrl, setAddedUrl] = useState<string | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [making, setMaking] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  // A culture lens taken down since it was chosen: it comes off, and the editor says so.
  const [lensGone, setLensGone] = useState(false);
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
        // Carry on with an earlier edit of this video (a camera draft) when it still fits it. A sound file or voice-over
        // added then isn't kept with the draft, so only a library track comes back with it.
        // A partner's track comes back with its new link when the camera still has it chosen (links end after an hour).
        const fresh = typeof preset?.sound === 'object' ? preset.sound : null;
        const kept = preset?.edit?.added?.kind === 'library' ? preset.edit.added : preset?.edit?.added?.kind === 'partner' && fresh && preset.edit.added.id === fresh.key ? { ...preset.edit.added, track: fresh } : null;
        const earlier = preset?.edit && fitsVideo(preset.edit, r.info.seconds) ? { ...preset.edit, added: kept } : null;
        if (earlier) {
          setH(videoHistoryOf(fitToLimit(earlier)));
          return;
        }
        const first = startVideoEdit(r.info.seconds);
        const speed = (create.editor.video.speeds as readonly Speed[]).find((x) => x === preset?.speed);
        // A track chosen in the ＋ camera's Add sound comes in added, with the video's own sound muted (the camera
        // played the track while recording); unmute it here.
        const track = typeof preset?.sound === 'object' ? { added: partnerTrack(preset.sound), sound: false } : preset?.sound && isTrack(preset.sound) ? { added: libraryTrack(preset.sound), sound: false } : {};
        setH(videoHistoryOf(fitToLimit({ ...first, ...(speed ? { speed } : {}), ...track, ...(preset?.lens ? { lens: preset.lens } : {}) })));
      }
    });
    return () => {
      live = false;
    };
  }, [file]);

  const e = h?.now ?? null;
  editRef.current = e;
  const lens = e?.lens ?? null;
  useEffect(() => {
    if (!lens) return;
    void readyPick(lens).then((ok) => {
      setLensGone(!ok);
      if (!ok) setH((old) => (old ? changeVideo(old, { ...old.now, lens: null }) : old));
    });
  }, [lens]);
  // Every change is handed back half a second after the last one, so a camera draft keeps the edit (never lost).
  const onEdit = preset?.onEdit;
  useEffect(() => {
    if (!e || !onEdit) return;
    const t = setTimeout(() => onEdit(e), 500);
    return () => clearTimeout(t);
  }, [e, onEdit]);
  const set = (patch: Partial<VideoEdit>) => setH((old) => (old ? changeVideo(old, { ...old.now, ...patch }) : old));
  const info = read && typeof read !== 'string' ? read.info : null;
  // The picture as the person has turned it (owner, 2026-12-15): sizes, the crop and the painter all use this.
  const view = info ? turnedView(info, e) : null;

  // The preview: a hidden player feeds the painter; the painted canvas is what the person sees.
  useEffect(() => {
    if (!info || !engine.current) return;
    const v0 = turnedView(info, editRef.current);
    const size = engine.current.outputSize(v0.width, v0.height, PREVIEW_SHORT);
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
    // Another background, for the preview: the same painter as the finished video, one frame at a time.
    const back = new Backdrop(null, true);
    let asked = false;
    const showBehind = (ed: VideoEdit, out: number, behind: NonNullable<ReturnType<typeof backOf>>) => {
      if (!asked) {
        asked = true;
        void loadFinder().then((f) => back.arrived(f));
      }
      if (converting || !v.videoWidth) return;
      converting = true;
      const turn = ed.turn ?? 0;
      const [w0, h0] = turn % 180 ? [v.videoHeight, v.videoWidth] : [v.videoWidth, v.videoHeight];
      const k = Math.min(1, PREVIEW_SHORT / Math.min(w0, h0));
      const f = hdr && typeof VideoFrame !== 'undefined' ? new VideoFrame(v) : null;
      const note = f ? ((f as VideoFrame & { rotation?: number }).rotation ?? info.rotation) : 0;
      void (f ? hdr!.convert(f) : Promise.resolve(null))
        .then((c) => back.paint((c ?? v) as CanvasImageSource, behind, { from: { x: 0, y: 0, w: c ? c.width : v.videoWidth, h: c ? c.height : v.videoHeight }, w: Math.round(w0 * k), h: Math.round(h0 * k), turn: (c ? note + turn : turn) % 360 }))
        .then(() => p.paint(back.canvas, 0, ed, out))
        .catch(() => undefined)
        .finally(() => {
          f?.close();
          converting = false;
        });
    };
    const show = (whole: VideoEdit, out: number) => {
      // The layers draw words, stickers and lines over the preview, so they can be moved; the made video has them painted
      // in, each only while its own time runs. Blurred areas are painted here too, so they are seen as they will be saved.
      const ed = { ...whole, texts: whole.texts.filter(isBlur), lines: [] };
      // The person's own turn goes on top of the phone's (the player already turns the phone's).
      const behind = backOf(ed.lens);
      if (behind) return showBehind(ed, out, behind);
      if (!hdr) return p.paint(v, ed.turn ?? 0, ed, out);
      if (converting) return;
      let f: VideoFrame;
      try {
        f = new VideoFrame(v);
      } catch {
        return;
      }
      converting = true;
      // A frame taken from the player keeps the phone's turn as a note, not in its pixels.
      const turn = (((f as VideoFrame & { rotation?: number }).rotation ?? info.rotation) + (ed.turn ?? 0)) % 360;
      void hdr
        .convert(f)
        .then((c) => (c ? p.paint(c, turn, ed, out) : p.paint(v, ed.turn ?? 0, ed, out)))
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
        setAt(v.currentTime);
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
  }, [e]);

  // The added sound's address for the preview: a library track's, or the kept bytes'.
  const addedId = e?.added ? `${e.added.kind}:${e.added.id}` : null;
  useEffect(() => {
    const a = editRef.current?.added;
    if (!a) return setAddedUrl(null);
    if (a.kind === 'library') return setAddedUrl(libraryUrl(a.id));
    if (a.kind === 'partner') return setAddedUrl(a.track?.file ?? null);
    const blob = sounds.current.get(a.id);
    if (!blob) return setAddedUrl(null);
    const u = URL.createObjectURL(blob);
    setAddedUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [addedId]);
  usePreviewMix(video, e, addedUrl, playing, now, voicing);

  // The preview shows the cropped video, except while Crop is open (the whole picture, with the frame over it).
  const cropShown = tool === 'crop' ? null : (e?.crop ?? null);
  const cropKey = cropShown ? `${cropShown.x},${cropShown.y},${cropShown.w},${cropShown.h}` : '';
  useEffect(() => {
    const p = painter.current;
    if (!p || !view || !engine.current) return;
    const kept = croppedSize(view.width, view.height, cropShown);
    const size = engine.current.outputSize(kept.width, kept.height, PREVIEW_SHORT);
    p.setCrop(cropShown, size.width, size.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cropKey, info, view?.width]);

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
  /** Starts the preview so a sound change is heard at once (the mix plays as you slide). */
  const audition = () => {
    if (!playing) play();
  };
  const voiceOver = (on: boolean) => {
    const v = video.current;
    setVoicing(on);
    if (!v || !e) return;
    if (on) {
      v.currentTime = e.parts[0]!.start;
      void v.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      v.pause();
      setPlaying(false);
    }
  };
  const keep = (blob: Blob) => {
    const id = `s${sounds.current.size + 1}`;
    sounds.current.set(id, blob);
    return id;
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

  // Enhance chosen on the ＋ camera's rail (M4, 2026-12-24: it did nothing): measured once YuhEdit has the video, so it
  // opens with Enhance on and can be taken off here like any change.
  const enhanceAsked = useRef(preset?.enhance === true);
  useEffect(() => {
    if (!enhanceAsked.current || !e || !info || !engine.current || enhancing) return;
    enhanceAsked.current = false;
    if (!e.enhance) void toggleEnhance();
  }, [e, info]); // eslint-disable-line react-hooks/exhaustive-deps

  async function done() {
    if (!e || !read || typeof read === 'string') return;
    const whole = fitToLimit(e);
    // A template's places nobody wrote in are never in the made video.
    const fitted = { ...whole, texts: written(whole.texts) };
    // HDR is always made again in normal colour, so every phone shows the same colours (owner, 2026-12-08).
    if (!read.info.hdr && isUntouched(fitted, read.info.seconds) && file.size <= exchanges.video.maxBytes) return onDone('as-chosen');
    setFailed(false);
    setMaking(0);
    // Every flag and sticker is ready before the video is made, so none is left out of any frame.
    await readyItems(fitted.texts);
    if (fitted.dayFrame) await readyDayFrame(fitted.dayFrame);
    // The added sound's bytes: kept here, or the library track read from YuhShi's own address.
    let added: Blob | null = null;
    if (fitted.added) {
      const from = fitted.added.kind === 'library' ? libraryUrl(fitted.added.id) : fitted.added.kind === 'partner' ? fitted.added.track?.file : null;
      added = from ? await fetch(from).then((r) => (r.ok ? r.blob() : null)).catch(() => null) : (sounds.current.get(fitted.added.id) ?? null);
      if (!added) {
        setMaking(null);
        return setFailed(true);
      }
    }
    const out = await engine.current!.renderVideo(read, fitted, { lite, added, onProgress: (k) => setMaking(Math.round(k * 100)) });
    setMaking(null);
    if (typeof out === 'string') return setFailed(true);
    // Music is marked on the post; a partner's track also goes with it, so its name shows with the video.
    onDone(fitted.added?.kind === 'library' ? { ...out, music: true } : fitted.added?.kind === 'partner' && fitted.added.track ? { ...out, music: true, musicTrack: fitted.added.track.key } : out);
  }

  const total = e ? playLength(e) : 0;
  const cut = info && e && playLength(fitToLimit(e)) < playLength(e);

  // Filter previews: the frame now showing, painted once per filter by the same painter as the result.
  const [previews, setPreviews] = useState<Partial<Record<FilterId, string>>>({});
  useEffect(() => {
    if (tool !== 'filters' || !engine.current || !video.current || !e || !info) return;
    const v = video.current;
    if (v.readyState < 2) return;
    try {
      const h = 120;
      const wpx = Math.max(2, Math.round((v.videoWidth / Math.max(1, v.videoHeight)) * h));
      const src = document.createElement('canvas');
      src.width = wpx;
      src.height = h;
      src.getContext('2d')?.drawImage(v, 0, 0, wpx, h);
      const p = new engine.current.FramePainter(wpx, h);
      const out: Partial<Record<FilterId, string>> = {};
      for (const f of FILTERS) {
        p.paint(src, 0, { light: e.light, filter: f, strength: 1, texts: [], enhance: e.enhance }, 0);
        out[f] = p.canvas.toDataURL('image/jpeg', 0.7);
      }
      setPreviews(out);
    } catch {
      setPreviews({});
    }
    // Made when the tool opens; the light at that moment is enough for choosing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  const tools = V.tools.map((t) => ({
    id: t as Tool | 'mute' | 'enhance',
    label: w.t((t === 'light' || t === 'filters' || t === 'lens' || t === 'text' || t === 'draw' || t === 'blur' || t === 'templates' ? `editor.tool.${t}` : `videoEditor.tool.${t}`) as WordKey),
    icon: ({ parts: 'trim', crop: 'crop', speed: 'speed', light: 'light', filters: 'filters', text: 'text', draw: 'edit', blur: 'hide', templates: 'idea', sound: 'music', lens: 'fusion' } as Record<string, IconName>)[t] ?? 'edit',
    marked: !!e && ((t === 'crop' && (!!e.crop || !!e.turn || !!e.flip)) || (t === 'speed' && e.speed !== 1) || (t === 'light' && LIGHT_KEYS.some((k) => e.light[k] !== 0)) || (t === 'filters' && e.filter !== 'original') || (t === 'lens' && !!e.lens) || (t === 'text' && e.texts.some((x) => !isBlur(x))) || (t === 'templates' && !!templateOf(e.texts)) || (t === 'draw' && !!e.lines?.length) || (t === 'blur' && e.texts.some(isBlur)) || (t === 'sound' && (!!e.added || e.volume !== 1)) || (t === 'parts' && e.parts.length > 1)),
  }));
  // Mute: one tap turns the video's own sound off and on (owner, 2026-12-09).
  const mute = { id: 'mute' as const, label: w.t(e && !e.sound ? 'videoEditor.muted' : 'videoEditor.mute'), icon: (e && !e.sound ? 'sound-off' : 'sound') as IconName, marked: !!e && !e.sound };
  const everyTool = [...tools, mute, { id: 'enhance' as const, label: w.t(e?.enhance ? 'videoEditor.enhanced' : 'videoEditor.enhance'), icon: 'enhance' as const, marked: !!e?.enhance, disabled: enhancing }];
  const QUICK = ['parts', 'crop', 'filters', 'lens', 'mute'];
  const allTools = full ? everyTool : [...everyTool.filter((t) => QUICK.includes(t.id)), { id: 'full' as const, label: w.t('studio.moreTools'), icon: 'more' as IconName, marked: false }];
  const speeds = V.speeds as readonly number[];

  const shownSize = view ? croppedSize(view.width, view.height, cropShown) : { width: 16, height: 9 };
  const fit = (ratio: number) => {
    if (!room.w || !room.h) return { width: 0, height: 0 };
    return room.w / room.h > ratio ? { width: Math.floor(room.h * ratio), height: Math.floor(room.h) } : { width: Math.floor(room.w), height: Math.floor(room.w / ratio) };
  };
  const picture =
    !read ? (
      <Text variant="body.primary" accessibilityLiveRegion="polite">{w.t('videoEditor.loading')}</Text>
    ) : typeof read === 'string' ? (
      <View style={{ gap: space.md, width: '100%', maxWidth: 480 }}>
        <Text variant="body.primary">{w.t('videoEditor.cantEdit')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          <Button label={w.t('videoEditor.sendAsIs')} onPress={() => onDone('as-chosen')} testID="video-editor-as-is" />
          <Button variant="ghost" label={w.t('common.cancel')} onPress={onCancel} />
        </View>
      </View>
    ) : info ? (
      // The picture keeps its own shape in whatever room there is (a crop can make it wider than the room's shape).
      <View onLayout={(ev: LayoutChangeEvent) => setRoom({ w: ev.nativeEvent.layout.width, h: ev.nativeEvent.layout.height })} style={{ flex: 1, alignSelf: 'stretch', minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={w.t(playing ? 'videoEditor.pause' : 'videoEditor.play')} onPress={play} testID="video-editor-play" style={{ ...fit(shownSize.width / shownSize.height), alignItems: 'center', justifyContent: 'center' }}>
        <View ref={host as never} style={{ width: '100%', height: '100%', borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.background.secondary }} />
        {e && tool !== 'crop' ? (
          <>
            <DrawLayer lines={e.lines ?? []} onChange={(lines) => set({ lines })} active={tool === 'draw'} at={now} make={() => makeLine(pen, { now, length: total })} erasing={pen.erasing} />
            <TextLayer
              items={e.texts.filter((t) => isBlur(t) === (tool === 'blur'))}
              onChange={(texts) => set({ texts: [...e.texts.filter((t) => isBlur(t) !== (tool === 'blur')), ...texts] })}
              active={tool === 'text' || tool === 'blur' || tool === 'templates'}
              at={now}
              selected={chosen}
              onSelect={setChosen}
              editing={typing}
              onEditing={setTyping}
            />
          </>
        ) : null}
        {tool === 'crop' && e ? <CropOverlay crop={e.crop ?? wholePicture()} W={view!.width} H={view!.height} onCommit={(crop) => set({ crop: crop.shape === 'free' && crop.w > 0.999 && crop.h > 0.999 ? null : crop })} /> : null}
        {/* The play mark steps aside while something is being placed or drawn, so it never sits on top of it. */}
        {playing || tool === 'crop' || tool === 'text' || tool === 'draw' || tool === 'blur' || tool === 'templates' ? null : (
          <View pointerEvents="none" style={{ position: 'absolute', width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(23,25,42,0.55)' }}>
            <Icon name="play" color={neutral.white} />
          </View>
        )}
      </Pressable>
      </View>
    ) : null;

  const status = e && info ? (
    <View style={{ gap: space.xxs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Button size="sm" variant="ghost" label={w.t('videoEditor.backShort')} accessibilityLabel={w.t('videoEditor.back')} onPress={() => seek(-1)} testID="video-editor-back" />
        <Text variant="data.value" tone="secondary" testID="video-editor-time">{w.t('videoEditor.time', { now: clock(now), total: clock(total) })}</Text>
        <Button size="sm" variant="ghost" label={w.t('videoEditor.forwardShort')} accessibilityLabel={w.t('videoEditor.forward')} onPress={() => seek(1)} testID="video-editor-forward" />
      </View>
      <Text variant="meta.footnote" tone="secondary" align="center" accessibilityLiveRegion="polite" testID="video-editor-enhance-note">
        {enhancing ? w.t('videoEditor.enhancing') : e.enhance ? w.t('videoEditor.enhanceOn') : enhanceNote === 'good' ? w.t('videoEditor.enhanceGood') : enhanceNote === 'failed' ? w.t('videoEditor.enhanceFailed') : info.hdr ? w.t('videoEditor.hdr') : ''}
      </Text>
      {cut ? <Text variant="meta.footnote" color={colors.state.warning.text} align="center">{w.t('videoEditor.tooLong', { minutes: Math.round(V.maxSeconds / 60) })}</Text> : null}
      {making !== null ? <Text variant="body.secondary" align="center" accessibilityLiveRegion="polite" testID="video-editor-making">{w.t('videoEditor.making', { percent: making })}</Text> : null}
      {lensGone ? <Text variant="meta.footnote" tone="secondary" align="center" accessibilityLiveRegion="polite">{w.t('lens.gone')}</Text> : null}
      {failed ? (
        <Banner tone="error" icon="failed" message={w.t('videoEditor.failed')} action={{ label: w.t('videoEditor.sendAsIs'), onPress: () => onDone('as-chosen') }} />
      ) : null}
      {preset?.marks?.length ? (
        <SoundCheck
          edit={e}
          marks={preset.marks}
          onSeek={(t) => {
            if (video.current) video.current.currentTime = t;
            setAt(t);
          }}
          onFix={(how, m) => {
            setH((old) => (old ? changeVideo(old, how === 'cut' ? cutRange(old.now, m.from, m.to) : quietRange(old.now, m.from, m.to)) : old));
            // Replace this part: silent there, with a track from the library; the Sound tool opens to choose one.
            if (how === 'replace' && e.added?.kind !== 'library') setTool('sound');
          }}
          onReplaceAll={() => {
            set({ sound: false });
            setTool('sound');
          }}
        />
      ) : null}
    </View>
  ) : null;

  const panel = e && info ? (
    tool === 'parts' ? (
      <TrimPanel edit={e} set={(next) => setH((old) => (old ? changeVideo(old, next) : old))} seconds={info.seconds} at={at} url={url} onSeek={(t) => { if (video.current) video.current.currentTime = t; setAt(t); }} />
    ) : tool === 'crop' ? (
      <CropPanel crop={e.crop} W={view!.width} H={view!.height} onChange={(crop) => set({ crop })} flip={e.flip === true} onTurn={(by) => setH((old) => (old ? changeVideo(old, turnBy(old.now, by)) : old))} onFlip={() => set({ flip: !e.flip })} />
    ) : tool === 'speed' ? (
      <>
        <Slider
          label={w.t('videoEditor.tool.speed')}
          value={speeds.indexOf(e.speed)}
          min={0}
          max={speeds.length - 1}
          step={1}
          centre={speeds.indexOf(1)}
          format={(k) => `${speeds[Math.round(k)]}×`}
          onChange={(k) => set({ speed: speeds[Math.round(k)] as Speed })}
          testID="video-speed"
        />
        <Text variant="meta.footnote" tone="secondary">{w.t('videoEditor.speedHint')}</Text>
      </>
    ) : tool === 'light' ? (
      <LightPanel light={e.light} onChange={(light) => set({ light })} testPrefix="video" />
    ) : tool === 'filters' ? (
      <FiltersPanel filters={FILTERS} filter={e.filter} strength={e.strength} previews={previews} onFilter={(filter) => set({ filter })} onStrength={(strength) => set({ strength })} testPrefix="video" />
    ) : tool === 'lens' ? (
      <LensPanel value={lens} onChange={(next) => { setLensGone(false); set({ lens: next }); }} testPrefix="video" />
    ) : tool === 'text' ? (
      <TextPanel edit={e} set={set} selected={chosen} onSelect={setChosen} onEditing={setTyping} video={{ now, length: total }} />
    ) : tool === 'templates' ? (
      <TemplatePanel look={e} set={set} seconds={total} shape={shownSize.width / shownSize.height} testPrefix="video-editor" />
    ) : tool === 'draw' ? (
      <DrawPanel
        pen={pen}
        onPen={setPen}
        lines={e.lines ?? []}
        onLines={(lines) => set({ lines })}
        onShape={(t) => {
          set({ texts: [...e.texts, t] });
          setTool('text');
          setChosen(t.id);
        }}
        video={{ now, length: total, playing, play }}
      />
    ) : tool === 'blur' ? (
      <VideoBlurPanel items={e.texts} onItems={(texts) => set({ texts })} selected={chosen} onSelect={setChosen} video={{ now, length: total }} />
    ) : tool === 'sound' ? (
      <SoundPanel edit={e} set={set} audition={audition} keep={keep} onRecording={voiceOver} length={playLength(fitToLimit(e))} />
    ) : null
  ) : null;

  return (
    <EditorFrame<Tool | 'mute' | 'enhance'>
      title={w.t(full ? 'videoEditor.title' : 'studio.quickTitle')}
      testID="video-editor"
      testPrefix="video-editor"
      onCancel={onCancel}
      onUndo={() => setH((o) => (o ? undoVideo(o) : o))}
      onRedo={() => setH((o) => (o ? redoVideo(o) : o))}
      canUndo={!!h?.past.length}
      canRedo={!!h?.future.length}
      doneLabel={e ? w.t('videoEditor.doneLength', { time: clock(playLength(fitToLimit(e))) }) : w.t('videoEditor.done')}
      onDone={() => void done()}
      doneBusy={making !== null}
      doneDisabled={!e}
      picture={picture}
      status={status}
      tools={allTools}
      tool={tool === null ? null : tool}
      onTool={(t) => {
        if (t === 'full') return setFull(true);
        if (t === 'enhance') return void toggleEnhance();
        if (t === 'mute') return e ? set({ sound: !e.sound, ...(!e.sound && e.volume === 0 ? { volume: 1 } : {}) }) : undefined;
        setTool(t);
        setChosen(null);
        setTyping(null);
      }}
      panel={panel}
      blocked={!read || typeof read === 'string' ? <View /> : undefined}
    />
  );
}
