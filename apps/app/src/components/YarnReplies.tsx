/**
 * Replies, reactions and Ask stickers on YuhYarns (owner approved, 2026-12-23: "Approved. Go"; the approved preview is
 * matched part by part; registers/chat.v1.json yarnReplies, quickReactions, asks). Private to the creator, in YuhChat:
 *
 * - `ReplyLayer`: the bar opened. The YuhYarn waits and dims; 8 quick reactions stand over the keyboard until words are
 *   typed; the moment goes with the reply unless it is switched off. Closing the keyboard plays the YuhYarn on.
 * - `ReactionFly`: the reaction flies up with an Orbit spark in the sender's colour.
 * - `AskSticker`: the creator's question, poll or "Teach me a word", on the YuhYarn.
 * - `GotSheet`, `WhoSheet`, `AskSheet`: the creator's own: who sent something (never who watched), who can reply, the
 *   sticker.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Animated, Easing, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import type { WordKey } from '@yuhshi/i18n';
import { chat as C, cleanAsk, quickReactions, type Ask, type AskKind, type YarnReplyWho } from '@yuhshi/registers/chat';
import { findMatches } from '@yuhshi/registers/find';
import { brand, lightTheme, neutral, onColour, parts, space, stage, touchTarget } from '@yuhshi/tokens';
import { SvgXml } from 'react-native-svg';
import { Avatar, Banner, Bridge, Button, Check, Choice, Icon, KeyboardGroup, sparkSvg, Row, Skeleton, Text, TextField, threadHue, useCloseWithKeyboard, useKeyboardOpen, useSpacing, useTheme, type ComposerHandle } from '@yuhshi/ui';
import { useApp } from '../context';
import { useReducedMotion } from '../reduced-motion';
import type { SignState } from '../chat-signs';
import { chatPeople, loadChatPeople, type ChatPerson } from '../chat';
import { clockTime, type ChatAttachment, type ChatReaction } from '../chat-store';
import { ChatBar } from './ChatBar';
import { ReactionArt } from './ChatMessage';
import { chatName } from './ChatRows';

const R = parts.yarnReply;
// The Ask sticker is a white card on any picture, in both themes.
const INK = lightTheme.text.primary;
const INK_SOFT = lightTheme.text.secondary;
const SOFT = lightTheme.selected.fill;
export type YarnAsk = Ask & { answer?: string | null };
export type YarnReplyState = {
  can: boolean;
  why: 'own' | 'not-both' | 'off' | null;
  ask?: YarnAsk;
  quick: ChatReaction[];
  setting?: { who: YarnReplyWho; chosen: string[] };
};
/** Offline, or before YuhShi has answered: what this phone can say by itself. */
export const replyGuess = (can: boolean, own: boolean, country: string | null | undefined): YarnReplyState => ({ can: can && !own, why: own ? 'own' : can ? null : 'not-both', quick: quickReactions(country) });

/** The YuhYarns' reply settings, asked for together and changed here at once. */
export function useYarnReplies(ids: readonly string[]) {
  const { session } = useApp();
  const [map, setMap] = useState<Record<string, YarnReplyState>>({});
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return;
    void loadChatPeople(session);
    void session.api.get<{ replies: Record<string, YarnReplyState> }>(`/v1/yarns/replies?ids=${key}`).then((r) => r.ok && setMap(r.data.replies ?? {}));
  }, [session, key]);
  const change = useCallback((id: string, to: Partial<YarnReplyState>) => setMap((m) => (m[id] ? { ...m, [id]: { ...m[id]!, ...to } } : m)), []);
  return { map, change };
}

/** One of the 8 quick reactions: a 60-point touch area round the sticker or the creator's flag. */
function Quick({ r, onPick }: { r: ChatReaction; onPick: (r: ChatReaction, from: { x: number; y: number } | null) => void }) {
  const { w } = useApp();
  const at = useRef<ComponentRef<typeof View>>(null);
  const name = r.kind === 'flag' ? w.t('chat.flagOf', { country: w.country(r.id) }) : w.t(`comments.stickerName.${r.id}` as WordKey);
  return (
    <Pressable
      ref={at}
      accessibilityRole="button"
      accessibilityLabel={w.t('yarnReply.react', { name })}
      onPress={() => {
        const node = at.current as unknown as { measureInWindow?: (cb: (x: number, y: number) => void) => void } | null;
        if (node?.measureInWindow) node.measureInWindow((x, y) => onPick(r, Number.isFinite(x) ? { x, y } : null));
        else onPick(r, null);
      }}
      style={({ pressed }) => ({ width: R.tile, height: R.tile, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 1.2 : 1 }] })}
      testID={`yarn-quick-${r.id}`}
    >
      <View pointerEvents="none" aria-hidden><ReactionArt reaction={r} sticker={R.sticker} flag={R.flag} still /></View>
    </Pressable>
  );
}

export interface ReplyLayerProps {
  creator: { userId: string; name: string; country: string | null };
  quick: readonly ChatReaction[];
  /** The moment the reply answers, in seconds; null for a text YuhYarn. */
  at: number | null;
  /** The Ask sticker being answered (a question or a word). */
  answering: YarnAsk | null;
  words: string;
  onWords: (x: string | ((y: string) => string)) => void;
  onReact: (r: ChatReaction, from: { x: number; y: number } | null) => void;
  onSend: (o: { words: string; attachment: ChatAttachment | null; at: number | null }) => void;
  onClose: () => void;
  foot: number;
  /** On a computer the bar is as wide as the YuhYarn's card, not the window. */
  width?: number | undefined;
}

export function ReplyLayer({ creator, quick, at, answering, words, onWords, onReact, onSend, onClose, foot, width }: ReplyLayerProps) {
  const { w } = useApp();
  const { colors } = useTheme();
  const bar = useRef<ComposerHandle>(null);
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [withMoment, setWithMoment] = useState(true);
  const [panel, setPanel] = useState(false);
  const typing = useKeyboardOpen();
  const first = creator.name.split(' ')[0] ?? creator.name;
  useEffect(() => {
    const t = setTimeout(() => bar.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);
  // Closing the keyboard plays the YuhYarn on; the words stay for next time. (Not while the picker is in its place.)
  // Escape and Android's back come to the player, which closes the reply first.
  useCloseWithKeyboard(!panel && !attachment, onClose);
  const oneRow = useSpacing().compact || useWindowDimensions().height < R.oneRowBelow;
  const showQuick = !words && !panel && !attachment && !answering;
  const moment = at === null || answering ? null : clockTime(at);
  // A tap on a reaction keeps the box focused, so the keyboard never closes (and plays on) before the tap lands.
  const row = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    const el = row.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !el?.addEventListener) return;
    const keep = (e: Event) => e.preventDefault();
    el.addEventListener('mousedown', keep);
    return () => el.removeEventListener('mousedown', keep);
  }, [showQuick]);
  // In browsers the bar can float where the keyboard is expected, so the reactions hang on its top edge and go with it.
  const reactions = showQuick ? (
    <View ref={row} pointerEvents="box-none" accessibilityRole="toolbar" accessibilityLabel={w.t('yarnReply.quick')} style={[{ alignItems: 'center' }, Platform.OS === 'web' ? { position: 'absolute', bottom: '100%', left: 0, right: 0 } : null]} testID="yarn-quick">
      {oneRow ? (
        // Little room over the keyboard: the eight in one row, moved sideways.
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ width: '100%', flexGrow: 0 }} contentContainerStyle={{ gap: R.gapColumn, paddingBottom: space.xs }}>
          {quick.map((r) => <Quick key={`${r.kind}-${r.id}`} r={r} onPick={onReact} />)}
        </ScrollView>
      ) : (
        <View pointerEvents="box-none" style={{ flexDirection: 'row', flexWrap: 'wrap', width: '100%', maxWidth: 420, rowGap: R.gapRow, paddingHorizontal: R.inline, paddingBottom: R.inline }}>
          {quick.map((r) => <View key={`${r.kind}-${r.id}`} style={{ width: `${100 / R.columns}%`, alignItems: 'center' }}><Quick r={r} onPick={onReact} /></View>)}
        </View>
      )}
    </View>
  ) : null;
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' }} testID="yarn-reply" {...({ dataSet: { typing: typing ? 'true' : 'false' } } as object)}>
      <Pressable accessibilityRole="button" accessibilityLabel={w.t('yarnReply.close')} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: stage.night, opacity: R.dim }} testID="yarn-reply-close" />
      {Platform.OS === 'web' ? null : reactions}
      <View style={{ ...(width ? { width, alignSelf: 'center' as const, borderTopLeftRadius: R.ask.radius, borderTopRightRadius: R.ask.radius } : {}), backgroundColor: colors.background.card, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: typing || panel ? space.sm : space.sm + foot }}>
        <ChatBar
          to={creator.userId}
          label={answering ? w.t('yarnReply.answerField') : w.t('yarnReply.toShort', { name: first })}
          hint={w.t('yarnReply.hint', { name: first })}
          words={words}
          onWords={onWords}
          attachment={attachment}
          onAttachment={setAttachment}
          onSend={(o) => onSend({ ...o, at: withMoment && !answering ? at : null })}
          replying={answering ? { lead: w.t('chat.answering'), name: answering.question, onCancel: onClose } : null}
          extra={moment ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: withMoment }}
              aria-checked={withMoment}
              accessibilityLabel={w.t(withMoment ? 'yarnReply.momentOn' : 'yarnReply.momentOff', { time: moment })}
              onPress={() => setWithMoment((x) => !x)}
              style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: touchTarget.min, paddingHorizontal: space.sm }}
              testID="yarn-reply-moment"
            >
              <Icon name={withMoment ? 'check' : 'timer'} size={18} color={withMoment ? colors.brand.text : colors.text.secondary} />
              <Text variant="label.control" color={withMoment ? colors.brand.text : colors.text.secondary} style={withMoment ? { fontWeight: '700' } : { textDecorationLine: 'line-through' }}>{w.t('yarnReply.moment', { time: moment })}</Text>
            </Pressable>
          ) : undefined}
          quick={false}
          {...(Platform.OS === 'web' ? { over: reactions } : {})}
          wordsOnly={!!answering}
          {...(answering ? { maxLength: C.asks.answerMaxChars } : {})}
          onPanel={setPanel}
          bar={bar}
          testID="yarn-reply"
        />
      </View>
    </View>
  );
}

/** A reaction on its way: up from where it was tapped, with the Orbit spark in the sender's own colour. */
export function ReactionFly({ cue, onDone }: { cue: { key: number; reaction: ChatReaction; x: number; y: number }; onDone: () => void }) {
  const { snap } = useApp();
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(0)).current;
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    t.setValue(0);
    const a = Animated.timing(t, { toValue: 1, duration: reduced ? R.fly.ms / 2 : R.fly.ms, easing: Easing.bezier(0.2, 0.7, 0.4, 1), useNativeDriver: Platform.OS !== 'web' });
    a.start(() => done.current());
    return () => a.stop();
  }, [cue.key, reduced, t]);
  const move = reduced
    ? []
    : [
        { translateY: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, -30, -R.fly.rise] }) },
        { scale: t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.6, R.fly.swell, 1] }) },
      ];
  return (
    <Animated.View pointerEvents="none" aria-hidden style={{ position: 'absolute', left: cue.x, top: cue.y, width: R.fly.size, height: R.fly.size, alignItems: 'center', justifyContent: 'center', opacity: t.interpolate({ inputRange: [0, 0.15, 0.6, 1], outputRange: [0, 1, 1, 0] }), transform: move }} testID="yarn-fly">
      <ReactionArt reaction={cue.reaction} sticker={R.sticker} flag={R.flag} still />
      <View style={{ position: 'absolute', right: -space.sm, top: -space.sm }}><SvgXml xml={sparkSvg(R.fly.spark).replace(/fill="[^"]*"/, `fill="${threadHue(snap.me?.userId)}"`)} width={R.fly.spark} height={R.fly.spark} /></View>
    </Animated.View>
  );
}

export interface AskProps {
  ask: YarnAsk;
  /** The creator's short name. */
  name: string;
  own: boolean;
  can: boolean;
  onAnswer: () => void;
  onChoose: (o: string | null) => void;
  onGot: () => void;
}
const askTitle = (w: ReturnType<typeof useApp>['w'], ask: YarnAsk) => ask.question || w.t('yarnReply.askWord');

/** What an Ask sticker holds: the answers of a poll, or the way to write one. */
export function AskAnswers({ ask, name, own, can, onAnswer, onChoose, onGot }: AskProps) {
  const { w } = useApp();
  const option = { minHeight: R.ask.option, borderRadius: R.ask.optionRadius, alignItems: 'center' as const, justifyContent: 'center' as const, paddingHorizontal: space.md, paddingVertical: space.sm };
  return (
    <View style={{ padding: space.md, gap: space.sm, backgroundColor: neutral.white }}>
      {ask.kind === 'poll' ? (
        ask.options.map((o, i) => {
          const on = ask.answer === o;
          return (
            <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: on }} aria-pressed={on} accessibilityLabel={on ? w.t('yarnReply.pollChosen', { option: o }) : o} disabled={!own && !can} onPress={() => (own ? onGot() : onChoose(on ? null : o))} style={({ pressed }) => ({ ...option, backgroundColor: on ? SOFT : neutral.softCanvas, borderWidth: 1.5, borderColor: on ? brand.spirit : neutral.softCanvas, opacity: pressed ? 0.8 : 1 })} testID={`yarn-ask-option-${i}`}>
              <Text variant="label.control" color={on ? brand.spirit : INK} align="center">{o}</Text>
            </Pressable>
          );
        })
      ) : (
        <Pressable accessibilityRole="button" disabled={!own && !can} onPress={own ? onGot : onAnswer} style={({ pressed }) => ({ ...option, backgroundColor: neutral.softCanvas, opacity: pressed ? 0.8 : 1 })} testID="yarn-ask-answer">
          <Text variant="body.primary" color={INK_SOFT} align="center">{w.t(own ? 'yarnReply.got' : 'yarnReply.answer')}</Text>
        </Pressable>
      )}
      <Text variant="meta.footnote" color={INK_SOFT} align="center">{own ? w.t('yarnReply.gotNote') : can ? w.t('yarnReply.onlySees', { name }) : w.t('yarnReply.onlyKeepUps')}</Text>
    </View>
  );
}

/**
 * The Ask sticker on the YuhYarn: the question on Spirit, the answers under it. The creator sees it as others do; a tap
 * there shows what came in. With little room (small phones, zoom, a phone on its side) only the question stands on the
 * picture, and a tap opens the answers in a sheet (`onOpen`).
 */
export function AskSticker({ onText, onOpen, ...p }: AskProps & { onText: boolean; onOpen?: (() => void) | undefined }) {
  const { w } = useApp();
  const title = (
    <View style={{ backgroundColor: onColour.spirit.button, paddingHorizontal: space.md, paddingVertical: space.md }}>
      <Text variant={onOpen ? 'label.control' : 'heading.card'} color={neutral.white} align="center" accessibilityRole={onOpen ? undefined : 'header'}>{askTitle(w, p.ask)}</Text>
    </View>
  );
  const card = { width: '100%' as const, maxWidth: 340, borderRadius: R.ask.radius, overflow: 'hidden' as const, backgroundColor: neutral.white };
  return (
    <View style={{ position: 'absolute', left: R.ask.inline, right: R.ask.inline, top: onText ? (onOpen ? R.ask.topOnTextSmall : R.ask.topOnText) : onOpen ? R.ask.topSmall : R.ask.top, alignItems: 'center' }} pointerEvents="box-none">
      {onOpen ? (
        <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => ({ ...card, opacity: pressed ? 0.85 : 1 })} testID="yarn-ask">{title}</Pressable>
      ) : (
        <View style={card} testID="yarn-ask">
          {title}
          <AskAnswers {...p} />
        </View>
      )}
    </View>
  );
}

type Got = { person: ChatPerson | null; liked: string | null; reaction: ChatReaction | null; replied: boolean; answer: string | null; chat: boolean };

/** "Replies and reactions": who sent something, for the creator alone. Never who watched, never a number. */
export function GotSheet({ videoId, onChat }: { videoId: string; onChat: (userId: string) => void }) {
  const { w, session } = useApp();
  const [got, setGot] = useState<{ ask: YarnAsk | null; people: Got[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void session.api.get<{ ask: YarnAsk | null; people: Got[] }>(`/v1/yarns/${videoId}/got`).then((r) => (r.ok ? setGot(r.data) : setFailed(true)));
  }, [session, videoId]);
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }} testID="yarn-got">
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' }}>
        <Icon name="lock" size={18} color={colors.text.secondary} />
        <Text variant="body.secondary" tone="secondary" style={{ flex: 1 }}>{w.t('yarnReply.gotNote')}</Text>
      </View>
      {got?.ask ? <Text variant="body.primary" style={{ fontWeight: '700' }}>{got.ask.question}</Text> : null}
      {got === null ? (
        failed ? <Banner tone="info" icon="offline" message={w.t('yarnReply.cantNow')} /> : <Skeleton shape="list" rows={3} />
      ) : !got.people.length ? (
        <Text variant="body.primary" tone="secondary" testID="yarn-got-none">{w.t('yarnReply.gotNone')}</Text>
      ) : (
        <View style={{ borderRadius: parts.group.radius, overflow: 'hidden', backgroundColor: colors.background.secondary }}>
          {got.people.map((p) => {
            const name = chatName(w, p.person);
            const detail = [p.reaction ? w.t('yarnReply.gotReacted') : null, p.replied ? w.t('yarnReply.gotReplied') : null, p.liked ? w.t('yarnReply.gotLiked') : null, p.answer ? w.t('yarnReply.gotAnswered', { answer: p.answer }) : null].filter(Boolean).join(' · ');
            return (
              <Row
                key={p.person?.userId ?? name}
                leading={<Avatar name={name} size={40} hue={threadHue(p.person?.userId)} />}
                title={name}
                detail={detail}
                trailing={p.reaction ? <ReactionArt reaction={p.reaction} sticker={32} flag={24} still /> : p.liked ? <Icon name="rail-react" color={colors.pulse.text} /> : undefined}
                {...(p.chat && p.person ? { onPress: () => onChat(p.person!.userId), accessibilityHint: w.t('yarnReply.gotOpen') } : {})}
                testID={`yarn-got-${p.person?.userId}`}
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Who can reply, react and answer on this YuhYarn: Keep ups, Chosen people or Nobody. Before it is posted (`videoId` null) the choice only goes back to the post screen. */
export function WhoSheet({ videoId, setting, onSaved }: { videoId: string | null; setting: { who: YarnReplyWho; chosen: string[] }; onSaved: (s: { who: YarnReplyWho; chosen: string[] }) => void }) {
  const { w, session } = useApp();
  const [who, setWho] = useState<YarnReplyWho>(setting.who);
  const [chosen, setChosen] = useState<string[]>(setting.chosen);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [people, setPeople] = useState<ChatPerson[]>(() => chatPeople());
  useEffect(() => void loadChatPeople(session, true).then(() => setPeople(chatPeople())), [session]);
  const shown = useMemo(() => {
    const list = [...people].sort((a, b) => chatName(w, a).localeCompare(chatName(w, b), w.lang));
    return query.trim() ? findMatches(list, query, { name: (p) => chatName(w, p), also: (p) => [p.username] }) : list;
  }, [people, query, w]);
  const save = async (next: YarnReplyWho, list: string[]) => {
    if (!videoId) return onSaved({ who: next, chosen: next === 'chosen' ? list : [] });
    setBusy(true);
    setProblem(null);
    const r = await session.api.put<{ setting: { who: YarnReplyWho; chosen: string[] } }>(`/v1/yarns/${videoId}/replies`, { who: next, ...(next === 'chosen' ? { chosen: list } : {}) });
    setBusy(false);
    if (!r.ok) {
      setWho(setting.who);
      return setProblem(r.kind === 'offline' ? w.t('yarnReply.cantNow') : (r.message ?? w.t('common.somethingWrong')));
    }
    onSaved(r.data.setting);
  };
  return (
    <View style={{ gap: space.md }} testID="yarn-who">
      <Choice
        order={{ fixed: 'scale' }}
        layout="list"
        flush
        label={w.t('yarnReply.whoLabel')}
        value={who}
        onChange={(v: YarnReplyWho) => {
          setWho(v);
          // Keep ups and Nobody are saved at once; Chosen people waits for the people.
          if (v !== 'chosen') void save(v, []);
        }}
        options={(C.yarnReplies.who as YarnReplyWho[]).map((v) => ({ value: v, label: w.t(`yarnReply.who.${v}` as WordKey), hint: w.t(`yarnReply.whoHint.${v}` as WordKey) }))}
        testID="yarn-who-choice"
      />
      {who === 'chosen' ? (
        people.length ? (
          <KeyboardGroup style={{ gap: space.sm }}>
            {people.length > C.searchFrom ? <TextField label={w.t('yarnReply.whoSearch')} value={query} onChangeText={setQuery} testID="yarn-who-search" /> : null}
            {shown.map((p) => <Check key={p.userId} flush label={chatName(w, p)} checked={chosen.includes(p.userId)} onChange={(on) => setChosen((c) => (on ? [...c, p.userId] : c.filter((x) => x !== p.userId)))} testID={`yarn-who-${p.userId}`} />)}
            <Button fullWidth label={w.t('yarnReply.whoSave')} needs={[!chosen.length && w.t('need.people')]} loading={busy} onPress={() => void save('chosen', chosen)} testID="yarn-who-save" />
          </KeyboardGroup>
        ) : <Text variant="body.secondary" tone="secondary">{w.t('yarnReply.whoEmpty')}</Text>
      ) : null}
      {problem ? <Banner tone="info" icon="offline" message={problem} testID="yarn-who-problem" /> : null}
    </View>
  );
}

/** Putting an Ask sticker on this YuhYarn, changing it or taking it off; before it is posted (`videoId` null) it goes back to the post screen. */
export function AskSheet({ videoId, ask, onSaved }: { videoId: string | null; ask: YarnAsk | null; onSaved: (a: YarnAsk | null) => void }) {
  const { w, session } = useApp();
  const [kind, setKind] = useState<AskKind>(ask?.kind ?? 'question');
  const [question, setQuestion] = useState(ask?.kind === 'word' ? '' : (ask?.question ?? ''));
  const [options, setOptions] = useState<string[]>(ask?.options.length ? ask.options : ['', '']);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  const put = async (body: unknown) => {
    if (!videoId) {
      if (!body) return onSaved(null);
      const c = cleanAsk(body);
      if (c.ok) return onSaved(c.ask);
      return setErr({ ...(c.reason === 'question' ? { field: 'question' } : {}), message: w.t(c.reason === 'question' ? 'yarnReply.askQuestionWrong' : 'yarnReply.askOptionsWrong', { n: c.reason === 'question' ? C.asks.questionMaxChars : C.asks.optionMaxChars }) });
    }
    setBusy(true);
    const r = await session.api.put<{ ask: YarnAsk | null }>(`/v1/yarns/${videoId}/ask`, { ask: body });
    setBusy(false);
    if (!r.ok) return setErr({ ...(r.field ? { field: r.field } : {}), message: r.kind === 'offline' ? w.t('yarnReply.cantNow') : (r.message ?? w.t('common.somethingWrong')) });
    onSaved(r.data.ask);
  };
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ready = kind === 'word' || (question.trim().length > 0 && (kind !== 'poll' || filled.length >= C.asks.optionsMin));
  return (
    <View style={{ gap: space.md }} testID="yarn-ask-sheet">
      <Choice
        order={{ fixed: 'pairs' }}
        layout="list"
        flush
        label={w.t('yarnReply.askKind')}
        value={kind}
        onChange={(k: AskKind) => {
          setKind(k);
          setErr(null);
        }}
        options={(C.asks.kinds as AskKind[]).map((k) => ({ value: k, label: w.t(`yarnReply.askKind.${k}` as WordKey), hint: w.t(`yarnReply.askKindHint.${k}` as WordKey) }))}
        testID="yarn-ask-kind"
      />
      {kind === 'word' ? null : <TextField label={w.t('yarnReply.askQuestion')} value={question} onChangeText={setQuestion} maxLength={C.asks.questionMaxChars} counter {...(err?.field === 'question' ? { error: err.message } : {})} testID="yarn-ask-question" />}
      {kind === 'poll' ? (
        <>
          {options.map((o, i) => <TextField key={i} label={w.t('yarnReply.askOption', { n: i + 1 })} value={o} onChangeText={(x) => setOptions((l) => l.map((y, k) => (k === i ? x : y)))} maxLength={C.asks.optionMaxChars} testID={`yarn-ask-option-field-${i}`} />)}
          {options.length < C.asks.optionsMax ? <Button size="sm" variant="secondary" icon="add" label={w.t('yarnReply.askAdd')} onPress={() => setOptions((l) => [...l, ''])} testID="yarn-ask-add" /> : null}
        </>
      ) : null}
      {err && err.field !== 'question' ? <Banner tone="info" icon="failed" message={err.message} testID="yarn-ask-problem" /> : null}
      <Text variant="meta.footnote" tone="secondary">{w.t('yarnReply.askNote')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label={w.t('yarnReply.askSave')} needs={[(kind !== 'word' && !question.trim()) && { say: w.t('need.question'), field: 'yarn-ask-question' }, (kind === 'poll' && filled.length < C.asks.optionsMin) && w.t('need.options', { n: w.number(C.asks.optionsMin) })]} loading={busy} onPress={() => void put({ kind, question: kind === 'word' ? w.t('yarnReply.askWord') : question, ...(kind === 'poll' ? { options: filled } : {}) })} testID="yarn-ask-save" />
        {ask ? <Button variant="secondary" label={w.t('yarnReply.askRemove')} onPress={() => void put(null)} testID="yarn-ask-remove" /> : null}
      </View>
    </View>
  );
}

/** "Sent to Kwame · Undo", for the 5 seconds of Undo send. */
export function SentNote({ words, sign, onUndo }: { words: string; sign: SignState; onUndo?: (() => void) | undefined }) {
  const { w } = useApp();
  return (
    <View accessibilityLiveRegion="polite" style={{ alignSelf: 'center', maxWidth: '88%', minHeight: R.note.minHeight, flexDirection: 'row', alignItems: 'center', gap: space.md, borderRadius: R.note.minHeight / 2, paddingHorizontal: space.md, backgroundColor: neutral.deepUniverse, borderWidth: 1, borderColor: neutral.mutedSlate }} testID="yarn-sent">
      <Bridge state={sign} onDark />
      <Text variant="body.secondary" color={neutral.white} style={{ flexShrink: 1 }}>{words}</Text>
      {onUndo ? (
        <Pressable accessibilityRole="button" onPress={onUndo} hitSlop={space.sm} style={{ minHeight: touchTarget.min, justifyContent: 'center' }} testID="yarn-sent-undo">
          <Text variant="label.control" color={SOFT} style={{ fontWeight: '700' }}>{w.t('undo.undo')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
