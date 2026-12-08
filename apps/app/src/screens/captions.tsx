/**
 * Captions and dual captions (registers/video.v1.json captions). The creator writes each line while watching their
 * own video: play or move to a moment, write the words, add the line. A second language can sit under each line for
 * dual captions. Viewers see the video's own line and, beneath it, their language when there is one. Every control is
 * a labelled button or field, so it works by touch, keyboard and screen reader, at 200% text and right to left.
 */
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import type { WordKey } from '@yuhshi/i18n';
import { captionTracksFor, cleanCaptions, cueAt, readingSeconds, video, type CaptionProblem, type Captions } from '@yuhshi/registers/video';
import { parts, radius, space } from '@yuhshi/tokens';
import { Banner, Button, Choice, Text, TextField, useCinema, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { usePlayerState } from './watch-tools';
import { LANGUAGE_CODES } from './Yuhshi';

const C = video.captions;

type Line = { s: number; e: number; t: string; t2: string };

const clock = (x: number) => {
  const t = Math.max(0, x);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

function linesFrom(c: Captions | null): { lang2: string | null; lines: Line[] } {
  const first = c?.tracks[0];
  const second = c?.tracks[1] ?? null;
  if (!first) return { lang2: null, lines: [] };
  return {
    lang2: second?.lang ?? null,
    lines: first.cues.map((q) => ({ s: q.s, e: q.e, t: q.t, t2: second?.cues.find((x) => x.s === q.s)?.t ?? '' })),
  };
}

function captionsFrom(lang: string, lang2: string | null, lines: Line[]): Captions | null {
  const used = lines.filter((l) => l.t.trim());
  if (!used.length) return null;
  const tracks: Captions['tracks'] = [{ lang, made: 'creator', cues: used.map((l) => ({ s: l.s, e: l.e, t: l.t })) }];
  const second = used.filter((l) => l.t2.trim());
  if (lang2 && second.length) tracks.push({ lang: lang2, made: 'creator', cues: second.map((l) => ({ s: l.s, e: l.e, t: l.t2 })) });
  return { tracks };
}

/** Language names in the person's own language. */
function useLanguageName() {
  const { w } = useApp();
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([w.lang], { type: 'language' });
    } catch {
      names = null;
    }
    return (code: string) => names?.of(code) ?? code;
  }, [w.lang]);
}

export function captionCount(c: Captions | null | undefined): number {
  return c?.tracks[0]?.cues.length ?? 0;
}

/**
 * The caption editor. `source` is the video being captioned (the chosen file before posting, or the posted copy).
 * Nothing is sent until the person saves; `onSave` receives tidy captions, or null to remove them.
 */
export function CaptionEditor({ source, seconds, lang, value, onSave, onCancel, busy = false, problem: outside = null }: { source: VideoSource; seconds: number; lang: string; value: Captions | null; onSave: (c: Captions | null) => void; onCancel: () => void; busy?: boolean; problem?: string | null }) {
  const cinema = useCinema();
  const { w, snap } = useApp();
  const { colors } = useTheme();
  const nameOf = useLanguageName();
  const start = linesFrom(value);
  const [lines, setLines] = useState<Line[]>(start.lines);
  const [lang2, setLang2] = useState<string | null>(start.lang2);
  const [allLanguages, setAllLanguages] = useState(false);
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.muted = false;
  });
  const handle = useMemo(() => ({ player, view: null }), [player]);
  const s = usePlayerState(handle);
  const now = Math.round(s.time * 10) / 10;
  const showing = cueAt({ lang, made: 'creator', cues: lines.map((l) => ({ s: l.s, e: l.e, t: l.t })) }, s.time);

  const base = (l: string) => l.split('-')[0]!;
  const mine = (snap.me?.languages ?? []).filter((l) => base(l) !== base(lang));
  // The person's own languages first, the one already chosen always, the full list on request.
  const choices = [...new Set([...(lang2 ? [lang2] : []), ...mine, ...(allLanguages ? LANGUAGE_CODES : [])])].filter((l) => base(l) !== base(lang));

  const add = () => {
    setProblem(null);
    const words = draft.trim();
    if (!words) return setProblem(w.t('captions.writeFirst'));
    const next = lines.filter((l) => l.s > now).sort((a, b) => a.s - b.s)[0];
    const inside = lines.find((l) => now >= l.s && now < l.e);
    if (inside) return setProblem(w.t('captions.alreadyLine'));
    const end = Math.min(now + readingSeconds(words), next ? next.s : seconds, seconds);
    if (end - now < C.minCueSeconds) return setProblem(w.t('captions.noRoom'));
    setLines([...lines, { s: now, e: Math.round(end * 10) / 10, t: words.slice(0, C.maxCueChars), t2: '' }].sort((a, b) => a.s - b.s));
    setDraft('');
  };

  const nudge = (i: number, by: number) => {
    const l = lines[i]!;
    const after = lines[i + 1];
    const max = Math.min(l.s + C.maxCueSeconds, after ? after.s : seconds, seconds);
    const e = Math.round(Math.max(l.s + C.minCueSeconds, Math.min(max, l.e + by)) * 10) / 10;
    setLines(lines.map((x, k) => (k === i ? { ...x, e } : x)));
  };

  const save = () => {
    const c = captionsFrom(lang, lang2, lines);
    if (!c) return onSave(null);
    const r = cleanCaptions(c, seconds);
    if (!r.ok) return setProblem(w.t(`captions.problem.${r.problem satisfies CaptionProblem}` as WordKey, { chars: C.maxCueChars, min: C.minCueSeconds, max: C.maxCueSeconds }));
    onSave(r.captions);
  };

  // A sheet (owner 2026-12-03): the video and the line being written at the top, the lines below, and
  // Add line and Save fixed at the bottom so they are never scrolled away.
  return (
    <AppSheet
      open
      title={w.t('captions.title')}
      onClose={onCancel}
      testID="caption-sheet"
      footer={
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <View style={{ flexGrow: 1, flexBasis: 220 }}>
            <Button fullWidth variant="secondary" icon="add" label={w.t('captions.add', { time: clock(now) })} onPress={add} testID="caption-add" />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 220 }}>
            <Button fullWidth label={w.t('captions.save')} loading={busy} onPress={save} testID="caption-save" />
          </View>
        </View>
      }
    >
    <View style={{ gap: space.lg }} testID="caption-editor">
      <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: cinema.background, aspectRatio: 16 / 9, maxHeight: 280, width: '100%' }}>
        <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', height: '100%' }} accessibilityLabel={w.t('captions.preview')} testID="caption-preview" />
        {showing ? (
          <View pointerEvents="none" style={{ position: 'absolute', bottom: space.xl, start: space.sm, end: space.sm, alignItems: 'center' }}>
            <Text variant="body.primary" color={cinema.ink} style={{ backgroundColor: cinema.scrim, paddingHorizontal: space.sm, paddingVertical: space.xxs, borderRadius: radius.sm, textAlign: 'center' }}>
              {showing.t}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
        <Button size="sm" variant="secondary" icon="skip-back" label={w.t('captions.back1')} onPress={() => player.seekBy(-1)} testID="caption-back" />
        <Button size="sm" variant="secondary" icon={s.playing ? 'pause' : 'play'} label={s.playing ? w.t('video.controls.pause') : w.t('video.controls.play')} onPress={() => (s.playing ? player.pause() : player.play())} testID="caption-play" />
        <Button size="sm" variant="secondary" icon="skip-forward" label={w.t('captions.forward1')} onPress={() => player.seekBy(1)} testID="caption-forward" />
        <Text variant="body.secondary" tone="secondary" style={{ direction: 'ltr' }}>{`${clock(now)} / ${clock(seconds)}`}</Text>
      </View>

      <View style={{ gap: space.sm }}>
        <TextField label={w.t('captions.lineHere', { time: clock(now) })} hint={w.t('captions.lineHint', { language: nameOf(lang), chars: C.maxCueChars })} multiline numberOfLines={4} value={draft} onChangeText={setDraft} maxLength={C.maxCueChars} testID="caption-draft" />
      </View>

      {problem || outside ? <Banner tone="warning" icon="failed" message={(problem ?? outside)!} testID="caption-problem" /> : null}

      <View style={{ gap: space.sm }}>
        <Text variant="label.control">{w.t('captions.secondTitle')}</Text>
        <Text variant="meta.footnote" tone="secondary">{w.t('captions.secondHint')}</Text>
        <Choice<string>
          label={w.t('captions.secondTitle')}
          flush
          value={lang2 ?? 'none'}
          onChange={(v) => setLang2(v === 'none' ? null : v)}
          testID="caption-second"
          options={[{ value: 'none', label: w.t('captions.secondNone') }, ...choices.map((c) => ({ value: c, label: nameOf(c) }))]}
        />
        {allLanguages ? null : <Button size="sm" variant="secondary" label={w.t('captions.moreLanguages')} onPress={() => setAllLanguages(true)} testID="caption-more-languages" />}
      </View>

      <View style={{ gap: space.md }} testID="caption-lines">
        <Text variant="label.control">{w.tn('captions.lines', lines.length)}</Text>
        {lines.length === 0 ? <Text variant="body.secondary" tone="secondary">{w.t('captions.none')}</Text> : null}
        {lines.map((l, i) => (
          <View key={`${l.s}`} style={{ gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderColor: colors.border.default }} testID={`caption-line-${i}`}>
            <Text variant="meta.footnote" tone="secondary" style={{ direction: 'ltr' }}>{`${clock(l.s)} – ${clock(l.e)}`}</Text>
            <TextField label={w.t('captions.lineN', { n: i + 1, language: nameOf(lang) })} multiline numberOfLines={4} value={l.t} onChangeText={(t) => setLines(lines.map((x, k) => (k === i ? { ...x, t } : x)))} maxLength={C.maxCueChars} testID={`caption-text-${i}`} />
            {lang2 ? <TextField label={w.t('captions.lineN', { n: i + 1, language: nameOf(lang2) })} multiline numberOfLines={4} value={l.t2} onChangeText={(t2) => setLines(lines.map((x, k) => (k === i ? { ...x, t2 } : x)))} maxLength={C.maxCueChars} testID={`caption-second-${i}`} /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" label={w.t('captions.shorter')} onPress={() => nudge(i, -0.5)} testID={`caption-shorter-${i}`} />
              <Button size="sm" variant="secondary" label={w.t('captions.longer')} onPress={() => nudge(i, 0.5)} testID={`caption-longer-${i}`} />
              <Button size="sm" variant="secondary" label={w.t('captions.watchLine')} onPress={() => { player.currentTime = l.s; player.play(); }} testID={`caption-watch-${i}`} />
              <Button size="sm" variant="destructive" icon="delete" label={w.t('captions.remove')} onPress={() => setLines(lines.filter((_, k) => k !== i))} testID={`caption-remove-${i}`} />
            </View>
          </View>
        ))}
      </View>

    </View>
    </AppSheet>
  );
}

/**
 * The captions over a playing video: the video's own line and, for dual captions, the viewer's language beneath it.
 * A line made by a machine says so. Sits in the overlay's flow, above the creator's name and the action buttons, so it
 * never covers Leave, Report or the safety buttons.
 */
export function CaptionLines({ captions, time, testID = 'video-captions' }: { captions: Captions | null | undefined; time: number; testID?: string }) {
  const cinema = useCinema();
  const { w, prefs } = useApp();
  if (!prefs.captions || !captions) return null;
  const { first, second } = captionTracksFor(captions, w.lang);
  const one = cueAt(first, time);
  const two = prefs.dualCaptions ? cueAt(second, time) : null;
  if (!one && !two) return <View style={{ minHeight: 0 }} testID={`${testID}-quiet`} />;
  const machine = (first?.made === 'machine' && one) || (second?.made === 'machine' && two);
  return (
    <View pointerEvents="none" style={{ alignItems: 'center' }} testID={testID}>
      <View style={[{ maxWidth: parts.page.readingWidth, alignItems: 'center', gap: space.xxs, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: cinema.scrim }, Platform.OS === 'web' ? ({ backdropFilter: 'blur(8px)' } as object) : null]}>
        {one ? <Text variant="body.primary" color={cinema.ink} style={{ textAlign: 'center' }} testID={`${testID}-first`}>{one.t}</Text> : null}
        {two ? <Text variant="body.secondary" color={cinema.inkSoft} style={{ textAlign: 'center' }} testID={`${testID}-second`}>{two.t}</Text> : null}
        {machine ? <Text variant="meta.footnote" color={cinema.inkSoft}>{w.t('captions.machine')}</Text> : null}
      </View>
    </View>
  );
}

/** Watches the person's own chosen file in the editor: an object address on the web, the picked file on phones. */
export function useFileSource(blob: Blob | null, uri: string | null): VideoSource | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob || Platform.OS !== 'web') return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  if (Platform.OS === 'web') return url ? { uri: url } : null;
  return uri ? { uri } : null;
}
