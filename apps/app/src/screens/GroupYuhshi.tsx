/**
 * Group YuhShi (registers/group-yuhshi.v1.json; Master Blueprint L23): 3 to 6 people from different countries who asked
 * for it play one round. The host card says what happens now; clues show together, then everyone guesses. No score.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { safety } from '@yuhshi/registers';
import { swapGame } from '@yuhshi/registers/swap-games';
import { space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, Card, Check, Choice, Flag, IconButton, Row, Skeleton, Text, threadHue } from '@yuhshi/ui';
import { useApp } from '../context';
import { AppSheet } from '../components/AppSheet';
import { Padded, Page, Section } from '../components/Chrome';
import { KeepUpPill } from '../components/KeepUp';
import { Clue, Guess, answerWords, dealt, emptyDraft, type Draft } from '../components/SwapGame';
import { WingPick, WingShown, type Wing } from '../components/TurnWing';
import { TurnPhoto } from '../components/TurnMedia';
import type { Navigate } from './Shell';
import { need, needChoice } from '../needs';

type Person = { userId: string; displayName: string | null; username: string | null; country: string; isYou: boolean; ready: boolean };
type ClueView = { of: string; words: string | null; photo: { id: string; status: 'shown' | 'checking' | 'refused' } | null; choices: string[] | null; guess: string | null; answer: string | null; guesses: { by: string; guess: string }[]; /** Yours on their clue; on your own, what each of them gave you. */ wing: Wing | null; wings: { by: string; wing: Wing }[] };
type Group = { id: string; game: string; status: 'clues' | 'guesses' | 'done' | 'ended'; dueAt: string; people: Person[]; clues: ClueView[] };
type Groups = { waitingSince: string | null; groups: Group[] };
type ReasonId = (typeof safety.reasons)[number]['id'];

const drafts = new Map<string, Draft>();
const REFRESH_MS = 30_000;

export function GroupYuhshi({ nav }: { nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [data, setData] = useState<Groups | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await session.api.get<Groups>('/v1/groups');
    if (r.ok) {
      setData(r.data);
      setProblem(null);
    } else setProblem(r.kind === 'offline' ? w.t('round.offline') : (r.message ?? w.t('common.somethingWrong')));
  }, [session, w]);
  useEffect(() => {
    void load();
    if (snap.connection === 'offline') return;
    const t = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load, snap.connection]);
  const act = async (what: string, run: () => ReturnType<typeof session.api.post<Groups>>): Promise<boolean> => {
    setBusy(what);
    setSaid(null);
    const r = await run();
    setBusy(null);
    if (!r.ok) {
      setProblem(r.kind === 'offline' ? w.t('round.offline') : (r.message ?? w.t('common.somethingWrong')));
      return false;
    }
    setProblem(null);
    setData(r.data);
    return true;
  };
  const tell = (words: string) => {
    setSaid(words);
    AccessibilityInfo.announceForAccessibility(words);
  };
  const unchecked = Boolean(snap.me && !snap.me.ageChecked);
  const now = data?.groups[0] ?? null;
  const playing = now?.status === 'clues' || now?.status === 'guesses';
  const join = <Button fullWidth icon="friends" label={w.t(now ? 'round.new' : 'round.join')} needs={[{ ...need(!(unchecked), w.t('need.age')), go: { label: w.t('now.checkAge'), onPress: () => nav.open('settings.age-check') } }]} disabled={!data} loading={busy === 'join'} onPress={() => void act('join', () => session.api.post<Groups>('/v1/groups/join'))} testID="group-join" />;
  return (
    <Page testID="screen-world.group">
      {playing && !unchecked && !said && !problem ? null : <Padded>
        {now ? null : (
          <>
            <Text variant="body.primary">{w.t('round.about')}</Text>
            <Text variant="body.secondary" tone="secondary">{w.t('round.how')}</Text>
          </>
        )}
        {unchecked ? <Banner tone="info" icon="safety" message={w.t('round.age')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="group-age" /> : null}
        {said ? <Banner tone="success" icon="check" message={said} testID="group-said" /> : null}
        {problem ? <Banner tone="info" icon="offline" message={problem} action={{ label: w.t('common.tryAgain'), onPress: () => void load() }} testID="group-problem" /> : null}
        {!data ? (problem ? null : <Skeleton shape="list" rows={3} />) : data.waitingSince ? (
          <Card>
            <View style={{ gap: space.sm }} testID="group-waiting">
              <Text variant="heading.card">{w.t('round.waiting')}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('round.waitingHint')}</Text>
              <View style={{ alignItems: 'flex-start' }}><Button size="sm" variant="secondary" label={w.t('round.stop')} loading={busy === 'stop'} onPress={() => void act('stop', () => session.api.del<Groups>('/v1/groups/join'))} testID="group-stop" /></View>
            </View>
          </Card>
        ) : playing ? null : (
          <View style={{ gap: space.xs }}>
            {join}
            <Text variant="meta.footnote" tone="secondary" align="center">{w.t('round.joinHint')}</Text>
          </View>
        )}
      </Padded>}
      {now ? <Round key={now.id} g={now} busy={busy} act={act} tell={tell} /> : null}
    </Page>
  );
}

function Round({ g, busy, act, tell }: { g: Group; busy: string | null; act: (what: string, run: () => ReturnType<ReturnType<typeof useApp>['session']['api']['post']> & Promise<any>) => Promise<boolean>; tell: (words: string) => void }) {
  const { w, session } = useApp();
  const game = swapGame(g.game);
  const [d, setD] = useState<Draft>(() => drafts.get(g.id) ?? { ...emptyDraft(), answer: game ? dealt(game) : '' });
  const [guesses, setGuesses] = useState<Record<string, string>>({});
  const [reporting, setReporting] = useState<Person | null>(null);
  const [reason, setReason] = useState<ReasonId | null>(null);
  const [alsoBlock, setAlsoBlock] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const change = (part: Partial<Draft>) =>
    setD((old) => {
      const next = { ...old, ...part };
      drafts.set(g.id, next);
      return next;
    });
  if (!game) return null;
  const nameOf = (p?: Person) => p?.displayName ?? p?.username ?? '';
  const by = (id: string) => g.people.find((p) => p.userId === id);
  const mine = g.clues.find((c) => by(c.of)?.isYou);
  const theirs = g.clues.filter((c) => !by(c.of)?.isYou);
  const toGuess = theirs.some((c) => c.guess === null);
  const date = w.date(g.dueAt, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const step = g.status === 'clues' ? (mine ? 'waitClue' : 'clue') : g.status === 'guesses' ? (toGuess ? 'guess' : 'waitGuess') : g.status;
  const base = `/v1/groups/${g.id}`;
  const send = (payload: Record<string, unknown>) => {
    const { answer } = payload.game as { answer: string };
    void act('clue', () => session.api.post(`${base}/clue`, { answer, ...(payload.words ? { words: payload.words } : {}), ...(payload.photo ? { photo: payload.photo } : {}) }));
  };
  const body = (c: ClueView, own: boolean) => (
    <>
      {c.photo ? <TurnPhoto exchangeId={g.id} base={base} photo={c.photo} own={own} /> : null}
      {c.words ? <Text variant="body.primary">{c.words}</Text> : null}
    </>
  );
  return (
    <>
      <Padded>
        {/* The host card: what happens now, the same for everyone, so nobody has to keep the others in order. */}
        <Card>
          <View style={{ gap: space.xs }} testID="group-host">
            <Text variant="meta.footnote" tone="secondary">{`${w.t('round.host')} · ${w.t(`game.name.${game.id}` as WordKey)}`}</Text>
            <Text variant="body.primary" accessibilityLiveRegion="polite">{w.t(`round.host.${step}` as WordKey, { date })}</Text>
          </View>
        </Card>
        {step === 'clue' ? (
          <Card>
            <Clue x={{ id: g.id }} base={base} game={game} who={w.t('round.everyone')} d={d} change={change} sending={busy === 'clue'} onSend={send} />
          </Card>
        ) : null}
        {theirs.map((c) => {
          const p = by(c.of);
          const name = nameOf(p);
          const guess = (guesses[c.of] ?? '').trim();
          const right = c.guess !== null && game.answer !== 'own' && c.guess === c.answer;
          return (
            <Card key={c.of}>
              <View style={{ gap: space.sm }} testID={`group-clue-${c.of}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  {p ? <Flag code={p.country} size={24} /> : null}
                  <Text variant="heading.card" style={{ flex: 1 }}>{w.t('round.clueOf', { name })}</Text>
                </View>
                {body(c, false)}
                {g.status === 'guesses' && c.guess === null ? (
                  <>
                    <Guess id={c.of} game={game} choices={c.choices} who={name} value={guesses[c.of] ?? ''} onChange={(v) => setGuesses((old) => ({ ...old, [c.of]: v }))} />
                    <View style={{ alignItems: 'flex-start' }}><Button size="sm" label={w.t('game.sendGuess')} needs={[needChoice(w, guess)]} loading={busy === c.of} onPress={() => void act(c.of, () => session.api.post(`${base}/guess`, { of: c.of, guess }))} testID={`group-guess-${c.of}`} /></View>
                  </>
                ) : (
                  <View style={{ gap: space.xxs }} testID={`group-answer-${c.of}`}>
                    {c.answer ? <Text variant="body.primary">{w.t('game.was', { answer: answerWords(w, game, c.answer) })}</Text> : null}
                    {c.guess ? <Text variant="body.secondary" tone="secondary">{`${w.t('game.youGuessed', { guess: answerWords(w, game, c.guess) })}${right ? ` · ${w.t('game.thatsIt')}` : ''}`}</Text> : null}
                    {c.guesses.map((x) => <Text key={x.by} variant="body.secondary" tone="secondary">{w.t('game.theyGuessed', { name: nameOf(by(x.by)), guess: answerWords(w, game, x.guess) })}</Text>)}
                    <WingPick id={c.of} wing={c.wing} who={name} can={g.status === 'guesses' || g.status === 'done'} onGive={(next) => act(`wing-${c.of}`, () => session.api.post(`${base}/wing`, { of: c.of, ...(next ?? { kind: null }) }))} />
                  </View>
                )}
              </View>
            </Card>
          );
        })}
        {mine ? (
          <Card>
            <View style={{ gap: space.sm }} testID="group-mine">
              <Text variant="heading.card">{w.t('round.yourClue')}</Text>
              {body(mine, true)}
              {mine.answer ? <Text variant="body.primary">{w.t('game.yours', { answer: answerWords(w, game, mine.answer) })}</Text> : null}
              {mine.guesses.map((x) => <Text key={x.by} variant="body.secondary" tone="secondary">{w.t('game.theyGuessed', { name: nameOf(by(x.by)), guess: answerWords(w, game, x.guess) })}</Text>)}
              {mine.wings.map((x) => <WingShown key={x.by} id={x.by} wing={x.wing} who={nameOf(by(x.by))} hue={threadHue(x.by)} named />)}
              {g.status === 'done' && !mine.guesses.length ? <Text variant="body.secondary" tone="secondary">{w.t('round.nobody')}</Text> : null}
            </View>
          </Card>
        ) : null}
      </Padded>
      <Section title={w.t('round.people')}>
        {g.people.map((p) => {
          const name = nameOf(p);
          return (
            <Row
              key={p.userId}
              leading={<PersonDoor person={p} inside><Avatar name={name} size={40} hue={threadHue(p.userId)} /></PersonDoor>}
              title={p.isYou ? w.t('round.you') : name}
              detail={[w.country(p.country), g.status === 'clues' || g.status === 'guesses' ? w.t(p.ready ? 'round.ready' : 'round.still') : null].filter(Boolean).join(' · ')}
              trailing={p.isYou ? undefined : (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                  {g.status === 'done' ? <KeepUpPill userId={p.userId} name={name} testID={`group-keep-${p.userId}`} /> : null}
                  <IconButton icon="report" accessibilityLabel={w.t('round.report', { name })} onPress={() => setReporting(p)} testID={`group-report-${p.userId}`} />
                </View>
              )}
              testID={`group-person-${p.userId}`}
            />
          );
        })}
        <Row icon="leave" danger title={w.t('round.leave')} action onPress={() => setLeaving(true)} testID="group-leave" />
      </Section>
      <AppSheet open={leaving} title={w.t('round.leave')} onClose={() => setLeaving(false)} testID="group-leave-sheet">
        <View style={{ gap: space.md }}>
          <Text variant="body.primary">{w.t('round.leaveSure')}</Text>
          <Button fullWidth variant="destructive" label={w.t('round.leaveYes')} loading={busy === 'leave'} onPress={() => void act('leave', () => session.api.post(`${base}/leave`)).then(() => setLeaving(false))} testID="group-leave-yes" />
        </View>
      </AppSheet>
      <AppSheet open={!!reporting} title={w.t('round.report', { name: nameOf(reporting ?? undefined) })} onClose={() => setReporting(null)} testID="group-report-sheet">
        <View style={{ gap: space.md }}>
          <Choice order={{ fixed: 'scale' }} layout="list" label={w.t('safety.why')} value={reason} onChange={setReason} options={safety.reasons.map((r) => ({ value: r.id as ReasonId, label: w.t(`safety.reason.${r.id}` as WordKey) }))} testID="group-report-reason" flush />
          <Check label={w.t('safety.alsoBlock')} hint={w.t('safety.alsoBlockHint')} checked={alsoBlock} onChange={setAlsoBlock} testID="group-report-block" flush />
          <Button fullWidth variant="destructive" icon="report" label={w.t('now.sendReport')} needs={[needChoice(w, reason, { label: w.t('safety.why'), field: 'group-report-reason' })]} loading={busy === 'report'} onPress={() => {
            const target = reporting?.userId;
            void act('report', () => session.api.post(`${base}/report`, { target, reason, alsoBlock })).then((ok) => {
              if (!ok) return;
              setReporting(null);
              setReason(null);
              tell(w.t('round.reportSent'));
            });
          }} testID="group-report-send" />
        </View>
      </AppSheet>
    </>
  );
}
