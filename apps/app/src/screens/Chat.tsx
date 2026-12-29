/**
 * YuhChat (open build list B14; registers/chat.v1.json; build session M1): private messages, only between people who
 * keep up with each other. Two screens: your chats, and one chat with its docked writing bar (rule 24). Replies,
 * reactions and answers to YuhYarns arrive here under the YuhYarn's small picture. The bridge
 * shows how far your newest message has come and what they are doing now (signs); there is no count, no last seen and
 * no gift button.
 */
import { PersonDoor } from '../components/PersonDoor';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Platform, View } from 'react-native';
import type { ScrollView } from 'react-native';
import { newId } from '@yuhshi/contracts';
import { profileModes as MODES, type Writing } from '@yuhshi/registers/profile-modes';
import { chat as C } from '@yuhshi/registers/chat';
import { findMatches } from '@yuhshi/registers/find';
import { borderWidth, parts, space } from '@yuhshi/tokens';
import { Avatar, Banner, Button, DoingNow, EmptyState, IconButton, KeyboardGroup, KeyboardScroll, NewLine, Row, Skeleton, Text, TextField, threadHue, useSpacing, useTheme, type ComposerHandle } from '@yuhshi/ui';
import { useApp } from '../context';
import { copyText } from '../copy-text';
import { useKindlyPerson } from '../components/Kindly';
import { AppSheet } from '../components/AppSheet';
import { ChatStarters } from '../components/AssistTips';
import { openAssist } from '../assist';
import { coverFor, flagOf, hurtful, useKindState, useKindSteps } from '../kind-words';
import { KindAsk, reasonFor } from '../components/KindWords';
import { assistFind } from '@yuhshi/registers/assist';
import { hurts, kindWords as KW, mayBeJoking, type KindFlag } from '@yuhshi/registers/kind-words';
import { AssistFace } from '../components/AssistFace';
import { ChatBar } from '../components/ChatBar';
import { MessageTranslationSheet, MessageView, useChatTranslations, type ChatMessage, type Shown } from '../components/ChatMessage';
import { SignsSheet } from '../components/SignsSheet';
import { doingWords, lookingNow, onLook, useDoingList, type ChatDoing, type SignState } from '../chat-signs';
import { ReportMessage } from '../components/ChatReport';
import { ReportSheet } from '../components/Report';
import { openKeepUpSettings } from '../components/KeepUp';
import { Padded, Page, Section } from '../components/Chrome';
import { ChatRowView, chatName, Face, SheetRows as RowGroup, shortName, useChats, useRings } from '../components/ChatRows';
import { chatPeople, chatPerson, chatRequest, loadChatPeople, onChatChanged, onChatPeople, openChat, type ChatAbout, type ChatPerson } from '../chat';
import { clockTime, dayOf, onChatSent, sendChat, shownInChat, takeBack, tryAgain, useOutgoing, type ChatAttachment } from '../chat-store';
import { buzz } from '../haptics';
import { openYarns } from '../yarns';
import { useWritingBar } from '../typing';
import type { Navigate } from './Shell';
import { useOnce } from '../use-once';
import { needChange, needWords } from '../needs';

const P = parts.chat;

/** YuhChat: your chats, and the people you can start one with. */
export function Chat() {
  const { w, session } = useApp();
  const { chats, failed } = useChats();
  const rings = useRings();
  const doing = useDoingList();
  const [people, setPeople] = useState<ChatPerson[]>(() => chatPeople());
  const [query, setQuery] = useState('');
  useEffect(() => {
    const again = () => setPeople(chatPeople());
    const off = onChatPeople(again);
    void loadChatPeople(session).then(again);
    return off;
  }, [session]);
  const rows = (chats ?? []).filter((c) => c.person);
  const started = new Set(rows.map((c) => c.person!.userId));
  const by = { name: (p: ChatPerson) => chatName(w, p), also: (p: ChatPerson) => [p.username] };
  const found = query.trim() ? new Set(findMatches([...rows.map((c) => c.person!), ...people.filter((p) => !started.has(p.userId))], query, by).map((p) => p.userId)) : null;
  const shownRows = rows.filter((c) => !found || found.has(c.person!.userId));
  const others = people.filter((p) => !started.has(p.userId) && (!found || found.has(p.userId))).sort((a, b) => chatName(w, a).localeCompare(chatName(w, b), w.lang));
  const many = rows.length + people.length > C.searchFrom;
  return (
    <Page testID="chat">
      <KeyboardGroup style={{ gap: parts.page.sectionGap }}>
      {many ? <Padded><TextField label={w.t('chat.search')} value={query} onChangeText={setQuery} testID="chat-search" /></Padded> : null}
      {/* YuhAssist sits above your chats, like someone you can always ask. */}
      {query.trim() ? null : <Section><Row leading={<AssistFace />} title={w.t('assist.row')} detail={w.t('assist.rowHint')} onPress={() => openAssist()} testID="chat-assist" /></Section>}
      {chats === null ? (
        failed ? <Padded><Banner tone="info" icon="offline" message={w.t('chat.needsConnection')} testID="chat-offline" /></Padded> : <Section><Skeleton shape="list" rows={4} /></Section>
      ) : found && !shownRows.length && !others.length ? (
        <Padded><Text variant="body.secondary" tone="secondary" accessibilityLiveRegion="polite" testID="chat-no-match">{w.t('chat.noMatch')}</Text></Padded>
      ) : shownRows.length ? (
        <Section>{shownRows.map((c) => <ChatRowView key={c.person!.userId} c={c} ring={rings[c.person!.userId]} doing={doing[c.person!.userId]} />)}</Section>
      ) : found ? null : (
        <EmptyState kind="first-use" icon="text" title={w.t(people.length ? 'chat.noneTitle' : 'chat.nobodyTitle')} body={w.t(people.length ? 'chat.noneBody' : 'chat.nobodyBody')} testID="chat-none" />
      )}
      {others.length ? (
        <Section title={w.t('chat.start')} hint={w.t('chat.startHint')}>
          {others.map((p) => <Row key={p.userId} leading={<Face person={p} name={chatName(w, p)} ring={rings[p.userId]} />} title={chatName(w, p)} {...(p.country ? { detail: w.country(p.country) } : {})} accessibilityHint={w.t('chat.openHint')} action onPress={() => openChat({ with: p.userId })} testID={`chat-start-${p.userId}`} />)}
        </Section>
      ) : null}
      </KeyboardGroup>
    </Page>
  );
}

type Loaded = { person: ChatPerson | null; canWrite: boolean; how?: Writing; translates: boolean; more: boolean; messages: ChatMessage[] };

/** One chat: the person, the messages and the bar. Which one is what `openChat` last asked for. */
export function ChatWith({ nav }: { nav: Navigate }) {
  const [request, setRequest] = useState(() => chatRequest());
  useEffect(() => onChatChanged(() => setRequest(chatRequest())), []);
  // Opened straight from its address, with nobody chosen: your chats.
  return request ? <Conversation key={request.with} userId={request.with} about={request.about ?? null} nav={nav} /> : <Chat />;
}

function Conversation({ userId, about, nav }: { userId: string; about: ChatAbout | null; nav: Navigate }) {
  const { w, session, snap, prefs, setPrefs } = useApp();
  const once = useOnce();
  const { colors } = useTheme();
  const rings = useRings();
  const { edge, compact } = useSpacing();
  const [data, setData] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<'offline' | 'gone' | null>(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());
  const draftKey = `chat:${userId}`;
  const [words, setWords] = useState(() => prefs.commentDrafts?.[draftKey] ?? '');
  const [attachment, setAttachment] = useState<ChatAttachment | null>(null);
  const [replying, setReplying] = useState<ChatMessage | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<{ m: ChatMessage; words: string; problem?: string; kind?: KindFlag } | null>(null);
  const kind = useKindState(userId);
  const steps = useKindSteps(userId);
  // Covered messages the reader chose to see, while this chat is open.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [struggle, setStruggle] = useState(false);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const [personSheet, setPersonSheet] = useState<'more' | 'report' | null>(null);
  const [rating, setRating] = useState<ChatMessage | null>(null);
  const [signs, setSigns] = useState(false);
  const [doing, setDoing] = useState<ChatDoing | null>(null);
  // The first message that was new when you opened the chat, or came back to it.
  const [newFrom, setNewFrom] = useState<string | null>(null);
  const away = useRef(true);
  const newest = useRef<string | null>(null);
  const signNow = useRef<string | null>(null);
  const bar = useRef<ComposerHandle>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);
  const base = `/v1/chat/with/${userId}/media`;
  const url = `/v1/chat/with/${userId}?lang=${encodeURIComponent(w.lang)}`;
  const outs = useOutgoing().filter((o) => o.to === userId);
  const older = useRef<ChatMessage[]>([]);

  const load = useCallback(async () => {
    const r = await session.api.get<Loaded>(url);
    if (r.ok) {
      const first = r.data.messages[0]?.at ?? '';
      // Earlier pages already read stay above the newest one.
      const before = older.current.filter((m) => m.at < first && !r.data.messages.some((x) => x.id === m.id));
      setData({ ...r.data, messages: [...before, ...r.data.messages], more: before.length ? hasMore.current : r.data.more });
      if (!before.length) hasMore.current = r.data.more;
      setLoadedAt(Date.now());
      setProblem(null);
      shownInChat(new Set(r.data.messages.map((m) => m.id)));
      void session.keep(draftKey, r.data);
      newest.current = r.data.messages.at(-1)?.id ?? null;
      const mine = r.data.messages.filter((m) => m.mine).at(-1);
      signNow.current = mine ? `${mine.id}:${mine.sign}` : null;
      // Read only when you are really looking at it.
      if (lookingNow()) {
        if (away.current) setNewFrom(r.data.messages.find((m) => m.fresh)?.id ?? null);
        away.current = false;
        if (r.data.messages.some((m) => m.fresh)) void session.api.post(`/v1/chat/with/${userId}/read`);
      } else away.current = true;
      return;
    }
    if (r.kind === 'refused') return setProblem('gone');
    const kept = await session.kept<Loaded>(draftKey);
    if (kept) setData((d) => d ?? kept);
    setProblem('offline');
  }, [session, url, userId, draftKey]);
  const hasMore = useRef(false);
  useEffect(() => {
    void load();
    const off = onChatSent((to) => to === userId && void load());
    if (snap.connection === 'offline') return off;
    const back = onLook(() => void load());
    const t = setInterval(() => void load(), C.refreshSeconds.open * 1000);
    // A light look every couple of seconds: what they are doing, and whether a message or a sign has moved.
    const look = setInterval(() => {
      if (!lookingNow()) return;
      void session.api.get<{ doing: ChatDoing | null; newest: string | null; sign: { id: string; state: SignState } | null }>(`/v1/chat/with/${userId}/now`).then((r) => {
        setDoing(r.ok ? (r.data.doing ?? null) : null);
        if (r.ok && (r.data.newest !== newest.current || (r.data.sign ? `${r.data.sign.id}:${r.data.sign.state}` : null) !== signNow.current)) void load();
      });
    }, C.signs.lookEverySeconds * 1000);
    return () => {
      off();
      back();
      clearInterval(t);
      clearInterval(look);
      setDoing(null);
    };
  }, [load, userId, snap.connection, session]);
  const earlier = () => once('earlier', async () => {
    const first = data?.messages[0];
    if (!first || !data) return;
    const r = await session.api.get<Loaded>(`${url}&before=${first.id}`);
    if (!r.ok) return setNote(w.t('video.needsConnection'));
    atEnd.current = false;
    hasMore.current = r.data.more;
    older.current = [...r.data.messages, ...data.messages];
    setData({ ...data, messages: older.current, more: r.data.more });
  });

  // Words not sent yet stay on this phone (as in YuhComments).
  useEffect(() => {
    const t = setTimeout(() => {
      if ((prefs.commentDrafts?.[draftKey] ?? '') === words) return;
      const kept = { ...(prefs.commentDrafts ?? {}) };
      if (words.trim()) kept[draftKey] = words;
      else delete kept[draftKey];
      setPrefs({ commentDrafts: kept });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words]);

  const { seen, setSeen, toggle, neverTranslate } = useChatTranslations(data);

  useWritingBar(data?.canWrite !== false || data?.how === 'first');
  const person = data?.person ?? chatPerson(userId);
  const name = chatName(w, person);
  const first = shortName(w, person);
  const kindly = useKindlyPerson(userId, first, { open: () => setPersonSheet(null) });
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  const all = useMemo<ChatMessage[]>(() => {
    const have = new Set((data?.messages ?? []).map((m) => m.id));
    return [
      ...(data?.messages ?? []).filter((m) => !taken.has(m.id)),
      ...outs.filter((o) => !have.has(o.id)).map((o): ChatMessage => {
        const q = o.body.replyTo ? data?.messages.find((m) => m.id === o.body.replyTo) : undefined;
        const a = o.body.attachment;
        return {
          id: o.id, mine: true, at: o.at, words: o.body.words ?? '', out: o,
          ...(o.body.reaction ? { reaction: o.body.reaction } : {}),
          ...(a?.kind === 'sticker' ? { attachment: { kind: 'sticker' as const, id: a.id } } : {}),
          ...(o.body.about ? { about: { kind: o.body.about.kind, id: o.body.about.id, at: o.body.about.at ?? null, open: true } } : {}),
          ...(q ? { replyTo: { id: q.id, mine: q.mine, words: q.words, removed: false, what: q.reaction ? 'reaction' : (q.attachment?.kind ?? 'words') } } : {}),
        };
      }),
    ];
  }, [data, outs, taken]);
  const lastId = all[all.length - 1]?.id;
  // Only your newest message shows its sign.
  const newestMine = [...all].reverse().find((m) => m.mine && !m.removed);
  const signOn = newestMine ? (newestMine.out ? (newestMine.out.state === 'refused' ? 'failed' : newestMine.out.state === 'sent' ? 'sent' : 'waiting') : newestMine.sign) : undefined;
  const hue = threadHue(userId);
  // A new message brings the chat to its end, unless you are reading further up.
  const toEnd = useCallback((animated = false) => scroll.current?.scrollToEnd({ animated }), []);
  useEffect(() => {
    if (all[all.length - 1]?.mine) atEnd.current = true;
    if (atEnd.current) toEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId, doing, signOn]);

  // In a browser the bar can float where the keyboard is expected, over the end of the list: the list keeps that much
  // room, so the newest message always stands just above the bar.
  const [room, setRoom] = useState(0);
  const [typing, setTyping] = useState(false);
  const [panel, setPanel] = useState(false);
  const last = useRef<ComponentRef<typeof View>>(null);
  const settling = useRef(0);
  const fit = useCallback(() => {
    if (Platform.OS !== 'web' || !atEnd.current) return;
    const end = (last.current as unknown as HTMLElement | null)?.getBoundingClientRect?.();
    const barTop = document.querySelector('[data-testid=chat-foot] [data-part=composer]')?.getBoundingClientRect().top;
    if (!end || barTop === undefined) return;
    const over = Math.round(end.bottom + space.md - barTop);
    if (Math.abs(over) > 2) setRoom((r) => Math.max(0, r + over));
  }, []);
  useEffect(() => {
    settling.current = Date.now();
    if (Platform.OS !== 'web') return;
    const timers = [60, 250, 600].map((ms) => setTimeout(() => {
      if (atEnd.current) toEnd();
      fit();
    }, ms));
    return () => timers.forEach(clearTimeout);
  }, [typing, panel, lastId, room, !!words, !!replying, !!attachment, fit, toEnd]);

  const send = ({ words: text, attachment: a }: { words: string; attachment: ChatAttachment | null }) => {
    buzz(12);
    atEnd.current = true;
    setNewFrom(null);
    // Someone who says they are in danger or can't go on is offered help, never a rule.
    setStruggle(!!text && assistFind(text, (k) => w.t(k as never))[0]?.id === 'safety' && !hurtful(text));
    sendChat(session, userId, { ...(text ? { words: text } : {}), ...(a ? { attachment: a } : {}), ...(replying ? { replyTo: replying.id } : {}), ...(about && about.kind !== 'yarn' ? { about } : {}) });
    setWords('');
    setAttachment(null);
    setReplying(null);
    setNote(null);
  };
  // Undo puts everything back in the bar, ready to fix.
  const undo = (id: string) => {
    const o = takeBack(session, id);
    if (!o) return;
    steps.back(id);
    setWords((x) => (x.trim() ? x : (o.body.words ?? '')));
    setAttachment(o.body.attachment && o.body.attachment.kind !== 'sticker' && o.body.attachment.kind !== 'gif' ? o.body.attachment : null);
    if (o.body.replyTo) setReplying(data?.messages.find((m) => m.id === o.body.replyTo) ?? null);
    bar.current?.focus();
  };
  const left = (m: ChatMessage) => Math.max(0, (m.editSeconds ?? 0) - Math.floor((Date.now() - loadedAt) / 1000));
  const canEdit = (m: ChatMessage) => m.mine && left(m) > 0 && (m.editsLeft ?? 0) > 0;
  const remove = (m: ChatMessage, who: 'me' | 'everyone') => once(`remove ${m.id}`, async () => {
    setMenu(null);
    const r = await session.api.post(`/v1/chat/messages/${m.id}/remove`, { for: who });
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')));
    if (who === 'me') setTaken((t) => new Set([...t, m.id]));
    else steps.back(m.id);
    setNote(w.t('chat.removedDone'));
    void load();
  });
  const saveEdit = (anyway = false) => once('edit', async () => {
    if (!editing) return;
    // Changing a message into hurtful words goes the same way as writing them.
    const f = hurtful(editing.words);
    const flag = f && kind.theirs && mayBeJoking(f) ? null : f;
    if (flag && (!anyway || kind.warned)) return setEditing({ ...editing, kind: flag });
    const r = await session.api.post(`/v1/chat/messages/${editing.m.id}/edit`, { words: editing.words, editedAt: new Date().toISOString() });
    if (!r.ok) return setEditing({ ...editing, problem: r.kind === 'offline' ? w.t('video.needsConnection') : (r.message ?? w.t('common.somethingWrong')) });
    if (flag) steps.sent(flag, editing.m.id);
    else steps.back(editing.m.id);
    setEditing(null);
    void load();
  });
  const copy = async (m: ChatMessage) => {
    setMenu(null);
    setNote(w.t((await copyText(m.words)) ? 'chat.copied' : 'links.cantCopy'));
  };
  const noThanks = () => once('no', async () => {
    const r = await session.api.post(`/v1/chat/with/${userId}/no`);
    if (!r.ok) return setNote(r.kind === 'offline' ? w.t('need.online') : (r.message ?? w.t('common.somethingWrong')));
    nav.open('keepups.chat');
  });
  const block = () => once('block', async () => {
    setPersonSheet(null);
    await session.queue('block.added', newId('block'), { userId });
    void loadChatPeople(session, true);
    nav.open('keepups.chat');
  });

  if (problem === 'gone') {
    return (
      <Page testID="chat-with">
        <EmptyState kind="first-use" icon="lock" title={w.t('chat.gone')} body={w.t('chat.onlyKeepUps')} testID="chat-gone" />
        <Padded><Button size="sm" variant="secondary" label={w.t('chat.back')} onPress={() => nav.open('keepups.chat')} testID="chat-gone-back" /></Padded>
      </Page>
    );
  }
  const days = (at: string) => {
    const d = dayOf(at);
    const now = new Date();
    if (d === dayOf(now.toISOString())) return w.t('chat.today');
    if (d === dayOf(new Date(now.getTime() - 86_400_000).toISOString())) return w.t('chat.yesterday');
    return w.date(at, { dateStyle: 'medium' });
  };
  const coverOf = (x: string) => coverFor(x, { cover: prefs.kindCover, mask: prefs.kindMask, fine: kind.fine });
  const mineHurts = (x: string): KindFlag | null => {
    const f = flagOf(x);
    return hurts(f) && !(kind.theirs && mayBeJoking(f)) ? f : null;
  };
  // Several hurtful messages in a day: the reader is told, once, that they owe nobody an answer.
  const dayAgo = Date.now() - KW.chat.withinHours * 3_600_000;
  const hurtBy = all.filter((m) => !m.mine && !m.removed && m.words && Date.parse(m.at) > dayAgo && hurts(coverFor(m.words, { fine: kind.fine }))).length >= KW.chat.careFrom;
  const lastMine = [...(data?.messages ?? [])].reverse().find((m) => m.words && !m.removed && canEdit(m));
  const rated = rating ? seen[rating.id] : undefined;
  return (
    <View style={{ flex: 1, backgroundColor: colors.background.canvas }} testID="chat-with">
      <View style={{ backgroundColor: colors.background.card, borderBottomWidth: borderWidth.hairline, borderBottomColor: colors.border.subtle }}>
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center', minHeight: P.header, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: edge, paddingVertical: space.xs }} testID="chat-person">
          <PersonDoor person={person} name={name}><Face person={person} name={name} ring={rings[userId]} door={false} /></PersonDoor>
          <PersonDoor person={person} name={name} inside style={{ flex: 1 }}>
            <Text variant="body.primary" style={{ fontWeight: '700' }} accessibilityRole="header">{name}</Text>
            {/* In very little room the name is enough, so the messages keep the screen. */}
            {data && !compact ? <Text variant="meta.footnote" tone="secondary">{data.canWrite && data.how !== 'answer' ? (person?.country ? w.t('chat.bothFrom', { country: w.country(person.country) }) : w.t('chat.both')) : (person?.country ? w.country(person.country) : '')}</Text> : null}
          </PersonDoor>
          <IconButton icon="more" accessibilityLabel={w.t('chat.person', { name })} onPress={() => setPersonSheet('more')} testID="chat-person-more" />
        </View>
      </View>
      <KeyboardScroll
        ref={scroll}
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: edge, paddingVertical: space.md }}
        onScroll={(e) => {
          // While the keyboard comes or goes the list moves by itself: that is not you reading further up.
          if (Date.now() - settling.current < 900) return;
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          atEnd.current = contentOffset.y + layoutMeasurement.height > contentSize.height - 80;
        }}
        onScrollBeginDrag={() => {
          settling.current = 0;
        }}
        onContentSizeChange={() => atEnd.current && toEnd()}
        onLayout={() => atEnd.current && toEnd()}
        testID="chat-messages"
      >
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center', gap: space.md }}>
          {data === null ? (
            problem === 'offline' ? <Banner tone="info" icon="offline" message={w.t('chat.needsConnection')} testID="chat-with-offline" /> : <Skeleton shape="list" rows={4} />
          ) : null}
          {data?.more ? <Button size="sm" variant="ghost" label={w.t('chat.earlier')} onPress={() => void earlier()} testID="chat-earlier" /> : null}
          {data && !all.length ? <EmptyState kind="first-use" icon="text" title={w.t('chat.emptyTitle', { name: first })} body={w.t('chat.emptyBody')} testID="chat-empty" /> : null}
          {data?.canWrite && data.how !== 'answer' && !all.length && !words ? <ChatStarters userId={userId} onUse={(x) => {
            setWords(x);
            bar.current?.focus();
          }} onOff={() => setNote(w.t('assist.tipsAreOff'))} /> : null}
          {all.map((m, i) => (
            <View key={m.id} style={{ gap: space.md }}>
              {i === 0 || dayOf(all[i - 1]!.at) !== dayOf(m.at) ? <Text variant="meta.footnote" tone="secondary" align="center">{days(m.at)}</Text> : null}
              {m.id === newFrom ? <NewLine label={w.t('chat.new')} testID="chat-new-line" /> : null}
              <MessageView
                m={m}
                cover={m.mine || opened.has(m.id) ? null : coverOf(m.words)}
                quoteCovered={!!m.replyTo && !m.replyTo.mine && !opened.has(m.replyTo.id) && !!coverOf(m.replyTo.words)}
                hurtful={m.mine && !m.removed && !!m.words ? mineHurts(m.words) : null}
                onShow={() => setOpened((s) => new Set([...s, m.id]))}
                onReport={() => setReporting(m)}
                onHelp={() => nav.open('settings.safety.help')}
                onTakeBackSent={m.canRemove ? () => void remove(m, 'everyone') : undefined}
                hue={hue}
                sign={m.id === newestMine?.id ? signOn : undefined}
                onSign={() => setSigns(true)}
                name={first}
                base={base}
                seen={seen[m.id]}
                onToggle={() => toggle(m.id)}
                onRate={() => setRating(m)}
                onMenu={() => setMenu(m)}
                onUndo={() => undo(m.id)}
                onRetry={() => tryAgain(session, m.id)}
                onTakeBack={() => undo(m.id)}
              />
            </View>
          ))}
          {doing ? <DoingNow words={doingWords(w, doing, first)} hue={hue} recording={doing === 'video'} testID={`chat-doing-${doing}`}><Avatar name={name} size={parts.signs.face as never} hue={hue} /></DoingNow> : null}
          {struggle ? <Banner tone="info" icon="safety" message={w.t('kw.struggle')} action={{ label: w.t('help.title'), onPress: () => nav.open('settings.safety.help') }} testID="chat-struggle" /> : null}
          {hurtBy ? (
            <View style={{ gap: space.sm, padding: space.md, borderRadius: parts.card.radius, backgroundColor: colors.background.card }} testID="chat-care">
              <Text variant="body.secondary">{w.t('kw.care', { name: first })}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                <Button size="sm" variant="secondary" icon="pause" label={kindly.row.title} onPress={kindly.row.onPress} testID="chat-care-pause" />
                <Button size="sm" variant="secondary" icon="block" label={w.t('kw.block')} onPress={() => void block()} testID="chat-care-block" />
              </View>
            </View>
          ) : null}
          <View ref={last} />
        </View>
        {room ? <View style={{ height: room }} testID="chat-room" /> : null}
      </KeyboardScroll>
      <View style={{ backgroundColor: colors.background.card, borderTopWidth: borderWidth.hairline, borderTopColor: colors.border.subtle, paddingHorizontal: space.md, paddingVertical: space.sm }} testID="chat-foot">
        <View style={{ width: '100%', maxWidth: parts.page.readingWidth, alignSelf: 'center' }}>
          {data?.how === 'answer' ? (
            <View style={{ gap: space.sm, paddingBottom: space.sm }} testID="chat-first-ask">
              <Text variant="body.secondary" style={{ fontWeight: '700' }}>{w.t('person.firstFrom', { name: first })}</Text>
              <Text variant="body.secondary" tone="secondary">{w.t('person.firstBody', { name: first })}</Text>
              <View style={{ flexDirection: 'row' }}><Button size="sm" variant="secondary" label={w.t('person.noThanks')} onPress={() => void noThanks()} testID="chat-first-no" /></View>
            </View>
          ) : null}
          {data && !data.canWrite && data.how !== 'first' ? (
            <Text variant="body.secondary" tone="secondary" style={{ paddingVertical: space.sm }} testID="chat-cant-write">{data.how === 'waiting' ? w.t('person.howWaiting', { name: first }) : w.t(person?.displayName || person?.username ? 'chat.notBoth' : 'chat.wasDeleted')}</Text>
          ) : (
            <ChatBar
              to={userId}
              {...(data?.how === 'first' ? { wordsOnly: true, maxLength: MODES.firstMessage.maxChars, over: <Text variant="meta.footnote" tone="secondary" testID="chat-first-line">{w.t('person.firstLine', { name: first })}</Text> } : {})}
              name={first}
              label={data?.how === 'first' ? w.t('chat.firstLabel', { name: first }) : w.t('chat.message', { name: first })}
              hint={w.t('chat.hint', { n: C.message.maxChars })}
              words={words}
              onWords={setWords}
              attachment={attachment}
              onAttachment={setAttachment}
              onSend={send}
              replying={replying ? { lead: w.t('chat.replyingTo'), name: replying.mine ? w.t('chat.yourself') : first, onCancel: () => setReplying(null) } : null}
              note={note}
              country={person?.country ?? null}
              collapsible
              onTyping={setTyping}
              onPanel={setPanel}
              onUp={() => lastMine && setEditing({ m: lastMine, words: lastMine.words })}
              bar={bar}
              testID="chat"
            />
          )}
        </View>
      </View>

      <AppSheet open={menu !== null} title={w.t('chat.sheet')} onClose={() => setMenu(null)} testID="chat-sheet">
        {menu ? (
          <>
            {menu.words && (menu.mine || opened.has(menu.id) || !coverOf(menu.words)) ? <Text variant="body.primary" selectable style={{ paddingHorizontal: space.xs }} testID="chat-sheet-words">{menu.words}</Text> : null}
            <RowGroup testID="chat-sheet-rows">
              {data?.canWrite ? <Row icon="reply" action title={w.t('chat.reply')} onPress={() => {
                setReplying(menu);
                setMenu(null);
                setTimeout(() => bar.current?.focus(), 0);
              }} testID="chat-sheet-reply" /> : null}
              {menu.words && (menu.mine || opened.has(menu.id) || !coverOf(menu.words)) ? <Row icon="copy" action title={w.t('chat.copy')} onPress={() => void copy(menu)} testID="chat-sheet-copy" /> : null}
              {menu.words && canEdit(menu) ? <Row icon="edit" action title={w.t('chat.edit')} detail={w.t('chat.editLeft', { time: clockTime(left(menu)), n: menu.editsLeft ?? 0 })} onPress={() => {
                setEditing({ m: menu, words: menu.words });
                setMenu(null);
              }} testID="chat-sheet-edit" /> : null}
              <Row icon="delete" danger action title={w.t('chat.removeForMe')} detail={w.t('chat.removeForMeHint')} onPress={() => void remove(menu, 'me')} testID="chat-sheet-remove-me" />
              {menu.mine && menu.canRemove ? <Row icon="delete" danger action title={w.t('chat.removeForAll')} detail={w.t('chat.removeForAllHint')} onPress={() => void remove(menu, 'everyone')} testID="chat-sheet-remove-all" /> : null}
              {menu.mine ? null : <Row icon="report" danger action title={w.t('chat.report')} detail={w.t('chat.reportHint')} onPress={() => {
                setReporting(menu);
                setMenu(null);
              }} testID="chat-sheet-report" />}
            </RowGroup>
          </>
        ) : null}
      </AppSheet>
      <AppSheet open={editing !== null} title={w.t('chat.editTitle')} onClose={() => setEditing(null)} testID="chat-edit">
        {editing ? (
          <View style={{ gap: space.md }}>
            <TextField label={w.t('chat.editField')} hint={w.t('edits.timeLeft', { time: clockTime(left(editing.m)) })} value={editing.words} onChangeText={(x) => setEditing({ m: editing.m, words: x })} multiline numberOfLines={3} maxLength={C.message.maxChars} {...(editing.problem ? { error: editing.problem } : {})} testID="chat-edit-words" />
            {editing.kind ? <KindAsk flag={editing.kind} words={editing.words} place="chat" name={first} steps={steps.steps} warned={kind.warned} onChange={() => setEditing({ m: editing.m, words: editing.words })} onAnyway={() => void saveEdit(true)} testID="chat-edit-kind" /> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              <Button size="sm" label={w.t('edits.save')} needs={[needWords(w, editing.words), needChange(w, editing.words.trim() !== editing.m.words)]} onPress={() => void saveEdit()} testID="chat-edit-save" />
              <Button size="sm" variant="ghost" label={w.t('common.cancel')} onPress={() => setEditing(null)} testID="chat-edit-cancel" />
            </View>
          </View>
        ) : null}
      </AppSheet>
      <SignsSheet open={signs} onClose={() => setSigns(false)} name={first} userId={userId} />
      {reporting ? <ReportMessage start={(() => {
        const f = reporting.words ? flagOf(reporting.words) : null;
        return hurts(f) ? reasonFor(f) : null;
      })()} messageId={reporting.id} userId={userId} name={first} onClose={(done) => {
        setReporting(null);
        if (done) void load();
      }} /> : null}
      <AppSheet open={personSheet === 'more'} title={name} onClose={() => setPersonSheet(null)} testID="chat-person-sheet">
        <RowGroup testID="chat-person-rows">
          <Row icon="check" action title={w.t('sign.title')} onPress={() => {
            setPersonSheet(null);
            setSigns(true);
          }} testID="chat-person-signs" />
          <Row icon="friends" action title={w.t(kind.fine ? 'kw.fineOff' : 'kw.fine', { name: first })} {...(kind.fine ? {} : { detail: w.t('kw.fineHint', { name: first }) })} onPress={() => {
            setPersonSheet(null);
            void kind.setFine(!kind.fine).then((ok) => setNote(ok ? w.t('kw.fineDone', { name: first }) : w.t('need.online')));
          }} testID="chat-person-fine" />
          <Row icon="play" action title={w.t('chat.watchYarns')} onPress={() => {
            setPersonSheet(null);
            openYarns({ from: userId });
          }} testID="chat-person-yarns" />
          {data?.canWrite ? <Row icon="settings" action title={w.t('keepUpSettings.settings')} onPress={() => {
            setPersonSheet(null);
            openKeepUpSettings({ target: 'person', targetId: userId, name, hide: () => void load(), restore: () => void load() });
          }} testID="chat-person-settings" /> : null}
          <Row {...kindly.row} />
          <Row icon="block" danger action title={w.t('chat.block', { name: first })} detail={w.t('chat.blockHint')} onPress={() => void block()} testID="chat-person-block" />
          <Row icon="report" danger action title={w.t('chat.reportPerson', { name: first })} onPress={() => setPersonSheet('report')} testID="chat-person-report" />
        </RowGroup>
      </AppSheet>
      {kindly.sheet}
      <ReportSheet nav={nav} about={{ from: { kind: 'person', id: userId } as never, only: { userId, username: person?.username ?? null, name } }} open={personSheet === 'report'} onClose={() => setPersonSheet(null)} testID="chat-report-person" />
      <MessageTranslationSheet
        m={rating}
        seen={rated}
        onClose={() => setRating(null)}
        onToggle={() => rating && toggle(rating.id)}
        onBoth={(on) => rating && setSeen((s) => ({ ...s, [rating.id]: { ...(s[rating.id] as Exclude<Shown, 'busy'>), both: on } }))}
        onNever={(on) => neverTranslate(rating?.lang ?? '', on)}
        onOffensive={() => rating && setSeen((s) => ({ ...s, [rating.id]: { words: '', shown: false, hidden: true } }))}
      />
    </View>
  );
}
