/**
 * Captions (registers/video.v1.json captions). The creator writes each line while watching their own video: play or
 * move to a moment, write the words, add the line, and a second language for each line if they like. Viewers see one
 * language, at most two lines (owner, 2026-12-11): the one they choose (any of the 122, or their own by default) when the
 * video has it, otherwise the video's. Every control is
 * a labelled button or field, so it works by touch, keyboard and screen reader, at 200% text and right to left.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PixelRatio, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video';
import type { WordKey } from '@yuhshi/i18n';
import { captionRows, captionTrackFor, cleanCaptions, cueAt, readingSeconds, video, wordStarts, type CaptionPiece, type CaptionProblem, type Captions, type Cue } from '@yuhshi/registers/video';
import { captionColors, maxFontScale, parts, radius, space, touchTarget, typography, type TypographyToken } from '@yuhshi/tokens';
import { Banner, Button, Choice, Icon, Text, TextField, useCinema, useReducedMotion, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { languageLabel, languageOptions } from '../lists';
import { AppSheet } from '../components/AppSheet';
import { usePlayerState } from './watch-tools';
import { LANGUAGE_CODES } from '../language-codes';
import { needWords } from '../needs';

const C = video.captions;

/**
 * One line in the editor: the words in each language, the key words the creator marked in each and, from speech
 * recognition, when each word is said (kept only while the words they belong to are unchanged).
 */
type Timed = { t: string; at: number[] };
type Line = { s: number; e: number; t: string; t2: string; k: number[]; k2: number[]; w?: Timed; w2?: Timed };

/** The words of a line as the server keeps them (single spaces), so key-word positions match. */
const wordsOf = (t: string) => t.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);

/** Key words survive an edit only where the word at that place is unchanged. */
function keepKeys(keys: number[], before: string, after: string): number[] {
  const a = wordsOf(before);
  const b = wordsOf(after);
  return keys.filter((i) => i < b.length && a[i] === b[i]);
}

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
    lines: first.cues.map((q) => {
      const two = second?.cues.find((x) => x.s === q.s);
      return { s: q.s, e: q.e, t: q.t, t2: two?.t ?? '', k: q.k ?? [], k2: two?.k ?? [], ...(q.w ? { w: { t: q.t, at: q.w } } : {}), ...(two?.w ? { w2: { t: two.t, at: two.w } } : {}) };
    }),
  };
}

function captionsFrom(lang: string, lang2: string | null, lines: Line[]): Captions | null {
  const used = lines.filter((l) => l.t.trim());
  if (!used.length) return null;
  const cue = (s: number, e: number, t: string, k: number[], w: Timed | undefined): Cue => {
    const q: Cue = { s, e, t };
    if (k.length) q.k = k;
    // Word times stay only for the very words they were made for, inside the line's time.
    if (w && w.t === t && w.at.length === wordsOf(t).length && w.at.every((x) => x >= s && x < e)) q.w = w.at;
    return q;
  };
  const tracks: Captions['tracks'] = [{ lang, made: 'creator', cues: used.map((l) => cue(l.s, l.e, l.t, l.k, l.w)) }];
  const second = used.filter((l) => l.t2.trim());
  if (lang2 && second.length) tracks.push({ lang: lang2, made: 'creator', cues: second.map((l) => cue(l.s, l.e, l.t2, l.k2, l.w2)) });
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
  // The line whose key words are being marked, if any (one at a time keeps the list short).
  const [marking, setMarking] = useState<number | null>(null);
  const { prefs: soundPrefs } = useApp();
  const player = useVideoPlayer(source, (p) => {
    p.loop = false;
    p.muted = soundPrefs.videoMuted === true;
  });
  const handle = useMemo(() => ({ player, view: null }), [player]);
  const s = usePlayerState(handle);
  const now = Math.round(s.time * 10) / 10;
  const showing = cueAt({ lang, made: 'creator', cues: lines.map((l) => ({ s: l.s, e: l.e, t: l.t, k: l.k })) }, s.time);

  const base = (l: string) => l.split('-')[0]!;
  const mine = (snap.me?.languages ?? []).filter((l) => base(l) !== base(lang));
  // The person's own languages first, the one already chosen always, all 122 on request.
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
    setLines([...lines, { s: now, e: Math.round(end * 10) / 10, t: words.slice(0, C.maxCueChars), t2: '', k: [], k2: [] }].sort((a, b) => a.s - b.s));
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
        <VideoView playsInline player={player} nativeControls contentFit="contain" style={{ width: '100%', height: '100%' }} accessibilityLabel={w.t('captions.preview')} testID="caption-preview" />
        {showing ? (
          // The same captions viewers see, low over the video above the player's own controls.
          <View pointerEvents="none" style={{ position: 'absolute', bottom: space.xxxl, start: space.sm, end: space.sm }}>
            <CaptionView cue={showing} time={s.time} testID="caption-showing" />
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
        <Choice<string> first={['none']}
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
            <TextField label={w.t('captions.lineN', { n: i + 1, language: nameOf(lang) })} multiline numberOfLines={4} value={l.t} onChangeText={(t) => setLines(lines.map((x, k) => (k === i ? { ...x, t, k: keepKeys(x.k, x.t, t) } : x)))} maxLength={C.maxCueChars} testID={`caption-text-${i}`} />
            {lang2 ? <TextField label={w.t('captions.lineN', { n: i + 1, language: nameOf(lang2) })} multiline numberOfLines={4} value={l.t2} onChangeText={(t2) => setLines(lines.map((x, k) => (k === i ? { ...x, t2, k2: keepKeys(x.k2, x.t2, t2) } : x)))} maxLength={C.maxCueChars} testID={`caption-second-${i}`} /> : null}
            {marking === i ? (
              <View style={{ gap: space.md }} testID={`caption-keys-${i}`}>
                <KeyWords label={w.t('captions.keyWordsIn', { language: nameOf(lang) })} text={l.t} value={l.k} onChange={(k) => setLines(lines.map((x, j) => (j === i ? { ...x, k } : x)))} testID={`caption-keys-${i}`} />
                {lang2 && l.t2.trim() ? <KeyWords label={w.t('captions.keyWordsIn', { language: nameOf(lang2) })} text={l.t2} value={l.k2} onChange={(k2) => setLines(lines.map((x, j) => (j === i ? { ...x, k2 } : x)))} testID={`caption-keys2-${i}`} /> : null}
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" variant="secondary" label={marking === i ? w.t('captions.keyWordsDone') : w.t('captions.markKeyWords')} onPress={() => setMarking(marking === i ? null : i)} needs={[needWords(w, l.t, { label: w.t('captions.lineN', { n: i + 1, language: nameOf(lang) }), field: `caption-text-${i}` })]} testID={`caption-mark-${i}`} />
              <Button size="sm" variant="secondary" label={w.t('captions.shorter')} onPress={() => nudge(i, -0.5)} testID={`caption-shorter-${i}`} />
              <Button size="sm" variant="secondary" label={w.t('captions.longer')} onPress={() => nudge(i, 0.5)} testID={`caption-longer-${i}`} />
              <Button size="sm" variant="secondary" label={w.t('captions.watchLine')} onPress={() => { player.currentTime = l.s; player.play(); }} testID={`caption-watch-${i}`} />
              <Button size="sm" variant="destructive" icon="delete" label={w.t('captions.remove')} onPress={() => { setMarking(null); setLines(lines.filter((_, k) => k !== i)); }} testID={`caption-remove-${i}`} />
            </View>
          </View>
        ))}
      </View>

    </View>
    </AppSheet>
  );
}

/**
 * Key words for one line (owner, 2026-12-11: "occasional highlighting for important words"): each word is a toggle,
 * up to the register's limit; marked words show in YuhShi Living Teal over the video.
 */
function KeyWords({ label, text, value, onChange, testID }: { label: string; text: string; value: number[]; onChange: (k: number[]) => void; testID: string }) {
  const { w } = useApp();
  const { colors } = useTheme();
  const words = wordsOf(text);
  const full = value.length >= C.keyWords;
  return (
    <View style={{ gap: space.xs }}>
      <Text variant="label.control">{label}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('captions.keyWordsHint', { count: C.keyWords })}</Text>
      <View accessibilityLabel={label} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {words.map((word, i) => {
          const on = value.includes(i);
          const off = !on && full;
          return (
            <Pressable
              key={`${i}-${word}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: off }}
              aria-checked={on}
              accessibilityLabel={word}
              disabled={off}
              onPress={() => onChange(on ? value.filter((x) => x !== i) : [...value, i].sort((a, b) => a - b))}
              testID={`${testID}-${i}`}
              style={({ pressed }) => ({
                minHeight: touchTarget.min,
                maxWidth: '100%',
                flexDirection: 'row',
                alignItems: 'center',
                gap: parts.chip.gap,
                paddingHorizontal: parts.chip.paddingInline,
                borderRadius: parts.chip.radius,
                borderWidth: 1,
                borderColor: on ? colors.brand.fill : colors.border.control,
                backgroundColor: on ? colors.brand.fill : pressed ? colors.background.secondary : colors.background.card,
                opacity: off ? 0.5 : 1,
              })}
            >
              {on ? <Icon name="check" size={16} color={colors.brand.onFill} /> : null}
              <Text variant="label.control" color={on ? colors.brand.onFill : colors.text.primary} style={{ flexShrink: 1 }}>{word}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Caption sizes from largest to smallest; the room the captions have picks where to start. */
const LADDER: TypographyToken[] = ['video.captionLarge', 'video.captionWide', 'video.caption', 'video.captionSmall'];

/** How many characters fit on one caption row in `room` points at a size (an estimate to balance rows before drawing). */
function rowChars(room: number, variant: TypographyToken): number {
  const scale = Platform.OS === 'web' ? 1 : Math.min(PixelRatio.getFontScale(), maxFontScale);
  return Math.min(C.maxLineChars, Math.floor((room * parts.caption.roomShare) / (typography[variant].fontSize * scale * parts.caption.charEm)));
}

/**
 * The size and rows for a caption line in `room` points (owner, 2026-12-11, YouTube style): bigger with more room, at
 * most two balanced rows, stepping down a size before a third row is needed. A line that still needs more rows (very
 * large text, a narrow phone) is shown two rows at a time as it is said, so the screen never holds more than two.
 */
export function captionLayout(cue: Pick<Cue, 't' | 'k'>, room: number) {
  const startAt = room >= parts.caption.largeFrom ? 0 : room >= parts.caption.wideFrom ? 1 : 2;
  let variant = LADDER[startAt]!;
  let rows = captionRows(cue, rowChars(room, variant));
  for (let i = startAt + 1; rows.length > 2 && i < LADDER.length; i++) {
    variant = LADDER[i]!;
    rows = captionRows(cue, rowChars(room, variant));
  }
  return { variant, rows };
}

/** The two rows on screen at `time`: the pair holding the last word already said (the first pair before any). */
export function captionPage(rows: CaptionPiece[][], starts: number[], time: number): CaptionPiece[][] {
  let page = 0;
  for (let p = 2; p < rows.length; p += 2) if (time >= (starts[rows[p]![0]!.i] ?? Infinity)) page = p;
  return rows.slice(page, page + 2);
}

/** Pure white words edged in black: a tight edge on top of a wide faint halo, the "shadow background". */
const EDGE = { textShadowColor: captionColors.edge, textShadowOffset: { width: 0, height: parts.caption.edgeOffset }, textShadowRadius: parts.caption.edgeRadius };
const HALO = { textShadowColor: captionColors.halo, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: parts.caption.haloRadius };

/** One word, in the place it keeps: hidden until it is said, then it appears gently (at once with reduced motion). */
function Word({ text, color, variant, shown, reduced, dir }: { text: string; color: string; variant: TypographyToken; shown: boolean; reduced: boolean; dir: 'ltr' | 'rtl' }) {
  // The caption's own direction, not the reader's: English keeps its full stop at the end in the Arabic interface.
  const own = { dir } as object;
  const o = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    if (!shown) return o.setValue(0);
    if (reduced) return o.setValue(1);
    const a = Animated.timing(o, { toValue: 1, duration: parts.caption.wordFadeMs, useNativeDriver: Platform.OS !== 'web' });
    a.start();
    return () => a.stop();
  }, [shown, reduced, o]);
  return (
    <Animated.View style={{ opacity: o }}>
      <Text variant={variant} color={color} style={HALO} {...own}>{text}</Text>
      <Text variant={variant} color={color} style={[StyleSheet.absoluteFill, EDGE]} {...own}>{text}</Text>
    </Animated.View>
  );
}

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

/**
 * Captions as viewers see them (owner, 2026-12-11: "2 lines only, minimal and clean. Pure white text with shadow
 * background", "word by word"): pure white Figtree semibold with no box, edged by a soft black shadow, centred, at most
 * two rows; each word appears in its place as it is said; the creator's key words in YuhShi Living Teal. The same look in both
 * themes. Words never move, bounce, flash or change; screen readers hear the whole line once. Nothing is drawn under
 * the line and viewers see no Machine-made label (owner, 2026-12-11: "Remove the Machine made and let the caption take
 * its normal position", then "Remove it entirely").
 */
export function CaptionView({ cue, time, testID }: { cue: Cue | null; time: number; testID: string }) {
  const reduced = useReducedMotion();
  const [room, setRoom] = useState(0);
  // Before the first measure, a phone's width keeps the first frame close to the final one.
  const width = room || 320;
  const layout = cue ? captionLayout(cue, width) : null;
  const starts = cue ? wordStarts(cue) : [];
  const rows = layout ? captionPage(layout.rows, starts, time) : [];
  const rtl = cue ? RTL.test(cue.t) : false;
  return (
    <View pointerEvents="none" style={{ alignItems: 'center', alignSelf: 'stretch' }} onLayout={(e) => setRoom(Math.round(e.nativeEvent.layout.width))} testID={testID}>
      {cue && layout ? (
        <View accessible accessibilityLabel={cue.t} style={{ alignItems: 'center', gap: parts.caption.rowGap, maxWidth: parts.page.readingWidth + parts.page.edge * 2 }} testID={`${testID}-line`}>
          {rows.map((row) => (
            // Rows are balanced from an estimate; where a font draws wider than it (very narrow screens, 200% zoom), the
            // row wraps inside the screen instead of running past its edge, so no word is ever cut.
            <View key={`${cue.s}-${row[0]!.i}`} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', maxWidth: '100%', direction: rtl ? 'rtl' : 'ltr' }}>
              {row.map((p) => (
                <Word dir={rtl ? 'rtl' : 'ltr'} key={`${cue.s}-${p.i}`} text={p.t} variant={layout.variant} color={p.key ? captionColors.key : captionColors.ink} shown={time >= (starts[p.i] ?? cue.s)} reduced={reduced} />
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The captions over a playing video: one language (owner, 2026-12-11), the viewer's own when the video has it, or the
 * video's own words when they choose those. Sits in the overlay's flow, above the
 * creator's name and the action buttons, so it never covers Leave, Report or the safety buttons; with the details
 * hidden it sits low over the video on its own.
 */
export function CaptionLines({ captions, time, testID = 'video-captions' }: { captions: Captions | null | undefined; time: number; testID?: string }) {
  const { w, prefs } = useApp();
  if (!prefs.captions || !captions) return null;
  const track = captionTrackFor(captions, prefs.captionLanguage ?? w.lang, prefs.originalCaptions);
  const cue = cueAt(track, time);
  if (!cue) return <View style={{ minHeight: 0 }} testID={`${testID}-quiet`} />;
  return <CaptionView cue={cue} time={time} testID={testID} />;
}

/** Same language, ignoring the region or script ("pt-BR" is Portuguese). */
const sameLanguage = (a: string, b: string) => a.split('-')[0] === b.split('-')[0];

/**
 * Caption language (owner, 2026-12-11: "Should have the option to change to any of the 122 languages still to be build"):
 * Automatic (the app's language), the video's own words, or any language of the shared list, searchable. In the player
 * the languages this video has come first, marked; one it has no captions in yet shows its own words, and says so.
 * The same choice in More while watching and in Settings › Videos; it is kept on the phone.
 */
export function CaptionLanguageChoice({ captions = null, testID }: { captions?: Captions | null; testID: string }) {
  const { w, prefs, setPrefs } = useApp();
  const has = (captions?.tracks ?? []).map((t) => t.lang);
  const inVideo = (code: string) => has.some((l) => sameLanguage(l, code));
  const all = languageOptions(w.lang).map((o) => (inVideo(o.value) ? { ...o, hint: w.t('captions.language.inVideo') } : o));
  const value = prefs.originalCaptions ? 'original' : (prefs.captionLanguage ?? 'auto');
  const picked = value !== 'auto' && value !== 'original' ? value : null;
  return (
    <View style={{ gap: space.xs }}>
      <Choice first={['auto', 'original']}
        label={w.t('captions.language')}
        value={value}
        onChange={(v) => setPrefs(v === 'original' ? { originalCaptions: true } : { originalCaptions: false, captionLanguage: v === 'auto' ? null : v })}
        options={[
          { value: 'auto', label: w.t('common.automatic'), hint: w.t('captions.language.autoHint') },
          { value: 'original', label: w.t('captions.language.original') },
          ...all.filter((o) => inVideo(o.value)),
          ...all.filter((o) => !inVideo(o.value)),
        ]}
        layout="menu"
        search={{ label: w.t('language.search'), empty: (query) => w.t('language.noResults', { query }) }}
        flush
        testID={testID}
      />
      {captions && picked && !inVideo(picked) ? (
        <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID={`${testID}-not-yet`}>
          {w.t('captions.language.notYet', { language: languageLabel(picked, w.lang) })}
        </Text>
      ) : null}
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
