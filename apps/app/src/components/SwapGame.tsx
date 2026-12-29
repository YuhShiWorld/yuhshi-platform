/**
 * Swap Games (registers/swap-games.v1.json; Master Blueprint L23): a YuhShi's own turns taken as a short game. The share
 * is the clue, the try is the guess. Nobody has to play, nothing is scored, and the answer comes from YuhShi's server only
 * once the other person has taken their try.
 */
import { need, needChoice, needOnline } from '../needs';
import { useRef, useState, type ReactNode } from 'react';
import { Platform, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import type { WordKey } from '@yuhshi/i18n';
import { exchanges } from '@yuhshi/registers';
import { SWAP_GAMES, answersOf, linesText, playableIn, swapGame, swapGames as G, type SwapGame as Game, type SwapGameId } from '@yuhshi/registers/swap-games';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Button, Choice, MenuGroup, Row, Text, TextField, useTheme } from '@yuhshi/ui';
import { useApp } from '../context';
import { mayPhotograph } from '../photograph';
import { drawingPicture } from '../drawing';
import type { Line } from '../drawing-path';
import { watchChooser } from '../pick-file';
import { isolate } from '../text-breaks';
import { AppSheet } from './AppSheet';
import { DrawPad } from './DrawPad';
import { PhotoButton, SoundFileButton, VideoButton, type AssetRef } from './TurnMedia';

export type SwapRound = { by: 'me' | 'them'; game: string; choices: string[] | null; answer: string | null; guess: string | null; tried: boolean };
type Swap = { id: string; length: string; games?: SwapRound[] };
type Words = ReturnType<typeof useApp>['w'];

/** An answer in the reader's own language; a dish stays as its writer named it. */
export function answerWords(w: Words, game: Game | null, value: string): string {
  return game?.answer === 'line' ? w.t('game.line', { n: w.number(Number(value)) }) : game?.answer === 'own' ? isolate(value) : w.t(`game.word.${value}` as WordKey);
}

export type Draft = { game: SwapGameId | null; answer: string; photo: string | null; video: string | null; voice: string | null; truths: [string, string, string]; words: string; lines: Line[]; guess: string; plain: boolean };
export const emptyDraft = (): Draft => ({ game: null, answer: '', photo: null, video: null, voice: null, truths: ['', '', ''], words: '', lines: [], guess: '', plain: false });
/** What was started stays here while YuhShi is open: another screen, or Undo after sending, loses nothing. */
const drafts = new Map<string, Draft>();
const anyOf = (list: readonly string[], not?: string) => {
  const rest = list.filter((x) => x !== not);
  return rest[Math.floor(Math.random() * rest.length)]!;
};

export function SwapGame({ x, next, who, onSend, children, noVideo = false }: { x: Swap; next: 'share' | 'try'; who: string; onSend: (payload: Record<string, unknown>) => void; children: ReactNode; noVideo?: boolean }) {
  const { w } = useApp();
  const key = `${x.id}:${next}`;
  const [d, setD] = useState<Draft>(() => drafts.get(key) ?? emptyDraft());
  const [choosing, setChoosing] = useState(false);
  const change = (part: Partial<Draft>) =>
    setD((old) => {
      const now = { ...old, ...part };
      drafts.set(key, now);
      return now;
    });
  const theirs = x.games?.find((r) => r.by === 'them') ?? null;
  const start = (id: SwapGameId) => {
    const g = swapGame(id)!;
    // A word is dealt; a place, the tradition and a dish are the person's own to say.
    change({ ...emptyDraft(), game: id, answer: dealt(g) });
    setChoosing(false);
  };

  if (next === 'try') {
    const g = theirs && !theirs.tried ? swapGame(theirs.game) : null;
    if (!g) return <>{children}</>;
    if (!g.answer) {
      return (
        <View style={{ gap: space.md }}>
          <Text variant="body.primary" testID={`game-move-${x.id}`}>{w.t('game.tryMove', { name: who })}</Text>
          {children}
        </View>
      );
    }
    if (d.plain) {
      return (
        <View style={{ gap: space.md }}>
          {children}
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="react-think" label={w.t('game.backToGuess')} onPress={() => change({ plain: false })} testID={`game-guess-back-${x.id}`} /></View>
        </View>
      );
    }
    const guess = d.guess.trim();
    return (
      <View style={{ gap: space.md }} testID={`game-guess-${x.id}`}>
        <Guess id={x.id} game={g} choices={theirs!.choices} who={who} value={d.guess} onChange={(v) => change({ guess: v })} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" label={w.t('game.sendGuess')} needs={[needChoice(w, guess)]} onPress={() => onSend({ game: { guess } })} testID={`game-send-guess-${x.id}`} />
          <Button size="sm" variant="ghost" label={w.t('game.noGuess')} onPress={() => change({ plain: true })} testID={`game-no-guess-${x.id}`} />
        </View>
      </View>
    );
  }

  if (!playableIn(x.length)) return <>{children}</>;
  const game = swapGame(d.game);
  const back = swapGame(theirs?.game);
  return (
    <View style={{ gap: space.md }}>
      {game ? (
        <Clue key={game.id} x={x} game={game} who={who} d={d} change={change} onSend={onSend} onOther={() => setChoosing(true)} onNone={() => change(emptyDraft())} />
      ) : (
        <>
          {children}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {back ? <Button size="sm" variant="secondary" icon="exchange" label={w.t('game.playBack', { game: w.t(`game.name.${back.id}` as WordKey) })} onPress={() => start(back.id)} testID={`game-back-${x.id}`} /> : null}
            <Button size="sm" variant={back ? 'ghost' : 'secondary'} icon="idea" label={back ? w.t('game.other') : w.t('game.play')} accessibilityHint={w.t('game.playHint')} onPress={() => setChoosing(true)} testID={`game-play-${x.id}`} />
          </View>
        </>
      )}
      <AppSheet open={choosing} title={w.t('game.play')} onClose={() => setChoosing(false)} testID="game-sheet">
        <MenuGroup>
          {SWAP_GAMES.filter((g) => !(noVideo && g.clue === 'video')).map((g) => <Row key={g.id} action icon={g.icon as never} title={w.t(`game.name.${g.id}` as WordKey)} detail={w.t(`game.about.${g.id}` as WordKey)} onPress={() => start(g.id)} testID={`game-${g.id}`} />)}
        </MenuGroup>
      </AppSheet>
    </View>
  );
}

/** What the guesser is asked: one of the answers, or a dish in their own words. */
export function Guess({ id, game, choices, who, value, onChange }: { id: string; game: Game; choices: string[] | null; who: string; value: string; onChange: (v: string) => void }) {
  const { w } = useApp();
  const ask = w.t(`game.guess.${game.id}` as WordKey, { name: who });
  if (!choices) return <TextField label={ask} value={value} onChangeText={onChange} maxLength={G.own.maxChars} testID={`game-guess-words-${id}`} />;
  return (
    <View>
      <Text variant="body.primary">{ask}</Text>
      <Choice flush layout="list" label={ask} value={value || null} onChange={onChange} options={choices.map((c) => ({ value: c, label: answerWords(w, game, c) }))} testID={`game-choices-${id}`} />
    </View>
  );
}

/** The word a game deals; empty where the person says it themselves. */
export const dealt = (g: Game): string => (g.answer === 'act' || g.answer === 'draw' ? anyOf(answersOf(g)!) : '');

/** The clue of one game: what to do, the one thing to add, and Send. `base` is where its files go; a group has no other game to choose. */
export function Clue({ x, base = `/v1/exchanges/${x.id}`, game, who, d, change, sending = false, onSend, onOther, onNone }: { x: { id: string }; base?: string; game: Game; who: string; d: Draft; change: (p: Partial<Draft>) => void; sending?: boolean; onSend: (payload: Record<string, unknown>) => void; onOther?: () => void; onNone?: () => void }) {
  const { w, session, snap, lite } = useApp();
  const { colors } = useTheme();
  const offline = snap.connection === 'offline';
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const video: AssetRef = useRef(null);
  const paper = useRef<unknown>(null);
  const ready =
    game.clue === 'video' ? !!d.video
    : game.clue === 'drawing' ? !!d.photo || (d.lines.length > 0 && !offline)
    : game.clue === 'sound' ? !!d.voice && !!d.answer
    : game.clue === 'lines' ? d.truths.every((t) => t.trim())
    : !!d.words.trim() && !!d.answer.trim();

  async function pickVideo(from: 'camera' | 'library') {
    setNote(null);
    if (from === 'camera' && !(await mayPhotograph())) return setNote(w.t('comments.cameraNeeded'));
    const stop = Platform.OS === 'web' ? watchChooser(() => setNote(w.t(from === 'camera' ? 'comments.cameraBlocked' : 'comments.filesBlocked'))) : () => {};
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], videoMaxDuration: exchanges.video.maxSeconds, videoExportPreset: lite ? ImagePicker.VideoExportPreset.H264_1280x720 : ImagePicker.VideoExportPreset.H264_1920x1080, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium };
    const picked = from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    stop();
    if (!picked.canceled && picked.assets[0]) video.current?.(picked.assets[0]);
  }

  async function send() {
    setNote(null);
    const about = { id: game.id, ...(game.answer && game.answer !== 'line' ? { answer: d.answer.trim() } : {}) };
    if (game.clue === 'video') return onSend({ video: d.video, game: about });
    if (game.clue === 'sound') return onSend({ voice: d.voice, game: about });
    if (game.clue === 'words') return onSend({ words: d.words.trim(), game: about });
    if (game.clue === 'lines') {
      // The tradition goes in a place nobody can guess from the order it was written in.
      const order = [0, 1, 2].map((i) => [Math.random(), i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
      return onSend({ words: linesText(order.map((i) => d.truths[i]!)), game: { ...about, answer: String(order.indexOf(2) + 1) } });
    }
    let photo = d.photo;
    if (!photo) {
      setBusy(true);
      const picture = await drawingPicture(d.lines, Math.round(G.drawing.sizePx / parts.swap.paperAspect), paper.current);
      const r = picture ? await session.api.post<{ id: string; status: string }>(`${base}/photos`, { data: picture }) : null;
      setBusy(false);
      if (!r?.ok || r.data.status === 'refused') return setNote(r && !r.ok && r.kind === 'offline' ? w.t('game.offline') : ((r && !r.ok && r.message) || w.t('game.drawingFailed')));
      photo = r.data.id;
      change({ photo });
    }
    onSend({ photo, game: about });
  }

  return (
    <View style={{ gap: space.md }} testID={`game-clue-${x.id}`}>
      <View style={{ gap: space.xxs }}>
        <Text variant="heading.card">{w.t(`game.name.${game.id}` as WordKey)}</Text>
        <Text variant="body.secondary" tone="secondary">{w.t(`game.about.${game.id}` as WordKey)}</Text>
      </View>
      {game.answer === 'act' || game.answer === 'draw' ? (
        <View style={{ gap: space.xs, padding: space.md, borderRadius: parts.card.radius, borderWidth: borderWidth.control, borderColor: colors.brand.fill }}>
          <Text variant="label.control" tone="secondary">{w.t(game.answer === 'draw' ? 'game.draw' : 'game.act')}</Text>
          <Text variant="heading.section" testID="game-word">{answerWords(w, game, d.answer)}</Text>
          {game.answer === 'act' ? <Text variant="body.secondary" tone="secondary">{w.t('game.actHint')}</Text> : null}
          <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="reset" label={w.t('game.another')} onPress={() => change({ answer: anyOf(answersOf(game)!, d.answer), lines: [], photo: null })} testID="game-another-word" /></View>
        </View>
      ) : null}
      {offline && (game.clue === 'video' || game.clue === 'sound' || game.clue === 'drawing') ? <Text variant="body.secondary" tone="secondary" testID="game-offline">{w.t('game.offline')}</Text> : null}
      {game.clue === 'video' ? (
        <>
          {game.answer ? null : <Text variant="body.secondary" tone="secondary">{w.t('game.moveHint')}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="camera" label={w.t('game.record')} onPress={() => void pickVideo('camera')} testID="game-record" />
            <Button needs={[needOnline(w, offline ? 'offline' : 'online')]} size="sm" variant="secondary" icon="video" label={w.t('game.chooseVideo')} onPress={() => void pickVideo('library')} testID="game-choose-video" />
          </View>
          <VideoButton exchangeId={x.id} quiet take={video} onAdded={(v) => change({ video: v.id })} />
          {d.video ? <Text variant="body.secondary" accessibilityLiveRegion="polite">{w.t('game.videoReady')}</Text> : null}
        </>
      ) : null}
      {game.clue === 'drawing' ? (
        d.photo && !d.lines.length ? <Text variant="body.secondary" accessibilityLiveRegion="polite">{w.t('game.photoReady')}</Text> : (
          <>
            <DrawPad lines={d.lines} onChange={(lines) => change({ lines, photo: null })} paper={paper} />
            {d.lines.length ? null : (
              <View style={{ gap: space.xs }}>
                <Text variant="meta.footnote" tone="secondary">{w.t('game.orPhoto')}</Text>
                <PhotoButton exchangeId={x.id} base={base} quiet onAdded={(photo) => change({ photo })} />
              </View>
            )}
          </>
        )
      ) : null}
      {game.clue === 'sound' ? (
        <>
          <SoundFileButton exchangeId={x.id} quiet onAdded={(voice) => change({ voice })} />
          {d.voice ? <Text variant="body.secondary" accessibilityLiveRegion="polite">{w.t('game.soundReady')}</Text> : null}
          <Choice flush label={w.t('game.place')} value={d.answer || null} onChange={(answer) => change({ answer })} options={G.place.map((p) => ({ value: p, label: answerWords(w, game, p) }))} search={{ label: w.t('menu.search'), empty: (query) => w.t('menu.none', { query }) }} testID="game-place" />
          <Text variant="meta.footnote" tone="secondary">{w.t('game.placeHint', { name: who })}</Text>
        </>
      ) : null}
      {game.clue === 'lines' ? (
        <>
          {(['game.truth', 'game.truth2', 'game.tradition'] as const).map((label, i) => (
            <TextField key={label} label={w.t(label)} value={d.truths[i]!} onChangeText={(v) => change({ truths: d.truths.map((t, k) => (k === i ? v : t)) as Draft['truths'] })} maxLength={G.lines.maxChars} testID={`game-line-${i + 1}`} />
          ))}
          <Text variant="meta.footnote" tone="secondary">{w.t('game.traditionHint')}</Text>
        </>
      ) : null}
      {game.clue === 'words' ? (
        <>
          <TextField label={w.t('game.dish')} hint={w.t('game.placeHint', { name: who })} value={d.answer} onChangeText={(answer) => change({ answer })} maxLength={G.own.maxChars} testID="game-dish" />
          <TextField label={w.t('game.tell')} hint={w.t('game.tellHint')} value={d.words} onChangeText={(words) => change({ words })} multiline maxLength={exchanges.turns.textMaxChars} testID="game-tell" />
        </>
      ) : null}
      {note ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite" testID="game-note">{note}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button size="sm" label={w.t('game.send')} needs={[need(ready, w.t('need.clue'))]} loading={busy || sending} onPress={() => void send()} testID={`game-send-${x.id}`} />
        {onOther ? <Button size="sm" variant="secondary" label={w.t('game.other')} onPress={onOther} testID={`game-other-${x.id}`} /> : null}
        {onNone ? <Button size="sm" variant="ghost" label={w.t('game.none')} onPress={onNone} testID={`game-none-${x.id}`} /> : null}
      </View>
    </View>
  );
}

/** Under a turn: which game it was with its answer, or what was guessed. Said once and kept nowhere as a result. */
export function SwapNote({ x, by, step, who }: { x: Swap; by: 'me' | 'them'; step: 'share' | 'try'; who: string }) {
  const { w } = useApp();
  const round = x.games?.find((r) => (step === 'share' ? r.by === by : r.by !== by));
  const game = swapGame(round?.game);
  if (!round || !game) return null;
  if (step === 'share') {
    return (
      <View style={{ gap: space.xxs }} testID={`game-note-${x.id}-${by}-share`}>
        <Text variant="body.secondary" tone="secondary">{w.t(`game.name.${game.id}` as WordKey)}</Text>
        {round.answer ? <Text variant="body.primary">{w.t(by === 'me' ? 'game.yours' : 'game.was', { answer: answerWords(w, game, round.answer) })}</Text> : null}
      </View>
    );
  }
  if (!round.guess) return null;
  const right = round.answer !== null && game.answer !== 'own' && round.guess === round.answer;
  return (
    <View style={{ gap: space.xxs }} testID={`game-note-${x.id}-${by}-try`}>
      <Text variant="body.primary">{w.t(by === 'me' ? 'game.youGuessed' : 'game.theyGuessed', { guess: answerWords(w, game, round.guess), name: who })}</Text>
      {right ? <Text variant="body.secondary" tone="secondary">{w.t('game.thatsIt')}</Text> : null}
    </View>
  );
}
