import { useCallback, useEffect, useRef, useState } from 'react';
import { LinkPreviewFor, linkWhileWriting } from '../components/LinkPreview';
import { View } from 'react-native';
import { newId } from '@yuhshi/contracts';
import type { WordKey } from '@yuhshi/i18n';
import { countryPack, exchanges, languages, type ExchangeLength } from '@yuhshi/registers';
import { languageLabel, languageOptions } from '../lists';
import { parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Bridge, Button, Card, Check, Choice, Composer, DoingNow, FusionArt, IconButton, Row, Skeleton, SyncStatus, Text, TextField, threadHue, useInputKind, MenuGroup, useMenuSort } from '@yuhshi/ui';
import { doingWords, signWords } from '../chat-signs';
import { topicName } from '@yuhshi/registers/topics';
import { skyPlaces } from '@yuhshi/registers/sky';
import { TopicPicker } from '../components/Topics';
import { useTellTurnDoing, useTurnNow, type TurnSign } from '../turn-signs';
import { Picker } from '../components/Picker';
import { ReportSheet } from '../components/Report';
import { useApp } from '../context';
import { Padded, Page, Section } from '../components/Chrome';
import { PREVIEW } from '../settings';
import { TabHome } from './TabHome';
import type { Level } from '../even-volume';
import { edits } from '@yuhshi/registers/edits';
import { UndoBar, useUndo } from '../components/Undo';
import { MediaButton, PhotoButton, SoundFileButton, TurnPhoto, TurnSound, TurnVideo, VideoButton, type AssetRef, type StartRef } from '../components/TurnMedia';
import { isolate } from '../text-breaks';
import { Covered, useComfort, VideoYes } from '../components/Comfort';
import type { VideoStep } from '@yuhshi/registers/meeting';
import { MomentCard } from '../components/MomentCard';
import { SwapGame, SwapNote, type SwapRound } from '../components/SwapGame';
import { TurnWing, type Wing } from '../components/TurnWing';
import { usePassport } from '../passport';
import { openMoment } from '../passport-bus';
import type { Navigate } from './Shell';
import { need, needOnline, needWords } from '../needs';

/**
 * The YuhShi tab (Master Blueprint sections 7, 8, 9, 20; registers/exchanges.v1.json): ask for a YuhShi, take your
 * turns (Share, Try, Switch), say yes to keeping in touch (Connect). Asking and turns work offline through the outbox.
 */
type Person = { userId: string; displayName: string | null; username: string | null; country: string | null };
type Turn = { by: 'me' | 'them'; step: 'share' | 'try'; words: string | null; card: string | null; at: string; wing?: Wing | null; photo?: { id: string; status: 'shown' | 'checking' | 'refused' } | null; voice?: { id: string; loudness?: Level | null; file?: boolean; seconds?: number | null } | null; video?: { id: string; status: 'shown' | 'checking' | 'refused'; seconds: number | null; aspect?: number | null; signed: boolean; loudness?: Level | null } | null; saveOk?: boolean; removed?: boolean; opened?: boolean; editSeconds?: number; editsLeft?: number; removable?: boolean; sign?: TurnSign };
export interface ExchangeView {
  id: string;
  status: 'matching' | 'asked' | 'active' | 'sealed' | 'completed' | 'ended' | 'expired' | 'unavailable';
  role: 'asker' | 'partner' | 'invited';
  length: string;
  matching: string;
  prompt: string | null;
  dueAt: string;
  partner: Person | null;
  turns: Turn[];
  next: 'share' | 'try' | null;
  keepInTouch: { mine: boolean; mutual: boolean };
  feedbackGiven?: boolean;
  games?: SwapRound[];
  /** First meetings (registers/meeting.v1.json). */
  videoStep?: VideoStep;
  firstMeeting?: boolean;
  /** You chose that what they send stays covered until you tap it. */
  covered?: boolean;
  topic?: string | null;
  /** A Time Capsule (registers/exchanges.v1.json capsule): the day it opens, and whether their share is in. */
  capsule?: { opensAt: string | null; theirsIn: boolean } | null;
  /** One of the two is a volunteer of the Welcome Circle; the new person can thank them once. */
  welcome?: { mine: boolean; thanked: boolean } | null;
}
type Meet = 'explore-unknown' | 'surprise-me' | 'passport-friends' | 'yuhmeet' | 'shared-language' | 'shared-curiosity' | 'sunrise-sunset' | 'welcome-circle';
const LIVE_MEET = exchanges.matching.modes.filter((m) => m.status === 'live').map((m) => m.id) as Meet[];

/** Whether people here can meet: open countries, or any country in preview builds before launch. */
export function canMeet(country: string | null): boolean {
  return Boolean(country) && (PREVIEW || countryPack(country!).status === 'open');
}

export function useExchanges() {
  const { session, snap } = useApp();
  const [list, setList] = useState<ExchangeView[] | null>(null);
  const [error, setError] = useState(false);
  const [newHere, setNewHere] = useState(false);
  const load = useCallback(async () => {
    const r = await session.api.get<{ exchanges: ExchangeView[]; newHere?: boolean }>('/v1/exchanges');
    if (r.ok) {
      setList(r.data.exchanges);
      setNewHere(r.data.newHere === true);
      setError(false);
    } else setError(true);
  }, [session]);
  // Fresh when the screen opens, after anything is sent, and every 30 seconds while online.
  useEffect(() => {
    void load();
  }, [load, snap.outbox.waiting]);
  useEffect(() => {
    if (snap.connection === 'offline') return;
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load, snap.connection]);
  return { list, error, load, newHere };
}

export function YuhshiHome({ nav }: { nav: Navigate }) {
  const { w, snap, country } = useApp();
  const { list, error, load, newHere } = useExchanges();
  if (!canMeet(country)) return <TabHome tab="yuhshi" />;
  const pending = snap.outbox.items.filter((o) => o.type === 'exchange.requested' && o.state !== 'delivered');
  return (
    <Page testID="yuhshi">
      <CountryCheck nav={nav} />
      {snap.connection === 'offline' ? (
        <Padded>
          <Banner tone="info" icon="offline" message={w.t('yuhshi.offline')} />
        </Padded>
      ) : null}
      <Section title={w.t('yuhshi.mine')} flat>
        {pending.map((o) => (
          <Padded key={o.opId}>
            <View style={{ paddingVertical: space.md, gap: space.xs }}>
              <Text variant="body.primary">{w.t('yuhshi.looking')}</Text>
              <SyncStatus state={o.state} label={w.t(`sync.state.${o.state}` as WordKey)} />
              {o.message ? <Text variant="body.secondary" tone="secondary">{o.message}</Text> : null}
            </View>
          </Padded>
        ))}
        {list === null ? (
          error ? (
            <Padded>
              <View style={{ paddingVertical: space.md }}>
                <Banner tone="warning" icon="offline" message={w.t('common.somethingWrong')} action={{ label: w.t('storage.retry'), onPress: () => void load() }} />
              </View>
            </Padded>
          ) : (
            <View style={{ paddingVertical: space.md }}>
              <Skeleton shape="list" />
            </View>
          )
        ) : list.length === 0 && pending.length === 0 ? (
          <Padded>
            <View style={{ paddingVertical: space.md }}>
              <Text variant="body.secondary" tone="secondary">{w.t('yuhshi.none')}</Text>
            </View>
          </Padded>
        ) : (
          <Padded>
            <View style={{ gap: space.md, paddingVertical: space.md }}>
              {list.map((x) => (
                <ExchangeCard key={x.id} x={x} nav={nav} />
              ))}
            </View>
          </Padded>
        )}
      </Section>
      <StartForm nav={nav} newHere={newHere} />
    </Page>
  );
}

/** The account's country, which stamps and matching use: confirmed once, here, if it is missing. */
function CountryCheck({ nav }: { nav: Navigate }) {
  const { w, snap, session, country } = useApp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!snap.me || snap.me.country !== null) return null;
  return (
    <Padded>
      <View style={{ gap: space.md }}>
        <Banner tone="info" icon="passport" message={problem ?? w.t('yuhshi.countryNeeded')} testID="yuhshi-country" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {country ? (
            <Button
              label={w.t('yuhshi.useCountry', { country: w.country(country) })}
              loading={busy}
              needs={[needOnline(w, snap.connection)]}
              onPress={async () => {
                setBusy(true);
                const r = await session.api.post('/v1/me/country', { country });
                setBusy(false);
                if (r.ok) await session.refreshMe();
                else setProblem(r.message ?? w.t('common.somethingWrong'));
              }}
              testID="yuhshi-use-country"
            />
          ) : null}
          <Button variant="ghost" label={w.t('yuhshi.otherCountry')} onPress={() => nav.open('settings.language')} />
        </View>
      </View>
    </Padded>
  );
}

function StartForm({ nav, newHere }: { nav: Navigate; newHere: boolean }) {
  const { w, session, snap } = useApp();
  const [length, setLength] = useState<ExchangeLength>('classic');
  const [meet, setMeet] = useState<Meet>('explore-unknown');
  const [prompt, setPrompt] = useState<string>('none');
  const [friends, setFriends] = useState<Array<{ userId: string; displayName: string | null; username: string | null; country: string | null }>>([]);
  const [friend, setFriend] = useState<string | null>(null);
  const [capsule, setCapsule] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const closed = meet === 'passport-friends' && capsule;
  const home = snap.me?.country ?? null;
  const sky = meet === 'sunrise-sunset' && home ? skyPlaces(home, new Date()).slice(0, 3) : [];
  const skip = useComfort().data?.comfort.skip ?? [];
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => {
    void session.api.get<{ friends: typeof friends }>('/v1/friends').then((r) => r.ok && setFriends(r.data.friends));
  }, [session]);
  // A YuhMeet ask starts from someone's card in YuhMeet, never from this form.
  const meets = LIVE_MEET.filter((m) => m !== 'yuhmeet' && (m !== 'welcome-circle' || newHere) && (m !== 'passport-friends' || friends.length > 0));

  async function ask() {
    const ok = await session.queue(
      'exchange.requested',
      newId('exchange'),
      { length, matching: meet, ...(prompt !== 'none' && !closed ? { prompt } : {}), ...(meet === 'passport-friends' && friend ? { to: friend } : {}), ...(closed ? { capsule: true } : {}), ...(meet === 'shared-curiosity' && topic ? { topic } : {}) },
      'essential',
    );
    setNotice(ok ? { tone: 'success', text: w.t(closed ? 'capsule.asked' : 'yuhshi.asked') } : { tone: 'error', text: w.t('yuhshi.full') });
  }

  return (
    <Section title={w.t('yuhshi.start')} hint={w.t('yuhshi.startHint')}>
      <Padded>
        <View style={{ gap: space.xl, paddingVertical: space.md }}>
          {snap.me && !snap.me.ageChecked ? (
            <Banner tone="info" icon="safety" message={w.t('age.intro')} action={{ label: w.t('age.title'), onPress: () => nav.open('settings.age-check') }} testID="yuhshi-age" />
          ) : null}
          {notice ? <Banner tone={notice.tone} icon={notice.tone === 'success' ? 'check' : 'storage'} message={notice.text} testID="yuhshi-notice" /> : null}
          {closed ? null : <View style={{ gap: space.xs }}>
            <Choice order={{ fixed: 'amounts' }}
              label={w.t('yuhshi.length')}
              flush
              value={length}
              onChange={setLength}
              testID="yuhshi-length"
              options={exchanges.lengths.map((l) => ({ value: l.id as ExchangeLength, label: w.t(`yuhshi.length.${l.id}` as WordKey) }))}
            />
            <Text variant="meta.footnote" tone="secondary">{w.t('yuhshi.lengthNote')}</Text>
          </View>}
          <Choice
            label={w.t('yuhshi.meet')}
            flush
            value={meet}
            onChange={setMeet}
            testID="yuhshi-meet"
            options={meets.map((m) => ({ value: m, label: w.t(`yuhshi.meet.${m}` as WordKey), hint: w.t(`yuhshi.meet.${m}Hint` as WordKey) }))}
          />
          {meet === 'shared-language' ? <LanguagesPicker /> : null}
          {meet === 'shared-curiosity' ? <TopicPicker value={topic} onChange={setTopic} testID="yuhshi-topic" /> : null}
          {sky.length ? <Text variant="meta.footnote" tone="secondary" testID="yuhshi-sky">{w.t('yuhshi.sky', { places: new Intl.ListFormat(w.lang, { type: 'conjunction' }).format(sky.map((c) => w.country(c))) })}</Text> : null}
          {meet === 'passport-friends' ? (
            <Choice
              label={w.t('yuhshi.friend')}
              flush
              value={friend}
              onChange={setFriend}
              testID="yuhshi-friend"
              layout="list"
              options={friends.map((f) => ({ value: f.userId, label: f.displayName ?? f.username ?? '', hint: f.country ? w.country(f.country) : undefined }))}
            />
          ) : null}
          {meet === 'passport-friends' ? <Check flush label={w.t('capsule.make')} hint={w.t('capsule.makeHint')} checked={capsule} onChange={setCapsule} testID="yuhshi-capsule" /> : null}
          {closed ? null : <Choice first={['none']}
            label={w.t('yuhshi.prompt')}
            flush
            value={prompt}
            onChange={setPrompt}
            testID="yuhshi-prompt"
            options={[{ value: 'none', label: w.t('yuhshi.prompt.none') }, ...exchanges.prompts.items.filter((p) => !skip.includes(p.id)).map((p) => ({ value: p.id, label: w.t(`yuhshi.prompt.${p.id}` as WordKey) }))]}
          />}
          <Button fullWidth label={w.t('yuhshi.ask')} needs={[meet === 'passport-friends' && need(!!friend, w.t('need.person')), meet === 'shared-language' && need(!!snap.me?.languages?.length, w.t('need.languages')), meet === 'shared-curiosity' && need(!!topic, w.t('need.topic'), 'yuhshi-topic')]} onPress={() => void ask()} testID="yuhshi-ask" />
        </View>
      </Padded>
    </Section>
  );
}

function nameOf(p: Person | null): string {
  return p?.displayName ?? p?.username ?? '';
}

export function ExchangeCard({ x, nav }: { x: ExchangeView; nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [words, setWords] = useState('');
  const [saveOk, setSaveOk] = useState(false);
  const [card, setCard] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [voice, setVoice] = useState<string | null>(null);
  const [video, setVideo] = useState<string | null>(null);
  const [signed, setSigned] = useState(false);
  // Your yes to video, shown at once; what YuhShi says next decides.
  const [saidVideo, setSaidVideo] = useState<{ yes: boolean; from: VideoStep } | null>(null);
  const asIs = x.videoStep ?? 'open';
  const step: VideoStep = saidVideo && saidVideo.from === asIs ? (saidVideo.yes ? (asIs === 'asked' ? 'open' : 'waiting') : 'ask') : asIs;
  const sayVideo = (yes: boolean) => {
    setSaidVideo({ yes, from: asIs });
    void op(yes ? 'consent.given' : 'consent.withdrawn', { about: 'video', exchangeId: x.id });
  };
  const who = nameOf(x.partner);
  const where = x.partner?.country ? w.country(x.partner.country) : '';
  const op = (type: string, payload: Record<string, unknown> = {}) => session.queue(type, x.id, payload, 'essential');
  // Exchange-turn rules (owner, 2026-12-09): Undo send for 5 seconds; your turn's words can be fixed until they open
  // it; removed for everyone within 24 hours; what you changed shows here at once.
  const undo = useUndo(edits.turns.undoSendSeconds);
  const [changed, setChanged] = useState<Record<string, { words?: string; removed?: boolean; editsLeft?: number }>>({});
  const [fixing, setFixing] = useState<{ step: string; words: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [turnNote, setTurnNote] = useState<string | null>(null);
  const [takingBack, setTakingBack] = useState(false);
  const [loadedAt] = useState(() => Date.now());
  const [, tick] = useState(0);
  const theirs = x.turns.filter((t) => t.by === 'them').length;
  // Message signs (registers/chat.v1.json signs): only your newest turn shows how far it has come; their picture
  // carries the spark while they write or add something. Both follow Settings › Message signs, both ways.
  const signsOn = x.status === 'active' && Boolean(x.partner);
  const turnNow = useTurnNow(x.id, signsOn);
  const tell = useTellTurnDoing(x.id, signsOn);
  const newestMine = x.turns.reduce((n, t, i) => (t.by === 'me' && !t.removed ? i : n), -1);
  const hue = threadHue(x.partner?.username ?? who);
  // Seeing their turns here opens them: from then on those turns stay as sent.
  useEffect(() => {
    if (theirs > 0 && (x.status === 'active' || x.status === 'completed')) void session.api.post(`/v1/exchanges/${x.id}/opened`);
  }, [theirs, x.id, x.status, session]);
  const editLive = x.turns.some((t) => t.by === 'me' && (t.editSeconds ?? 0) > 0);
  useEffect(() => {
    if (!editLive) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [editLive]);
  const leftOf = (t: Turn) => Math.max(0, (t.editSeconds ?? 0) - Math.floor((Date.now() - loadedAt) / 1000));
  async function turnAction(step: string, body: { action: 'edit'; words: string } | { action: 'remove' }) {
    const r = await session.api.post<{ editsLeft?: number }>(`/v1/exchanges/${x.id}/turns/${step}`, body);
    if (!r.ok) return setTurnNote(r.kind === 'offline' ? w.t('yuhshi.offline') : (r.message ?? w.t('common.somethingWrong')));
    setChanged((c) => ({ ...c, [step]: body.action === 'edit' ? { words: body.words, editsLeft: r.data.editsLeft } : { removed: true } }));
    setTurnNote(w.t(body.action === 'edit' ? 'edits.saved' : 'turns.removedYou'));
    setFixing(null);
    setRemoving(null);
  }

  function send(turn: 'share' | 'try') {
    if (!words.trim() && !card && !photo && !voice && !video) return setProblem(w.t('yuhshi.sendFirst'));
    if (video && !signed && step !== 'open') return setProblem(w.t('meet.videoWaits'));
    setProblem(null);
    const payload = { step: turn, ...(words.trim() ? { words: words.trim() } : {}), ...(card ? { card } : {}), ...(photo ? { photo, saveOk } : {}), ...(voice ? { voice } : {}), ...(video ? { video, signed, saveOk } : {}) };
    const keep = { words, card, photo, voice, video, signed };
    setSent(turn);
    setWords('');
    setCard(null);
    setPhoto(null);
    setVoice(null);
    setVideo(null);
    setSigned(false);
    // Undo send: the turn waits 5 seconds on this phone; Undo puts everything back in the box.
    undo.offer(
      w.t('undo.sending'),
      async () => {
        if (!(await op('exchange.turn', payload))) setSent(null);
      },
      () => {
        setSent(null);
        setWords(keep.words);
        setCard(keep.card);
        setPhoto(keep.photo);
        setVoice(keep.voice);
        setVideo(keep.video);
        setSigned(keep.signed);
      },
    );
  }

  /** A turn taken as a Swap Game: sent like any turn, with the same 5 seconds to undo. */
  function sendGame(step: 'share' | 'try', payload: Record<string, unknown>) {
    setProblem(null);
    setSent(step);
    undo.offer(w.t('undo.sending'), async () => {
      if (!(await op('exchange.turn', { step, ...payload }))) setSent(null);
    }, () => setSent(null));
  }

  const title =
    x.status === 'matching'
      ? w.t('yuhshi.looking')
      : x.role === 'invited'
        ? w.t(x.capsule ? 'capsule.invited' : 'yuhshi.invited', { name: who })
        : x.partner
          ? w.t(x.capsule ? 'capsule.with' : 'yuhshi.with', { name: who, country: where })
          : w.t('yuhshi.unavailable');
  const promptWords = x.prompt ? w.t(`yuhshi.prompt.${x.prompt}` as WordKey) : null;
  const next = sent === x.next ? null : x.next;

  const writing = { x, who, problem, words, setWords, card, setCard, photo, setPhoto, voice, setVoice, video, setVideo, signed, setSigned, saveOk, setSaveOk, tell, onSend: () => { tell(null); if (next) void send(next); } };

  return (
    <Card testID={`exchange-${x.id}`}>
      <View style={{ gap: parts.card.gap }}>
        <Text variant="heading.card">{title}</Text>
        <Text variant="body.secondary" tone="secondary">
          {[x.capsule ? null : w.t(`yuhshi.length.${x.length}` as WordKey), promptWords, x.topic ? topicName(x.topic) : null, x.status === 'active' || x.status === 'asked' ? w.t('yuhshi.answerBy', { date: w.date(x.dueAt) }) : null].filter(Boolean).join(' · ')}
        </Text>
        {x.welcome && x.status !== 'ended' ? <WelcomeLine x={x} who={who} /> : null}
        {x.capsule && x.status !== 'completed' ? <CapsuleState x={x} who={who} /> : null}
        {x.turns.map((t0, i) => {
          const c = changed[t0.step] && t0.by === 'me' ? changed[t0.step]! : {};
          const t: Turn = { ...t0, ...(c.words !== undefined ? { words: c.words } : {}), ...(c.removed ? { removed: true } : {}), ...(c.editsLeft !== undefined ? { editsLeft: c.editsLeft } : {}) };
          const label = `${t.by === 'me' ? w.t('yuhshi.you') : who} ${w.t(`yuhshi.step.${t.step}` as WordKey)}`;
          if (t.removed) {
            return (
              <View key={i} style={{ gap: space.xxs }} testID={`turn-${x.id}-${t.by}-${t.step}`}>
                <Text variant="label.control" tone="secondary">{label}</Text>
                <Text variant="body.secondary" tone="secondary">{w.t('turns.removed')}</Text>
              </View>
            );
          }
          const left = t.by === 'me' && !t.opened ? leftOf(t) : 0;
          const canFix = left > 0 && (t.editsLeft ?? 0) > 0 && Boolean(t.words);
          return (
          <View key={i} style={{ gap: space.xxs }} testID={`turn-${x.id}-${t.by}-${t.step}`}>
            <Text variant="label.control" tone="secondary">{label}</Text>
            {fixing?.step === t.step && t.by === 'me' ? (
              <View style={{ gap: space.sm }}>
                <TextField label={w.t('turns.fix')} hint={w.t('turns.fixHint', { time: clockOf(left), name: who })} value={fixing.words} onChangeText={(v) => setFixing({ step: t.step, words: v })} multiline maxLength={exchanges.turns.textMaxChars} autoFocus testID={`turn-fix-words-${x.id}-${t.step}`} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" label={w.t('edits.save')} needs={[needWords(w, fixing.words, { label: w.t('turns.fix'), field: `turn-fix-words-${x.id}-${t.step}` })]} onPress={() => void turnAction(t.step, { action: 'edit', words: fixing.words.trim() })} testID={`turn-fix-save-${x.id}-${t.step}`} />
                  <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setFixing(null)} />
                </View>
              </View>
            ) : t.words ? (
              <>
                <Text variant="body.primary">{t.words}</Text>
                <LinkPreviewFor words={t.words} testID={`turn-link-${t.at}`} />
              </>
            ) : null}
            <SwapNote x={x} by={t.by} step={t.step} who={who} />
            {t.card ? <Text variant="body.primary">{`“${w.t(`yuhshi.card.${t.card}` as WordKey)}”`}</Text> : null}
            {t.photo ? (
              <Covered on={t.by === 'them' && t.photo.status === 'shown' && Boolean(x.covered)} what="photo" testID={`covered-${t.photo.id}`}>
              <TurnPhoto
                exchangeId={x.id}
                photo={t.photo}
                own={t.by === 'me'}
                canSave={t.by === 'me' || Boolean(t.saveOk)}
                username={t.by === 'me' ? (snap.me?.username ?? null) : (x.partner?.username ?? null)}
              />
              </Covered>
            ) : null}
            {t.by === 'me' && (t.photo || t.video) ? (
              <Check
                flush
                label={w.t(t.video && !t.photo ? 'save.letThemVideo' : 'save.letThem', { name: who })}
                checked={Boolean(t.saveOk)}
                onChange={(on) => void op(on ? 'consent.given' : 'consent.withdrawn', { about: 'save', exchangeId: x.id, step: t.step })}
                testID={`save-ok-${x.id}-${t.step}`}
              />
            ) : null}
            {t.voice ? <TurnSound exchangeId={x.id} id={t.voice.id} seconds={t.voice.seconds ?? null} loudness={t.voice.loudness ?? null} /> : null}
            {t.video ? (
              // A signed video may come before video is open: it plays only when its reader wants it.
              <Covered on={t.by === 'them' && t.video.status === 'shown' && (Boolean(x.covered) || (Boolean(t.video.signed) && step !== 'open'))} what={t.video.signed ? 'signed' : 'video'} testID={`covered-${t.video.id}`}>
              <TurnVideo
                exchangeId={x.id}
                video={t.video}
                own={t.by === 'me'}
                canSave={t.by === 'me' || Boolean(t.saveOk)}
                // The saved copy carries only the saver's own @username; the bridge runs from the person who asked for
                // the YuhShi to the person who accepted (owner, 2026-12-03).
                username={snap.me?.username ?? null}
                codes={(x.role === 'asker' ? [snap.me?.country, x.partner?.country] : [x.partner?.country, snap.me?.country]).filter((c): c is string => !!c)}
              />
              </Covered>
            ) : null}
            <TurnWing x={x} by={t.by} step={t.step} wing={t.wing ?? null} who={who} />
            {t.by === 'me' ? (
              <View style={{ gap: space.xs }}>
                {i === newestMine ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }} accessible accessibilityLiveRegion="polite" accessibilityLabel={signWords(w, turnNow.sign ?? t.sign ?? 'sent')} testID={`turn-state-${x.id}-${t.step}`}>
                    <Bridge state={turnNow.sign ?? t.sign ?? 'sent'} hue={hue} />
                    <Text variant="meta.footnote" tone="secondary">{signWords(w, turnNow.sign ?? t.sign ?? 'sent')}</Text>
                  </View>
                ) : null}
                {removing === t.step ? (
                  <View style={{ gap: space.sm }}>
                    <Text variant="body.primary">{w.t('turns.removeSure', { name: who })}</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                      <Button size="sm" variant="destructive" label={w.t('turns.remove')} onPress={() => void turnAction(t.step, { action: 'remove' })} testID={`turn-remove-yes-${x.id}-${t.step}`} />
                      <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setRemoving(null)} />
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {canFix && fixing?.step !== t.step ? (
                      <Button size="sm" variant="ghost" icon="edit" label={w.t('edits.editFor', { time: clockOf(left) })} accessibilityLabel={w.t('turns.fixSpoken', { time: clockOf(left), name: who })} onPress={() => setFixing({ step: t.step, words: t.words ?? '' })} testID={`turn-fix-${x.id}-${t.step}`} />
                    ) : null}
                    {t.removable ? <Button size="sm" variant="ghost" icon="delete" label={w.t('turns.remove')} onPress={() => setRemoving(t.step)} testID={`turn-remove-${x.id}-${t.step}`} /> : null}
                  </View>
                )}
              </View>
            ) : null}
          </View>
          );
        })}
        {turnNote ? <Text variant="meta.footnote" tone="secondary" accessibilityLiveRegion="polite">{turnNote}</Text> : null}
        <UndoBar state={undo} testID={`turn-undo-${x.id}`} />
        {x.status === 'matching' ? <Text variant="body.secondary" tone="secondary">{w.t('yuhshi.lookingUntil', { date: w.date(x.dueAt) })}</Text> : null}
        {turnNow.doing ? (
          <DoingNow words={doingWords(w, turnNow.doing, who)} hue={hue} recording={turnNow.doing === 'video'} testID={`turn-doing-${x.id}-${turnNow.doing}`}>
            <Avatar name={who} size={parts.signs.face as never} hue={hue} />
          </DoingNow>
        ) : null}
        {x.firstMeeting && x.status === 'active' ? <Text variant="meta.footnote" tone="secondary" testID={`first-meeting-${x.id}`}>{w.t('meet.first')}</Text> : null}
        {x.status === 'active' && x.partner ? <VideoYes step={step} who={who} wanted={Boolean(video) && !signed} onSay={sayVideo} /> : null}
        {x.status === 'active' && next && x.capsule ? (
          <TurnComposer {...writing} next={next} />
        ) : x.status === 'active' && next ? (
          <SwapGame noVideo={step !== 'open'} x={x} next={next} who={who} onSend={(payload) => sendGame(next, payload)}>
          <TurnComposer {...writing} next={next} />
          </SwapGame>
        ) : null}
        {x.status === 'active' && !next && !x.capsule ? <Text variant="body.secondary" tone="secondary">{w.t('yuhshi.waiting')}</Text> : null}
        {x.status === 'completed' ? (
          <View style={{ gap: space.md }}>
            <FusionMoment id={x.id} nav={nav} />
            <Text variant="body.primary">{w.t(x.capsule ? 'capsule.opened' : 'yuhshi.done', { country: where })}</Text>
            <FeedbackBox x={x} nav={nav} />
            <MomentCard x={x} />
            <Text variant="body.secondary" tone="secondary">
              {x.keepInTouch.mutual ? w.t('yuhshi.keepMutual') : x.keepInTouch.mine ? w.t('yuhshi.keepMine') : w.t('yuhshi.keepHint')}
            </Text>
            {x.keepInTouch.mine ? (
              <Button size="sm" variant="ghost" label={w.t('yuhshi.keepStop')} onPress={() => void op('consent.withdrawn', { about: 'keep-in-touch', exchangeId: x.id })} />
            ) : (
              <Button size="sm" variant="secondary" label={w.t('yuhshi.keep')} onPress={() => void op('consent.given', { about: 'keep-in-touch', exchangeId: x.id })} testID={`keep-${x.id}`} />
            )}
          </View>
        ) : null}
        {x.status === 'expired' && x.turns.length > 0 ? <FeedbackBox x={x} nav={nav} /> : null}
        {x.status === 'expired' ? <Text variant="body.secondary" tone="secondary">{w.t('yuhshi.expired')}</Text> : null}
        {x.status === 'ended' || x.status === 'unavailable' ? <Text variant="body.secondary" tone="secondary">{w.t(x.status === 'ended' ? 'yuhshi.ended' : 'yuhshi.unavailable')}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
          {x.role === 'invited' && x.status === 'asked' ? <Button size="sm" label={w.t('yuhshi.join')} onPress={() => void op('exchange.accepted')} testID={`join-${x.id}`} /> : null}
          {x.status === 'sealed' ? (
            takingBack ? (
              <View style={{ gap: space.sm, flexShrink: 1 }}>
                <Text variant="body.primary">{w.t('capsule.backSure', { name: who })}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  <Button size="sm" variant="destructive" label={w.t('capsule.back')} onPress={() => void op('exchange.left')} testID={`capsule-back-yes-${x.id}`} />
                  <Button size="sm" variant="secondary" label={w.t('common.cancel')} onPress={() => setTakingBack(false)} />
                </View>
              </View>
            ) : <Button size="sm" variant="ghost" label={w.t('capsule.back')} onPress={() => setTakingBack(true)} testID={`capsule-back-${x.id}`} />
          ) : null}
          {['matching', 'asked', 'active'].includes(x.status) ? (
            <Button size="sm" variant="ghost" label={x.role === 'invited' ? w.t('yuhshi.pass') : w.t('yuhshi.leave')} onPress={() => void op('exchange.left')} testID={`leave-${x.id}`} />
          ) : null}
        </View>
      </View>
    </Card>
  );
}

/** A first YuhShi with someone from the Welcome Circle: who they are here, and one private thank you. */
function WelcomeLine({ x, who }: { x: ExchangeView; who: string }) {
  const { w, session } = useApp();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(x.welcome!.thanked);
  const thank = async () => {
    setBusy(true);
    const r = await session.api.post(`/v1/welcome-circle/${x.id}/thanks`, {});
    setBusy(false);
    if (r.ok) setSaid(true);
  };
  return (
    <View style={{ gap: space.xs }} testID={`welcome-${x.id}`}>
      <Text variant="body.secondary" tone="secondary">{w.t(x.welcome!.mine ? 'welcome.youWelcome' : 'welcome.theyWelcome', { name: who })}</Text>
      {!x.welcome!.mine && x.turns.some((t) => t.by === 'them') ? (
        said ? <Text variant="meta.footnote" tone="secondary">{w.t('welcome.thanked')}</Text>
          : <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={w.t('welcome.thanks')} loading={busy} onPress={() => void thank()} testID={`welcome-thanks-${x.id}`} /></View>
      ) : null}
    </View>
  );
}

/** Where a Time Capsule stands: whose share is in, and the day it opens. Never what is in it. */
function CapsuleState({ x, who }: { x: ExchangeView; who: string }) {
  const { w } = useApp();
  const mine = x.turns.some((t) => t.by === 'me');
  const line = x.status === 'sealed' ? null : x.status !== 'active' ? 'capsule.how' : x.capsule!.theirsIn ? 'capsule.theirsIn' : mine ? 'capsule.mineIn' : 'capsule.how';
  return (
    <View testID={`capsule-${x.id}`}>
      {x.status === 'sealed' && x.capsule!.opensAt ? <Banner tone="info" icon="time-capsule" message={w.t('capsule.sealed', { date: w.date(x.capsule!.opensAt, { dateStyle: 'long' }) })} testID={`capsule-sealed-${x.id}`} /> : null}
      {line ? <Text variant="body.secondary" tone="secondary">{w.t(line, { name: who })}</Text> : null}
    </View>
  );
}

/**
 * Writing a turn (owner 2026-12-03; the docked bar, owner 2026-12-11, rule 24): the same `Composer` as comments, with
 * "Your turn as Ama" in the empty box, Attach, Cards and Emoji at its start and Send at its end, so Send is always in view and
 * the bar keeps itself above the keyboard. Photo and video come from the camera icon, a sound file from ＋; the 12 cards in the
 * Cards sheet. What was added shows as a chip with a way to take it off.
 */
function TurnComposer(p: {
  x: ExchangeView;
  next: 'share' | 'try';
  who: string;
  problem: string | null;
  words: string;
  setWords: (v: string) => void;
  card: string | null;
  setCard: (v: string | null) => void;
  photo: string | null;
  setPhoto: (v: string | null) => void;
  voice: string | null;
  setVoice: (v: string | null) => void;
  video: string | null;
  setVideo: (v: string | null) => void;
  signed: boolean;
  setSigned: (v: boolean) => void;
  saveOk: boolean;
  setSaveOk: (v: boolean) => void;
  /**
   * Tells the other person what is happening here: writing, adding a photo or video, or recording, which YuhShi's own
   * camera tells only while it really records.
   */
  tell: (what: 'writing' | 'photo' | 'video' | null) => void;
  onSend: () => void;
}) {
  const { w, snap } = useApp();
  const sortMenu = useMenuSort();
  const { x } = p;
  // Attach, cards and emoji open as panels in the keyboard's place, the same as the comment bar (rule 24; owner,
  // 2026-12-11: a way back to typing, "well organised", on every kind of device).
  const [sheet, setSheet] = useState<'attach' | 'cards' | null>(null);
  const touch = !useInputKind().buttons;
  const words = useRef<{ focus: () => void } | null>(null);
  // The camera icon picks a photo or a video (owner, 2026-12-18); ＋ holds a drawing, the sound file and emoji.
  const mediaStart: StartRef = useRef(null);
  const cameraStart: StartRef = useRef(null);
  const photoTake: AssetRef = useRef(null);
  const videoTake: AssetRef = useRef(null);
  const soundStart: StartRef = useRef(null);
  const drawStart: StartRef = useRef(null);
  const offline = snap.connection === 'offline';
  const me = snap.me?.displayName ?? snap.me?.username ?? null;
  // Close the panel first, then start: the photo and video editors open over the whole app.
  const begin = (r: StartRef) => {
    setSheet(null);
    setTimeout(() => r.current?.(), 0);
  };
  const closePanel = useCallback(() => setSheet(null), []);
  const toggle = (s: 'attach' | 'cards') => {
    if (sheet !== s) return setSheet(s);
    setSheet(null);
    if (touch) words.current?.focus();
  };
  const tool = (s: 'attach' | 'cards', icon: 'add' | 'text', label: string, testID: string, disabled = false) => (
    <IconButton
      icon={sheet === s && touch ? 'keyboard' : icon}
      accessibilityLabel={sheet === s && touch ? w.t('composer.backToTyping') : label}
      selected={sheet === s && !touch}
      disabled={disabled}
      onPress={() => toggle(s)}
      testID={testID}
    />
  );
  const chips: { key: string; label: string; clear: () => void }[] = [
    ...(p.photo ? [{ key: 'photo', label: w.t('turn.chip.photo'), clear: () => p.setPhoto(null) }] : []),
    ...(p.voice ? [{ key: 'voice', label: w.t('comments.sound'), clear: () => p.setVoice(null) }] : []),
    ...(p.video ? [{ key: 'video', label: w.t('turn.chip.video'), clear: () => p.setVideo(null) }] : []),
    ...(p.card ? [{ key: 'card', label: `“${w.t(`yuhshi.card.${p.card}` as WordKey)}”`, clear: () => p.setCard(null) }] : []),
  ];
  return (
    <View style={{ gap: space.md }} testID={`composer-${x.id}`}>
      <Text variant="body.primary">{x.capsule ? w.t('capsule.write', { name: p.who }) : p.next === 'share' ? w.t('yuhshi.yourTurnShare') : w.t('yuhshi.yourTurnTry')}</Text>
      {/* The media tools run here without buttons of their own: their notes show in the turn. The turn's sound slot
          ("voice" in the turn) holds a chosen sound file; there are no voice notes (owner, 2026-12-18). */}
      <MediaButton start={mediaStart} camera={cameraStart} photo={photoTake} video={videoTake} onDoing={p.tell} />
      <PhotoButton exchangeId={x.id} onAdded={p.setPhoto} take={photoTake} draw={drawStart} />
      <SoundFileButton exchangeId={x.id} onAdded={(id) => p.setVoice(id)} start={soundStart} />
      <VideoButton exchangeId={x.id} onAdded={(v) => p.setVideo(v.id)} take={videoTake} />
      {p.video ? <Check flush label={w.t('turn.markSigned')} checked={p.signed} onChange={p.setSigned} testID={`signed-new-${x.id}`} /> : null}
      {p.photo || p.video ? <Check flush label={w.t(p.video && !p.photo ? 'save.letThemVideo' : 'save.letThem', { name: p.who })} checked={p.saveOk} onChange={p.setSaveOk} testID={`save-ok-new-${x.id}`} /> : null}
      <Composer
        draftLabel={w.t('composer.draft')}
        foldedLabel={w.t('composer.folded')}
        ref={words as never}
        label={me ? w.t('turns.writeAs', { name: me }) : w.t('yuhshi.words')}
        hint={w.t('yuhshi.wordsHintShort', { n: exchanges.turns.textMaxChars })}
        value={p.words}
        onChangeText={(v) => { p.setWords(v); p.tell(v.trim() ? 'writing' : null); }}
        link={linkWhileWriting(p.words, `turn-link-writing-${x.id}`)}
        onSend={p.onSend}
        sendLabel={w.t('yuhshi.send')}
        maxLength={exchanges.turns.textMaxChars}
        // A turn can be a photo, a sound file, a video or a card with no words.
        canSend={!!(p.words.trim() || p.card || p.photo || p.voice || p.video)}
        note={p.problem}
        tools={
          <>
            {/* Facebook's two tools (owner, 2026-12-18): the camera picks a photo or video (held: take one), ＋ everything else; cards stay a turn's own kind. */}
            <IconButton icon="camera" accessibilityLabel={w.t('comments.gallery')} onLongPress={() => begin(cameraStart)} longPressLabel={w.t('comments.takePhotoOrVideo')} disabled={offline} onPress={() => { p.tell('photo'); begin(mediaStart); }} testID={`photo-${x.id}`} />
            {tool('attach', 'add', w.t('turn.attach'), `attach-${x.id}`)}
            {tool('cards', 'text', w.t('turn.cardsButton'), `cards-${x.id}`)}
          </>
        }
        attached={
          chips.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} testID={`turn-chips-${x.id}`}>
              {chips.map((c) => (
                <Button key={c.key} size="sm" variant="secondary" icon="close" label={c.label} accessibilityLabel={w.t('turn.chip.remove', { item: c.label })} onPress={c.clear} testID={`chip-${c.key}-${x.id}`} />
              ))}
            </View>
          ) : null
        }
        panel={
          sheet === 'attach' ? (
            <Picker
              onEmoji={(e) => p.setWords(p.words + e)}
              attach={sortMenu([
                { id: 'drawing', label: w.t('draw.title'), icon: 'drawing', disabled: offline, onPress: () => { p.tell('photo'); begin(drawStart); } },
                { id: 'sound', label: w.t('turn.addSound'), icon: 'audio-postcard', disabled: offline, onPress: () => begin(soundStart) },
              ], (a) => a.label)}
              testID={`turn-emojis-${x.id}`}
            />
          ) : sheet === 'cards' ? (
            <View style={{ gap: space.sm }} testID={`cards-panel-${x.id}`}>
              <Text variant="meta.footnote" tone="secondary">{w.t('turn.cardsHint')}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup">
                {sortMenu(exchanges.cards, (c) => w.t(`yuhshi.card.${c}` as WordKey)).map((c) => (
                  <Button
                    key={c}
                    size="sm"
                    variant={p.card === c ? 'primary' : 'secondary'}
                    selected={p.card === c}
                    label={w.t(`yuhshi.card.${c}` as WordKey)}
                    onPress={() => {
                      p.setCard(p.card === c ? null : c);
                      setSheet(null);
                    }}
                    testID={`card-${c}`}
                  />
                ))}
              </View>
            </View>
          ) : null
        }
        onPanelClose={closePanel}
        panelCloseLabel={w.t('composer.backToTyping')}
        panelTestID={`turn-panel-${x.id}`}
        testID={`turn-words-${x.id}`}
        sendTestID={`turn-send-${x.id}`}
      />
    </View>
  );
}

/** Fusion Moments that have already opened on this device, so one celebrates once. */
const celebrated = new Set<string>();

/** The Fusion Moment of a finished YuhShi (registers/passport.v1.json): both people's colours become one; a tap opens it in YuhPassport. */
function FusionMoment({ id, nav }: { id: string; nav: Navigate }) {
  const { w } = useApp();
  const m = usePassport().data?.moments.find((x) => x.id === id);
  const [fresh] = useState(() => !celebrated.has(id));
  useEffect(() => void (m && celebrated.add(id)), [m, id]);
  if (!m) return null;
  return (
    <View style={{ alignItems: 'center', gap: space.sm }} testID={`fusion-${id}`}>
      <FusionArt id={id} hues={m.hues} size={parts.passportPage.stampBig} fresh={fresh && Date.now() - Date.parse(m.at) < 3_600_000} label={w.t('passport.momentSaid', { name: isolate(m.name ?? w.t('passport.someone')) })} />
      <Button size="sm" variant="secondary" icon="passport" label={w.t('passport.openMoment')} onPress={() => openMoment(nav, id)} testID={`fusion-open-${id}`} />
    </View>
  );
}

const FEEDBACK = exchanges.feedback.options;

/** Private feedback after a YuhShi (section 20): only YuhShi sees it; never a rating. */
function FeedbackBox({ x, nav }: { x: ExchangeView; nav: Navigate }) {
  const { w, session, snap } = useApp();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState(Boolean(x.feedbackGiven));
  const [problem, setProblem] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  if (sent) {
    return (
      <View style={{ gap: space.sm }}>
        <Text variant="body.secondary" tone="secondary">{w.t('feedback.sent')}</Text>
        {chosen.has('uncomfortable') || chosen.has('safety-concern') ? <Text variant="body.secondary" tone="secondary">{w.t('feedback.never')}</Text> : null}
        {chosen.has('safety-concern') ? <Button size="sm" variant="secondary" icon="report" label={w.t('feedback.report')} onPress={() => (x.partner ? setReporting(true) : nav.open('settings.safety.report'))} testID={`feedback-report-${x.id}`} /> : null}
        {x.partner ? (
          // Only the two of you take part in a YuhShi, so Report names the other person and asks nothing (owner, 2026-12-11).
          <ReportSheet nav={nav} open={reporting} onClose={() => setReporting(false)} about={{ from: { kind: 'exchange', id: x.id }, only: { userId: x.partner.userId, username: x.partner.username, name: nameOf(x.partner) } }} testID={`feedback-report-sheet-${x.id}`} />
        ) : null}
      </View>
    );
  }
  return (
    <View style={{ gap: space.sm }} testID={`feedback-${x.id}`}>
      <Text variant="label.control">{w.t('feedback.title')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('feedback.hint')}</Text>
      <View>
        {FEEDBACK.map((f, i) => (
          <Check
            key={f}
            flush
            label={w.t(`feedback.${f}` as WordKey)}
            checked={chosen.has(f)}
            error={i === FEEDBACK.length - 1 && problem ? problem : undefined}
            onChange={(on) => {
              const next = new Set(chosen);
              if (on) next.add(f);
              else next.delete(f);
              setChosen(next);
            }}
            testID={`feedback-${f}-${x.id}`}
          />
        ))}
      </View>
      <Button
        size="sm"
        variant="secondary"
        label={w.t('feedback.send')}
        onPress={async () => {
          if (!chosen.size || !snap.me) return setProblem(w.t('feedback.choose'));
          if (await session.queue('exchange.feedback', snap.me.userId, { exchangeId: x.id, choices: [...chosen] }, 'safety')) setSent(true);
        }}
        testID={`feedback-send-${x.id}`}
      />
    </View>
  );
}

/** Common languages people choose from for Shared language, named in the person's own language. */
/**
 * The languages people choose from: all 122 of the shared CruxOmni list (121 codes; Norwegian is served by Bokmål), never
 * a short list of our own (owner, 2026-12-10: "All 122 languages … should be listed where applicable").
 */
export const LANGUAGE_CODES: readonly string[] = languages.map((l) => l.code);

function LanguagesPicker() {
  const { w, session, snap } = useApp();
  const [chosen, setChosen] = useState<string[]>(snap.me?.languages ?? []);
  const [note, setNote] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const max = exchanges.languages.max;
  // The ones chosen, each with its tick to take it off; then one drop-down with search to add another (rule 20).
  const more = languageOptions(w.lang, chosen);
  return (
    <View style={{ gap: space.sm }} testID="languages">
      <Text variant="label.control">{w.t('languages.title')}</Text>
      <Text variant="meta.footnote" tone="secondary">{w.t('languages.hint')}</Text>
      {note ? <Banner tone={note.tone} icon={note.tone === 'success' ? 'check' : 'translate'} message={note.text} /> : null}
      <View>
        {chosen.map((code) => (
          <Check
            key={code}
            flush
            label={languageLabel(code, w.lang)}
            checked
            onChange={() => {
              setNote(null);
              setChosen(chosen.filter((c) => c !== code));
            }}
            testID={`language-${code}`}
          />
        ))}
      </View>
      <Choice
        label={w.t('languages.add')}
        value=""
        options={more}
        layout="menu"
        flush
        search={{ label: w.t('language.search'), empty: (query) => w.t('language.noResults', { query }) }}
        onChange={(code) => {
          if (chosen.length >= max) return setNote({ tone: 'warning', text: w.t('languages.tooMany') });
          setNote(null);
          setChosen([...chosen, code]);
        }}
        testID="languages-add"
      />
      <Button
        size="sm"
        variant="secondary"
        label={w.t('languages.save')}
        needs={[needOnline(w, snap.connection)]}
        onPress={async () => {
          if (!chosen.length) return setNote({ tone: 'warning', text: w.t('languages.needed') });
          const r = await session.api.post('/v1/me/languages', { languages: chosen });
          if (r.ok) {
            await session.refreshMe();
            setNote({ tone: 'success', text: w.t('languages.saved') });
          } else setNote({ tone: 'warning', text: r.message ?? w.t('common.somethingWrong') });
        }}
        testID="languages-save"
      />
    </View>
  );
}

const clockOf = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
