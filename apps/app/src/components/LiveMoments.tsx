/**
 * Asking the room (registers/live-moments.v1.json; Master Blueprint L23, "Interactive lives"): the host of a YuhPub or a
 * YuhEvent asks one thing at a time: a poll, questions, or Teach me a word. The card sits on the picture; answering and
 * looking after it happen in one sheet each. Never a number: a poll ends in words, for the host too. YuhAssist can host a
 * light game when the host asks (`LiveGames.tsx`).
 */
import type { Reacted } from '../calls/reactions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { liveMoments as L, type AskKind, type MomentRoom, type Outcome } from '@yuhshi/registers/live-moments';
import type { GameView, LiveGame } from '@yuhshi/registers/live-games';
import type { Captions } from '@yuhshi/registers/video';
import { iconSize, parts, space } from '@yuhshi/tokens';
import { Banner, Button, Check, Choice, Flag, KeyboardScroll, PassThroughPill, RailButton, Row, Skeleton, Text, TextField, useCinema, useMenuSort, useSpacing } from '@yuhshi/ui';
import { useApp } from '../context';
import type { Level } from '../even-volume';
import { languageLabel, languageOptions } from '../lists';
import { isolate } from '../text-breaks';
import type { Copies } from '../video-data';
import { AppSheet } from './AppSheet';
import { gameAsks, GameClues, optionIn } from './LiveGames';
import { need, needChoice, needWords } from '../needs';

export type Said = { id: string; words: string; meaning: string | null; lang: string | null; by: { userId: string; name: string | null; country: string | null } };
export type AskView = { id: string; kind: AskKind; words: string | null; options: string[]; mine: { choice: number | null; words: string | null; meaning: string | null; lang: string | null } | null; outcome: Outcome | null; game: GameView | null; shown: Said | null; answers: Said[] | null; ready: boolean | null };
export type PartyVideo = { id: string; title: string | null; seconds: number; wide: boolean; by: string | null };
export type PartyView = PartyVideo & { may: boolean; aspect: number; copies: Copies; captions: Captions | null; loudness: Level | null; playing: boolean; at: number };
export type MomentsView = { youAreHost: boolean; ask: AskView | null; party: PartyView | null; /** Reactions of the last moment (calls/reactions.tsx); null where they come another way. */ reactions?: { on: boolean; list: Reacted[] } | null };
type Words = ReturnType<typeof useApp>['w'];
type Act = (method: 'post' | 'del', what: string, body?: Record<string, unknown>) => Promise<string | null>;
export type LiveMoments = { view: MomentsView | null; /** When this view arrived, on this device's clock. */ since: number; act: Act; at: string; /** Its one sheet: answering, or the host's own. */ open: boolean; setOpen: (open: boolean) => void };

/** What is asked and playing in a room, looked at every couple of seconds while you are in it. */
export function useLiveMoments(room: MomentRoom, id: string, on: boolean): LiveMoments {
  const { session, w } = useApp();
  const at = `/v1/live/${room}/${id}/moments`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ view: MomentsView | null; since: number }>({ view: null, since: 0 });
  // A look that was already on its way when you did something is older than your own answer: it is left out.
  const turn = useRef(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const mine = turn.current;
      const r = await session.api.get<MomentsView>(at);
      if (!live) return;
      if (r.ok && mine === turn.current) setState({ view: r.data, since: Date.now() });
      timer = setTimeout(() => void look(), L.checkSeconds * 1000);
    };
    void look();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [at, on, session]);
  const act = useCallback<Act>(
    async (method, what, body) => {
      turn.current++;
      const r = method === 'del' ? await session.api.del<MomentsView>(`${at}/${what}`) : await session.api.post<MomentsView>(`${at}/${what}`, body);
      turn.current++;
      if (!r.ok) return r.kind === 'offline' ? w.t('liveAsk.offline') : (r.message ?? w.t('common.somethingWrong'));
      setState({ view: r.data, since: Date.now() });
      return null;
    },
    [at, session, w],
  );
  return { ...state, act, at, open, setOpen };
}

const nameIn = (w: Words, s: Said) => isolate(s.by.name ?? w.t('video.someone'));
const canSpeak = Platform.OS === 'web' && typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
function speak(words: string, lang: string) {
  try {
    const u = new SpeechSynthesisUtterance(words);
    u.lang = lang;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    // The device has no voice for it: the word is on the screen.
  }
}
/** How it went. A game says the right answer, and "Yes" only to the person who chose it. */
const outcomeWords = (w: Words, ask: AskView) => {
  const o = ask.outcome;
  if (o?.kind === 'answer') return w.t(ask.mine?.choice === o.option ? 'quiz.yes' : 'quiz.answer', { answer: optionIn(w, ask, o.option) });
  return o?.kind === 'most' ? w.t('liveAsk.outcome.most', { option: optionIn(w, ask, o.option) }) : w.t('liveAsk.outcome.split');
};
/** What is asked: the host's own words, or YuhAssist's question in the reader's language. */
const wordsOf = (w: Words, ask: AskView) => (ask.game ? gameAsks(w, ask.game) : ask.words ? isolate(ask.words) : null);
/** Places and languages are A–Z in the reader's language; a poll and a pair keep the order they were given. */
const byName = (ask: AskView) => Boolean(ask.game && ask.game.game !== 'choice');
const choices = (k: AskKind) => k === 'poll' || k === 'game';

/** The host's one door to asking the room, at the end of the top bar, so no tool is added below. */
export function AskButton({ m }: { m: LiveMoments }) {
  const { w } = useApp();
  // Where there is little room the bar keeps its name, and the door is AskCard's one line.
  if (useSpacing().compact) return null;
  return <RailButton icon="idea" size={iconSize.md + 4} selected={m.open} accessibilityLabel={w.t('liveAsk.title')} onPress={() => m.setOpen(true)} testID="live-ask" />;
}

const leadFor = (w: Words, ask: AskView, isHost: boolean, host: string) => (ask.kind === 'poll' || ask.kind === 'game' ? w.t(`liveAsk.card.${ask.kind}`) : isHost ? w.t(`liveAsk.youAsk.${ask.kind}`) : w.t(`liveAsk.card.${ask.kind}`, { name: isolate(host) }));

/** The question or word the host shows, with who wrote it and their flag. `ink` and `soft` over a picture. */
function Shown({ said, word, ink, soft, center = false }: { said: Said; word: boolean; ink?: string; soft?: string; center?: boolean }) {
  const { w } = useApp();
  const align = center ? 'center' : undefined;
  return (
    <View style={{ alignItems: center ? 'center' : 'flex-start', gap: space.xxs }} testID="ask-shown">
      <Text variant={word ? 'heading.section' : 'body.primary'} color={ink} align={align} style={{ fontWeight: '700' }} {...(said.lang ? ({ lang: said.lang } as object) : {})}>{isolate(said.words)}</Text>
      {said.meaning ? <Text variant="body.secondary" color={ink} align={align}>{isolate(said.meaning)}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, maxWidth: '100%' }}>
        {said.by.country ? <Flag code={said.by.country} size={iconSize.sm} /> : null}
        <Text variant="meta.footnote" color={soft} style={{ flexShrink: 1 }}>{word && said.lang ? w.t('liveAsk.teaches', { name: nameIn(w, said), language: languageLabel(said.lang, w.lang) }) : w.t('liveAsk.asks', { name: nameIn(w, said) })}</Text>
      </View>
    </View>
  );
}

/** What is being asked, on the picture. Where there is little room it is one line, and the sheet says the rest. */
export function AskCard({ m, host }: { m: LiveMoments; host: string }) {
  const { w } = useApp();
  const cinema = useCinema();
  const { compact } = useSpacing();
  const ask = m.view?.ask ?? null;
  const isHost = Boolean(m.view?.youAreHost);
  if (!ask) return isHost && compact ? <View style={{ alignItems: 'center' }}><PassThroughPill icon="idea" label={w.t('liveAsk.title')} onPress={() => m.setOpen(true)} testID="live-ask" /></View> : null;
  const s = ask.shown;
  const lead = leadFor(w, ask, isHost, host);
  const asked = wordsOf(w, ask);
  const open = () => m.setOpen(true);
  const what = w.t(isHost ? (ask.game ? 'liveAsk.goOn' : 'liveAsk.manage') : ask.outcome ? 'liveAsk.see' : ask.mine ? 'liveAsk.answered' : 'liveAsk.answer');
  const icon = isHost ? (ask.game ? 'idea' : 'friends') : ask.outcome || ask.mine ? 'check' : 'reply';
  // While a video plays for everyone it keeps the room too.
  if (compact || m.view?.party) return <View style={{ alignItems: 'center' }} accessibilityLiveRegion="polite" testID="ask-card"><PassThroughPill icon={icon} label={lead} accessibilityLabel={[lead, asked, what].filter(Boolean).join('. ')} onPress={open} testID="ask-open" /></View>;
  return (
    <KeyboardScroll style={{ flexGrow: 0, flexShrink: 1, maxHeight: parts.liveMoments.cardShare }} contentContainerStyle={{ alignItems: 'center' }} showsVerticalScrollIndicator={false} testID="ask-card">
      <View accessibilityLiveRegion="polite" style={{ maxWidth: parts.liveMoments.cardMax, borderRadius: parts.card.radius, backgroundColor: cinema.glassStrong, borderWidth: 1, borderColor: cinema.glassBorder, paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xxs, alignItems: 'center' }}>
        <Text variant="meta.footnote" color={cinema.inkSoft} align="center">{lead}</Text>
        {asked ? <Text variant="body.primary" color={cinema.ink} align="center" style={{ fontWeight: s ? '400' : '700' }} testID="ask-words">{asked}</Text> : null}
        {ask.game ? <GameClues game={ask.game} ink={cinema.ink} center /> : null}
        {ask.outcome ? <Text variant="body.primary" color={cinema.ink} align="center" testID="ask-outcome">{outcomeWords(w, ask)}</Text> : null}
        {s ? <Shown said={s} word={ask.kind === 'word'} ink={cinema.ink} soft={cinema.inkSoft} center /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: space.sm, maxWidth: '100%', minHeight: space.sm }}>
          {ask.outcome && !isHost ? null : <PassThroughPill icon={icon} label={what} accessibilityLabel={`${lead}. ${what}`} onPress={open} testID="ask-open" />}
          {s?.lang && canSpeak ? <PassThroughPill icon="sound" label={w.t('liveAsk.hear')} accessibilityLabel={`${w.t('liveAsk.hear')}: ${s.words}`} onPress={() => speak(s.words, s.lang!)} testID="ask-hear" /> : null}
          {s && !isHost ? <PassThroughPill icon="report" label={w.t('now.report')} accessibilityLabel={w.t('liveAsk.report', { name: nameIn(w, s) })} onPress={open} testID="ask-report" /> : null}
        </View>
      </View>
    </KeyboardScroll>
  );
}

/** The one sheet of a room's moments: the host's own, or answering. Beside the stage's other sheets, never on the picture. */
export function MomentSheets({ m, room, host }: { m: LiveMoments; room: MomentRoom; host: string }) {
  const ask = m.view?.ask ?? null;
  const isHost = Boolean(m.view?.youAreHost);
  // What was open closes when the host moves on: the question under it has changed.
  const id = ask?.id;
  const { setOpen } = m;
  useEffect(() => {
    if (!isHost) setOpen(false);
  }, [id, isHost, setOpen]);
  if (isHost) return <HostSheet m={m} room={room} open={m.open} onClose={() => setOpen(false)} />;
  return ask ? <AnswerSheet key={ask.id} m={m} ask={ask} host={host} /> : null;
}

/** Answering, for everyone but the host: a choice, a question, or a word with its language and meaning. */
function AnswerSheet({ m, ask, host }: { m: LiveMoments; ask: AskView; host: string }) {
  const { w, snap } = useApp();
  const name = isolate(host);
  const lead = leadFor(w, ask, false, host);
  const [choice, setChoice] = useState<string | null>(ask.mine?.choice === null || ask.mine?.choice === undefined ? null : String(ask.mine.choice));
  const [words, setWords] = useState(ask.mine?.words ?? '');
  const [meaning, setMeaning] = useState(ask.mine?.meaning ?? '');
  const [lang, setLang] = useState(ask.mine?.lang ?? snap.me?.languages?.[0] ?? w.lang);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const s = ask.shown;
  const asked = wordsOf(w, ask);
  const given = { flush: true, layout: 'list' as const, label: asked ?? lead, value: choice, onChange: setChoice, options: ask.options.map((_, i) => ({ value: String(i), label: optionIn(w, ask, i) })), testID: 'ask-options' };
  const send = async () => {
    setBusy(true);
    const wrong = await m.act('post', 'answer', { ask: ask.id, ...(choices(ask.kind) ? { choice: Number(choice) } : ask.kind === 'question' ? { words } : { words, meaning, lang }) });
    setBusy(false);
    setNote(wrong);
    if (!wrong) m.setOpen(false);
  };
  return (
    <AppSheet open={m.open} title={lead} onClose={() => m.setOpen(false)} testID="ask-sheet">
      <View style={{ gap: space.md }}>
        {asked ? <Text variant="body.primary" style={{ fontWeight: '600' }}>{asked}</Text> : null}
        {ask.game ? <GameClues game={ask.game} /> : null}
        {s ? (
          <View style={{ gap: space.sm }}>
            <Shown said={s} word={ask.kind === 'word'} />
            {s.lang && canSpeak ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" icon="sound" label={w.t('liveAsk.hear')} onPress={() => speak(s.words, s.lang!)} testID="ask-sheet-hear" /></View> : null}
            <ReportSaid m={m} said={s} />
          </View>
        ) : null}
        {ask.outcome ? (
          <View style={{ gap: space.xs }}>
            <Text variant="body.primary" testID="ask-sheet-outcome">{outcomeWords(w, ask)}</Text>
            {ask.outcome.kind === 'answer' && ask.mine && ask.mine.choice !== null && ask.mine.choice !== ask.outcome.option ? <Text variant="body.secondary" tone="secondary">{w.t('liveGame.yours', { answer: optionIn(w, ask, ask.mine.choice) })}</Text> : null}
          </View>
        ) : (
          <>
            {!choices(ask.kind) ? null : byName(ask) ? <Choice {...given} /> : <Choice order={{ fixed: 'scale' }} {...given} />}
            {ask.kind === 'question' ? <TextField label={w.t('liveAsk.yourQuestion')} value={words} onChangeText={setWords} maxLength={L.questionMaxChars} multiline testID="ask-question" /> : null}
            {ask.kind === 'word' ? (
              <>
                <TextField label={w.t('liveAsk.yourWord')} value={words} onChangeText={setWords} maxLength={L.word.maxChars} testID="ask-word" />
                <Choice flush label={w.t('liveAsk.language')} value={lang} onChange={setLang} options={languageOptions(w.lang)} first={snap.me?.languages} testID="ask-language" />
                <TextField label={w.t('liveAsk.meaning')} value={meaning} onChangeText={setMeaning} maxLength={L.word.meaningMaxChars} testID="ask-meaning" />
              </>
            ) : null}
            <Text variant="meta.footnote" tone="secondary">{w.t(ask.outcome === null && ask.game && ask.game.game !== 'choice' ? 'liveGame.private' : choices(ask.kind) ? 'liveAsk.privatePoll' : 'liveAsk.private', { name })}</Text>
            {note ? <Banner tone="error" icon="failed" message={note} testID="ask-problem" /> : null}
            <Button fullWidth label={w.t(ask.mine ? 'liveAsk.change' : 'liveAsk.send')} needs={choices(ask.kind) ? [needChoice(w, choice)] : ask.kind === 'question' ? [needWords(w, words, { label: w.t('liveAsk.yourQuestion'), field: 'ask-question' })] : [needWords(w, words, { label: w.t('liveAsk.yourWord'), field: 'ask-word' }), needWords(w, meaning, { label: w.t('liveAsk.meaning'), field: 'ask-meaning' })]} loading={busy} onPress={() => void send()} testID="ask-send" />
          </>
        )}
      </View>
    </AppSheet>
  );
}

type ReasonId = (typeof safety.reasons)[number]['id'];
/** Reporting what someone wrote: the words go to the safety team with it. */
function ReportSaid({ m, said }: { m: LiveMoments; said: Said }) {
  const { w } = useApp();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [block, setBlock] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; words: string } | null>(null);
  const send = async () => {
    setBusy(true);
    const wrong = await m.act('post', 'report', { answer: said.id, reason, alsoBlock: block });
    setBusy(false);
    setNote({ ok: !wrong, words: wrong ?? w.t('liveAsk.reported') });
    if (!wrong) setOpen(false);
  };
  return (
    <View style={{ gap: space.md }}>
      {note ? <Banner tone={note.ok ? 'success' : 'error'} icon={note.ok ? 'check' : 'failed'} message={note.words} testID="ask-report-note" /> : null}
      {open ? (
        <>
          <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="ask-report-reason" flush />
          <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={block} onChange={setBlock} testID="ask-report-block" flush />
          <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'ask-report-reason' })]} loading={busy} onPress={() => void send()} testID="ask-report-send" />
        </>
      ) : note?.ok ? null : (
        <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="report" label={w.t('now.report')} accessibilityLabel={w.t('liveAsk.report', { name: nameIn(w, said) })} onPress={() => setOpen(true)} testID={`ask-report-${said.id}`} /></View>
      )}
    </View>
  );
}

/** The host's sheet: ask, see what came in, show one thing at a time, and (in a YuhEvent) play a video for everyone. */
function HostSheet({ m, room, open, onClose }: { m: LiveMoments; room: MomentRoom; open: boolean; onClose: () => void }) {
  const { w } = useApp();
  const ask = m.view?.ask ?? null;
  const party = (L.party.rooms as readonly string[]).includes(room);
  const [note, setNote] = useState<string | null>(null);
  const run = async (what: string, body?: Record<string, unknown>) => setNote(await m.act('post', what, body));
  return (
    <AppSheet open={open} title={w.t('liveAsk.title')} onClose={onClose} testID="host-sheet">
      <View style={{ gap: space.lg }}>
        {note ? <Banner tone="error" icon="failed" message={note} testID="host-problem" /> : null}
        {!ask ? (
          <NewAsk m={m} onAsked={onClose} />
        ) : (
          <View style={{ gap: space.md }} testID="host-asking">
            <Text variant="body.primary" style={{ fontWeight: '600' }}>{wordsOf(w, ask) ?? leadFor(w, ask, true, '')}</Text>
            {ask.game ? <HostGame ask={ask} game={ask.game} run={run} /> : ask.kind === 'poll' ? (
              ask.outcome ? <Text variant="body.primary" testID="host-outcome">{outcomeWords(w, ask)}</Text> : (
                <>
                  <Text variant="body.secondary" tone="secondary">{w.t(ask.ready ? 'liveAsk.endHint' : 'liveAsk.notYet')}</Text>
                  <Button fullWidth label={w.t('liveAsk.end')} needs={[need(!!ask.ready, w.t('need.answers'))]} onPress={() => void run('outcome')} testID="host-outcome-show" />
                </>
              )
            ) : ask.answers?.length ? (
              ask.answers.map((a) => <AnswerRow key={a.id} m={m} said={a} on={ask.shown?.id === a.id} onShow={(on) => void run('show', { answer: on ? a.id : null })} />)
            ) : (
              <Text variant="body.secondary" tone="secondary" testID="host-none">{w.t('liveAsk.none')}</Text>
            )}
            <Button fullWidth variant="secondary" icon="close" label={w.t('liveAsk.away')} onPress={() => void run('away')} testID="host-away" />
          </View>
        )}
        {party ? <PartyChooser m={m} onChosen={onClose} /> : null}
      </View>
    </AppSheet>
  );
}

/** The host of a game: a clue, the answer and the next question, each at a tap. The host is not told the answer early either. */
function HostGame({ ask, game, run }: { ask: AskView; game: GameView; run: (what: string, body?: Record<string, unknown>) => Promise<void> }) {
  const { w } = useApp();
  const sort = useMenuSort();
  const either = game.game === 'choice';
  const all = ask.options.map((_, i) => i);
  const inOrder = byName(ask) ? sort(all, (i) => optionIn(w, ask, i)) : all;
  const next = <Button fullWidth variant={ask.outcome ? 'primary' : 'secondary'} label={w.t('liveGame.next')} onPress={() => void run('ask', { kind: 'game', game: game.game })} testID="host-game-next" />;
  return (
    <View style={{ gap: space.md }} testID="host-game">
      <GameClues game={game} />
      <View>{inOrder.map((i) => <Row key={i} title={optionIn(w, ask, i)} {...(ask.outcome && ask.outcome.kind !== 'split' ? { chosen: ask.outcome.option === i } : {})} />)}</View>
      {ask.outcome ? <Text variant="body.primary" testID="host-outcome">{outcomeWords(w, ask)}</Text> : (
        <>
          {either ? <Text variant="body.secondary" tone="secondary">{w.t(ask.ready ? 'liveAsk.endHint' : 'liveAsk.notYet')}</Text> : null}
          {game.more ? <Button fullWidth variant="secondary" icon="idea" label={w.t('liveGame.moreClue')} onPress={() => void run('clue')} testID="host-game-clue" /> : null}
          <Button fullWidth label={w.t(either ? 'liveAsk.end' : 'liveGame.reveal')} needs={[need(!!ask.ready, w.t('need.answers'))]} onPress={() => void run('outcome')} testID="host-outcome-show" />
        </>
      )}
      {next}
    </View>
  );
}

function AnswerRow({ m, said, on, onShow }: { m: LiveMoments; said: Said; on: boolean; onShow: (on: boolean) => void }) {
  const { w } = useApp();
  return (
    <View style={{ gap: space.xs }} testID={`host-answer-${said.id}`}>
      <Row
        leading={said.by.country ? <Flag code={said.by.country} size={iconSize.md} /> : undefined}
        title={said.meaning ? `${isolate(said.words)} · ${isolate(said.meaning)}` : isolate(said.words)}
        detail={said.lang ? w.t('liveAsk.teaches', { name: nameIn(w, said), language: languageLabel(said.lang, w.lang) }) : nameIn(w, said)}
        trailing={<Button size="sm" variant={on ? 'secondary' : 'primary'} label={w.t(on ? 'liveAsk.hide' : 'liveAsk.show')} accessibilityLabel={w.t(on ? 'liveAsk.hideSaid' : 'liveAsk.showSaid', { words: said.words })} onPress={() => onShow(!on)} testID={`host-show-${said.id}`} />}
      />
      <ReportSaid m={m} said={said} />
    </View>
  );
}

function NewAsk({ m, onAsked }: { m: LiveMoments; onAsked: () => void }) {
  const { w } = useApp();
  const [kind, setKind] = useState<AskKind>('poll');
  const [game, setGame] = useState<LiveGame>('quiz');
  const [words, setWords] = useState('');
  const [options, setOptions] = useState<string[]>(() => Array.from({ length: L.options.least }, () => ''));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const given = options.map((o) => o.trim()).filter(Boolean);
  const start = async () => {
    setBusy(true);
    const wrong = await m.act('post', 'ask', { kind, ...(kind === 'game' ? { game } : { words }), ...(kind === 'poll' ? { options: given } : {}) });
    setBusy(false);
    setNote(wrong);
    if (!wrong) onAsked();
  };
  return (
    <View style={{ gap: space.md }} testID="host-new">
      <Text variant="body.secondary" tone="secondary">{w.t('liveAsk.about')}</Text>
      <Choice<AskKind> flush layout="full" label={w.t('liveAsk.what')} value={kind} onChange={setKind} options={(L.kinds as AskKind[]).map((k) => ({ value: k, label: w.t(`liveAsk.kind.${k}`), hint: w.t(`liveAsk.kindHint.${k}`) }))} testID="host-kind" />
      {kind === 'game' ? (
        <>
          <Choice<LiveGame> flush layout="full" label={w.t('liveGame.which')} value={game} onChange={setGame} options={(L.games.list as LiveGame[]).map((g) => ({ value: g, label: w.t(`liveGame.${g}`), hint: w.t(`liveGame.${g}Hint`) }))} testID="host-game-which" />
          <Text variant="meta.footnote" tone="secondary">{w.t('liveGame.about')}</Text>
        </>
      ) : <TextField label={kind === 'poll' ? w.t('liveAsk.pollWords') : w.t(`liveAsk.about.${kind}`)} hint={kind === 'poll' ? undefined : w.t('liveAsk.optional')} value={words} onChangeText={setWords} maxLength={L.promptMaxChars} testID="host-words" />}
      {kind === 'poll' ? options.map((o, i) => <TextField key={i} label={w.t('liveAsk.option', { n: w.number(i + 1) })} value={o} onChangeText={(v) => setOptions((all) => all.map((x, k) => (k === i ? v : x)))} maxLength={L.options.maxChars} testID={`host-option-${i}`} />) : null}
      {kind === 'poll' && options.length < L.options.most ? <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="ghost" icon="add" label={w.t('liveAsk.addOption')} onPress={() => setOptions((all) => [...all, ''])} testID="host-add-option" /></View> : null}
      {note ? <Banner tone="error" icon="failed" message={note} testID="host-ask-problem" /> : null}
      <Button fullWidth label={w.t(kind === 'game' ? 'liveGame.start' : 'liveAsk.start')} needs={kind === 'poll' ? [needWords(w, words, { label: w.t('liveAsk.pollWords'), field: 'host-words' }), need(given.length >= L.options.least, w.t('need.options', { n: w.number(L.options.least) }))] : []} loading={busy} onPress={() => void start()} testID="host-ask" />
    </View>
  );
}

/** Choosing the video everyone watches: the host's own and saved ones, posted to Everyone. */
function PartyChooser({ m, onChosen }: { m: LiveMoments; onChosen: () => void }) {
  const { w, session } = useApp();
  const [open, setOpen] = useState(false);
  const [videos, setVideos] = useState<PartyVideo[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const party = m.view?.party ?? null;
  const choose = async () => {
    setOpen(true);
    setNote(null);
    const r = await session.api.get<{ videos: PartyVideo[] }>(`${m.at}/party/choices`);
    if (r.ok) setVideos(r.data.videos);
    else {
      setOpen(false);
      setNote(r.kind === 'offline' ? w.t('liveAsk.offline') : (r.message ?? w.t('common.somethingWrong')));
    }
  };
  const play = async (id: string) => {
    const wrong = await m.act('post', 'party', { video: id, playing: true, at: 0 });
    setNote(wrong);
    if (!wrong) {
      setOpen(false);
      onChosen();
    }
  };
  return (
    <View style={{ gap: space.md }} testID="party-chooser">
      <Text variant="heading.card" accessibilityRole="header">{w.t('party.title')}</Text>
      <Text variant="body.secondary" tone="secondary">{w.t(open ? 'party.from' : 'party.about')}</Text>
      {note ? <Banner tone="error" icon="failed" message={note} testID="party-problem" /> : null}
      {!open ? (
        <>
          <Button fullWidth variant="secondary" icon="video" label={w.t(party ? 'party.another' : 'party.choose')} onPress={() => void choose()} testID="party-choose" />
          {party ? <Button fullWidth variant="secondary" icon="close" label={w.t('party.end')} onPress={() => void m.act('del', 'party').then(setNote)} testID="party-end" /> : null}
        </>
      ) : videos === null ? (
        <Skeleton shape="list" rows={3} />
      ) : videos.length ? (
        <View>
          {videos.map((v) => {
            const title = v.title ?? w.t('party.untitled');
            return <Row key={v.id} action icon="video" title={title} detail={v.by ? w.t('party.by', { name: isolate(v.by) }) : undefined} accessibilityLabel={w.t('party.playSaid', { title })} onPress={() => void play(v.id)} testID={`party-video-${v.id}`} />;
          })}
        </View>
      ) : (
        <Text variant="body.secondary" tone="secondary" testID="party-none">{w.t('party.none')}</Text>
      )}
    </View>
  );
}
